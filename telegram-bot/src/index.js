// Telegram-бот магазина плагинов для Minecraft Pocket Edition / Bedrock Edition.
// Работает на Cloudflare Workers (без VPS), данные хранятся в Cloudflare D1,
// файлы плагинов хранятся в самом Telegram (по file_id), оплата — Telegram Stars.

const PLATFORMS = {
  pe: '📱 Pocket Edition',
  bedrock: '🧱 Bedrock Edition',
  both: '📱🧱 PE + Bedrock',
};
const PAGE_SIZE = 8;
const MAX_PRICE = 100000;

const BTN_CATALOG = '🛒 Каталог';
const BTN_MY = '📦 Мои покупки';
const BTN_SUPPORT = '🆘 Поддержка';
const MAIN_KEYBOARD = {
  keyboard: [[{ text: BTN_CATALOG }, { text: BTN_MY }], [{ text: BTN_SUPPORT }]],
  resize_keyboard: true,
};

// ───────────────────────────── HTTP-вход ─────────────────────────────

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/webhook') {
      if (!env.WEBHOOK_SECRET || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.WEBHOOK_SECRET) {
        return new Response('forbidden', { status: 403 });
      }
      let update;
      try {
        update = await request.json();
      } catch {
        return new Response('bad request', { status: 400 });
      }
      try {
        await handleUpdate(update, env);
      } catch (e) {
        console.error('update failed', e?.stack || e);
        // Платёж нельзя потерять: просим Telegram повторить доставку (запись покупки идемпотентна).
        if (update.message?.successful_payment) return new Response('retry', { status: 500 });
      }
      return new Response('ok');
    }

    if (url.pathname === '/setup') {
      if (!env.WEBHOOK_SECRET || url.searchParams.get('secret') !== env.WEBHOOK_SECRET) {
        return new Response('forbidden', { status: 403 });
      }
      const webhook = await tg(env, 'setWebhook', {
        url: `${url.origin}/webhook`,
        secret_token: env.WEBHOOK_SECRET,
        allowed_updates: ['message', 'callback_query', 'pre_checkout_query'],
      });
      const commands = await tg(env, 'setMyCommands', {
        commands: [
          { command: 'start', description: 'Главное меню' },
          { command: 'catalog', description: 'Каталог плагинов' },
          { command: 'my', description: 'Мои покупки' },
          { command: 'paysupport', description: 'Помощь с оплатой' },
          { command: 'terms', description: 'Условия продажи' },
        ],
      });
      return Response.json({ webhook, commands });
    }

    return new Response('Minecraft plugin shop bot is running');
  },
};

// ───────────────────────────── Утилиты ─────────────────────────────

async function tg(env, method, params) {
  const base = env.TG_API || 'https://api.telegram.org';
  const res = await fetch(`${base}/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
  if (!data.ok) console.error(`Telegram ${method} failed: ${data.description}`);
  return data;
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const now = () => Math.floor(Date.now() / 1000);
const isAdmin = (env, id) =>
  (env.ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean).includes(String(id));
const support = (env) => env.SUPPORT_CONTACT || 'администратору магазина';

function send(env, chatId, text, extra = {}) {
  return tg(env, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
}

// Редактирует сообщение с кнопками, а если это невозможно — отправляет новое.
async function show(env, chatId, msgId, text, replyMarkup) {
  if (msgId) {
    const r = await tg(env, 'editMessageText', {
      chat_id: chatId, message_id: msgId, text, parse_mode: 'HTML',
      disable_web_page_preview: true, reply_markup: replyMarkup,
    });
    if (r.ok || /not modified/i.test(r.description || '')) return r;
  }
  return send(env, chatId, text, { reply_markup: replyMarkup });
}

// Telegram ограничивает сообщение 4096 символами — длинные списки режем на части.
async function sendLong(env, chatId, lines) {
  let chunk = '';
  for (const line of lines) {
    if (chunk.length + line.length + 1 > 3900) {
      await send(env, chatId, chunk);
      chunk = '';
    }
    chunk += (chunk ? '\n' : '') + line;
  }
  if (chunk) await send(env, chatId, chunk);
}

// ───────────────────────────── Данные ─────────────────────────────

const getProduct = (env, id) => env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();

async function owns(env, userId, productId) {
  const row = await env.DB.prepare(
    'SELECT 1 AS x FROM purchases WHERE user_id = ? AND product_id = ? AND refunded = 0 LIMIT 1',
  ).bind(userId, productId).first();
  return !!row;
}

function saveUser(env, from) {
  return env.DB.prepare(
    `INSERT INTO users (id, username, first_name, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET username = excluded.username, first_name = excluded.first_name`,
  ).bind(from.id, from.username || null, from.first_name || null, now()).run();
}

async function getState(env, userId) {
  const row = await env.DB.prepare('SELECT step, data FROM admin_state WHERE user_id = ?').bind(userId).first();
  return row ? { step: row.step, data: JSON.parse(row.data) } : null;
}
const setState = (env, userId, step, data = {}) =>
  env.DB.prepare(
    'INSERT INTO admin_state (user_id, step, data) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET step = excluded.step, data = excluded.data',
  ).bind(userId, step, JSON.stringify(data)).run();
const clearState = (env, userId) => env.DB.prepare('DELETE FROM admin_state WHERE user_id = ?').bind(userId).run();

// ───────────────────────────── Маршрутизация ─────────────────────────────

async function handleUpdate(u, env) {
  if (u.pre_checkout_query) return onPreCheckout(u.pre_checkout_query, env);
  if (u.callback_query) return onCallback(u.callback_query, env);
  if (u.message) return onMessage(u.message, env);
}

async function onMessage(msg, env) {
  const from = msg.from;
  if (!from || msg.chat?.type !== 'private') return;
  if (msg.successful_payment) return onPaid(msg, env);

  await saveUser(env, from);
  const text = (msg.text || '').trim();

  if (isAdmin(env, from.id) && (await onAdminMessage(msg, text, env))) return;

  const [rawCmd, arg] = text.split(/\s+/);
  const cmd = (rawCmd || '').toLowerCase().replace(/@.*$/, '');
  const chatId = msg.chat.id;

  if (cmd === '/start') {
    const deep = /^p_(\d+)$/.exec(arg || '');
    if (deep) return showProduct(env, chatId, null, from.id, Number(deep[1]), 'all', 0);
    return send(env, chatId,
      `Привет, ${esc(from.first_name || 'игрок')}! 👋\n\n` +
      'Здесь продаются плагины для <b>Minecraft Pocket Edition</b> и <b>Bedrock Edition</b>.\n' +
      'Оплата — Telegram Stars ⭐, файл приходит сразу после оплаты.\n\n' +
      'Откройте каталог кнопкой ниже.',
      { reply_markup: MAIN_KEYBOARD });
  }
  if (cmd === '/catalog' || text === BTN_CATALOG) return showPlatforms(env, chatId, null);
  if (cmd === '/my' || text === BTN_MY) return showMyPurchases(env, chatId, from.id);
  if (cmd === '/paysupport' || cmd === '/support' || text === BTN_SUPPORT) {
    return send(env, chatId,
      '🆘 <b>Поддержка</b>\n\n' +
      `Проблемы с оплатой, файлом или работой плагина — пишите ${esc(support(env))}.\n` +
      'Укажите название плагина и, если это вопрос об оплате, время покупки.\n\n' +
      'Купленные плагины всегда можно скачать заново в разделе «📦 Мои покупки».');
  }
  if (cmd === '/terms') {
    return send(env, chatId,
      '📄 <b>Условия продажи</b>\n\n' +
      '• Товар — цифровой файл плагина, он выдаётся сразу после оплаты.\n' +
      '• Перед покупкой проверьте платформу и версию в карточке плагина.\n' +
      '• Если плагин не работает и проблему не удаётся решить, возможен возврат Stars ' +
      `по обращению в поддержку (${esc(support(env))}).\n` +
      '• Перепродажа и публикация файлов плагинов запрещены.');
  }
  return send(env, chatId, 'Выберите действие в меню 👇', { reply_markup: MAIN_KEYBOARD });
}

async function onCallback(q, env) {
  const data = q.data || '';
  const chatId = q.message?.chat?.id ?? q.from.id;
  const msgId = q.message?.message_id ?? null;
  let notice;
  let m;

  if (data === 'plat') {
    await showPlatforms(env, chatId, msgId);
  } else if ((m = /^cat:(pe|bedrock|all):(\d+)$/.exec(data))) {
    await showCatalog(env, chatId, msgId, m[1], Number(m[2]));
  } else if ((m = /^p:(\d+):(pe|bedrock|all):(\d+)$/.exec(data))) {
    await showProduct(env, chatId, msgId, q.from.id, Number(m[1]), m[2], Number(m[3]));
  } else if ((m = /^buy:(\d+)$/.exec(data))) {
    notice = await sendInvoice(env, chatId, q.from.id, Number(m[1]));
  } else if ((m = /^dl:(\d+)$/.exec(data))) {
    notice = await deliver(env, chatId, q.from.id, Number(m[1]));
  } else if ((m = /^ap:(pe|bedrock|both)$/.exec(data)) && isAdmin(env, q.from.id)) {
    await adminPickPlatform(env, chatId, q.from.id, m[1]);
  }
  await tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text: notice, show_alert: !!notice });
}

// ───────────────────────────── Каталог ─────────────────────────────

function showPlatforms(env, chatId, msgId) {
  return show(env, chatId, msgId, '🛒 <b>Каталог плагинов</b>\n\nВыберите платформу:', {
    inline_keyboard: [
      [{ text: PLATFORMS.pe, callback_data: 'cat:pe:0' }],
      [{ text: PLATFORMS.bedrock, callback_data: 'cat:bedrock:0' }],
      [{ text: '📋 Все плагины', callback_data: 'cat:all:0' }],
    ],
  });
}

async function showCatalog(env, chatId, msgId, platform, page) {
  const where = platform === 'all' ? 'active = 1' : "active = 1 AND platform IN (?, 'both')";
  const binds = platform === 'all' ? [] : [platform];
  const { n: total } = await env.DB.prepare(`SELECT COUNT(*) AS n FROM products WHERE ${where}`).bind(...binds).first();
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  page = Math.min(Math.max(0, page), pages - 1);
  const { results } = await env.DB.prepare(
    `SELECT id, title, price FROM products WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
  ).bind(...binds, PAGE_SIZE, page * PAGE_SIZE).all();

  const title = platform === 'all' ? '📋 Все плагины' : PLATFORMS[platform];
  const kb = results.map((p) => [{ text: `${p.title} — ${p.price} ⭐`, callback_data: `p:${p.id}:${platform}:${page}` }]);
  const nav = [];
  if (page > 0) nav.push({ text: '◀️', callback_data: `cat:${platform}:${page - 1}` });
  if (pages > 1) nav.push({ text: `${page + 1}/${pages}`, callback_data: `cat:${platform}:${page}` });
  if (page < pages - 1) nav.push({ text: '▶️', callback_data: `cat:${platform}:${page + 1}` });
  if (nav.length) kb.push(nav);
  kb.push([{ text: '⬅️ Назад', callback_data: 'plat' }]);

  const text = total
    ? `<b>${title}</b>\n\nВыберите плагин:`
    : `<b>${title}</b>\n\nЗдесь пока нет плагинов — загляните позже.`;
  return show(env, chatId, msgId, text, { inline_keyboard: kb });
}

function productText(p) {
  const desc = p.description.length > 3300 ? p.description.slice(0, 3300) + '…' : p.description;
  return (
    `<b>${esc(p.title)}</b>\n\n` +
    `Платформа: ${PLATFORMS[p.platform]}\n` +
    (p.version ? `Версия: ${esc(p.version)}\n` : '') +
    `Цена: <b>${p.price} ⭐</b>\n\n` +
    esc(desc)
  );
}

async function showProduct(env, chatId, msgId, userId, id, platform, page) {
  const p = await getProduct(env, id);
  if (!p || (!p.active && !(await owns(env, userId, id)))) {
    return show(env, chatId, msgId, 'Этот плагин больше не продаётся.', {
      inline_keyboard: [[{ text: '⬅️ В каталог', callback_data: 'plat' }]],
    });
  }
  const bought = await owns(env, userId, id);
  const kb = [
    [bought
      ? { text: '📥 Скачать (уже куплено)', callback_data: `dl:${id}` }
      : { text: `💳 Купить за ${p.price} ⭐`, callback_data: `buy:${id}` }],
    [{ text: '⬅️ Назад', callback_data: `cat:${platform}:${page}` }],
  ];
  return show(env, chatId, msgId, productText(p), { inline_keyboard: kb });
}

async function showMyPurchases(env, chatId, userId) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.title, p.version FROM purchases pu JOIN products p ON p.id = pu.product_id
     WHERE pu.user_id = ? AND pu.refunded = 0 GROUP BY p.id ORDER BY MAX(pu.id) DESC LIMIT 90`,
  ).bind(userId).all();
  if (!results.length) {
    return send(env, chatId, 'У вас пока нет покупок. Загляните в каталог 🛒', {
      reply_markup: { inline_keyboard: [[{ text: '🛒 Каталог', callback_data: 'plat' }]] },
    });
  }
  return send(env, chatId, '📦 <b>Ваши плагины</b>\n\nНажмите, чтобы скачать актуальную версию:', {
    reply_markup: {
      inline_keyboard: results.map((p) => [
        { text: `📥 ${p.title}${p.version ? ` (${p.version})` : ''}`, callback_data: `dl:${p.id}` },
      ]),
    },
  });
}

// ───────────────────────────── Оплата (Telegram Stars) ─────────────────────────────

async function sendInvoice(env, chatId, userId, id) {
  const p = await getProduct(env, id);
  if (!p || !p.active) return 'Этот плагин больше не продаётся.';
  if (await owns(env, userId, id)) return 'Вы уже купили этот плагин — он в разделе «📦 Мои покупки».';
  const r = await tg(env, 'sendInvoice', {
    chat_id: chatId,
    title: p.title.slice(0, 32),
    description: (p.description || p.title).slice(0, 255),
    payload: `p:${p.id}`,
    currency: 'XTR', // Telegram Stars; provider_token для Stars не нужен
    prices: [{ label: p.title.slice(0, 32), amount: p.price }],
  });
  return r.ok ? undefined : 'Не удалось создать счёт, попробуйте позже.';
}

async function onPreCheckout(q, env) {
  const reject = (error_message) =>
    tg(env, 'answerPreCheckoutQuery', { pre_checkout_query_id: q.id, ok: false, error_message });
  const m = /^p:(\d+)$/.exec(q.invoice_payload || '');
  const p = m && (await getProduct(env, Number(m[1])));
  if (!p || !p.active) return reject('Этот плагин больше не продаётся.');
  if (q.currency !== 'XTR' || q.total_amount !== p.price) {
    return reject('Цена изменилась. Откройте карточку плагина и купите заново.');
  }
  if (await owns(env, q.from.id, p.id)) return reject('Вы уже купили этот плагин — он в «📦 Мои покупки».');
  return tg(env, 'answerPreCheckoutQuery', { pre_checkout_query_id: q.id, ok: true });
}

async function onPaid(msg, env) {
  const sp = msg.successful_payment;
  const from = msg.from;
  await saveUser(env, from);
  const productId = Number((/^p:(\d+)$/.exec(sp.invoice_payload || '') || [])[1]);

  const res = await env.DB.prepare(
    `INSERT OR IGNORE INTO purchases (user_id, product_id, amount, charge_id, created_at) VALUES (?, ?, ?, ?, ?)`,
  ).bind(from.id, productId || 0, sp.total_amount, sp.telegram_payment_charge_id, now()).run();
  const isNew = res.meta.changes > 0;

  const p = productId ? await getProduct(env, productId) : null;
  if (isNew) {
    const who = from.username ? `@${esc(from.username)}` : esc(from.first_name || '');
    for (const adminId of (env.ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean)) {
      await send(env, adminId,
        `💰 <b>Продажа:</b> ${esc(p?.title || `#${productId}`)} — ${sp.total_amount} ⭐\n` +
        `Покупатель: ${who} (<code>${from.id}</code>)\nID платежа: <code>${esc(sp.telegram_payment_charge_id)}</code>`);
    }
  }
  if (!p) {
    return send(env, msg.chat.id, `Оплата получена, но плагин не найден. Напишите ${esc(support(env))} — мы всё решим.`);
  }
  await send(env, msg.chat.id, '✅ Оплата прошла, спасибо за покупку! Отправляю файл…', { reply_markup: MAIN_KEYBOARD });
  const sent = await sendFile(env, msg.chat.id, p);
  if (!sent.ok) throw new Error(`file delivery failed for product ${p.id}`); // Telegram повторит апдейт
}

function sendFile(env, chatId, p) {
  return tg(env, 'sendDocument', {
    chat_id: chatId,
    document: p.file_id,
    caption: `📦 <b>${esc(p.title)}</b>${p.version ? ` v${esc(p.version)}` : ''}\n` +
      'Скачать заново можно в «📦 Мои покупки».',
    parse_mode: 'HTML',
  });
}

async function deliver(env, chatId, userId, id) {
  if (!(await owns(env, userId, id))) return 'Этот плагин не найден в ваших покупках.';
  const p = await getProduct(env, id);
  if (!p) return 'Файл не найден, напишите в поддержку.';
  const r = await sendFile(env, chatId, p);
  return r.ok ? undefined : 'Не удалось отправить файл, попробуйте позже.';
}

// ───────────────────────────── Админ-панель ─────────────────────────────

const ADMIN_HELP =
  '🛠 <b>Админ-панель</b>\n\n' +
  '/add — добавить плагин (пошагово)\n' +
  '/cancel — отменить текущее действие\n' +
  '/products — все плагины (с ID и продажами)\n' +
  '/set ID поле значение — изменить плагин\n' +
  '   поля: <code>title</code>, <code>desc</code>, <code>version</code>, <code>price</code>, <code>platform</code> (pe | bedrock | both)\n' +
  '   пример: <code>/set 3 price 150</code>\n' +
  '/update ID — заменить файл плагина (покупатели скачают новую версию)\n' +
  '/hide ID и /show ID — скрыть / вернуть в каталог\n' +
  '/stats — статистика\n' +
  '/sales — последние продажи\n' +
  '/refund ID_платежа — вернуть Stars покупателю';

const PLATFORM_KB = {
  inline_keyboard: [
    [{ text: PLATFORMS.pe, callback_data: 'ap:pe' }],
    [{ text: PLATFORMS.bedrock, callback_data: 'ap:bedrock' }],
    [{ text: PLATFORMS.both, callback_data: 'ap:both' }],
  ],
};

// Возвращает true, если сообщение обработано как админское.
async function onAdminMessage(msg, text, env) {
  const uid = msg.from.id;
  const chatId = msg.chat.id;
  let m;

  if (text.startsWith('/')) {
    const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@.*$/, '');
    if (cmd === '/admin') return send(env, chatId, ADMIN_HELP).then(() => true);
    if (cmd === '/cancel') {
      await clearState(env, uid);
      return send(env, chatId, 'Действие отменено.').then(() => true);
    }
    if (cmd === '/add') {
      await setState(env, uid, 'file');
      return send(env, chatId,
        '➕ <b>Новый плагин</b>\n\nШаг 1/6. Пришлите файл плагина документом ' +
        '(.phar, .zip, .mcpack, .mcaddon…).\n/cancel — отмена.').then(() => true);
    }
    if (cmd === '/products') return adminProducts(env, chatId).then(() => true);
    if (cmd === '/stats') return adminStats(env, chatId).then(() => true);
    if (cmd === '/sales') return adminSales(env, chatId).then(() => true);
    if ((m = /^\/(hide|show)\s+(\d+)$/i.exec(text))) {
      const r = await env.DB.prepare('UPDATE products SET active = ? WHERE id = ?')
        .bind(m[1].toLowerCase() === 'show' ? 1 : 0, Number(m[2])).run();
      return send(env, chatId, r.meta.changes ? `Готово: плагин #${m[2]} ${m[1].toLowerCase() === 'show' ? 'показан в каталоге' : 'скрыт'}.` : 'Плагин не найден.').then(() => true);
    }
    if ((m = /^\/update\s+(\d+)$/i.exec(text))) {
      const p = await getProduct(env, Number(m[1]));
      if (!p) return send(env, chatId, 'Плагин не найден.').then(() => true);
      await setState(env, uid, 'update', { id: p.id });
      return send(env, chatId, `Пришлите новый файл для «${esc(p.title)}». Не забудьте потом обновить версию: <code>/set ${p.id} version 1.1</code>`).then(() => true);
    }
    if ((m = /^\/set\s+(\d+)\s+(\w+)\s+([\s\S]+)$/i.exec(text))) {
      return adminSet(env, chatId, Number(m[1]), m[2].toLowerCase(), m[3].trim()).then(() => true);
    }
    if (/^\/set\b/i.test(text)) return send(env, chatId, 'Формат: <code>/set ID поле значение</code>. Подробнее: /admin').then(() => true);
    if ((m = /^\/refund\s+(\S+)$/i.exec(text))) return adminRefund(env, chatId, m[1]).then(() => true);
    return false; // обычные команды (/start, /catalog…) работают и для админа
  }

  if ([BTN_CATALOG, BTN_MY, BTN_SUPPORT].includes(text)) return false; // кнопки меню не считаем ответом мастеру
  const state = await getState(env, uid);
  if (!state) return false;
  const d = state.data;

  switch (state.step) {
    case 'file':
    case 'update': {
      if (!msg.document) return send(env, chatId, 'Нужен файл, отправленный как документ. /cancel — отмена.').then(() => true);
      if (state.step === 'update') {
        await env.DB.prepare('UPDATE products SET file_id = ?, file_name = ? WHERE id = ?')
          .bind(msg.document.file_id, msg.document.file_name || '', d.id).run();
        await clearState(env, uid);
        return send(env, chatId, `✅ Файл плагина #${d.id} обновлён. Покупатели получат новую версию в «Мои покупки».`).then(() => true);
      }
      await setState(env, uid, 'title', { file_id: msg.document.file_id, file_name: msg.document.file_name || '' });
      return send(env, chatId, 'Шаг 2/6. Название плагина (до 64 символов):').then(() => true);
    }
    case 'title':
      if (!text || text.length > 64) return send(env, chatId, 'Название должно быть от 1 до 64 символов.').then(() => true);
      await setState(env, uid, 'desc', { ...d, title: text });
      return send(env, chatId, 'Шаг 3/6. Описание: что делает плагин, команды, для какой версии ядра/игры:').then(() => true);
    case 'desc':
      if (!text || text.length > 3000) return send(env, chatId, 'Описание должно быть от 1 до 3000 символов.').then(() => true);
      await setState(env, uid, 'platform', { ...d, description: text });
      return send(env, chatId, 'Шаг 4/6. Платформа:', { reply_markup: PLATFORM_KB }).then(() => true);
    case 'platform':
      return send(env, chatId, 'Выберите платформу кнопкой выше 👆', { reply_markup: PLATFORM_KB }).then(() => true);
    case 'version':
      if (text.length > 32) return send(env, chatId, 'Версия — до 32 символов.').then(() => true);
      await setState(env, uid, 'price', { ...d, version: text === '-' ? '' : text });
      return send(env, chatId, 'Шаг 6/6. Цена в Telegram Stars ⭐ (целое число, например 100):').then(() => true);
    case 'price': {
      const price = Number(text);
      if (!Number.isInteger(price) || price < 1 || price > MAX_PRICE) {
        return send(env, chatId, `Цена — целое число от 1 до ${MAX_PRICE}.`).then(() => true);
      }
      const r = await env.DB.prepare(
        `INSERT INTO products (title, description, platform, version, price, file_id, file_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(d.title, d.description, d.platform, d.version, price, d.file_id, d.file_name, now()).run();
      await clearState(env, uid);
      const id = r.meta.last_row_id;
      const link = env.BOT_USERNAME ? `\nСсылка на товар: https://t.me/${env.BOT_USERNAME}?start=p_${id}` : '';
      await send(env, chatId, `✅ Плагин добавлен в каталог, ID <b>${id}</b>.${link}`);
      const p = await getProduct(env, id);
      return send(env, chatId, productText(p)).then(() => true);
    }
  }
  return false;
}

async function adminPickPlatform(env, chatId, uid, platform) {
  const state = await getState(env, uid);
  if (state?.step !== 'platform') return;
  await setState(env, uid, 'version', { ...state.data, platform });
  await send(env, chatId, `Платформа: ${PLATFORMS[platform]}\n\nШаг 5/6. Версия плагина (например 1.0.2) или «-», чтобы пропустить:`);
}

async function adminSet(env, chatId, id, field, value) {
  const p = await getProduct(env, id);
  if (!p) return send(env, chatId, 'Плагин не найден.');
  const rules = {
    title: ['title', () => value.length <= 64, 'до 64 символов'],
    desc: ['description', () => value.length <= 3000, 'до 3000 символов'],
    version: ['version', () => value.length <= 32, 'до 32 символов'],
    price: ['price', () => /^\d+$/.test(value) && +value >= 1 && +value <= MAX_PRICE, `целое число от 1 до ${MAX_PRICE}`],
    platform: ['platform', () => value in PLATFORMS, 'pe, bedrock или both'],
  };
  const rule = rules[field];
  if (!rule) return send(env, chatId, 'Неизвестное поле. Доступно: title, desc, version, price, platform.');
  if (!rule[1]()) return send(env, chatId, `Неверное значение: ${rule[2]}.`);
  const v = field === 'price' ? Number(value) : field === 'version' && value === '-' ? '' : value;
  await env.DB.prepare(`UPDATE products SET ${rule[0]} = ? WHERE id = ?`).bind(v, id).run();
  return send(env, chatId, `✅ Плагин #${id}: поле ${field} обновлено.`);
}

async function adminProducts(env, chatId) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.title, p.price, p.platform, p.version, p.active,
            (SELECT COUNT(*) FROM purchases pu WHERE pu.product_id = p.id AND pu.refunded = 0) AS sold
     FROM products p ORDER BY p.id`,
  ).all();
  if (!results.length) return send(env, chatId, 'Плагинов пока нет. Добавьте первый: /add');
  return sendLong(env, chatId, ['📋 <b>Плагины</b>', ...results.map((p) =>
    `<b>#${p.id}</b> ${p.active ? '' : '🙈 '}${esc(p.title)}${p.version ? ` v${esc(p.version)}` : ''} — ${p.price} ⭐ — ${p.platform} — продаж: ${p.sold}`)]);
}

async function adminStats(env, chatId) {
  const dayAgo = now() - 86400;
  const [users, sales, day, top] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM users').first(),
    env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS s FROM purchases WHERE refunded = 0').first(),
    env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS s FROM purchases WHERE refunded = 0 AND created_at >= ?').bind(dayAgo).first(),
    env.DB.prepare(
      `SELECT p.title, COUNT(*) AS n, SUM(pu.amount) AS s FROM purchases pu JOIN products p ON p.id = pu.product_id
       WHERE pu.refunded = 0 GROUP BY p.id ORDER BY s DESC LIMIT 5`,
    ).all(),
  ]);
  const topLines = top.results.map((t, i) => `${i + 1}. ${esc(t.title)} — ${t.n} шт., ${t.s} ⭐`).join('\n');
  return send(env, chatId,
    '📊 <b>Статистика</b>\n\n' +
    `Пользователей: ${users.n}\n` +
    `Продаж всего: ${sales.n} на ${sales.s} ⭐\n` +
    `За 24 часа: ${day.n} на ${day.s} ⭐` +
    (topLines ? `\n\n<b>Топ плагинов:</b>\n${topLines}` : ''));
}

async function adminSales(env, chatId) {
  const { results } = await env.DB.prepare(
    `SELECT pu.charge_id, pu.user_id, pu.amount, pu.refunded, pu.created_at, p.title, u.username
     FROM purchases pu LEFT JOIN products p ON p.id = pu.product_id LEFT JOIN users u ON u.id = pu.user_id
     ORDER BY pu.id DESC LIMIT 20`,
  ).all();
  if (!results.length) return send(env, chatId, 'Продаж пока нет.');
  return sendLong(env, chatId, ['🧾 <b>Последние продажи</b>', ...results.map((s) =>
    `${new Date(s.created_at * 1000).toISOString().slice(0, 16).replace('T', ' ')} — ${esc(s.title || '?')} — ${s.amount} ⭐ — ` +
    `${s.username ? '@' + esc(s.username) : s.user_id}${s.refunded ? ' (возврат)' : ''}\n<code>${esc(s.charge_id)}</code>`)]);
}

async function adminRefund(env, chatId, chargeId) {
  const s = await env.DB.prepare(
    'SELECT pu.*, p.title FROM purchases pu LEFT JOIN products p ON p.id = pu.product_id WHERE pu.charge_id = ?',
  ).bind(chargeId).first();
  if (!s) return send(env, chatId, 'Платёж не найден. ID платежа можно посмотреть в /sales.');
  if (s.refunded) return send(env, chatId, 'Этот платёж уже возвращён.');
  const r = await tg(env, 'refundStarPayment', { user_id: s.user_id, telegram_payment_charge_id: chargeId });
  if (!r.ok) return send(env, chatId, `Не удалось вернуть: ${esc(r.description)}`);
  await env.DB.prepare('UPDATE purchases SET refunded = 1 WHERE charge_id = ?').bind(chargeId).run();
  await send(env, s.user_id, `↩️ Вам возвращено ${s.amount} ⭐ за «${esc(s.title || 'плагин')}».`);
  return send(env, chatId, `✅ Возвращено ${s.amount} ⭐ пользователю <code>${s.user_id}</code>.`);
}
