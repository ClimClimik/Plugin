// Telegram-бот магазина плагинов для Minecraft Pocket Edition / Bedrock Edition.
// Работает на Cloudflare Workers (без VPS), данные хранятся в Cloudflare D1,
// файлы плагинов хранятся в самом Telegram (по file_id), оплата — Telegram Stars.
//
// Интерфейс «в одном сообщении»: меню, каталог и карточки плагинов показываются
// в одном сообщении с картинкой, которое редактируется при нажатии кнопок.

import bannerJpg from '../public/banner.jpg';
import peJpg from '../public/pe.jpg';
import bedrockJpg from '../public/bedrock.jpg';
import avatarJpg from '../public/avatar.jpg';

import orderJpg from '../public/order.jpg';
import aboutJpg from '../public/about.jpg';
import botsJpg from '../public/bots.jpg';
import promoJpg from '../public/promo.jpg';
import { PM5_PLUGINS } from './catalog-pm5.js';
import { appHtml } from './webapp.js';

const IMAGES = { banner: bannerJpg, pe: peJpg, bedrock: bedrockJpg, avatar: avatarJpg, order: orderJpg, about: aboutJpg, bots: botsJpg, promo: promoJpg };
const ASSET_VERSION = 1; // увеличьте после замены картинок в public/, чтобы Telegram их перекачал
const PAGE_SIZE = 8;
const MAX_PRICE = 100000;
const NEW_DAYS = 14; // сколько дней плагин помечается 🆕
const LINE = '━━━━━━━━━━━━'; // короче — иначе на телефонах переносится на вторую строку
const CAPTION_LIMIT = 1000; // лимит подписи к фото в Telegram — 1024 символа

const PLATFORMS = {
  pe: {
    icon: '📱', name: 'Pocket Edition', img: 'pe',
    about: 'Плагины для серверов на ядре PocketMine-MP.',
    install: 'Положите файл в папку <code>plugins</code> сервера и перезапустите сервер.',
  },
  bedrock: {
    icon: '🧱', name: 'Bedrock Edition', img: 'bedrock',
    about: 'Аддоны и плагины для Minecraft Bedrock Edition.',
    install: 'Откройте файл .mcpack / .mcaddon на устройстве — игра импортирует его сама. Для сервера положите файл в папку пакетов.',
  },
  both: {
    icon: '📱🧱', name: 'PE + Bedrock', img: 'banner',
    about: '',
    install: 'Инструкция по установке — в описании плагина.',
  },
};
// Категории плагинов (ключ хранится в products.category)
const CATEGORIES = {
  services: '🤖 Услуги', essentials: '⭐ Основа сервера', economy: '💰 Экономика', protect: '🛡 Защита', teleport: '🌀 Телепорты',
  chat: '💬 Чат и ранги', minigames: '🎮 Мини-игры', pvp: '⚔️ PvP', world: '🌍 Мир', admin: '🛠 Админ', other: '🧩 Другое',
};
// Услуги (боты и т.п.) не продаются за фиксированную цену: вместо покупки — заявка, цену админ называет после ТЗ
const isService = (p) => p?.category === 'services';
const priceLabel = (p) => (isService(p) ? 'по договорённости' : `${p.price} ⭐`);
const catLabel = (c) => CATEGORIES[c] || CATEGORIES.other;
const platLabel = (p) => `${PLATFORMS[p].icon} ${PLATFORMS[p].name}`;

// Старые кнопки нижней клавиатуры (из первой версии бота) продолжают работать
const LEGACY_BUTTONS = { '🛒 Каталог': 'home', '📦 Мои покупки': 'my', '🆘 Поддержка': 'help' };

const USER_COMMANDS = [
  { command: 'start', description: '🏠 Главное меню' },
  { command: 'catalog', description: '🛒 Каталог плагинов' },
  { command: 'search', description: '🔎 Поиск плагина' },
  { command: 'my', description: '📦 Мои покупки' },
  { command: 'order', description: '🛠 Плагин на заказ' },
  { command: 'paysupport', description: '🆘 Помощь и поддержка' },
  { command: 'support', description: '💬 Написать в поддержку' },
  { command: 'free', description: '🎁 Бесплатный плагин' },
  { command: 'about', description: 'ℹ️ О магазине' },
  { command: 'terms', description: '📄 Условия продажи' },
];
const AGENT_COMMANDS = [
  { command: 'tickets', description: '💬 Обращения в поддержку' },
  { command: 'cancel', description: '✖️ Отменить ответ' },
];
const ADMIN_COMMANDS = [
  { command: 'admin', description: '🛠 Админ-панель' },
  { command: 'add', description: '➕ Добавить плагин' },
  { command: 'products', description: '📋 Все плагины' },
  { command: 'orders', description: '📝 Заказы плагинов' },
  { command: 'stats', description: '📊 Статистика' },
  { command: 'sales', description: '🧾 Последние продажи' },
  { command: 'tickets', description: '💬 Обращения в поддержку' },
  { command: 'promo', description: '🎁 Скрины за бесплатный плагин' },
  { command: 'staff', description: '👥 Сотрудники поддержки' },
  { command: 'broadcast', description: '📣 Рассылка' },
  { command: 'kaspi', description: '💳 Оплата Kaspi' },
  { command: 'crypto', description: '🪙 Оплата CryptoBot' },
  { command: 'setup', description: '🔧 Обновить профиль бота' },
  { command: 'cancel', description: '✖️ Отменить действие' },
];

const BOT_DESCRIPTION =
  '⛏ Магазин плагинов для серверов Minecraft Pocket Edition и Bedrock Edition.\n\n' +
  '🧩 Плагины для PocketMine-MP и аддоны Bedrock\n' +
  '👨‍💻 Пишут опытные разработчики серверов\n' +
  '⚡ Файл приходит сразу после оплаты\n' +
  '⭐ Оплата Telegram Stars прямо в чате\n' +
  '♻️ Обновления купленных плагинов — бесплатно\n' +
  '🛠 Плагины на заказ под ваш сервер\n\n' +
  'Нажмите «Запустить», чтобы открыть каталог 👇';
const BOT_SHORT_DESCRIPTION = '⛏ Плагины для Minecraft PE и Bedrock. Оплата Stars ⭐, файл сразу после покупки.';

// ───────────────────────────── HTTP-вход ─────────────────────────────

export default {
  async fetch(request, rawEnv, ctx) {
    const url = new URL(request.url);
    // Публичный адрес воркера нужен, чтобы отдавать Telegram ссылки на картинки
    const env = Object.assign(Object.create(rawEnv), { ORIGIN: rawEnv.PUBLIC_URL || url.origin });

    const img = /^\/(\w+)\.jpg$/.exec(url.pathname);
    if (request.method === 'GET' && img && IMAGES[img[1]]) {
      return new Response(IMAGES[img[1]], {
        headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400' },
      });
    }

    if (request.method === 'POST' && url.pathname === '/webhook') {
      if (!env.WEBHOOK_SECRET || !safeEqual(request.headers.get('X-Telegram-Bot-Api-Secret-Token'), env.WEBHOOK_SECRET)) {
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

    // Мини-приложение каталога
    if (url.pathname === '/app' && request.method === 'GET') {
      return new Response(appHtml(shopName(env), liveContact(env)), {
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' },
      });
    }
    if (url.pathname === '/app/api/catalog' && request.method === 'GET') return appCatalog(request, env);
    if (url.pathname === '/app/api/action' && request.method === 'POST') return appAction(request, env);
    if (url.pathname === '/app/api/support' && request.method === 'GET') return appSupportGet(request, env);
    if (url.pathname === '/app/api/support' && request.method === 'POST') return appSupportPost(request, env);
    const supImg = /^\/app\/supimg\/(\d+)$/.exec(url.pathname);
    if (supImg && request.method === 'GET') return appSupportImage(request, env, ctx, Number(supImg[1]), url.searchParams.get('s'));
    const appImg = /^\/app\/img\/(\d+)$/.exec(url.pathname);
    if (appImg && request.method === 'GET') return appImage(request, env, ctx, Number(appImg[1]));

    if (request.method === 'POST' && url.pathname === '/crypto-webhook') {
      return cryptoWebhook(request, env);
    }

    if (url.pathname === '/setup') {
      // Раньше настройка шла по ссылке с секретом — теперь только командой /setup в боте (для админа)
      return new Response('Gone: use the /setup command in the bot', { status: 410 });
    }

    // Первый запуск: достаточно открыть адрес воркера — бот сам подключит вебхук
    if (request.method === 'GET' && url.pathname === '/') await syncWebhook(env).catch((e) => console.error(e));
    return new Response('Minecraft plugin shop bot is running');
  },

  // Таймер Cloudflare (раз в минуту): подключает вебхук после смены секрета и продолжает рассылку порциями
  async scheduled(event, rawEnv, ctx) {
    const env = Object.assign(Object.create(rawEnv), { ORIGIN: rawEnv.PUBLIC_URL || '' });
    ctx.waitUntil((async () => {
      await syncWebhook(env).catch((e) => console.error('webhook sync failed', e));
      await runBroadcast(env, Number(env.BROADCAST_BATCH) || 38);
    })());
  },
};

// Сравнение секретов за постоянное время (без подсказок по скорости ответа)
function safeEqual(a, b) {
  a = String(a ?? '');
  b = String(b ?? '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}

// Подключает вебхук с текущим секретом, если он ещё не подключён (или force).
// Благодаря этому секрет можно сменить в Cloudflare — бот сам переподключится за минуту.
async function syncWebhook(env, force = false) {
  if (!env.WEBHOOK_SECRET || !env.BOT_TOKEN || !env.ORIGIN) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${env.WEBHOOK_SECRET}|${env.ORIGIN}`));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'webhook_hash'").first().catch(() => null);
  if (!force && row?.value === hash) return null;
  const r = await tg(env, 'setWebhook', {
    url: `${env.ORIGIN}/webhook`,
    secret_token: env.WEBHOOK_SECRET,
    allowed_updates: ['message', 'callback_query', 'pre_checkout_query'],
  });
  if (r.ok) await setSetting(env, 'webhook_hash', hash);
  return r;
}

// Оформляет профиль бота (описание, команды, аватар) и подключает вебхук. Вызывается админом: /setup
async function setup(env, { avatar = false } = {}) {
  const out = {};
  out.webhook = await syncWebhook(env, true);
  out.commands = await tg(env, 'setMyCommands', { commands: USER_COMMANDS });
  for (const id of adminIds(env)) {
    out[`admin_commands_${id}`] = await tg(env, 'setMyCommands', {
      commands: [...USER_COMMANDS, ...ADMIN_COMMANDS], scope: { type: 'chat', chat_id: Number(id) },
    });
  }
  const admins = adminIds(env);
  for (const id of await supportAgents(env)) {
    if (!admins.includes(id)) await setAgentCommands(env, id);
  }
  out.description = await tg(env, 'setMyDescription', { description: BOT_DESCRIPTION.slice(0, 512) });
  out.short_description = await tg(env, 'setMyShortDescription', { short_description: BOT_SHORT_DESCRIPTION.slice(0, 120) });
  // Кнопка слева от поля ввода открывает каталог; у админов остаётся меню команд
  out.menu_button = await tg(env, 'setChatMenuButton', { menu_button: { type: 'web_app', text: 'Каталог', web_app: { url: `${env.ORIGIN}/app` } } });
  for (const id of adminIds(env)) {
    await tg(env, 'setChatMenuButton', { chat_id: Number(id), menu_button: { type: 'commands' } });
  }
  // Аватар ставится только по явному запросу: каждая установка добавляет фото в историю профиля
  if (avatar) out.avatar = await setAvatar(env);
  return out;
}

async function adminSetup(env, chatId, avatar) {
  const out = await setup(env, { avatar });
  const names = { webhook: 'Вебхук', commands: 'Меню команд', description: 'Описание', short_description: 'Краткое описание', menu_button: 'Кнопка «Каталог»', avatar: 'Аватар' };
  const lines = Object.entries(out).map(([k, r]) =>
    `${r?.ok ? '✅' : '❌'} ${names[k] || 'Команды админа'}${r?.ok ? '' : `: ${esc(r?.description || 'ошибка')}`}`);
  return send(env, chatId, `🔧 <b>Профиль бота обновлён</b>\n${LINE}\n${lines.join('\n')}` +
    (avatar ? '' : '\n\nПоставить аватар: <code>/setup avatar</code> (каждый раз добавляет фото в историю профиля)'));
}

async function setAvatar(env) {
  const form = new FormData();
  form.append('photo', JSON.stringify({ type: 'static', photo: 'attach://avatar' }));
  form.append('avatar', new Blob([IMAGES.avatar], { type: 'image/jpeg' }), 'avatar.jpg');
  const base = env.TG_API || 'https://api.telegram.org';
  const r = await fetch(`${base}/bot${env.BOT_TOKEN}/setMyProfilePhoto`, { method: 'POST', body: form });
  return r.json().catch(() => ({ ok: false, description: `HTTP ${r.status}` }));
}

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
const visibleLength = (html) => html.replace(/<[^>]+>/g, '').replace(/&(lt|gt|amp);/g, '_').length;
const now = () => Math.floor(Date.now() / 1000);
const adminIds = (env) => (env.ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
const isAdmin = (env, id) => adminIds(env).includes(String(id));
// Связь с поддержкой — через чат в боте/каталоге, личный контакт владельца не показываем
const support = () => 'в поддержку';
// Живая техподдержка — контакт из SUPPORT_CONTACT (например @vashenkow)
const liveContact = (env) => (/^@\w{4,}$/.test(env.SUPPORT_CONTACT || '') ? env.SUPPORT_CONTACT : '');
const liveButton = (env) => (liveContact(env) ? [{ text: `👤 Живая техподдержка ${liveContact(env)}`, url: `https://t.me/${liveContact(env).slice(1)}` }] : null);
const shopName = (env) => env.SHOP_NAME || 'Minecraft Plugins Shop';
const imageUrl = (env, name) => `${env.ORIGIN}/${name}.jpg?v=${ASSET_VERSION}`;
const image = (env, name) => ({ asset: name }); // картинка бота: при показе берётся из кэша file_id или по ссылке
const isNew = (p) => now() - p.created_at < NEW_DAYS * 86400;
const productImage = (env, p) => p.photo_id || image(env, isService(p) ? 'bots' : PLATFORMS[p.platform].img);
const mediaKey = (name) => `${name}:v${ASSET_VERSION}`;

const fmtCard = (d) => d.replace(/(\d{4})(?=\d)/g, '$1 ');
const maskCard = (d) => `${d.slice(0, 4)} •••• •••• ${d.slice(-4)}`;
const fmtKzt = (n) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₸`;

// ───── Настройки магазина (таблица settings) ─────
async function getSettings(env) {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all().catch(() => ({ results: [] }));
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}
const setSetting = (env, key, value) => (value === null
  ? env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(key).run()
  : env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(key, String(value)).run());

// Оплата Kaspi: режим qr — покупатель платит по QR и присылает чек;
// режим invoice — покупатель оставляет номер, админ выставляет счёт в Kaspi Pay.
function kaspiConfig(s) {
  const mode = ['invoice', 'card'].includes(s.kaspi_mode) ? s.kaspi_mode : 'qr';
  const rate = Number(s.kaspi_rate) || 0;
  const ready = mode === 'invoice' || (mode === 'qr' ? !!s.kaspi_qr : !!s.kaspi_card);
  return {
    on: s.kaspi_on === '1' && ready, enabled: s.kaspi_on === '1', ready, mode, rate,
    qr: s.kaspi_qr || '', card: s.kaspi_card || '', note: s.kaspi_note || '',
  };
}
// Оплата через @CryptoBot (Crypto Pay API): работает, когда задан секрет CRYPTO_PAY_TOKEN.
// Курс тенге к звёздам общий с Kaspi (/kaspi rate или /crypto rate).
function cryptoConfig(s, env) {
  const assets = (s.crypto_assets || '').split(',').map((a) => a.trim().toUpperCase()).filter(Boolean);
  return { on: !!env.CRYPTO_PAY_TOKEN && s.crypto_on !== '0', token: !!env.CRYPTO_PAY_TOKEN, rate: Number(s.kaspi_rate) || 0, assets };
}

// Цена в тенге: своя у плагина или по курсу (звёзды × курс, округление вверх до 10 ₸). 0 — Kaspi недоступен.
function kztPrice(p, k) {
  if (!k.on) return 0;
  if (p.price_kzt > 0) return p.price_kzt;
  return k.rate > 0 ? Math.ceil((p.price * k.rate) / 10) * 10 : 0;
}

function plural(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

const btn = (text, data) => ({ text, callback_data: data });

function send(env, chatId, text, extra = {}) {
  return tg(env, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
}

// Показывает экран: редактирует текущее сообщение с картинкой или отправляет новое.
// photo — file_id/ссылка или { asset: 'banner' } для встроенных картинок бота.
async function render(env, chatId, msg, photo, caption, keyboard) {
  const reply_markup = { inline_keyboard: keyboard };
  const attempt = async (media) => {
    if (msg?.photo) {
      const r = await tg(env, 'editMessageMedia', {
        chat_id: chatId, message_id: msg.message_id,
        media: { type: 'photo', media, caption, parse_mode: 'HTML' }, reply_markup,
      });
      if (r.ok || /not modified/i.test(r.description || '')) return r;
    }
    return tg(env, 'sendPhoto', { chat_id: chatId, photo: media, caption, parse_mode: 'HTML', reply_markup });
  };
  if (typeof photo === 'string') return attempt(photo);

  // Встроенная картинка: после первой отправки Telegram отдаёт file_id — дальше используем его.
  const key = mediaKey(photo.asset);
  const cached = await env.DB.prepare('SELECT file_id FROM media WHERE key = ?').bind(key).first().catch(() => null);
  if (cached) {
    const r = await attempt(cached.file_id);
    if (r.ok || /not modified/i.test(r.description || '')) return r;
  }
  const r = await attempt(imageUrl(env, photo.asset));
  const fileId = r.ok && r.result?.photo?.length ? r.result.photo[r.result.photo.length - 1].file_id : null;
  if (fileId) {
    await env.DB.prepare('INSERT OR REPLACE INTO media (key, file_id) VALUES (?, ?)').bind(key, fileId).run().catch(() => {});
  }
  return r;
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

async function soldCount(env, productId) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM purchases WHERE product_id = ? AND refunded = 0').bind(productId).first();
  return row.n;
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

  if (await onStaffMessage(msg, text, env)) return;
  if (isAdmin(env, from.id) && (await onAdminMessage(msg, text, env))) return;
  if (!text.startsWith('/') && (await onKaspiMessage(msg, env))) return;
  if (!text.startsWith('/') && (await onOrderMessage(msg, env))) return;
  if (!text.startsWith('/') && (await onSupportUserMessage(msg, env))) return;
  if (!text.startsWith('/') && (await onPromoMessage(msg, env))) return;

  const [rawCmd, arg] = text.split(/\s+/);
  const cmd = (rawCmd || '').toLowerCase().replace(/@.*$/, '');
  const chatId = msg.chat.id;
  const legacy = LEGACY_BUTTONS[text];

  if (cmd === '/start') {
    const st = await getState(env, from.id);
    if (st?.step.startsWith('ord_') || st?.step.startsWith('kp_') || st?.step === 'sup_msg' || st?.step === 'promo_shot') await clearState(env, from.id);
    const inv = /^staff_([a-f0-9]{16,})$/.exec(arg || '');
    if (inv) return acceptStaffInvite(env, from, inv[1]);
    if (arg === 'support') return showHelp(env, chatId, null);
    const ref = /^r_(\d+)$/.exec(arg || '');
    if (ref) await trackReferral(env, from.id, Number(ref[1]));
    if (arg === 'free' || ref) return showPromo(env, chatId, null, from);
    await removeLegacyKeyboard(env, chatId);
    const deep = /^p_(\d+)$/.exec(arg || '');
    if (deep) return showProduct(env, chatId, null, from.id, Number(deep[1]), 'all', 0);
    return showHome(env, chatId, null, from);
  }
  if (cmd === '/catalog' || legacy === 'home') return showHome(env, chatId, null, from);
  if (cmd === '/my' || legacy === 'my') return showMyPurchases(env, chatId, null, from.id);
  if (cmd === '/paysupport' || cmd === '/help' || legacy === 'help') return showHelp(env, chatId, null);
  if (cmd === '/support') return supportPrompt(env, chatId, from.id);
  if (cmd === '/free' || cmd === '/promo') return showPromo(env, chatId, null, from);
  if (cmd === '/terms') return showTerms(env, chatId, null);
  if (cmd === '/about') return showAbout(env, chatId, null);
  if (cmd === '/order') return showOrderInfo(env, chatId, null);
  if (cmd === '/search' || cmd === '/find') {
    const q = text.replace(/^\/\S+\s*/, '');
    return q ? showSearch(env, chatId, from, q) : send(env, chatId, '🔎 Напишите, что ищете, например: <code>приват</code> или <code>экономика</code>');
  }
  // Любой текст вне команд — поиск по каталогу
  if (text && !text.startsWith('/') && !legacy && text.length >= 2) return showSearch(env, chatId, from, text);
  return showHome(env, chatId, null, from);
}

// Убирает нижнюю клавиатуру первой версии бота: теперь всё управление — кнопками под сообщением.
async function removeLegacyKeyboard(env, chatId) {
  const r = await send(env, chatId, '⛏', { reply_markup: { remove_keyboard: true } });
  if (r.ok) await tg(env, 'deleteMessage', { chat_id: chatId, message_id: r.result.message_id });
}

async function onCallback(q, env) {
  const data = q.data || '';
  const chatId = q.message?.chat?.id ?? q.from.id;
  const msg = q.message?.message_id ? q.message : null;
  let notice;
  let m;

  if (data === 'home' || data === 'plat') {
    await showHome(env, chatId, msg, q.from);
  } else if ((m = /^cat:(pe|bedrock|all):(\d+)$/.exec(data))) {
    await showCatalog(env, chatId, msg, q.from.id, m[1], Number(m[2]));
  } else if ((m = /^p:(\d+):(pe|bedrock|all):(\d+)$/.exec(data))) {
    await showProduct(env, chatId, msg, q.from.id, Number(m[1]), m[2], Number(m[3]));
  } else if ((m = /^desc:(\d+)$/.exec(data))) {
    await showFullDescription(env, chatId, Number(m[1]));
  } else if (data === 'close') {
    await tg(env, 'deleteMessage', { chat_id: chatId, message_id: q.message?.message_id });
  } else if (data === 'my') {
    await showMyPurchases(env, chatId, msg, q.from.id);
  } else if (data === 'help') {
    await showHelp(env, chatId, msg);
  } else if (data === 'about') {
    await showAbout(env, chatId, msg);
  } else if (data === 'terms') {
    await showTerms(env, chatId, msg);
  } else if ((m = /^buy:(\d+)$/.exec(data))) {
    notice = await sendInvoice(env, chatId, q.from.id, Number(m[1]));
  } else if ((m = /^dl:(\d+)$/.exec(data))) {
    notice = await deliver(env, chatId, q.from.id, Number(m[1]));
  } else if ((m = /^acat:(\d+):(\w+)$/.exec(data)) && isAdmin(env, q.from.id) && CATEGORIES[m[2]]) {
    await env.DB.prepare('UPDATE products SET category = ? WHERE id = ?').bind(m[2], Number(m[1])).run();
    if (msg) await tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: msg.message_id, reply_markup: { inline_keyboard: [] } });
    notice = `Категория плагина #${m[1]}: ${catLabel(m[2])}`;
  } else if ((m = /^ap:(pe|bedrock|both)$/.exec(data)) && isAdmin(env, q.from.id)) {
    await adminPickPlatform(env, chatId, q.from.id, m[1]);
  } else if (/^bc:/.test(data) && isAdmin(env, q.from.id)) {
    notice = await onBroadcastCallback(q, env, data, chatId, msg);
  } else if ((m = /^svc:(\d+)$/.exec(data))) {
    notice = await startServiceOrder(env, chatId, q.from, Number(m[1]));
  } else if ((m = /^(?:kp|cr):(\d+)$/.exec(data)) && isService(await getProduct(env, Number(m[1])))) {
    notice = 'Это услуга — цену назовём после описания задачи.';
  } else if (/^cr[a-z]*:/.test(data)) {
    notice = await onCryptoCallback(q, env, data, chatId);
  } else if (/^kp[a-z]*:/.test(data)) {
    notice = await onKaspiCallback(q, env, data, chatId, msg);
  } else if (data === 'promo' || /^(promo:|pr_(ok|no):|free:)/.test(data)) {
    notice = await onPromoCallback(q, env, data, chatId, msg);
  } else if (/^sup/.test(data)) {
    notice = await onSupportCallback(q, env, data, chatId, msg);
  } else if (data === 'order' || data.startsWith('ord')) {
    notice = await onOrderCallback(q, env, data, chatId, msg);
  }
  await tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text: notice, show_alert: !!notice });
}

// ───────────────────────────── Экраны ─────────────────────────────

async function showHome(env, chatId, msg, from) {
  const settings = await getSettings(env);
  const kaspi = kaspiConfig(settings);
  const cpay = cryptoConfig(settings, env);
  const methods = ['Telegram Stars ⭐', kaspi.on && 'Kaspi 🇰🇿', cpay.on && 'криптой 🪙'].filter(Boolean);
  const caption =
    `⛏ <b>${esc(shopName(env))}</b>\n${LINE}\n` +
    `Привет, <b>${esc(from?.first_name || 'игрок')}</b>! Здесь плагины для серверов ` +
    '<b>Minecraft PE</b> и <b>Bedrock Edition</b>.\n\n' +
    '⚡ Файл приходит сразу после оплаты\n' +
    (methods.length > 1 ? `💳 Оплата: ${methods.join(', ')}\n` : '⭐ Оплата Telegram Stars прямо в чате\n') +
    '♻️ Обновления купленных плагинов — бесплатно\n\n' +
    '🔎 В каталоге — поиск, категории и фильтры PE / Bedrock 👇';
  return render(env, chatId, msg, image(env, 'banner'), caption, [
    [appButton(env, '🛒 Открыть каталог')],
    [btn('🎁 Бесплатный плагин', 'promo')],
    [btn('🛠 Плагин на заказ', 'order')],
    [btn('📦 Мои покупки', 'my'), btn('ℹ️ О нас', 'about')],
    [btn('🆘 Помощь', 'help')],
  ]);
}

async function showCatalog(env, chatId, msg, userId, platform, page) {
  const where = platform === 'all' ? 'active = 1' : "active = 1 AND platform IN (?, 'both')";
  const binds = platform === 'all' ? [] : [platform];
  const { n: total } = await env.DB.prepare(`SELECT COUNT(*) AS n FROM products WHERE ${where}`).bind(...binds).first();
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  page = Math.min(Math.max(0, page), pages - 1);
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.title, p.price, p.created_at, p.category,
            EXISTS (SELECT 1 FROM purchases pu WHERE pu.product_id = p.id AND pu.user_id = ? AND pu.refunded = 0) AS owned
     FROM products p WHERE ${where} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
  ).bind(userId, ...binds, PAGE_SIZE, page * PAGE_SIZE).all();

  const head = platform === 'all'
    ? { title: '🧩 Все плагины', about: 'Плагины для всех платформ.', img: 'banner' }
    : { title: platLabel(platform), about: PLATFORMS[platform].about, img: PLATFORMS[platform].img };

  let caption = `<b>${head.title}</b>\n${LINE}\n${head.about}\n\n`;
  if (total) {
    caption += `🧩 Плагинов: <b>${total}</b>` + (pages > 1 ? `  ·  стр. ${page + 1}/${pages}` : '') + '\n\n';
    caption += '✅ — уже куплено, 🆕 — новинка\nВыберите плагин 👇';
  } else {
    caption += 'Здесь пока пусто — скоро появятся новые плагины 👀';
  }

  const kb = results.map((p) => [btn(
    `${p.owned ? '✅ ' : isNew(p) ? '🆕 ' : ''}${p.title} · ${priceLabel(p)}`,
    `p:${p.id}:${platform}:${page}`,
  )]);
  const nav = [];
  if (page > 0) nav.push(btn('◀️', `cat:${platform}:${page - 1}`));
  if (pages > 1) nav.push(btn(`${page + 1} / ${pages}`, `cat:${platform}:${page}`));
  if (page < pages - 1) nav.push(btn('▶️', `cat:${platform}:${page + 1}`));
  if (nav.length) kb.push(nav);
  kb.push([appButton(env, '🔎 Поиск и фильтры'), btn('🏠 Меню', 'home')]);
  return render(env, chatId, msg, image(env, head.img), caption, kb);
}

function productCaption(p, { sold = 0, bought = false, kzt = 0 } = {}) {
  const svc = isService(p);
  let head =
    `${svc ? '🤖' : '🧩'} <b>${esc(p.title)}</b>${isNew(p) ? '  🆕' : ''}\n${LINE}\n` +
    (svc ? `${catLabel(p.category)}\n` : `${platLabel(p.platform)} · ${catLabel(p.category)}\n`) +
    (p.version && !svc ? `🏷 Версия: <b>${esc(p.version)}</b>\n` : '') +
    (svc ? '💬 Цена: <b>по договорённости</b> — назовём после описания задачи\n'
      : `⭐ Цена: <b>${p.price} Stars</b>\n`) +
    (kzt ? `💳 В тенге: <b>${fmtKzt(kzt)}</b>\n` : '') +
    (sold ? `🔥 Купили: <b>${sold}</b> ${plural(sold, 'раз', 'раза', 'раз')}\n` : '') +
    (bought ? '\n✅ <b>Плагин уже у вас</b> — скачайте актуальную версию кнопкой ниже.\n' : '');
  const budget = CAPTION_LIMIT - visibleLength(head) - 4;
  let desc = p.description;
  const truncated = desc.length > budget;
  if (truncated) desc = desc.slice(0, Math.max(0, budget - 1)).trimEnd() + '…';
  if (desc) head += `\n<blockquote expandable>${esc(desc)}</blockquote>`;
  return { caption: head, truncated };
}

async function showProduct(env, chatId, msg, userId, id, platform, page) {
  const p = await getProduct(env, id);
  const bought = p ? await owns(env, userId, id) : false;
  if (!p || (!p.active && !bought)) {
    return render(env, chatId, msg, image(env, 'banner'), '😕 Этот плагин больше не продаётся.', [[btn('🏠 Меню', 'home')]]);
  }
  if (isService(p)) {
    const { caption, truncated } = productCaption(p);
    const kb = [[btn('📝 Оформить заказ', `svc:${id}`)]];
    kb.push([{ text: '💬 Задать вопрос', web_app: { url: supportAppUrl(env) } }]);
    if (truncated) kb.push([btn('📖 Полное описание', `desc:${id}`)]);
    kb.push([appButton(env, '🛒 Каталог'), btn('🏠 Меню', 'home')]);
    return render(env, chatId, msg, productImage(env, p), caption, kb);
  }
  const sold = await soldCount(env, id);
  const settings = await getSettings(env);
  const kzt = bought ? 0 : kztPrice(p, kaspiConfig(settings));
  const cryptoKzt = bought ? 0 : kztPrice(p, cryptoConfig(settings, env));
  const { caption, truncated } = productCaption(p, { sold, bought, kzt: kzt || cryptoKzt });
  const kb = [[bought ? btn('📥 Скачать файл', `dl:${id}`) : btn(`⭐ Купить за ${p.price} Stars`, `buy:${id}`)]];
  if (!bought && (await promoReward(env, userId, 'plugin'))) kb.unshift([btn('🎁 Забрать бесплатно (награда)', `free:${id}`)]);
  if (kzt) kb.push([btn(`💳 Kaspi · ${fmtKzt(kzt)}`, `kp:${id}`)]);
  if (cryptoKzt) kb.push([btn(`🪙 Криптой · ${fmtKzt(cryptoKzt)}`, `cr:${id}`)]);
  if (truncated) kb.push([btn('📖 Полное описание', `desc:${id}`)]);
  kb.push([appButton(env, '🛒 Каталог'), btn('🏠 Меню', 'home')]);
  return render(env, chatId, msg, productImage(env, p), caption, kb);
}

async function showFullDescription(env, chatId, id) {
  const p = await getProduct(env, id);
  if (!p) return;
  return send(env, chatId, `📖 <b>${esc(p.title)}</b>\n${LINE}\n${esc(p.description)}`, {
    reply_markup: { inline_keyboard: [[btn('✖️ Закрыть', 'close')]] },
  });
}

async function showMyPurchases(env, chatId, msg, userId) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.title, p.version FROM purchases pu JOIN products p ON p.id = pu.product_id
     WHERE pu.user_id = ? AND pu.refunded = 0 GROUP BY p.id ORDER BY MAX(pu.id) DESC LIMIT 90`,
  ).bind(userId).all();
  let caption = `📦 <b>Мои покупки</b>\n${LINE}\n`;
  const kb = [];
  if (results.length) {
    caption += `Ваших плагинов: <b>${results.length}</b>\n\n` +
      'Нажмите на плагин, чтобы скачать его <b>актуальную версию</b> — обновления бесплатны ♻️';
    for (const p of results) kb.push([btn(`📥 ${p.title}${p.version ? ` · v${p.version}` : ''}`, `dl:${p.id}`)]);
  } else {
    caption += 'Здесь пока пусто.\n\nЗагляните в каталог — там есть что поставить на сервер 👀';
    kb.push([appButton(env, '🛒 Открыть каталог')]);
  }
  kb.push([btn('🏠 Меню', 'home')]);
  return render(env, chatId, msg, image(env, 'banner'), caption, kb);
}

async function showHelp(env, chatId, msg) {
  const settings = await getSettings(env);
  const kaspi = kaspiConfig(settings);
  const cpay = cryptoConfig(settings, env);
  const caption =
    `🆘 <b>Помощь</b>\n${LINE}\n` +
    '<b>Как купить плагин?</b>\n' +
    '1. Откройте каталог и выберите плагин\n' +
    '2. Нажмите «Купить» и оплатите звёздами ⭐\n' +
    '3. Файл сразу придёт в этот чат\n\n' +
    '<b>Где взять звёзды?</b>\nВ Telegram: Настройки → Мои звёзды → Купить.\n\n' +
    (kaspi.on
      ? '<b>Оплата Kaspi</b>\nНажмите «💳 Kaspi» в карточке плагина и следуйте подсказкам. ' +
        'Мы проверяем оплату вручную — файл придёт сюда сразу после подтверждения.\n\n'
      : '') +
    (cpay.on
      ? '<b>Оплата криптовалютой</b>\nНажмите «🪙 Криптой» — откроется @CryptoBot (USDT, TON, BTC и др.). ' +
        'Файл придёт автоматически сразу после оплаты.\n\n'
      : '') +
    '<b>Потеряли файл?</b>\nОн всегда есть в разделе «📦 Мои покупки».\n\n' +
    '<b>Нужно что-то поправить?</b>\n7 дней после покупки правки бесплатно — просто напишите нам.\n\n' +
    '<b>Что-то не работает?</b>\nНапишите в поддержку прямо здесь — поможем с установкой и настройкой, а если не получится — вернём деньги. ' +
    'Ответ придёт в этот чат.' +
    (liveContact(env) ? `\n\n<b>Живая техподдержка:</b> ${esc(liveContact(env))}` : '');
  const kb = supportButtons(env);
  if (liveButton(env)) kb.push(liveButton(env));
  kb.push([btn('📄 Условия продажи', 'terms')]);
  kb.push([btn('🏠 Меню', 'home')]);
  return render(env, chatId, msg, image(env, 'banner'), caption, kb);
}

async function showAbout(env, chatId, msg) {
  const settings = await getSettings(env);
  const cpay = cryptoConfig(settings, env);
  const kaspi = kaspiConfig(settings);
  const pay = ['Telegram Stars', cpay.on && '@CryptoBot', kaspi.on && 'Kaspi'].filter(Boolean).join(', ');
  const caption =
    `ℹ️ <b>О магазине</b>\n${LINE}\n` +
    `<b>${esc(shopName(env))}</b> — плагины для серверов Minecraft PE и Bedrock Edition.\n\n` +
    '👨‍💻 <b>Кто пишет плагины</b>\n' +
    'Над плагинами работает команда опытных разработчиков, за плечами которых много проектов ' +
    'для серверов Minecraft. Мы знаем, что важно владельцам серверов: ' +
    'стабильность, понятные настройки и отсутствие лагов.\n\n' +
    '🤝 <b>Почему нам можно доверять</b>\n' +
    '⚡ Файл приходит автоматически сразу после оплаты\n' +
    `💳 Оплата через ${esc(pay)}\n` +
    '↩️ Плагин не заработал и мы не смогли помочь — вернём деньги\n' +
    '✏️ Бесплатные правки 7 дней после покупки — напишите, что изменить, и мы доработаем\n' +
    '♻️ Обновления купленных плагинов — бесплатно и навсегда\n' +
    '⚙️ Всё настраивается в config.yml, всё на русском\n' +
    '💬 Поддержка прямо в боте — поможем установить и настроить\n' +
    (liveContact(env) ? `👤 Живая техподдержка: ${esc(liveContact(env))}\n` : '') + '\n' +
    '🛠 Нужен свой плагин? Напишем под ваш сервер.';
  const kb = [[appButton(env, '🛒 Каталог'), btn('🛠 Плагин на заказ', 'order')]];
  kb.push([{ text: '💬 Написать в поддержку', web_app: { url: supportAppUrl(env) } }]);
  if (liveButton(env)) kb.push(liveButton(env));
  kb.push([btn('📄 Условия', 'terms'), btn('🏠 Меню', 'home')]);
  return render(env, chatId, msg, image(env, 'about'), caption, kb);
}

async function showTerms(env, chatId, msg) {
  const caption =
    `📄 <b>Условия продажи</b>\n${LINE}\n` +
    '• Товар — цифровой файл плагина, он выдаётся сразу после оплаты.\n' +
    '• Перед покупкой проверьте платформу и версию в карточке плагина.\n' +
    '• Обновления купленных плагинов бесплатны — их можно скачать в «Мои покупки».\n' +
    `• В течение 7 дней после покупки — бесплатные правки: напишите ${esc(support(env))}, что нужно изменить, и мы доработаем плагин.\n` +
    `• Если плагин не работает и проблему не удаётся решить, возможен возврат денег по обращению в поддержку.\n` +
    '• Перепродажа и публикация файлов плагинов запрещены.';
  return render(env, chatId, msg, image(env, 'banner'), caption, [[btn('⬅️ Назад', 'help'), btn('🏠 Меню', 'home')]]);
}

// ───────────────────────────── Оплата (Telegram Stars) ─────────────────────────────

async function sendInvoice(env, chatId, userId, id) {
  const p = await getProduct(env, id);
  if (!p || !p.active) return 'Этот плагин больше не продаётся.';
  if (isService(p)) return 'Это услуга — нажмите «Оформить заказ», цену назовём после описания задачи.';
  if (await owns(env, userId, id)) return 'Вы уже купили этот плагин — он в разделе «📦 Мои покупки».';
  const r = await tg(env, 'sendInvoice', {
    chat_id: chatId,
    title: p.title.slice(0, 32),
    description: (p.description || p.title).slice(0, 255),
    payload: `p:${p.id}`,
    currency: 'XTR', // Telegram Stars; provider_token для Stars не нужен
    prices: [{ label: p.title.slice(0, 32), amount: p.price }],
    photo_url: imageUrl(env, PLATFORMS[p.platform].img),
    photo_width: 1280,
    photo_height: 640,
  });
  return r.ok ? undefined : 'Не удалось создать счёт, попробуйте позже.';
}

async function onPreCheckout(q, env) {
  const reject = (error_message) =>
    tg(env, 'answerPreCheckoutQuery', { pre_checkout_query_id: q.id, ok: false, error_message });
  const om = /^o:(\d+)$/.exec(q.invoice_payload || '');
  if (om) return orderPreCheckout(q, env, Number(om[1]));
  const m = /^p:(\d+)$/.exec(q.invoice_payload || '');
  const p = m && (await getProduct(env, Number(m[1])));
  if (!p || !p.active || isService(p)) return reject('Этот плагин больше не продаётся.');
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
  const om = /^o:(\d+)$/.exec(sp.invoice_payload || '');
  if (om) return orderPaid(msg, env, Number(om[1]));
  const productId = Number((/^p:(\d+)$/.exec(sp.invoice_payload || '') || [])[1]);

  const res = await env.DB.prepare(
    `INSERT OR IGNORE INTO purchases (user_id, product_id, amount, charge_id, created_at) VALUES (?, ?, ?, ?, ?)`,
  ).bind(from.id, productId || 0, sp.total_amount, sp.telegram_payment_charge_id, now()).run();
  const isNewPurchase = res.meta.changes > 0;

  const p = productId ? await getProduct(env, productId) : null;
  if (isNewPurchase) {
    const who = from.username ? `@${esc(from.username)}` : esc(from.first_name || 'покупатель');
    for (const adminId of adminIds(env)) {
      await send(env, adminId,
        `💰 <b>Новая продажа!</b>\n${LINE}\n` +
        `🧩 ${esc(p?.title || `#${productId}`)}\n` +
        `⭐ ${sp.total_amount} Stars\n` +
        `👤 ${who} (<code>${from.id}</code>)\n` +
        `🧾 <code>${esc(sp.telegram_payment_charge_id)}</code>`);
    }
  }
  if (!p) {
    return send(env, msg.chat.id, `Оплата получена, но плагин не найден. Напишите ${esc(support(env))} — мы всё решим.`);
  }
  await send(env, msg.chat.id,
    `🎉 <b>Спасибо за покупку!</b>\n\nПлагин «${esc(p.title)}» — ниже 👇\n` +
    'Он навсегда сохранён в разделе «📦 Мои покупки», там же будут обновления.\n' +
    `✏️ Нужны правки? 7 дней после покупки — бесплатно, пишите ${esc(support(env))}.`);
  const sent = await sendFile(env, msg.chat.id, p);
  if (!sent.ok) throw new Error(`file delivery failed for product ${p.id}`); // Telegram повторит апдейт
}

function sendFile(env, chatId, p) {
  return tg(env, 'sendDocument', {
    chat_id: chatId,
    document: p.file_id,
    caption:
      `🧩 <b>${esc(p.title)}</b>${p.version ? ` · v${esc(p.version)}` : ''}\n${LINE}\n` +
      `${platLabel(p.platform)}\n\n` +
      `📥 <b>Установка:</b> ${PLATFORMS[p.platform].install}`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[btn('📦 Мои покупки', 'my'), btn('🏠 Меню', 'home')]] },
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
  `🛠 <b>Админ-панель</b>\n${LINE}\n` +
  '<b>Плагины</b>\n' +
  '/add — добавить плагин (пошагово)\n' +
  '/products — все плагины с ID и продажами\n' +
  '/set ID поле значение — изменить плагин\n' +
  '   поля: <code>title</code>, <code>desc</code>, <code>version</code>, <code>price</code>, <code>platform</code> (pe | bedrock | both),\n' +
  '   <code>kzt</code> — цена в тенге для Kaspi (<code>-</code> — по курсу)\n' +
  `   <code>cat</code> — категория: ${Object.keys(CATEGORIES).join(', ')}\n` +
  '   пример: <code>/set 3 price 150</code>\n' +
  '/photo ID — сменить картинку карточки\n' +
  '/update ID — загрузить новую версию файла\n' +
  '/hide ID · /show ID — скрыть / вернуть в каталог\n' +
  '/import — добавить готовые плагины PocketMine-MP 5 (PSEconomy, PSTeleport, PSRegions, PSEssentials)\n\n' +
  '<b>Продажи</b>\n' +
  '/stats — статистика\n' +
  '/sales — последние продажи\n' +
  '/refund ID_платежа — вернуть звёзды покупателю\n' +
  '/broadcast — рассылка всем пользователям бота\n' +
  '/tickets — обращения в поддержку · /staff — сотрудники поддержки\n' +
  '/promo — скрины за бесплатный плагин (проверка, статистика)\n' +
  '/kaspi — оплата через Kaspi (настройка и проверка оплат)\n' +
  '/crypto — оплата криптой через @CryptoBot\n\n' +
  '<b>Заказы плагинов</b>\n' +
  '/orders — активные заказы · /order ID — подробности\n' +
  '/reply ID текст — написать заказчику\n' +
  '/invoice ID звёзды [тенге] — выставить счёт (тенге — для Kaspi, иначе по курсу)\n' +
  '/deliver ID — отправить готовый файл\n' +
  '/reject ID [причина] — отклонить\n\n' +
  '/setup — обновить меню команд и описание бота (<code>/setup avatar</code> — и аватар)\n' +
  '/cancel — отменить текущее действие';

const PLATFORM_KB = {
  inline_keyboard: [
    [btn(platLabel('pe'), 'ap:pe')],
    [btn(platLabel('bedrock'), 'ap:bedrock')],
    [btn(platLabel('both'), 'ap:both')],
  ],
};

const done = (p) => p.then(() => true);

// Возвращает true, если сообщение обработано как админское.
async function onAdminMessage(msg, text, env) {
  const uid = msg.from.id;
  const chatId = msg.chat.id;
  let m;

  if (text.startsWith('/')) {
    const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@.*$/, '');
    if (cmd === '/admin') return done(send(env, chatId, ADMIN_HELP));
    if (cmd === '/cancel') {
      await clearState(env, uid);
      return done(send(env, chatId, '✖️ Действие отменено.'));
    }
    if (cmd === '/add') {
      await setState(env, uid, 'file');
      return done(send(env, chatId,
        `➕ <b>Новый плагин</b>\n${LINE}\nШаг 1/7. Пришлите файл плагина документом ` +
        '(.phar, .zip, .mcpack, .mcaddon…).\n\n/cancel — отмена'));
    }
    if (cmd === '/products') return done(adminProducts(env, chatId));
    if (cmd === '/setup') return done(adminSetup(env, chatId, /\bavatar\b/i.test(text)));
    if (cmd === '/import') return done(importPm5(env, chatId));
    if (cmd === '/stats') return done(adminStats(env, chatId));
    if (cmd === '/sales') return done(adminSales(env, chatId));
    if ((m = /^\/(hide|show)\s+(\d+)$/i.exec(text))) {
      const show = m[1].toLowerCase() === 'show';
      const r = await env.DB.prepare('UPDATE products SET active = ? WHERE id = ?').bind(show ? 1 : 0, Number(m[2])).run();
      return done(send(env, chatId, r.meta.changes
        ? `✅ Плагин #${m[2]} ${show ? 'снова в каталоге' : 'скрыт из каталога'}.`
        : 'Плагин не найден.'));
    }
    if ((m = /^\/(update|photo)\s+(\d+)$/i.exec(text))) {
      const p = await getProduct(env, Number(m[2]));
      if (!p) return done(send(env, chatId, 'Плагин не найден.'));
      const kind = m[1].toLowerCase();
      await setState(env, uid, kind, { id: p.id });
      return done(send(env, chatId, kind === 'update'
        ? `Пришлите новый файл для «${esc(p.title)}».\nПотом обновите версию: <code>/set ${p.id} version 1.1</code>`
        : `Пришлите картинку для «${esc(p.title)}» (лучше 1280×640) или «-», чтобы вернуть обложку раздела.`));
    }
    if (cmd === '/kaspi') return done(onAdminKaspiCommand(env, chatId, uid, text));
    if (cmd === '/broadcast') return done(onAdminBroadcastCommand(env, chatId, uid, text));
    if (cmd === '/crypto') return done(onAdminCryptoCommand(env, chatId, text));
    if (cmd === '/staff') return done(onAdminStaffCommand(env, chatId, text));
    if (cmd === '/promo') return done(onAdminPromoCommand(env, chatId, text));
    if ((m = /^\/set\s+(\d+)\s+(\w+)\s+([\s\S]+)$/i.exec(text))) {
      return done(adminSet(env, chatId, Number(m[1]), m[2].toLowerCase(), m[3].trim()));
    }
    if (/^\/set\b/i.test(text)) return done(send(env, chatId, 'Формат: <code>/set ID поле значение</code>. Подробнее: /admin'));
    if ((m = /^\/refund\s+(\S+)$/i.exec(text))) return done(adminRefund(env, chatId, m[1]));
    if (await onAdminOrderCommand(env, chatId, uid, text)) return true;
    return false; // обычные команды (/start, /catalog…) работают и для админа
  }

  if (LEGACY_BUTTONS[text]) return false; // кнопки меню не считаем ответом мастеру
  const state = await getState(env, uid);
  if (!state) return false;
  const d = state.data;
  const photoId = msg.photo?.length ? msg.photo[msg.photo.length - 1].file_id : null;

  switch (state.step) {
    case 'file':
    case 'update': {
      if (!msg.document) return done(send(env, chatId, 'Нужен файл, отправленный как документ. /cancel — отмена.'));
      if (state.step === 'update') {
        await env.DB.prepare('UPDATE products SET file_id = ?, file_name = ? WHERE id = ?')
          .bind(msg.document.file_id, msg.document.file_name || '', d.id).run();
        await clearState(env, uid);
        return done(send(env, chatId, `✅ Файл плагина #${d.id} обновлён. Покупатели получат новую версию в «Мои покупки».`));
      }
      await setState(env, uid, 'title', { file_id: msg.document.file_id, file_name: msg.document.file_name || '' });
      return done(send(env, chatId, 'Шаг 2/7. Название плагина (до 64 символов):'));
    }
    case 'deliver':
      return done(adminDeliverOrder(env, chatId, uid, msg, d));
    case 'bc_msg':
      return done(broadcastPreview(env, chatId, uid, msg));
    case 'kaspi_qr': {
      if (text !== '-' && !photoId) return done(send(env, chatId, 'Пришлите QR-код картинкой (как фото) или «-», чтобы удалить. /cancel — отмена.'));
      await setSetting(env, 'kaspi_qr', photoId || null);
      await clearState(env, uid);
      return done(onAdminKaspiCommand(env, chatId, uid, '/kaspi'));
    }
    case 'photo': {
      if (text !== '-' && !photoId) return done(send(env, chatId, 'Пришлите картинку (как фото) или «-». /cancel — отмена.'));
      await env.DB.prepare('UPDATE products SET photo_id = ? WHERE id = ?').bind(photoId, d.id).run();
      await clearState(env, uid);
      await send(env, chatId, photoId ? '✅ Картинка обновлена. Так выглядит карточка:' : '✅ Вернул обложку раздела. Так выглядит карточка:');
      return done(showProduct(env, chatId, null, uid, d.id, 'all', 0));
    }
    case 'title':
      if (!text || text.length > 64) return done(send(env, chatId, 'Название должно быть от 1 до 64 символов.'));
      await setState(env, uid, 'desc', { ...d, title: text });
      return done(send(env, chatId, 'Шаг 3/7. Описание: что делает плагин, команды, для какой версии ядра или игры:'));
    case 'desc':
      if (!text || text.length > 3000) return done(send(env, chatId, 'Описание должно быть от 1 до 3000 символов.'));
      await setState(env, uid, 'platform', { ...d, description: text });
      return done(send(env, chatId, 'Шаг 4/7. Платформа:', { reply_markup: PLATFORM_KB }));
    case 'platform':
      return done(send(env, chatId, 'Выберите платформу кнопкой выше 👆', { reply_markup: PLATFORM_KB }));
    case 'version':
      if (text.length > 32) return done(send(env, chatId, 'Версия — до 32 символов.'));
      await setState(env, uid, 'price', { ...d, version: text === '-' ? '' : text });
      return done(send(env, chatId, 'Шаг 6/7. Цена в Telegram Stars ⭐ (целое число, например 100):'));
    case 'price': {
      const price = Number(text);
      if (!Number.isInteger(price) || price < 1 || price > MAX_PRICE) {
        return done(send(env, chatId, `Цена — целое число от 1 до ${MAX_PRICE}.`));
      }
      await setState(env, uid, 'cover', { ...d, price });
      return done(send(env, chatId,
        'Шаг 7/7. Пришлите картинку для карточки (лучше 1280×640) или «-», чтобы использовать обложку раздела:'));
    }
    case 'cover': {
      if (text !== '-' && !photoId) return done(send(env, chatId, 'Пришлите картинку (как фото) или «-».'));
      const r = await env.DB.prepare(
        `INSERT INTO products (title, description, platform, version, price, file_id, file_name, photo_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(d.title, d.description, d.platform, d.version, d.price, d.file_id, d.file_name, photoId, now()).run();
      await clearState(env, uid);
      const id = r.meta.last_row_id;
      const link = env.BOT_USERNAME ? `\n🔗 Ссылка на товар: https://t.me/${env.BOT_USERNAME}?start=p_${id}` : '';
      await send(env, chatId, `✅ <b>Плагин добавлен</b>, ID <b>${id}</b>.${link}\n\n📂 Выберите категорию (сейчас «${catLabel('other')}»):`,
        { reply_markup: categoryKeyboard(id) });
      await send(env, chatId, 'Так его видят покупатели:');
      return done(showProduct(env, chatId, null, uid, id, 'all', 0));
    }
  }
  return false;
}

async function adminPickPlatform(env, chatId, uid, platform) {
  const state = await getState(env, uid);
  if (state?.step !== 'platform') return;
  await setState(env, uid, 'version', { ...state.data, platform });
  await send(env, chatId, `Платформа: ${platLabel(platform)}\n\nШаг 5/7. Версия плагина (например 1.0.2) или «-», чтобы пропустить:`);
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
    cat: ['category', () => value in CATEGORIES, `одна из: ${Object.keys(CATEGORIES).join(', ')}`],
    kzt: ['price_kzt', () => value === '-' || (/^\d+$/.test(value) && +value <= 10000000), 'сумма в тенге или «-» (по курсу)'],
  };
  const rule = rules[field];
  if (!rule) return send(env, chatId, 'Неизвестное поле. Доступно: title, desc, version, price, platform, kzt, cat.');
  if (!rule[1]()) return send(env, chatId, `Неверное значение: ${rule[2]}.`);
  const v = field === 'price' ? Number(value)
    : field === 'kzt' ? (value === '-' || +value === 0 ? null : Number(value))
      : field === 'version' && value === '-' ? '' : value;
  await env.DB.prepare(`UPDATE products SET ${rule[0]} = ? WHERE id = ?`).bind(v, id).run();
  return send(env, chatId, `✅ Плагин #${id}: поле ${field} обновлено.`);
}

async function adminProducts(env, chatId) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.title, p.price, p.price_kzt, p.platform, p.version, p.active, p.category,
            (SELECT COUNT(*) FROM purchases pu WHERE pu.product_id = p.id AND pu.refunded = 0) AS sold
     FROM products p ORDER BY p.id`,
  ).all();
  if (!results.length) return send(env, chatId, 'Плагинов пока нет. Добавьте первый: /add');
  return sendLong(env, chatId, [`📋 <b>Плагины</b>\n${LINE}`, ...results.map((p) =>
    `<b>#${p.id}</b> ${p.active ? '' : '🙈 '}${esc(p.title)}${p.version ? ` v${esc(p.version)}` : ''}\n` +
    `    ${PLATFORMS[p.platform].icon} · ${catLabel(p.category)} · ${priceLabel(p)}${p.price_kzt ? ` · ${fmtKzt(p.price_kzt)}` : ''} · продаж: ${p.sold}`)]);
}

async function adminStats(env, chatId) {
  const dayAgo = now() - 86400;
  const weekAgo = now() - 7 * 86400;
  const sum = (since) => env.DB.prepare(
    'SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS s, COALESCE(SUM(amount_kzt), 0) AS k FROM purchases WHERE refunded = 0 AND created_at >= ?',
  ).bind(since).first();
  const [users, total, day, week, top] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM users').first(),
    sum(0), sum(dayAgo), sum(weekAgo),
    env.DB.prepare(
      `SELECT p.title, COUNT(*) AS n, SUM(pu.amount) AS s, SUM(pu.amount_kzt) AS k FROM purchases pu JOIN products p ON p.id = pu.product_id
       WHERE pu.refunded = 0 GROUP BY p.id ORDER BY n DESC, s DESC LIMIT 5`,
    ).all(),
  ]);
  const medals = ['🥇', '🥈', '🥉', '4.', '5.'];
  const money = (r) => `${r.s} ⭐${r.k ? ` + ${fmtKzt(r.k)}` : ''}`;
  const topLines = top.results.map((t, i) => `${medals[i]} ${esc(t.title)} — ${t.n} шт. · ${money(t)}`).join('\n');
  return send(env, chatId,
    `📊 <b>Статистика</b>\n${LINE}\n` +
    `👥 Пользователей: <b>${users.n}</b>\n\n` +
    `💰 За 24 часа: <b>${day.n}</b> · ${money(day)}\n` +
    `💰 За 7 дней: <b>${week.n}</b> · ${money(week)}\n` +
    `💰 Всего: <b>${total.n}</b> · ${money(total)}` +
    (topLines ? `\n\n🏆 <b>Топ плагинов</b>\n${topLines}` : ''));
}

async function adminSales(env, chatId) {
  const { results } = await env.DB.prepare(
    `SELECT pu.charge_id, pu.user_id, pu.amount, pu.amount_kzt, pu.method, pu.refunded, pu.created_at, p.title, u.username
     FROM purchases pu LEFT JOIN products p ON p.id = pu.product_id LEFT JOIN users u ON u.id = pu.user_id
     ORDER BY pu.id DESC LIMIT 20`,
  ).all();
  if (!results.length) return send(env, chatId, 'Продаж пока нет.');
  return sendLong(env, chatId, [`🧾 <b>Последние продажи</b>\n${LINE}`, ...results.map((s) =>
    `${new Date(s.created_at * 1000).toISOString().slice(0, 16).replace('T', ' ')} — ${esc(s.title || '?')} — ${s.method === 'kaspi' ? `💳 ${fmtKzt(s.amount_kzt)}` : s.method === 'crypto' ? `🪙 ${fmtKzt(s.amount_kzt)}` : `${s.amount} ⭐`} — ` +
    `${s.username ? '@' + esc(s.username) : s.user_id}${s.refunded ? ' (возврат)' : ''}\n<code>${esc(s.charge_id)}</code>`)]);
}

async function adminRefund(env, chatId, chargeId) {
  const s = await env.DB.prepare(
    'SELECT pu.*, p.title FROM purchases pu LEFT JOIN products p ON p.id = pu.product_id WHERE pu.charge_id = ?',
  ).bind(chargeId).first();
  if (!s) {
    const o = await env.DB.prepare('SELECT * FROM orders WHERE charge_id = ?').bind(chargeId).first();
    if (!o) return send(env, chatId, 'Платёж не найден. ID платежа можно посмотреть в /sales или /order ID.');
    if (o.status === 'refunded') return send(env, chatId, 'Этот платёж уже возвращён.');
    if (chargeId.startsWith('crypto_')) {
      const ci = await env.DB.prepare('SELECT * FROM crypto_invoices WHERE invoice_id = ?').bind(Number(chargeId.slice(7))).first();
      await env.DB.prepare("UPDATE orders SET status = 'refunded' WHERE id = ?").bind(o.id).run();
      await send(env, o.user_id, `↩️ Оформлен возврат по заказу #${o.id} — деньги придут в @CryptoBot.`);
      return send(env, chatId, `✅ Заказ #${o.id} отменён. <b>Верните покупателю ${ci ? `${esc(ci.paid_amount)} ${esc(ci.paid_asset)}` : 'оплату'} ` +
        `вручную через @CryptoBot</b> (ID: <code>${o.user_id}</code>).`);
    }
    if (chargeId.startsWith('kaspi_')) {
      const kp = await getKaspiPayment(env, Number(chargeId.slice(6)));
      await env.DB.prepare("UPDATE orders SET status = 'refunded' WHERE id = ?").bind(o.id).run();
      await send(env, o.user_id, `↩️ Оформлен возврат по заказу #${o.id}: ${fmtKzt(kp?.amount || 0)} вернутся на ваш Kaspi.`);
      return send(env, chatId, `✅ Заказ #${o.id} отменён. <b>Верните ${fmtKzt(kp?.amount || 0)} покупателю в приложении Kaspi вручную.</b>`);
    }
    const rr = await tg(env, 'refundStarPayment', { user_id: o.user_id, telegram_payment_charge_id: chargeId });
    if (!rr.ok) return send(env, chatId, `Не удалось вернуть: ${esc(rr.description)}`);
    await env.DB.prepare("UPDATE orders SET status = 'refunded' WHERE id = ?").bind(o.id).run();
    await send(env, o.user_id, `↩️ Вам возвращено ${o.price} ⭐ за заказ #${o.id}.`);
    return send(env, chatId, `✅ Возвращено ${o.price} ⭐ по заказу #${o.id}.`);
  }
  if (s.refunded) return send(env, chatId, 'Этот платёж уже возвращён.');
  if (s.method === 'crypto') {
    await env.DB.prepare('UPDATE purchases SET refunded = 1 WHERE charge_id = ?').bind(chargeId).run();
    await send(env, s.user_id, `↩️ Оформлен возврат за «${esc(s.title || 'плагин')}» (${fmtKzt(s.amount_kzt)}) — деньги придут в @CryptoBot.`);
    return send(env, chatId, `✅ Покупка отменена. <b>Верните покупателю ${fmtKzt(s.amount_kzt)} криптой вручную через @CryptoBot</b> ` +
      `(ID пользователя: <code>${s.user_id}</code>).`);
  }
  if (s.method === 'kaspi') {
    // Деньги Kaspi бот вернуть не может — админ переводит их сам, бот только закрывает доступ
    await env.DB.prepare('UPDATE purchases SET refunded = 1 WHERE charge_id = ?').bind(chargeId).run();
    await send(env, s.user_id, `↩️ Оформлен возврат за «${esc(s.title || 'плагин')}»: ${fmtKzt(s.amount_kzt)} вернутся на ваш Kaspi.`);
    return send(env, chatId, `✅ Покупка отменена. <b>Верните ${fmtKzt(s.amount_kzt)} покупателю в приложении Kaspi вручную.</b>`);
  }
  const r = await tg(env, 'refundStarPayment', { user_id: s.user_id, telegram_payment_charge_id: chargeId });
  if (!r.ok) return send(env, chatId, `Не удалось вернуть: ${esc(r.description)}`);
  await env.DB.prepare('UPDATE purchases SET refunded = 1 WHERE charge_id = ?').bind(chargeId).run();
  await send(env, s.user_id, `↩️ Вам возвращено ${s.amount} ⭐ за «${esc(s.title || 'плагин')}».`);
  return send(env, chatId, `✅ Возвращено ${s.amount} ⭐ пользователю <code>${s.user_id}</code>.`);
}

// ───────────────────────────── Плагины на заказ ─────────────────────────────

const ORDER_CORES = {
  pm5: 'PocketMine-MP 5', pm4: 'PocketMine-MP 4', pm3: 'PocketMine-MP 3 / старые ядра',
  nukkit: 'Nukkit / PowerNukkit', addon: 'Аддон Bedrock (.mcpack)', other: 'Другое / не знаю',
  bot: '🤖 Бот VK / Telegram / Discord',
};
const ORDER_BUDGETS = { b1: 'до 100 ⭐', b2: '100–300 ⭐', b3: '300–700 ⭐', b4: 'от 700 ⭐', b0: '🤝 Обсудим' };
const ORDER_DEADLINES = { d1: '🐢 Не срочно', d2: '📅 В течение недели', d3: '⚡ Срочно (1–3 дня)' };
const ORDER_STATUS = {
  new: '🕐 На рассмотрении', accepted: '🛠 Принят — готовим цену', invoiced: '💳 Ожидает оплаты',
  paid: '⚙️ Оплачен — в работе', done: '🎉 Готов', rejected: '❌ Отклонён', refunded: '↩️ Возврат',
};
const OPEN_STATUSES = ['new', 'accepted', 'invoiced', 'paid'];
const MAX_OPEN_ORDERS = 3;
const ORDER_CANCEL_ROW = [btn('✖️ Отменить заявку', 'ord:cancel')];

const getOrder = (env, id) => env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
const userLink = (o) => (o.username ? `@${esc(o.username)}` : `<a href="tg://user?id=${o.user_id}">покупатель</a>`);

function choiceKeyboard(map, prefix, perRow = 2) {
  const rows = [];
  const items = Object.entries(map);
  for (let i = 0; i < items.length; i += perRow) {
    rows.push(items.slice(i, i + perRow).map(([k, v]) => btn(v, `${prefix}:${k}`)));
  }
  rows.push(ORDER_CANCEL_ROW);
  return { inline_keyboard: rows };
}

function orderSummary(o) {
  return (
    (o.core === 'bot'
      ? `🤖 Услуга: <b>${esc(o.title)}</b>\n`
      : `🧩 Ядро: <b>${esc(ORDER_CORES[o.core] || o.core)}</b>${o.version ? ` · ${esc(o.version)}` : ''}\n` +
        `📌 Плагин: <b>${esc(o.title)}</b>\n`) +
    `💰 Бюджет: ${esc(ORDER_BUDGETS[o.budget] || o.budget)}\n` +
    `⏱ Срок: ${esc(ORDER_DEADLINES[o.deadline] || o.deadline)}\n` +
    (o.attachment ? '📎 Вложение: есть\n' : '') +
    `\n📝 <b>Описание</b>\n<blockquote expandable>${esc(o.description)}</blockquote>`
  );
}

async function editOrSend(env, chatId, msg, text, keyboard) {
  const reply_markup = { inline_keyboard: keyboard };
  if (msg && !msg.photo) {
    const r = await tg(env, 'editMessageText', {
      chat_id: chatId, message_id: msg.message_id, text, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup,
    });
    if (r.ok || /not modified/i.test(r.description || '')) return r;
  }
  return send(env, chatId, text, { reply_markup });
}

async function showOrderInfo(env, chatId, msg) {
  const caption =
    `🛠 <b>Плагин на заказ</b>\n${LINE}\n` +
    'Нужен плагин, которого нет в каталоге? Опишите идею — напишем его под ваш сервер.\n\n' +
    '<b>Как это работает</b>\n' +
    '1️⃣ Заполняете заявку — это минута\n' +
    '2️⃣ Мы оцениваем задачу и называем цену\n' +
    '3️⃣ Оплачиваете звёздами ⭐ прямо в боте\n' +
    '4️⃣ Готовый плагин приходит в этот чат\n\n' +
    '🧩 Ядра: PocketMine-MP 3/4/5, Nukkit, аддоны Bedrock\n' +
    '✏️ Правки в течение 7 дней после сдачи — бесплатно';
  return render(env, chatId, msg, image(env, 'order'), caption, [
    [btn('📝 Оформить заявку', 'ord:new')],
    [btn('📋 Мои заказы', 'ord:my')],
    [btn('🏠 Меню', 'home')],
  ]);
}

async function startOrder(env, chatId, from) {
  const { n } = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND status IN (${OPEN_STATUSES.map(() => '?').join(',')})`,
  ).bind(from.id, ...OPEN_STATUSES).first();
  if (n >= MAX_OPEN_ORDERS && !isAdmin(env, from.id)) {
    return send(env, chatId,
      `У вас уже ${n} активных заказа. Дождитесь их выполнения или напишите нам по одному из них в «📋 Мои заказы».`,
      { reply_markup: { inline_keyboard: [[btn('📋 Мои заказы', 'ord:my')]] } });
  }
  await setState(env, from.id, 'ord_core', {});
  return send(env, chatId,
    `📝 <b>Заявка на плагин</b>\n${LINE}\nШаг 1/6. Для какого ядра нужен плагин?`,
    { reply_markup: choiceKeyboard(ORDER_CORES, 'ord:core') });
}

// Заявка на услугу (бота): короткая анкета — описание, бюджет, срок
const SERVICE_PROMPTS = {
  ord_desc: () => ({
    text: 'Шаг 1/3. Опишите, какой бот нужен:\n' +
      '• где он будет работать — ВКонтакте, Telegram или Discord\n' +
      '• что должен уметь (например: RCON-команды, онлайн сервера, донат, модерация)\n' +
      '• ядро и версия сервера, если знаете\n\nМожно приложить скриншот или файл — описание добавьте в подпись.',
    kb: { inline_keyboard: [ORDER_CANCEL_ROW] },
  }),
  ord_budget: () => ({ text: 'Шаг 2/3. Ваш бюджет:', kb: choiceKeyboard(ORDER_BUDGETS, 'ord:bud') }),
  ord_deadline: () => ({ text: 'Шаг 3/3. Когда нужен бот?', kb: choiceKeyboard(ORDER_DEADLINES, 'ord:dl', 1) }),
};

async function startServiceOrder(env, chatId, from, id) {
  const p = await getProduct(env, id);
  if (!p || !p.active || !isService(p)) return 'Эта услуга сейчас недоступна.';
  const { n } = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND status IN (${OPEN_STATUSES.map(() => '?').join(',')})`,
  ).bind(from.id, ...OPEN_STATUSES).first();
  if (n >= MAX_OPEN_ORDERS && !isAdmin(env, from.id)) {
    return `У вас уже ${n} активных заказа. Дождитесь их выполнения — статус в «🛠 Плагин на заказ» → «📋 Мои заказы».`;
  }
  await send(env, chatId, `📝 <b>Заявка: ${esc(p.title)}</b>\n${LINE}\nМы изучим задачу и назовём цену и сроки. Оплата — только после согласования.`);
  await orderStep(env, chatId, from.id, 'ord_desc', { core: 'bot', version: '', title: p.title.slice(0, 64) });
  return undefined;
}

const ORDER_PROMPTS = {
  ord_version: () => ({
    text: 'Шаг 2/6. Какая версия ядра или игры? Например: <code>5.21</code> или <code>1.21.50</code>',
    kb: { inline_keyboard: [[btn('🤷 Не знаю', 'ord:ver:skip')], ORDER_CANCEL_ROW] },
  }),
  ord_title: () => ({
    text: 'Шаг 3/6. Коротко назовите плагин. Например: <i>«Кейсы с донатом»</i> или <i>«Защита спавна»</i>',
    kb: { inline_keyboard: [ORDER_CANCEL_ROW] },
  }),
  ord_desc: () => ({
    text: 'Шаг 4/6. Опишите подробно, что должен делать плагин:\n' +
      '• команды и кто может их использовать\n• как это выглядит для игрока (формы, сообщения)\n' +
      '• настройки в конфиге\n\nМожно прислать скриншот или файл-пример — описание добавьте в подпись.',
    kb: { inline_keyboard: [ORDER_CANCEL_ROW] },
  }),
  ord_budget: () => ({ text: 'Шаг 5/6. Ваш бюджет:', kb: choiceKeyboard(ORDER_BUDGETS, 'ord:bud') }),
  ord_deadline: () => ({ text: 'Шаг 6/6. Когда нужен плагин?', kb: choiceKeyboard(ORDER_DEADLINES, 'ord:dl', 1) }),
};

async function orderStep(env, chatId, userId, step, data, msg = null) {
  await setState(env, userId, step, data);
  if (step === 'ord_confirm') {
    return editOrSend(env, chatId, msg, `📝 <b>Проверьте заявку</b>\n${LINE}\n${orderSummary(data)}`, [
      [btn('✅ Отправить заявку', 'ord:send')],
      [btn('🔄 Заполнить заново', 'ord:new'), btn('✖️ Отмена', 'ord:cancel')],
    ]);
  }
  const { text, kb } = ((data.core === 'bot' && SERVICE_PROMPTS[step]) || ORDER_PROMPTS[step])();
  return editOrSend(env, chatId, msg, text, kb.inline_keyboard);
}

// Текстовые ответы в анкете заказа и переписке по заказу. Возвращает true, если сообщение обработано.
async function onOrderMessage(msg, env) {
  const uid = msg.from.id;
  const chatId = msg.chat.id;
  const state = await getState(env, uid);
  if (!state || !state.step.startsWith('ord_')) return false;
  const d = state.data;
  const body = (msg.text || msg.caption || '').trim();

  switch (state.step) {
    case 'ord_version':
      if (!body || body.length > 32) return done(send(env, chatId, 'Версия — до 32 символов, или нажмите «Не знаю».'));
      return done(orderStep(env, chatId, uid, 'ord_title', { ...d, version: body }));
    case 'ord_title':
      if (!body || body.length > 64) return done(send(env, chatId, 'Название — от 1 до 64 символов.'));
      return done(orderStep(env, chatId, uid, 'ord_desc', { ...d, title: body }));
    case 'ord_desc': {
      if (body.length < 10) return done(send(env, chatId, 'Опишите задачу чуть подробнее — хотя бы пару предложений.'));
      if (body.length > 3000) return done(send(env, chatId, 'Описание — до 3000 символов. Сократите, пожалуйста.'));
      const photo = msg.photo?.length ? msg.photo[msg.photo.length - 1].file_id : null;
      const attachment = photo || msg.document?.file_id || null;
      const attachment_type = photo ? 'photo' : msg.document ? 'document' : null;
      return done(orderStep(env, chatId, uid, 'ord_budget', { ...d, description: body, attachment, attachment_type }));
    }
    case 'ord_msg': {
      const o = await getOrder(env, d.id);
      await clearState(env, uid);
      if (!o || o.user_id !== uid || !body) return done(send(env, chatId, 'Сообщение не отправлено.'));
      for (const adminId of adminIds(env)) {
        await send(env, adminId,
          `💬 <b>Сообщение по заказу #${o.id}</b> от ${userLink(o)}\n${LINE}\n${esc(body)}\n\n` +
          `Ответить: <code>/reply ${o.id} текст</code>`);
      }
      return done(send(env, chatId, '✅ Сообщение отправлено, ответ придёт в этот чат.', {
        reply_markup: { inline_keyboard: [[btn('📋 Мои заказы', 'ord:my')]] },
      }));
    }
    default:
      return done(send(env, chatId, 'Выберите вариант кнопкой выше 👆 или отмените заявку.', {
        reply_markup: { inline_keyboard: [ORDER_CANCEL_ROW] },
      }));
  }
}

async function onOrderCallback(q, env, data, chatId, msg) {
  const uid = q.from.id;
  let m;
  const state = await getState(env, uid);
  const d = state?.data || {};

  if (data === 'order') return void (await showOrderInfo(env, chatId, msg));
  if (data === 'ord:new') return void (await startOrder(env, chatId, q.from));
  if (data === 'ord:my') return void (await showMyOrders(env, chatId, msg, uid));
  if (data === 'ord:cancel') {
    if (state?.step.startsWith('ord_')) await clearState(env, uid);
    return void (await editOrSend(env, chatId, msg?.photo ? null : msg, '✖️ Заявка отменена.', [
      [btn('🛠 Плагин на заказ', 'order'), btn('🏠 Меню', 'home')],
    ]));
  }
  if ((m = /^ord:core:(\w+)$/.exec(data)) && state?.step === 'ord_core' && ORDER_CORES[m[1]]) {
    return void (await orderStep(env, chatId, uid, 'ord_version', { ...d, core: m[1] }, msg));
  }
  if (data === 'ord:ver:skip' && state?.step === 'ord_version') {
    return void (await orderStep(env, chatId, uid, 'ord_title', { ...d, version: '' }, msg));
  }
  if ((m = /^ord:bud:(\w+)$/.exec(data)) && state?.step === 'ord_budget' && ORDER_BUDGETS[m[1]]) {
    return void (await orderStep(env, chatId, uid, 'ord_deadline', { ...d, budget: m[1] }, msg));
  }
  if ((m = /^ord:dl:(\w+)$/.exec(data)) && state?.step === 'ord_deadline' && ORDER_DEADLINES[m[1]]) {
    return void (await orderStep(env, chatId, uid, 'ord_confirm', { ...d, deadline: m[1] }, msg));
  }
  if (data === 'ord:send' && state?.step === 'ord_confirm') return void (await submitOrder(env, chatId, q.from, d, msg));
  if ((m = /^ord:pay:(\d+)$/.exec(data))) {
    const o = await getOrder(env, Number(m[1]));
    if (!o || o.user_id !== uid || o.status !== 'invoiced') return 'Этот счёт уже неактуален.';
    const r = await sendOrderInvoice(env, o);
    return r.ok ? undefined : 'Не удалось создать счёт, попробуйте позже.';
  }
  if ((m = /^ord:msg:(\d+)$/.exec(data))) {
    const o = await getOrder(env, Number(m[1]));
    if (!o || o.user_id !== uid) return 'Заказ не найден.';
    await setState(env, uid, 'ord_msg', { id: o.id });
    return void (await send(env, chatId, `💬 Напишите сообщение по заказу #${o.id} — мы получим его сразу:`, {
      reply_markup: { inline_keyboard: [ORDER_CANCEL_ROW] },
    }));
  }
  if ((m = /^ord_(a|r):(\d+)$/.exec(data)) && isAdmin(env, uid)) {
    const notice = await adminSetOrderStatus(env, Number(m[2]), m[1] === 'a' ? 'accepted' : 'rejected');
    if (msg) await tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: msg.message_id, reply_markup: { inline_keyboard: [] } });
    return notice;
  }
  return 'Это действие уже неактуально.';
}

async function submitOrder(env, chatId, from, d, msg) {
  const r = await env.DB.prepare(
    `INSERT INTO orders (user_id, username, core, version, title, description, budget, deadline, attachment, attachment_type, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(from.id, from.username || null, d.core, d.version || '', d.title, d.description, d.budget, d.deadline,
    d.attachment || null, d.attachment_type || null, now()).run();
  await clearState(env, from.id);
  // Награда за 30 скринов: этот заказ бесплатный
  const reward = await promoReward(env, from.id, 'order');
  let promo = false;
  if (reward) {
    const u = await env.DB.prepare("UPDATE promo_rewards SET status = 'used', order_id = ?, used_at = ? WHERE id = ? AND status = 'ready'")
      .bind(r.meta.last_row_id, now(), reward.id).run();
    if (u.meta.changes) {
      promo = true;
      await env.DB.prepare('UPDATE orders SET promo = 1 WHERE id = ?').bind(r.meta.last_row_id).run();
    }
  }
  const o = await getOrder(env, r.meta.last_row_id);

  for (const adminId of adminIds(env)) {
    await send(env, adminId,
      `📝 <b>Новый заказ #${o.id}</b>\n${LINE}\n👤 ${userLink(o)} (<code>${o.user_id}</code>)\n${orderSummary(o)}\n\n` +
      (promo ? `🎁 <b>Бесплатный заказ</b> — награда за ${PROMO_ORDER} скринов. Счёт не нужен: когда будет готово — <code>/deliver ${o.id}</code>\n` : '') +
      `💬 Ответить: <code>/reply ${o.id} текст</code>` + (promo ? '' : `\n💳 Выставить счёт: <code>/invoice ${o.id} цена</code>`),
      { reply_markup: { inline_keyboard: [[btn('✅ Принять', `ord_a:${o.id}`), btn('❌ Отклонить', `ord_r:${o.id}`)]] } });
    if (o.attachment) {
      const method = o.attachment_type === 'photo' ? 'sendPhoto' : 'sendDocument';
      await tg(env, method, { chat_id: adminId, [o.attachment_type === 'photo' ? 'photo' : 'document']: o.attachment,
        caption: `📎 Вложение к заказу #${o.id}` });
    }
  }
  return editOrSend(env, chatId, msg,
    `✅ <b>Заявка #${o.id} отправлена!</b>\n\n` +
    (promo ? '🎁 Этот заказ <b>бесплатный</b> — награда за скриншоты. Мы изучим задачу и напишем вам в этот чат.'
      : 'Мы изучим задачу и напишем вам в этот чат с ценой и сроками. Обычно это занимает несколько часов.'), [[btn('📋 Мои заказы', 'ord:my'), btn('🏠 Меню', 'home')]]);
}

async function showMyOrders(env, chatId, msg, userId) {
  const { results } = await env.DB.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 6').bind(userId).all();
  const settings = await getSettings(env);
  const kaspi = kaspiConfig(settings);
  const cpay = cryptoConfig(settings, env);
  let caption = `📋 <b>Мои заказы</b>\n${LINE}\n`;
  const kb = [];
  if (!results.length) {
    caption += 'Заказов пока нет.\n\nОпишите идею плагина — и мы его напишем 🛠';
  } else {
    caption += results.map((o) =>
      `<b>#${o.id}</b> ${esc(o.title)}\n${ORDER_STATUS[o.status] || o.status}${o.price ? ` · ${o.price} ⭐` : ''}`).join('\n\n');
    for (const o of results) {
      if (o.status !== 'invoiced') continue;
      kb.push([btn(`⭐ Оплатить #${o.id} · ${o.price} Stars`, `ord:pay:${o.id}`)]);
      const kzt = orderKzt(o, kaspi);
      if (kzt) kb.push([btn(`💳 Kaspi #${o.id} · ${fmtKzt(kzt)}`, `kpo:${o.id}`)]);
      const ckzt = orderKzt(o, cpay);
      if (ckzt) kb.push([btn(`🪙 Криптой #${o.id} · ${fmtKzt(ckzt)}`, `cro:${o.id}`)]);
    }
    const active = results.filter((o) => OPEN_STATUSES.includes(o.status)).slice(0, 3);
    for (const o of active) kb.push([btn(`💬 Написать по заказу #${o.id}`, `ord:msg:${o.id}`)]);
  }
  kb.push([btn('📝 Новая заявка', 'ord:new')]);
  kb.push([btn('⬅️ Назад', 'order'), btn('🏠 Меню', 'home')]);
  return render(env, chatId, msg, image(env, 'order'), caption, kb);
}

function sendOrderInvoice(env, o) {
  return tg(env, 'sendInvoice', {
    chat_id: o.user_id,
    title: `Заказ #${o.id}`.slice(0, 32),
    description: `Плагин на заказ: ${o.title}`.slice(0, 255),
    payload: `o:${o.id}`,
    currency: 'XTR',
    prices: [{ label: `Заказ #${o.id}`, amount: o.price }],
    photo_url: imageUrl(env, 'order'),
    photo_width: 1280,
    photo_height: 640,
  });
}

async function orderPreCheckout(q, env, id) {
  const o = await getOrder(env, id);
  const ok = o && o.status === 'invoiced' && o.user_id === q.from.id && q.currency === 'XTR' && q.total_amount === o.price;
  return tg(env, 'answerPreCheckoutQuery', ok
    ? { pre_checkout_query_id: q.id, ok: true }
    : { pre_checkout_query_id: q.id, ok: false, error_message: 'Счёт неактуален. Откройте «Мои заказы» — там актуальная цена.' });
}

async function orderPaid(msg, env, id) {
  const sp = msg.successful_payment;
  const r = await env.DB.prepare("UPDATE orders SET status = 'paid', charge_id = ? WHERE id = ? AND status = 'invoiced'")
    .bind(sp.telegram_payment_charge_id, id).run();
  if (!r.meta.changes) return; // повторная доставка того же платежа
  const o = await getOrder(env, id);
  for (const adminId of adminIds(env)) {
    await send(env, adminId,
      `💰 <b>Оплачен заказ #${o.id}</b> — ${sp.total_amount} ⭐\n📌 ${esc(o.title)}\n👤 ${userLink(o)}\n🧾 <code>${esc(sp.telegram_payment_charge_id)}</code>\n\n` +
      `Когда будет готово: <code>/deliver ${o.id}</code>`);
  }
  await send(env, msg.chat.id,
    `✅ <b>Оплата получена!</b>\n\nПриступаем к заказу #${o.id} «${esc(o.title)}». Готовый плагин придёт в этот чат.`,
    { reply_markup: { inline_keyboard: [[btn('💬 Написать по заказу', `ord:msg:${o.id}`)]] } });
}

async function adminSetOrderStatus(env, id, status) {
  const o = await getOrder(env, id);
  if (!o) return 'Заказ не найден.';
  if (!['new', 'accepted'].includes(o.status)) return `Заказ #${id} уже: ${ORDER_STATUS[o.status]}`;
  await env.DB.prepare('UPDATE orders SET status = ? WHERE id = ?').bind(status, id).run();
  if (status === 'accepted') {
    await send(env, o.user_id,
      `🛠 <b>Заказ #${id} принят!</b>\n\nМы изучаем задачу «${esc(o.title)}» и скоро пришлём цену и сроки.`,
      { reply_markup: { inline_keyboard: [[btn('💬 Написать по заказу', `ord:msg:${id}`)]] } });
    return `Заказ #${id} принят. Выставить счёт: /invoice ${id} цена`;
  }
  await send(env, o.user_id,
    `❌ <b>Заказ #${id} отклонён</b>\n\nК сожалению, мы не сможем взяться за «${esc(o.title)}». ` +
    'Если есть вопросы — напишите в поддержку.', { reply_markup: { inline_keyboard: supportButtons(env) } });
  return `Заказ #${id} отклонён.`;
}

// Админ-команды заказов. Возвращает true, если команда обработана.
async function onAdminOrderCommand(env, chatId, uid, text) {
  let m;
  if (/^\/orders$/i.test(text)) {
    const { results } = await env.DB.prepare(
      `SELECT * FROM orders WHERE status IN (${OPEN_STATUSES.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 40`,
    ).bind(...OPEN_STATUSES).all();
    if (!results.length) return done(send(env, chatId, 'Активных заказов нет.'));
    return done(sendLong(env, chatId, [`📋 <b>Активные заказы</b>\n${LINE}`, ...results.map((o) =>
      `<b>#${o.id}</b> ${esc(o.title)} — ${userLink(o)}\n    ${ORDER_STATUS[o.status]}${o.price ? ` · ${o.price} ⭐` : ''} · подробнее: /order ${o.id}`)]));
  }
  if ((m = /^\/order\s+(\d+)$/i.exec(text))) {
    const o = await getOrder(env, Number(m[1]));
    if (!o) return done(send(env, chatId, 'Заказ не найден.'));
    await send(env, chatId,
      `📝 <b>Заказ #${o.id}</b> — ${ORDER_STATUS[o.status]}${o.price ? ` · ${o.price} ⭐` : ''}\n${LINE}\n` +
      `👤 ${userLink(o)} (<code>${o.user_id}</code>)\n${orderSummary(o)}`);
    if (o.attachment) {
      await tg(env, o.attachment_type === 'photo' ? 'sendPhoto' : 'sendDocument', {
        chat_id: chatId, [o.attachment_type === 'photo' ? 'photo' : 'document']: o.attachment, caption: `📎 Вложение к заказу #${o.id}` });
    }
    return true;
  }
  if ((m = /^\/reply\s+(\d+)\s+([\s\S]+)$/i.exec(text))) {
    const o = await getOrder(env, Number(m[1]));
    if (!o) return done(send(env, chatId, 'Заказ не найден.'));
    const r = await send(env, o.user_id, `💬 <b>Сообщение по заказу #${o.id}</b>\n${LINE}\n${esc(m[2].trim())}`, {
      reply_markup: { inline_keyboard: [[btn('✍️ Ответить', `ord:msg:${o.id}`)]] },
    });
    return done(send(env, chatId, r.ok ? `✅ Отправлено покупателю по заказу #${o.id}.` : 'Не удалось отправить (пользователь заблокировал бота?).'));
  }
  if ((m = /^\/invoice\s+(\d+)\s+(\d+)(?:\s+(\d+))?$/i.exec(text))) {
    const o = await getOrder(env, Number(m[1]));
    const price = Number(m[2]);
    const priceKzt = m[3] ? Number(m[3]) : null;
    if (!o) return done(send(env, chatId, 'Заказ не найден.'));
    if (!['new', 'accepted', 'invoiced'].includes(o.status)) return done(send(env, chatId, `Нельзя выставить счёт: заказ ${ORDER_STATUS[o.status]}.`));
    if (price < 1 || price > MAX_PRICE) return done(send(env, chatId, `Цена — от 1 до ${MAX_PRICE} ⭐.`));
    await env.DB.prepare("UPDATE orders SET status = 'invoiced', price = ?, price_kzt = ? WHERE id = ?").bind(price, priceKzt, o.id).run();
    const settings = await getSettings(env);
    const priced = { ...o, price, price_kzt: priceKzt };
    const kaspiKzt = orderKzt(priced, kaspiConfig(settings));
    const cryptoKzt = orderKzt(priced, cryptoConfig(settings, env));
    const kzt = kaspiKzt || cryptoKzt;
    const extra = [];
    if (kaspiKzt) extra.push([btn(`💳 Оплатить через Kaspi · ${fmtKzt(kaspiKzt)}`, `kpo:${o.id}`)]);
    if (cryptoKzt) extra.push([btn(`🪙 Оплатить криптой · ${fmtKzt(cryptoKzt)}`, `cro:${o.id}`)]);
    await send(env, o.user_id,
      `💳 <b>Цена заказа #${o.id}: ${price} ⭐</b>${kzt ? ` или <b>${fmtKzt(kzt)}</b>` : ''}\n\n` +
      `«${esc(o.title)}» — оплатите ${kzt ? 'удобным способом' : 'счёт ниже'}, и мы приступим к работе 👇`,
      extra.length ? { reply_markup: { inline_keyboard: extra } } : {});
    const r = await sendOrderInvoice(env, { ...o, price });
    return done(send(env, chatId, r.ok
      ? `✅ Счёт на ${price} ⭐${kzt ? ` / ${fmtKzt(kzt)}` : ''} по заказу #${o.id} отправлен.` +
        (kzt ? '' : '\nKaspi и крипта не предложены: включите /kaspi или /crypto и задайте курс, или укажите тенге: <code>/invoice ID звёзды тенге</code>')
      : 'Не удалось отправить счёт.'));
  }
  if ((m = /^\/deliver\s+(\d+)$/i.exec(text))) {
    const o = await getOrder(env, Number(m[1]));
    if (!o) return done(send(env, chatId, 'Заказ не найден.'));
    await setState(env, uid, 'deliver', { id: o.id });
    return done(send(env, chatId,
      `Пришлите файл плагина для заказа #${o.id} документом.${o.status !== 'paid' && !o.promo ? `\n⚠️ Заказ ещё не оплачен (${ORDER_STATUS[o.status]}).` : ''}`));
  }
  if ((m = /^\/reject\s+(\d+)(?:\s+([\s\S]+))?$/i.exec(text))) {
    const o = await getOrder(env, Number(m[1]));
    if (!o) return done(send(env, chatId, 'Заказ не найден.'));
    if (!OPEN_STATUSES.includes(o.status) || o.status === 'paid') {
      return done(send(env, chatId, `Нельзя отклонить: заказ ${ORDER_STATUS[o.status]}. Для оплаченного сначала /refund.`));
    }
    await env.DB.prepare("UPDATE orders SET status = 'rejected' WHERE id = ?").bind(o.id).run();
    await send(env, o.user_id, `❌ <b>Заказ #${o.id} отклонён</b>` + (m[2] ? `\n\nПричина: ${esc(m[2].trim())}` : ''));
    return done(send(env, chatId, `Заказ #${o.id} отклонён.`));
  }
  return false;
}

async function adminDeliverOrder(env, chatId, uid, msg, d) {
  if (!msg.document) return send(env, chatId, 'Нужен файл, отправленный как документ. /cancel — отмена.');
  const o = await getOrder(env, d.id);
  await clearState(env, uid);
  const r = await tg(env, 'sendDocument', {
    chat_id: o.user_id,
    document: msg.document.file_id,
    caption: `🎉 <b>Ваш плагин готов!</b>\n${LINE}\n📌 Заказ #${o.id}: ${esc(o.title)}\n\nСпасибо за заказ! 7 дней правки бесплатно — просто напишите, что изменить.`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[btn('💬 Написать по заказу', `ord:msg:${o.id}`)]] },
  });
  if (!r.ok) return send(env, chatId, 'Не удалось отправить файл покупателю.');
  await env.DB.prepare("UPDATE orders SET status = 'done' WHERE id = ?").bind(o.id).run();
  return send(env, chatId, `✅ Плагин по заказу #${o.id} отправлен покупателю.`);
}

// ───────────────────────────── Оплата Kaspi ─────────────────────────────
// Kaspi не даёт ботам API для приёма оплаты, поэтому оплата подтверждается админом вручную:
//   qr      — покупатель сканирует QR магазина, платит и присылает чек;
//   invoice — покупатель оставляет номер, админ выставляет счёт в Kaspi Pay (номер продавца не виден).

const KASPI_CANCEL_ROW = [btn('✖️ Отменить оплату', 'kp:cancel')];
const KASPI_CANCEL_TEXT = '✖️ Отмена';
const KASPI_SELECT = `SELECT k.*, COALESCE(p.title, o.title) AS title FROM kaspi_payments k
  LEFT JOIN products p ON p.id = k.product_id LEFT JOIN orders o ON o.id = k.order_id`;
const getKaspiPayment = (env, id) => env.DB.prepare(`${KASPI_SELECT} WHERE k.id = ?`).bind(id).first();
const kaspiItem = (k) => (k.order_id ? `📝 Заказ #${k.order_id}: ${esc(k.title || '')}` : `🧩 ${esc(k.title || '?')}`);
const whoLink = (u) => (u.username ? `@${esc(u.username)}` : `<a href="tg://user?id=${u.user_id ?? u.id}">покупатель</a>`);

function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('8')) d = '7' + d.slice(1);
  if (d.length === 10) d = '7' + d;
  return /^7\d{10}$/.test(d) ? d : null;
}
const fmtPhone = (d) => `+${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;

async function startKaspi(env, chatId, from, id) {
  const k = kaspiConfig(await getSettings(env));
  const p = await getProduct(env, id);
  if (!p || !p.active) return 'Этот плагин больше не продаётся.';
  if (await owns(env, from.id, id)) return 'Вы уже купили этот плагин — он в разделе «📦 Мои покупки».';
  const amount = kztPrice(p, k);
  if (!amount) return 'Оплата через Kaspi сейчас недоступна. Можно оплатить звёздами ⭐';
  const pending = await env.DB.prepare(
    "SELECT id FROM kaspi_payments WHERE user_id = ? AND product_id = ? AND order_id IS NULL AND status = 'review' LIMIT 1",
  ).bind(from.id, id).first();
  if (pending) return `Ваша оплата #${pending.id} уже на проверке — файл придёт сюда сразу после подтверждения.`;
  return kaspiPrompt(env, chatId, from, k, { pid: id, amount }, `🧩 ${esc(p.title)}`);
}

// Цена заказа в тенге: указанная админом или по курсу от цены в звёздах
function orderKzt(o, k) {
  if (!k.on || !o.price) return 0;
  if (o.price_kzt > 0) return o.price_kzt;
  return k.rate > 0 ? Math.ceil((o.price * k.rate) / 10) * 10 : 0;
}

async function startKaspiOrder(env, chatId, from, id) {
  const k = kaspiConfig(await getSettings(env));
  const o = await getOrder(env, id);
  if (!o || o.user_id !== from.id || o.status !== 'invoiced') return 'Этот счёт уже неактуален.';
  const amount = orderKzt(o, k);
  if (!amount) return 'Оплата через Kaspi сейчас недоступна. Можно оплатить звёздами ⭐';
  const pending = await env.DB.prepare(
    "SELECT id FROM kaspi_payments WHERE order_id = ? AND status = 'review' LIMIT 1",
  ).bind(id).first();
  if (pending) return `Ваша оплата #${pending.id} уже на проверке — мы напишем сразу после подтверждения.`;
  return kaspiPrompt(env, chatId, from, k, { oid: id, amount }, `📝 Заказ #${o.id}: ${esc(o.title)}`);
}

async function kaspiPrompt(env, chatId, from, k, data, item) {
  const { amount } = data;
  const head = `💳 <b>Оплата через Kaspi</b>\n${LINE}\n${item}\n💰 Сумма: <b>${fmtKzt(amount)}</b>\n\n`;
  const after = data.oid ? 'Мы проверим оплату и сразу приступим к заказу.' : 'Мы проверим оплату и сразу пришлём файл плагина.';
  const note = k.note ? `ℹ️ ${esc(k.note)}\n\n` : '';
  if (k.mode === 'invoice') {
    await setState(env, from.id, 'kp_phone', data);
    await send(env, chatId,
      head + 'Мы выставим вам счёт прямо в приложении Kaspi — переводить по номеру карты не нужно.\n\n' + note +
      '📱 Отправьте номер телефона, к которому привязан ваш Kaspi: нажмите кнопку внизу или напишите номер, ' +
      'например <code>+7 777 123 45 67</code>.', {
        reply_markup: {
          keyboard: [[{ text: '📱 Отправить мой номер', request_contact: true }], [{ text: KASPI_CANCEL_TEXT }]],
          resize_keyboard: true, one_time_keyboard: true,
        },
      });
    return undefined;
  }
  await setState(env, from.id, 'kp_receipt', data);
  if (k.mode === 'card') {
    await send(env, chatId,
      head +
      `1️⃣ Переведите ровно <b>${fmtKzt(amount)}</b> на карту Kaspi Gold:\n<code>${fmtCard(k.card)}</code>\n` +
      '<i>(нажмите на номер, чтобы скопировать)</i>\n' +
      '2️⃣ Пришлите сюда <b>скриншот или PDF чека</b>\n\n' + note +
      `⏱ ${after}`,
      { reply_markup: { inline_keyboard: [KASPI_CANCEL_ROW] } });
    return undefined;
  }
  await tg(env, 'sendPhoto', {
    chat_id: chatId, photo: k.qr, parse_mode: 'HTML',
    caption: head +
      '1️⃣ Откройте приложение Kaspi.kz и отсканируйте этот QR-код\n' +
      `2️⃣ Оплатите ровно <b>${fmtKzt(amount)}</b>\n` +
      '3️⃣ Пришлите сюда <b>скриншот или PDF чека</b>\n\n' + note +
      `⏱ ${after}`,
    reply_markup: { inline_keyboard: [KASPI_CANCEL_ROW] },
  });
  return undefined;
}

// Ответы покупателя в процессе оплаты Kaspi. Возвращает true, если сообщение обработано.
async function onKaspiMessage(msg, env) {
  const uid = msg.from.id;
  const chatId = msg.chat.id;
  const state = await getState(env, uid);
  if (!state || !state.step.startsWith('kp_')) return false;
  const d = state.data;
  const text = (msg.text || '').trim();

  if (text === KASPI_CANCEL_TEXT) {
    await clearState(env, uid);
    return done(send(env, chatId, '✖️ Оплата отменена.', { reply_markup: { remove_keyboard: true } }));
  }
  if (state.step === 'kp_phone') {
    const phone = normalizePhone(msg.contact?.phone_number || text);
    if (!phone) return done(send(env, chatId, 'Не похоже на казахстанский номер. Пример: <code>+7 777 123 45 67</code>'));
    return done(submitKaspi(env, chatId, msg.from, d, { phone }));
  }
  // kp_receipt
  const photo = msg.photo?.length ? msg.photo[msg.photo.length - 1].file_id : null;
  if (!photo && !msg.document) {
    return done(send(env, chatId, '🧾 Пришлите <b>скриншот или PDF-файл чека</b> из приложения Kaspi.', {
      reply_markup: { inline_keyboard: [KASPI_CANCEL_ROW] },
    }));
  }
  return done(submitKaspi(env, chatId, msg.from, d, {
    receipt: photo || msg.document.file_id, receipt_type: photo ? 'photo' : 'document',
  }));
}

async function submitKaspi(env, chatId, from, d, { phone = null, receipt = null, receipt_type = null }) {
  await clearState(env, from.id);
  const target = d.oid ? await getOrder(env, d.oid) : await getProduct(env, d.pid);
  if (!target) return send(env, chatId, 'Товар не найден.', { reply_markup: { remove_keyboard: true } });
  const r = await env.DB.prepare(
    `INSERT INTO kaspi_payments (user_id, username, product_id, order_id, amount, phone, receipt, receipt_type, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(from.id, from.username || null, d.pid || 0, d.oid || null, d.amount, phone, receipt, receipt_type, now()).run();
  const id = r.meta.last_row_id;
  const item = kaspiItem({ order_id: d.oid, title: target.title });
  const result = d.oid ? 'мы сразу приступим к заказу' : 'файл плагина придёт в этот чат';

  const caption =
    `💳 <b>Оплата Kaspi #${id}</b>\n${LINE}\n${item}\n💰 <b>${fmtKzt(d.amount)}</b>\n` +
    `👤 ${whoLink(from)} (<code>${from.id}</code>)\n\n` +
    (phone
      ? `📱 Номер для счёта: <code>${fmtPhone(phone)}</code>\n\n👉 Выставьте счёт на ${fmtKzt(d.amount)} в Kaspi Pay на этот номер. ` +
        'Когда покупатель оплатит — нажмите «✅ Оплачено».'
      : `👉 Проверьте, что ${fmtKzt(d.amount)} действительно пришли в Kaspi. ` +
        'Не подтверждайте только по скриншоту — чек легко подделать.');
  const reply_markup = { inline_keyboard: [[btn('✅ Оплачено', `kpa:${id}`), btn('❌ Отклонить', `kpr:${id}`)]] };
  for (const adminId of adminIds(env)) {
    if (receipt) {
      const field = receipt_type === 'photo' ? 'photo' : 'document';
      await tg(env, receipt_type === 'photo' ? 'sendPhoto' : 'sendDocument',
        { chat_id: adminId, [field]: receipt, caption, parse_mode: 'HTML', reply_markup });
    } else {
      await send(env, adminId, caption, { reply_markup });
    }
  }
  return send(env, chatId, phone
    ? `📨 <b>Заявка #${id} принята!</b>\n\nСкоро мы выставим счёт на <b>${fmtKzt(d.amount)}</b> на номер ${fmtPhone(phone)} — ` +
      `он придёт в приложение Kaspi. После оплаты ${result}.`
    : `🧾 <b>Чек получен!</b> Заявка #${id}.\n\nПроверяем оплату — после подтверждения ${result}.`,
  { reply_markup: { remove_keyboard: true } });
}

async function kaspiDecision(env, id, approve) {
  const r = await env.DB.prepare("UPDATE kaspi_payments SET status = ? WHERE id = ? AND status = 'review'")
    .bind(approve ? 'approved' : 'rejected', id).run();
  const k = await getKaspiPayment(env, id);
  if (!k) return 'Оплата не найдена.';
  if (!r.meta.changes) return `Оплата #${id} уже обработана (${k.status === 'approved' ? 'подтверждена' : 'отклонена'}).`;
  if (!approve) {
    await send(env, k.user_id,
      `❌ <b>Оплата #${id} не подтверждена</b>\n\nМы не нашли платёж ${fmtKzt(k.amount)} за «${esc(k.title || 'плагин')}». ` +
      'Если вы оплатили — напишите в поддержку и приложите чек.', { reply_markup: { inline_keyboard: supportButtons(env) } });
    return `Оплата #${id} отклонена, покупатель уведомлён.`;
  }
  if (k.order_id) {
    const u = await env.DB.prepare("UPDATE orders SET status = 'paid', charge_id = ? WHERE id = ? AND status = 'invoiced'")
      .bind(`kaspi_${id}`, k.order_id).run();
    if (!u.meta.changes) return `Оплата #${id} подтверждена, но заказ #${k.order_id} уже не ждёт оплаты — проверьте его: /order ${k.order_id}`;
    await send(env, k.user_id,
      `✅ <b>Оплата получена!</b>\n\nПриступаем к заказу #${k.order_id} «${esc(k.title || '')}». Готовый плагин придёт в этот чат.`,
      { reply_markup: { inline_keyboard: [[btn('💬 Написать по заказу', `ord:msg:${k.order_id}`)]] } });
    return `✅ Оплата #${id} подтверждена, заказ #${k.order_id} в работе. Когда будет готово: /deliver ${k.order_id}`;
  }
  await env.DB.prepare(
    `INSERT OR IGNORE INTO purchases (user_id, product_id, amount, charge_id, method, amount_kzt, created_at)
     VALUES (?, ?, 0, ?, 'kaspi', ?, ?)`,
  ).bind(k.user_id, k.product_id, `kaspi_${id}`, k.amount, now()).run();
  const p = await getProduct(env, k.product_id);
  if (!p) return `Оплата #${id} подтверждена, но плагин удалён — свяжитесь с покупателем.`;
  await send(env, k.user_id,
    `🎉 <b>Оплата подтверждена — спасибо за покупку!</b>\n\nПлагин «${esc(p.title)}» — ниже 👇\n` +
    'Он навсегда сохранён в разделе «📦 Мои покупки», там же будут обновления.');
  const sent = await sendFile(env, k.user_id, p);
  return sent.ok
    ? `✅ Оплата #${id} подтверждена, файл отправлен.`
    : `✅ Оплата #${id} подтверждена, но файл не отправился (бот заблокирован?). Покупка есть в «Мои покупки».`;
}

async function onKaspiCallback(q, env, data, chatId, msg) {
  let m;
  if ((m = /^kp:(\d+)$/.exec(data))) return startKaspi(env, chatId, q.from, Number(m[1]));
  if ((m = /^kpo:(\d+)$/.exec(data))) return startKaspiOrder(env, chatId, q.from, Number(m[1]));
  if (data === 'kp:cancel') {
    const st = await getState(env, q.from.id);
    if (st?.step.startsWith('kp_')) await clearState(env, q.from.id);
    if (msg) await tg(env, 'deleteMessage', { chat_id: chatId, message_id: msg.message_id });
    await send(env, chatId, '✖️ Оплата отменена.', { reply_markup: { remove_keyboard: true } });
    return undefined;
  }
  if ((m = /^kp(a|r):(\d+)$/.exec(data)) && isAdmin(env, q.from.id)) {
    const notice = await kaspiDecision(env, Number(m[2]), m[1] === 'a');
    if (msg) await tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: msg.message_id, reply_markup: { inline_keyboard: [] } });
    return notice;
  }
  return 'Это действие уже неактуально.';
}

async function onAdminKaspiCommand(env, chatId, uid, text) {
  const [, sub = '', ...rest] = text.trim().split(/\s+/);
  const arg = rest.join(' ');
  const cmd = sub.toLowerCase();
  const say = (t) => send(env, chatId, t);

  if (cmd === 'on' || cmd === 'off') {
    await setSetting(env, 'kaspi_on', cmd === 'on' ? '1' : '0');
  } else if (cmd === 'mode') {
    if (!['card', 'qr', 'invoice'].includes(arg)) {
      return say('Режим: <code>/kaspi mode card</code>, <code>/kaspi mode qr</code> или <code>/kaspi mode invoice</code>');
    }
    await setSetting(env, 'kaspi_mode', arg);
  } else if (cmd === 'rate') {
    if (!/^\d+(\.\d+)?$/.test(arg)) return say('Курс — сколько тенге за 1 ⭐, например: <code>/kaspi rate 10</code> (0 — выключить)');
    await setSetting(env, 'kaspi_rate', Number(arg) > 0 ? arg : null);
  } else if (cmd === 'note') {
    if (!arg) return say('Пример: <code>/kaspi note Оплата проверяется с 10:00 до 23:00</code> · удалить: <code>/kaspi note -</code>');
    await setSetting(env, 'kaspi_note', arg === '-' ? null : arg.slice(0, 300));
  } else if (cmd === 'card') {
    const digits = arg.replace(/\D/g, '');
    if (arg === '-') {
      await setSetting(env, 'kaspi_card', null);
    } else if (digits.length !== 16) {
      return say('Номер карты — 16 цифр: <code>/kaspi card 4400 0000 0000 0000</code> · удалить: <code>/kaspi card -</code>');
    } else {
      await setSetting(env, 'kaspi_card', digits);
    }
  } else if (cmd === 'qr') {
    await setState(env, uid, 'kaspi_qr');
    return say('Пришлите картинку QR-кода для оплаты (как фото). Обрежьте её так, чтобы на ней не было вашего номера.\n«-» — удалить QR, /cancel — отмена.');
  } else if (cmd === 'list') {
    const { results } = await env.DB.prepare(
      `${KASPI_SELECT} WHERE k.status = 'review' ORDER BY k.id LIMIT 40`,
    ).all();
    if (!results.length) return say('Оплат на проверке нет.');
    return sendLong(env, chatId, [`💳 <b>Оплаты Kaspi на проверке</b>\n${LINE}`, ...results.map((k) =>
      `<b>#${k.id}</b> ${k.order_id ? `заказ #${k.order_id} ` : ''}${esc(k.title || '?')} — ${fmtKzt(k.amount)} — ${whoLink(k)}` +
      (k.phone ? ` · 📱 ${fmtPhone(k.phone)}` : ' · 🧾 чек') +
      `\n    ✅ <code>/kaspi ok ${k.id}</code>  ❌ <code>/kaspi no ${k.id}</code>`)]);
  } else if (cmd === 'ok' || cmd === 'no') {
    if (!/^\d+$/.test(arg)) return say(`Формат: <code>/kaspi ${cmd} ID</code>`);
    return say(await kaspiDecision(env, Number(arg), cmd === 'ok'));
  } else if (cmd) {
    return say('Неизвестная команда. Список: /kaspi');
  }

  const k = kaspiConfig(await getSettings(env));
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM kaspi_payments WHERE status = 'review'").first();
  const status = !k.enabled ? '🔴 выключена'
    : k.ready ? '🟢 включена'
      : k.mode === 'card' ? '🟡 включена, но не указана карта: /kaspi card номер' : '🟡 включена, но нет QR-кода: /kaspi qr';
  return say(
    `💳 <b>Оплата Kaspi</b>\n${LINE}\n` +
    `Статус: ${status}\n` +
    `Режим: ${{ card: '💳 перевод на карту + чек', qr: '🔳 QR-код + чек', invoice: '🧾 счёт в Kaspi Pay на номер покупателя' }[k.mode]}\n` +
    `Курс: ${k.rate ? `1 ⭐ = ${k.rate} ₸ (100 ⭐ → ${fmtKzt(Math.ceil((100 * k.rate) / 10) * 10)}, ` +
      `2 000 ₸ ≈ ${Math.round(2000 / k.rate)} ⭐)` : 'не задан — цены только через <code>/set ID kzt</code>'}\n` +
    (k.mode === 'card' ? `Карта: ${k.card ? maskCard(k.card) : 'не указана — /kaspi card номер'}\n` : '') +
    (k.mode === 'qr' ? `QR-код: ${k.qr ? 'загружен' : 'нет'}\n` : '') +
    (k.note ? `Подсказка: ${esc(k.note)}\n` : '') +
    `На проверке: <b>${n}</b>${n ? ' — /kaspi list' : ''}\n\n` +
    '<b>Настройка</b>\n' +
    '/kaspi on · /kaspi off — включить / выключить\n' +
    '/kaspi mode card — перевод на вашу карту + чек\n' +
    '/kaspi card номер — карта для переводов\n' +
    '/kaspi mode qr — покупатель платит по QR и шлёт чек\n' +
    '/kaspi mode invoice — вы выставляете счёт в Kaspi Pay (нужен ИП)\n' +
    '/kaspi rate 10 — курс: тенге за 1 ⭐\n' +
    '/kaspi qr — загрузить QR-код\n' +
    '/kaspi note текст — подсказка покупателю\n' +
    '<code>/set ID kzt 1500</code> — своя цена плагина в тенге\n\n' +
    '<b>Проверка</b>\n/kaspi list — оплаты на проверке\n' +
    '<code>/kaspi ok ID</code> · <code>/kaspi no ID</code> — подтвердить / отклонить');
}

// ───────────────────────────── Оплата через @CryptoBot ─────────────────────────────
// Счёт выставляется в тенге, покупатель платит любой криптовалютой из своего кошелька @CryptoBot.
// Об оплате бот узнаёт сам: по вебхуку Crypto Pay или по кнопке «Проверить оплату».

const CRYPTO_INVOICE_TTL = 3600; // счёт действует час

async function cryptoApi(env, method, params = {}) {
  const base = env.CRYPTO_PAY_API || (env.CRYPTO_PAY_NET === 'testnet' ? 'https://testnet-pay.crypt.bot/api' : 'https://pay.crypt.bot/api');
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]));
  const res = await fetch(`${base}/${method}?${qs}`, { headers: { 'Crypto-Pay-API-Token': env.CRYPTO_PAY_TOKEN || '' } });
  const data = await res.json().catch(() => ({ ok: false, error: { name: `HTTP ${res.status}` } }));
  if (!data.ok) console.error(`Crypto Pay ${method} failed: ${JSON.stringify(data.error)}`);
  return data;
}

const payUrl = (inv) => inv.mini_app_invoice_url || inv.bot_invoice_url || inv.pay_url || inv.web_app_invoice_url;

async function startCrypto(env, chatId, from, { pid = null, oid = null }) {
  const settings = await getSettings(env);
  const c = cryptoConfig(settings, env);
  let amount;
  let item;
  if (oid) {
    const o = await getOrder(env, oid);
    if (!o || o.user_id !== from.id || o.status !== 'invoiced') return 'Этот счёт уже неактуален.';
    amount = orderKzt(o, c);
    item = `📝 Заказ #${o.id}: ${esc(o.title)}`;
  } else {
    const p = await getProduct(env, pid);
    if (!p || !p.active) return 'Этот плагин больше не продаётся.';
    if (await owns(env, from.id, pid)) return 'Вы уже купили этот плагин — он в разделе «📦 Мои покупки».';
    amount = kztPrice(p, c);
    item = `🧩 ${esc(p.title)}`;
  }
  if (!amount) return 'Оплата криптовалютой сейчас недоступна. Можно оплатить звёздами ⭐';

  // Не плодим счета: если недавно выставлен такой же — показываем его
  let inv = await env.DB.prepare(
    `SELECT * FROM crypto_invoices WHERE user_id = ? AND product_id IS ? AND order_id IS ? AND amount_kzt = ?
       AND status = 'active' AND created_at > ? ORDER BY created_at DESC LIMIT 1`,
  ).bind(from.id, pid, oid, amount, now() - CRYPTO_INVOICE_TTL + 300).first();
  if (!inv) {
    const r = await cryptoApi(env, 'createInvoice', {
      currency_type: 'fiat',
      fiat: 'KZT',
      amount,
      accepted_assets: c.assets.length ? c.assets.join(',') : undefined,
      description: (oid ? `Заказ #${oid}` : item.replace(/<[^>]+>|^🧩 /g, '')).slice(0, 1024),
      payload: oid ? `o:${oid}:${from.id}` : `p:${pid}:${from.id}`,
      paid_btn_name: env.BOT_USERNAME ? 'openBot' : undefined,
      paid_btn_url: env.BOT_USERNAME ? `https://t.me/${env.BOT_USERNAME}` : undefined,
      allow_comments: false,
      expires_in: CRYPTO_INVOICE_TTL,
    });
    if (!r.ok || !payUrl(r.result || {})) return 'Не удалось создать счёт в CryptoBot, попробуйте позже.';
    await env.DB.prepare(
      `INSERT INTO crypto_invoices (invoice_id, user_id, username, product_id, order_id, amount_kzt, pay_url, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    ).bind(r.result.invoice_id, from.id, from.username || null, pid, oid, amount, payUrl(r.result), now()).run();
    inv = { invoice_id: r.result.invoice_id, pay_url: payUrl(r.result) };
  }
  await send(env, chatId,
    `🪙 <b>Оплата криптовалютой</b>\n${LINE}\n${item}\n💰 Сумма: <b>${fmtKzt(amount)}</b>\n\n` +
    `Нажмите «Оплатить» — откроется @CryptoBot. Можно платить ${c.assets.length ? esc(c.assets.join(', ')) : 'USDT, TON, BTC и другими монетами'} ` +
    'по курсу CryptoBot.\n\n' +
    `⚡ ${oid ? 'Заказ' : 'Файл'} подтвердится автоматически сразу после оплаты. Счёт действует 1 час.`,
    { reply_markup: { inline_keyboard: [
      [{ text: `💸 Оплатить ${fmtKzt(amount)}`, url: inv.pay_url }],
      [btn('🔄 Я оплатил — проверить', `crc:${inv.invoice_id}`)],
    ] } });
  return undefined;
}

// Отмечает счёт оплаченным и выдаёт покупку. Повторные вызовы ничего не делают.
async function cryptoPaid(env, invoice) {
  const row = await env.DB.prepare('SELECT * FROM crypto_invoices WHERE invoice_id = ?').bind(invoice.invoice_id).first();
  if (!row) return false;
  const r = await env.DB.prepare(
    "UPDATE crypto_invoices SET status = 'paid', paid_asset = ?, paid_amount = ? WHERE invoice_id = ? AND status != 'paid'",
  ).bind(invoice.paid_asset || invoice.asset || null, invoice.paid_amount || invoice.amount || null, row.invoice_id).run();
  if (!r.meta.changes) return true;
  const paidInfo = invoice.paid_amount && invoice.paid_asset ? ` (${esc(invoice.paid_amount)} ${esc(invoice.paid_asset)})` : '';
  const who = whoLink(row);

  if (row.order_id) {
    const u = await env.DB.prepare("UPDATE orders SET status = 'paid', charge_id = ? WHERE id = ? AND status = 'invoiced'")
      .bind(`crypto_${row.invoice_id}`, row.order_id).run();
    const o = await getOrder(env, row.order_id);
    for (const adminId of adminIds(env)) {
      await send(env, adminId,
        `🪙 <b>Оплачен заказ #${row.order_id}</b> — ${fmtKzt(row.amount_kzt)}${paidInfo}\n📌 ${esc(o?.title || '')}\n👤 ${who}\n` +
        (u.meta.changes ? `\nКогда будет готово: <code>/deliver ${row.order_id}</code>`
          : '\n⚠️ Заказ уже не ждал оплаты (оплачен другим способом?) — проверьте и при необходимости верните деньги.'));
    }
    if (u.meta.changes) {
      await send(env, row.user_id,
        `✅ <b>Оплата получена!</b>\n\nПриступаем к заказу #${row.order_id} «${esc(o?.title || '')}». Готовый плагин придёт в этот чат.`,
        { reply_markup: { inline_keyboard: [[btn('💬 Написать по заказу', `ord:msg:${row.order_id}`)]] } });
    }
    return true;
  }

  await env.DB.prepare(
    `INSERT OR IGNORE INTO purchases (user_id, product_id, amount, charge_id, method, amount_kzt, created_at)
     VALUES (?, ?, 0, ?, 'crypto', ?, ?)`,
  ).bind(row.user_id, row.product_id, `crypto_${row.invoice_id}`, row.amount_kzt, now()).run();
  const p = await getProduct(env, row.product_id);
  for (const adminId of adminIds(env)) {
    await send(env, adminId,
      `💰 <b>Новая продажа!</b>\n${LINE}\n🧩 ${esc(p?.title || `#${row.product_id}`)}\n🪙 ${fmtKzt(row.amount_kzt)}${paidInfo}\n` +
      `👤 ${who} (<code>${row.user_id}</code>)\n🧾 <code>crypto_${row.invoice_id}</code>`);
  }
  if (!p) return true;
  await send(env, row.user_id,
    `🎉 <b>Оплата получена — спасибо за покупку!</b>\n\nПлагин «${esc(p.title)}» — ниже 👇\n` +
    'Он навсегда сохранён в разделе «📦 Мои покупки», там же будут обновления.');
  await sendFile(env, row.user_id, p);
  return true;
}

async function onCryptoCallback(q, env, data, chatId) {
  let m;
  if ((m = /^cr:(\d+)$/.exec(data))) return startCrypto(env, chatId, q.from, { pid: Number(m[1]) });
  if ((m = /^cro:(\d+)$/.exec(data))) return startCrypto(env, chatId, q.from, { oid: Number(m[1]) });
  if ((m = /^crc:(\d+)$/.exec(data))) {
    const row = await env.DB.prepare('SELECT * FROM crypto_invoices WHERE invoice_id = ? AND user_id = ?').bind(Number(m[1]), q.from.id).first();
    if (!row) return 'Счёт не найден.';
    if (row.status === 'paid') return 'Этот счёт уже оплачен ✅';
    const r = await cryptoApi(env, 'getInvoices', { invoice_ids: row.invoice_id });
    const inv = r.ok ? r.result?.items?.[0] : null;
    if (!inv) return 'Не удалось проверить оплату, попробуйте через минуту.';
    if (inv.status === 'paid') {
      await cryptoPaid(env, inv);
      return undefined;
    }
    if (inv.status === 'expired') {
      await env.DB.prepare("UPDATE crypto_invoices SET status = 'expired' WHERE invoice_id = ?").bind(row.invoice_id).run();
      return 'Счёт истёк. Откройте плагин и нажмите «🪙 Криптой» ещё раз.';
    }
    return 'Оплата ещё не поступила. Если вы только что оплатили — подождите минуту и проверьте снова.';
  }
  return 'Это действие уже неактуально.';
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

// Вебхук Crypto Pay: подпись — HMAC-SHA256 тела запроса, ключ — SHA-256 от токена приложения
async function cryptoWebhook(request, env) {
  if (!env.CRYPTO_PAY_TOKEN) return new Response('disabled', { status: 404 });
  const raw = await request.text();
  const signature = (request.headers.get('crypto-pay-api-signature') || '').toLowerCase();
  const enc = new TextEncoder();
  const keyBytes = await crypto.subtle.digest('SHA-256', enc.encode(env.CRYPTO_PAY_TOKEN));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response('bad request', { status: 400 });
  }
  const candidates = [raw, JSON.stringify(body)];
  let valid = false;
  for (const text of candidates) {
    if (safeEqual(hex(await crypto.subtle.sign('HMAC', key, enc.encode(text))), signature)) valid = true;
  }
  if (!signature || !valid) return new Response('bad signature', { status: 401 });
  if (body.update_type === 'invoice_paid' && body.payload?.invoice_id) {
    try {
      await cryptoPaid(env, body.payload);
    } catch (e) {
      console.error('crypto payment failed', e?.stack || e);
      return new Response('retry', { status: 500 }); // Crypto Pay повторит уведомление
    }
  }
  return new Response('ok');
}

async function onAdminCryptoCommand(env, chatId, text) {
  const [, sub = '', ...rest] = text.trim().split(/\s+/);
  const arg = rest.join(' ');
  const cmd = sub.toLowerCase();
  const say = (t) => send(env, chatId, t);

  if (cmd === 'on' || cmd === 'off') {
    await setSetting(env, 'crypto_on', cmd === 'on' ? '1' : '0');
  } else if (cmd === 'rate') {
    if (!/^\d+(\.\d+)?$/.test(arg)) return say('Курс — сколько тенге за 1 ⭐, например: <code>/crypto rate 8</code>');
    await setSetting(env, 'kaspi_rate', Number(arg) > 0 ? arg : null);
  } else if (cmd === 'assets') {
    if (!arg) return say('Пример: <code>/crypto assets USDT,TON</code> · все монеты: <code>/crypto assets all</code>');
    const list = arg.toLowerCase() === 'all' ? '' : arg.toUpperCase().split(/[\s,]+/).filter((a) => /^[A-Z]{2,10}$/.test(a)).join(',');
    await setSetting(env, 'crypto_assets', list || null);
  } else if (cmd === 'test') {
    if (!env.CRYPTO_PAY_TOKEN) return say('Сначала добавьте секрет CRYPTO_PAY_TOKEN в Cloudflare.');
    const r = await cryptoApi(env, 'getMe');
    return say(r.ok ? `✅ Связь с CryptoBot есть. Приложение: <b>${esc(r.result?.name || '?')}</b>`
      : `❌ CryptoBot ответил ошибкой: <code>${esc(JSON.stringify(r.error))}</code>. Проверьте токен.`);
  } else if (cmd) {
    return say('Неизвестная команда. Список: /crypto');
  }

  const c = cryptoConfig(await getSettings(env), env);
  const { n, k } = await env.DB.prepare(
    "SELECT COUNT(*) AS n, COALESCE(SUM(amount_kzt), 0) AS k FROM crypto_invoices WHERE status = 'paid'",
  ).first();
  const status = !c.token ? '🔴 нет токена — добавьте секрет <code>CRYPTO_PAY_TOKEN</code> в Cloudflare'
    : c.on ? (c.rate ? '🟢 включена' : '🟡 включена, но не задан курс: /crypto rate 8') : '🔴 выключена';
  return say(
    `🪙 <b>Оплата через @CryptoBot</b>\n${LINE}\n` +
    `Статус: ${status}\n` +
    (env.CRYPTO_PAY_NET === 'testnet' ? 'Сеть: 🧪 тестовая\n' : '') +
    `Курс: ${c.rate ? `1 ⭐ = ${c.rate} ₸` : 'не задан'} (общий с Kaspi)\n` +
    `Монеты: ${c.assets.length ? esc(c.assets.join(', ')) : 'все'}\n` +
    `Оплачено счетов: <b>${n}</b> на ${fmtKzt(k)}\n\n` +
    `Вебхук для CryptoBot:\n<code>${esc(env.ORIGIN)}/crypto-webhook</code>\n\n` +
    '<b>Команды</b>\n' +
    '/crypto on · /crypto off — включить / выключить\n' +
    '/crypto test — проверить токен\n' +
    '/crypto rate 8 — курс: тенге за 1 ⭐\n' +
    '/crypto assets USDT,TON — какие монеты принимать (all — все)\n' +
    '<code>/set ID kzt 2000</code> — своя цена плагина в тенге');
}

// ───────────────────────────── Импорт готовых плагинов ─────────────────────────────

// Загружает файл в Telegram (в чат админа), возвращает ответ Bot API
async function tgUpload(env, method, chatId, field, data, filename, type, extra = {}) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  for (const [k, v] of Object.entries({ disable_notification: 'true', ...extra })) {
    form.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  }
  form.append(field, new Blob([data], { type }), filename);
  const base = env.TG_API || 'https://api.telegram.org';
  const r = await fetch(`${base}/bot${env.BOT_TOKEN}/${method}`, { method: 'POST', body: form });
  return r.json().catch(() => ({ ok: false, description: `HTTP ${r.status}` }));
}

async function importPm5(env, chatId) {
  await send(env, chatId, '⏳ Загружаю плагины…');
  const lines = [];
  for (const pl of PM5_PLUGINS) {
    const exists = await env.DB.prepare('SELECT id FROM products WHERE title = ?').bind(pl.title).first();
    if (exists) {
      lines.push(`⏭ #${exists.id} ${esc(pl.title)} — уже в каталоге`);
      continue;
    }
    const doc = await tgUpload(env, 'sendDocument', chatId, 'document', pl.file, pl.fileName, 'application/octet-stream');
    const pic = await tgUpload(env, 'sendPhoto', chatId, 'photo', pl.cover, 'cover.jpg', 'image/jpeg');
    const fileId = doc.ok ? doc.result?.document?.file_id : null;
    const photoId = pic.ok && pic.result?.photo?.length ? pic.result.photo[pic.result.photo.length - 1].file_id : null;
    // Служебные сообщения с файлами больше не нужны — file_id остаётся рабочим
    for (const r of [doc, pic]) {
      if (r.ok) await tg(env, 'deleteMessage', { chat_id: chatId, message_id: r.result.message_id });
    }
    if (!fileId) {
      lines.push(`❌ ${esc(pl.title)} — не удалось загрузить файл: ${esc(doc.description || '')}`);
      continue;
    }
    const r = await env.DB.prepare(
      `INSERT INTO products (title, description, platform, version, price, file_id, file_name, photo_id, category, created_at)
       VALUES (?, ?, 'both', '1.0.0', ?, ?, ?, ?, ?, ?)`,
    ).bind(pl.title, pl.description, pl.price, fileId, pl.fileName, photoId, pl.category || 'other', now()).run();
    const id = r.meta.last_row_id;
    const link = env.BOT_USERNAME ? ` · <a href="https://t.me/${env.BOT_USERNAME}?start=p_${id}">ссылка</a>` : '';
    lines.push(`✅ #${id} ${esc(pl.title)} — ${pl.price} ⭐${link}`);
  }
  return send(env, chatId,
    `📦 <b>Импорт плагинов</b>\n${LINE}\n${lines.join('\n')}\n\n` +
    'Цены меняются командой <code>/set ID price 120</code>, тенге — <code>/set ID kzt 1000</code>. Все плагины: /products');
}

// ───────────────────────────── Рассылка ─────────────────────────────
// Сообщение админа копируется всем пользователям (copyMessage — без пометки «переслано»).
// Бесплатный Cloudflare разрешает ~50 запросов за запуск, поэтому рассылка идёт порциями:
// первая — сразу, остальные — по таймеру раз в минуту.

const BROADCAST_BUTTON = { inline_keyboard: [[btn('🛒 Открыть магазин', 'home')]] };
const recipientsCount = async (env, adminChat) =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE id != ?').bind(adminChat).first()).n;
const activeBroadcast = (env) =>
  env.DB.prepare("SELECT * FROM broadcasts WHERE status = 'sending' ORDER BY id LIMIT 1").first();

async function onAdminBroadcastCommand(env, chatId, uid, text) {
  const sub = (text.trim().split(/\s+/)[1] || '').toLowerCase();
  const b = await activeBroadcast(env);
  if (sub === 'stop') {
    if (!b) return send(env, chatId, 'Активной рассылки нет.');
    await env.DB.prepare("UPDATE broadcasts SET status = 'cancelled', finished_at = ? WHERE id = ?").bind(now(), b.id).run();
    return send(env, chatId, `⏹ Рассылка #${b.id} остановлена. Отправлено: ${b.sent} из ${b.total}.`);
  }
  if (b) {
    return send(env, chatId,
      `📣 <b>Идёт рассылка #${b.id}</b>\n${LINE}\n✅ Доставлено: <b>${b.sent}</b>\n🚫 Не доставлено: ${b.failed}\n` +
      `📊 Всего: ${b.total}\n\nОстановить: /broadcast stop`);
  }
  const n = await recipientsCount(env, chatId);
  await setState(env, uid, 'bc_msg');
  return send(env, chatId,
    `📣 <b>Рассылка</b>\n${LINE}\nПолучателей: <b>${n}</b>\n\n` +
    'Пришлите сообщение, которое получат все пользователи: текст, фото, видео или файл с подписью. ' +
    'Форматирование и эмодзи сохранятся.\n\n/cancel — отмена');
}

async function broadcastPreview(env, chatId, uid, msg) {
  await setState(env, uid, 'bc_confirm', { mid: msg.message_id });
  const n = await recipientsCount(env, chatId);
  return send(env, chatId,
    `☝️ Так сообщение увидят пользователи.\n\nПолучателей: <b>${n}</b>. Отправляем?`, {
      reply_to_message_id: msg.message_id,
      reply_markup: { inline_keyboard: [
        [btn('📤 Отправить', 'bc:go')],
        [btn('📤 Отправить + кнопка «Открыть магазин»', 'bc:gob')],
        [btn('✖️ Отмена', 'bc:cancel')],
      ] },
    });
}

async function onBroadcastCallback(q, env, data, chatId, msg) {
  const state = await getState(env, q.from.id);
  const close = (text) => (msg ? tg(env, 'editMessageText', { chat_id: chatId, message_id: msg.message_id, text, parse_mode: 'HTML' }) : null);
  if (data === 'bc:cancel') {
    await clearState(env, q.from.id);
    await close('✖️ Рассылка отменена.');
    return undefined;
  }
  if (state?.step !== 'bc_confirm') return 'Это действие уже неактуально. Начните заново: /broadcast';
  if (await activeBroadcast(env)) return 'Уже идёт другая рассылка. Статус: /broadcast';
  await clearState(env, q.from.id);
  const total = await recipientsCount(env, chatId);
  const r = await env.DB.prepare(
    `INSERT INTO broadcasts (admin_chat, message_id, with_button, total, created_at) VALUES (?, ?, ?, ?, ?)`,
  ).bind(chatId, state.data.mid, data === 'bc:gob' ? 1 : 0, total, now()).run();
  await close(`📣 <b>Рассылка #${r.meta.last_row_id} запущена</b> — ${total} получателей.\n` +
    'Отправляем порциями, примерно 40 человек в минуту. Когда закончим — пришлю итог.\nСтатус: /broadcast · стоп: /broadcast stop');
  // Первая порция — сразу (часть лимита запросов этого запуска уже потрачена)
  await runBroadcast(env, Math.min(20, Number(env.BROADCAST_BATCH) || 20));
  return undefined;
}

async function runBroadcast(env, limit) {
  const b = await activeBroadcast(env);
  if (!b) return;
  // Блокировка, чтобы таймер и первая порция не отправили одно и то же дважды
  const lock = await env.DB.prepare('UPDATE broadcasts SET locked_until = ? WHERE id = ? AND locked_until < ?')
    .bind(now() + 50, b.id, now()).run();
  if (!lock.meta.changes) return;

  const { results } = await env.DB.prepare('SELECT id FROM users WHERE id > ? AND id != ? ORDER BY id LIMIT ?')
    .bind(b.last_user_id, b.admin_chat, limit).all();
  let { sent, failed } = b;
  let cursor = b.last_user_id;
  let throttled = false;
  for (const u of results) {
    const r = await tg(env, 'copyMessage', {
      chat_id: u.id, from_chat_id: b.admin_chat, message_id: b.message_id,
      ...(b.with_button ? { reply_markup: BROADCAST_BUTTON } : {}),
    });
    if (!r.ok && r.error_code === 429) {
      throttled = true; // Telegram просит притормозить — продолжим со следующей порцией
      break;
    }
    if (r.ok) sent++;
    else failed++; // чаще всего пользователь заблокировал бота
    cursor = u.id;
  }
  const finished = !throttled && results.length < limit;
  await env.DB.prepare(
    `UPDATE broadcasts SET last_user_id = ?, sent = ?, failed = ?, locked_until = 0, status = ?, finished_at = ? WHERE id = ?`,
  ).bind(cursor, sent, failed, finished ? 'done' : 'sending', finished ? now() : null, b.id).run();
  if (finished) {
    await send(env, b.admin_chat,
      `✅ <b>Рассылка #${b.id} завершена</b>\n${LINE}\n📬 Доставлено: <b>${sent}</b>\n` +
      `🚫 Не доставлено: ${failed}${failed ? ' (заблокировали бота или удалили аккаунт)' : ''}`);
  }
}

// ───────────────────────────── Мини-приложение каталога ─────────────────────────────

const appUrl = (env) => `${env.ORIGIN}/app`;
const appButton = (env, text) => ({ text, web_app: { url: appUrl(env) } });

function categoryKeyboard(id) {
  const items = Object.entries(CATEGORIES);
  const rows = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2).map(([k, v]) => btn(v, `acat:${id}:${k}`)));
  return { inline_keyboard: rows };
}

// Проверка подписи initData мини-приложения (данные пользователя подписаны токеном бота)
async function checkInitData(env, initData) {
  if (!initData || !env.BOT_TOKEN) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const check = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('\n');
  const enc = new TextEncoder();
  const k1 = await crypto.subtle.importKey('raw', enc.encode('WebAppData'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const secret = await crypto.subtle.sign('HMAC', k1, enc.encode(env.BOT_TOKEN));
  const k2 = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  if (!safeEqual(hex(await crypto.subtle.sign('HMAC', k2, enc.encode(check))), hash)) return null;
  if (now() - Number(params.get('auth_date') || 0) > 86400) return null; // данные старше суток не принимаем
  try {
    const user = JSON.parse(params.get('user') || 'null');
    return user?.id ? user : null;
  } catch {
    return null;
  }
}

const shortDesc = (d) => d;

async function appCatalog(request, env) {
  const user = await checkInitData(env, request.headers.get('X-Init-Data'));
  const settings = await getSettings(env);
  const kaspi = kaspiConfig(settings);
  const cpay = cryptoConfig(settings, env);
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.title, p.description, p.platform, p.version, p.price, p.price_kzt, p.photo_id, p.category, p.created_at,
            (SELECT COUNT(*) FROM purchases pu WHERE pu.product_id = p.id AND pu.refunded = 0) AS sold
     FROM products p WHERE p.active = 1 ORDER BY p.id DESC`,
  ).all();
  let owned = new Set();
  if (user) {
    const r = await env.DB.prepare('SELECT DISTINCT product_id FROM purchases WHERE user_id = ? AND refunded = 0').bind(user.id).all();
    owned = new Set(r.results.map((x) => x.product_id));
  }
  const products = results.map((p) => ({
    id: p.id, title: p.title, description: shortDesc(p.description), platform: p.platform, version: p.version,
    price: p.price, service: isService(p), kzt: isService(p) ? 0 : kztPrice(p, kaspi) || kztPrice(p, cpay), category: CATEGORIES[p.category] ? p.category : 'other',
    created_at: p.created_at, is_new: isNew(p), sold: p.sold, owned: owned.has(p.id),
    img: p.photo_id ? `/app/img/${p.id}?v=${encodeURIComponent(p.photo_id.slice(-16))}`
      : `/${isService(p) ? 'bots' : PLATFORMS[p.platform].img}.jpg?v=${ASSET_VERSION}`,
  }));
  return Response.json({
    shop: shopName(env), products, categories: CATEGORIES,
    platforms: Object.fromEntries(Object.entries(PLATFORMS).map(([k, v]) => [k, `${v.icon} ${v.name}`])),
    payments: { kaspi: kaspi.on, crypto: cpay.on },
    support_unread: user ? await supportUnread(env, user.id) : 0,
    free_plugin: user ? !!(await promoReward(env, user.id, 'plugin')) : false,
  }, { headers: { 'cache-control': 'no-store' } });
}

async function appAction(request, env) {
  const fail = (error, status = 400) => Response.json({ ok: false, error }, { status });
  let body;
  try {
    body = await request.json();
  } catch {
    return fail('bad request');
  }
  const user = await checkInitData(env, body.initData);
  if (!user) return fail('Откройте каталог из бота в Telegram', 401);
  await saveUser(env, user);
  if (body.action === 'promo') {
    await showPromo(env, user.id, null, user);
    return Response.json({ ok: true, message: 'Условия отправлены в чат с ботом' });
  }
  const p = await getProduct(env, Number(body.id));
  const bought = p ? await owns(env, user.id, p.id) : false;
  if (!p || (!p.active && !bought)) return fail('Этот плагин больше не продаётся');

  if (body.action === 'order') {
    const notice = await startServiceOrder(env, user.id, user, p.id);
    return notice ? fail(notice) : Response.json({ ok: true, message: '📝 Заявка открыта в чате с ботом' });
  }
  if (isService(p)) return fail('Это услуга — оформите заказ');
  if (body.action === 'claim') {
    const r = await claimFreePlugin(env, user, p);
    return r === true ? Response.json({ ok: true, message: '🎁 Плагин ваш! Файл отправлен в чат с ботом' }) : fail(r);
  }
  if (body.action === 'invoice') {
    if (bought) return fail('Вы уже купили этот плагин');
    const r = await tg(env, 'createInvoiceLink', {
      title: p.title.slice(0, 32),
      description: (p.description || p.title).slice(0, 255),
      payload: `p:${p.id}`,
      currency: 'XTR',
      prices: [{ label: p.title.slice(0, 32), amount: p.price }],
      photo_url: imageUrl(env, PLATFORMS[p.platform].img),
      photo_width: 1280,
      photo_height: 640,
    });
    return r.ok ? Response.json({ ok: true, link: r.result }) : fail('Не удалось создать счёт, попробуйте позже', 502);
  }
  if (body.action === 'card') {
    await showProduct(env, user.id, null, user.id, p.id, 'all', 0);
    return Response.json({ ok: true, message: 'Карточка отправлена в чат — там все способы оплаты' });
  }
  if (body.action === 'download') {
    if (!bought) return fail('Этот плагин не найден в ваших покупках');
    const r = await sendFile(env, user.id, p);
    return r.ok ? Response.json({ ok: true, message: '📥 Файл отправлен в чат с ботом' }) : fail('Не удалось отправить файл', 502);
  }
  return fail('unknown action');
}

// Обложки товаров хранятся в Telegram (file_id) — отдаём их через воркер, токен бота наружу не попадает
async function appImage(request, env, ctx, id) {
  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  const p = await getProduct(env, id);
  if (!p) return new Response('not found', { status: 404 });
  if (!p.photo_id) return Response.redirect(new URL(`/${PLATFORMS[p.platform].img}.jpg?v=${ASSET_VERSION}`, request.url).toString(), 302);
  const f = await tg(env, 'getFile', { file_id: p.photo_id });
  if (!f.ok) return new Response('not found', { status: 404 });
  const base = env.TG_API || 'https://api.telegram.org';
  const img = await fetch(`${base}/file/bot${env.BOT_TOKEN}/${f.result.file_path}`);
  if (!img.ok) return new Response('not found', { status: 404 });
  const res = new Response(img.body, {
    headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' },
  });
  ctx?.waitUntil(cache.put(request, res.clone()));
  return res;
}

// Поиск по каталогу прямо в чате: пользователь просто пишет слово
async function showSearch(env, chatId, from, query) {
  const q = query.trim().slice(0, 64);
  const words = q.toLowerCase().replace(/ё/g, 'е').split(/\s+/).filter(Boolean);
  const { results } = await env.DB.prepare(
    'SELECT id, title, description, price, category FROM products WHERE active = 1 ORDER BY id DESC',
  ).all();
  const norm = (t) => String(t || '').toLowerCase().replace(/ё/g, 'е');
  const found = results
    .map((p) => {
      const title = norm(p.title);
      const hay = `${title} ${norm(p.description)} ${norm(catLabel(p.category))}`;
      if (!words.every((w) => hay.includes(w))) return null;
      return { p, score: words.filter((w) => title.includes(w)).length };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((x) => x.p);
  if (!found.length) {
    await send(env, chatId, `🔎 По запросу «${esc(q)}» ничего не нашлось. Попробуйте другое слово или откройте каталог 👇`);
    return showHome(env, chatId, null, from);
  }
  const kb = found.map((p) => [btn(`${p.title} · ${priceLabel(p)}`, `p:${p.id}:all:0`)]);
  kb.push([appButton(env, '🔎 Каталог с фильтрами'), btn('🏠 Меню', 'home')]);
  return render(env, chatId, null, image(env, 'banner'),
    `🔎 <b>Поиск: «${esc(q)}»</b>\n${LINE}\nНайдено: <b>${found.length}</b>${found.length === 10 ? '+' : ''}\n\nВыберите плагин 👇`, kb);
}

// ───────────────────────────── Техподдержка ─────────────────────────────
// Покупатель пишет из каталога (мини-приложение) или прямо в бота. Сообщения приходят сотрудникам поддержки
// (админы + приглашённые через /staff invite), они отвечают ответом на сообщение — покупатель видит «Поддержка»,
// без имён и личных контактов.

const SUPPORT_RATE = 15; // не больше сообщений от покупателя за 10 минут
const SUPPORT_MAX_TEXT = 2000;
const SUPPORT_MAX_PHOTO = 8 * 1024 * 1024;
const supportAppUrl = (env) => `${appUrl(env)}?support=1`;
const supportButtons = (env) => [
  [{ text: '💬 Чат с поддержкой', web_app: { url: supportAppUrl(env) } }],
  [btn('✍️ Написать здесь, в боте', 'sup:write')],
];

async function supportAgents(env, settings) {
  settings ??= await getSettings(env);
  const ids = [...adminIds(env), ...String(settings.support_ids || '').split(',')].map((x) => x.trim()).filter(Boolean);
  return [...new Set(ids)];
}
const isAgent = async (env, id) => isAdmin(env, id) || (await supportAgents(env)).includes(String(id));

const setAgentCommands = (env, id) => tg(env, 'setMyCommands', {
  commands: [...USER_COMMANDS, ...AGENT_COMMANDS], scope: { type: 'chat', chat_id: Number(id) },
});

const userName = (u) => `${esc(u?.first_name || 'Без имени')}${u?.username ? ` (@${esc(u.username)})` : ''}`;
const clipText = (t, n) => (t.length > n ? `${t.slice(0, n)}…` : t);

function sendSupportItem(env, chatId, item, caption, reply_markup) {
  const extra = { chat_id: chatId, caption, parse_mode: 'HTML', reply_markup };
  if (item.photo_id) return tg(env, 'sendPhoto', { ...extra, photo: item.photo_id });
  if (item.doc_id) return tg(env, 'sendDocument', { ...extra, document: item.doc_id });
  return send(env, chatId, caption, { reply_markup });
}

async function supportUnread(env, uid) {
  const r = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM support_messages m JOIN support_tickets t ON t.user_id = m.user_id
     WHERE m.user_id = ? AND m.from_staff = 1 AND m.id > t.user_read`,
  ).bind(uid).first();
  return r?.n || 0;
}

// Сообщение покупателя → в базу и всем сотрудникам поддержки
async function supportSubmit(env, user, item) {
  const text = String(item.text || '').trim();
  if (!text && !item.photo_id && !item.doc_id && !item.photoData) return { ok: false, error: 'Напишите сообщение' };
  if (text.length > SUPPORT_MAX_TEXT) return { ok: false, error: `Сообщение длиннее ${SUPPORT_MAX_TEXT} символов — разделите его` };
  const recent = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM support_messages WHERE user_id = ? AND from_staff = 0 AND created_at > ?',
  ).bind(user.id, now() - 600).first();
  if (recent.n >= SUPPORT_RATE) return { ok: false, error: 'Слишком много сообщений подряд. Мы уже видим ваше обращение — подождите ответа.' };
  const agents = await supportAgents(env);
  if (!agents.length) return { ok: false, error: 'Поддержка временно недоступна, попробуйте позже' };

  const ticket = await env.DB.prepare('SELECT status FROM support_tickets WHERE user_id = ?').bind(user.id).first();
  const buys = await env.DB.prepare('SELECT COUNT(*) AS n FROM purchases WHERE user_id = ? AND refunded = 0').bind(user.id).first();
  const media = item.photo_id || item.doc_id || item.photoData;
  const caption =
    `💬 <b>${!ticket || ticket.status === 'closed' ? 'Новое обращение' : 'Сообщение'} в поддержку</b>\n` +
    `👤 ${userName(user)} · <code>${user.id}</code> · покупок: ${buys.n}\n${LINE}\n` +
    (text ? `${esc(clipText(text, media ? 700 : SUPPORT_MAX_TEXT))}\n\n` : '') +
    '<i>↩️ Ответьте на это сообщение — ответ получит покупатель</i>';
  const kb = { inline_keyboard: [
    [btn('✍️ Ответить', `sup_r:${user.id}`), btn('📜 История', `sup_h:${user.id}`)],
    [btn('✅ Закрыть обращение', `sup_c:${user.id}`)],
  ] };
  let photoId = item.photo_id || null;
  const links = [];
  for (const a of agents) {
    let r;
    if (item.photoData && !photoId) {
      r = await tgUpload(env, 'sendPhoto', a, 'photo', item.photoData, 'photo.jpg', item.photoType || 'image/jpeg',
        { caption, parse_mode: 'HTML', reply_markup: kb, disable_notification: 'false' });
      if (r.ok) photoId = r.result?.photo?.at(-1)?.file_id || null;
    } else {
      r = await sendSupportItem(env, a, { photo_id: photoId, doc_id: item.doc_id }, caption, kb);
    }
    if (r.ok) links.push([Number(a), r.result.message_id]);
  }
  if (item.photoData && !photoId) return { ok: false, error: 'Не удалось отправить фото, попробуйте ещё раз' };

  const r = await env.DB.prepare(
    `INSERT INTO support_messages (user_id, from_staff, text, photo_id, doc_id, doc_name, created_at)
     VALUES (?, 0, ?, ?, ?, ?, ?)`,
  ).bind(user.id, text || null, photoId, item.doc_id || null, item.doc_name || null, now()).run();
  await env.DB.prepare(
    `INSERT INTO support_tickets (user_id, status, user_read, updated_at) VALUES (?, 'open', 0, ?)
     ON CONFLICT(user_id) DO UPDATE SET status = 'open', updated_at = excluded.updated_at`,
  ).bind(user.id, now()).run();
  for (const [chat, mid] of links) {
    await env.DB.prepare('INSERT OR REPLACE INTO support_links (chat_id, message_id, user_id) VALUES (?, ?, ?)').bind(chat, mid, user.id).run();
  }
  return { ok: true, id: r.meta.last_row_id };
}

// Ответ сотрудника → покупателю (в бота и в чат каталога)
async function supportReply(env, agent, uid, item) {
  const text = String(item.text || '').trim();
  if (!text && !item.photo_id && !item.doc_id) return 'Пришлите текст, фото или файл.';
  if (text.length > 3000) return 'Ответ — до 3000 символов.';
  const customer = await env.DB.prepare('SELECT id, username, first_name FROM users WHERE id = ?').bind(uid).first();
  if (!customer) return 'Покупатель не найден.';
  await env.DB.prepare(
    `INSERT INTO support_messages (user_id, from_staff, staff_id, text, photo_id, doc_id, doc_name, created_at)
     VALUES (?, 1, ?, ?, ?, ?, ?, ?)`,
  ).bind(uid, agent.id, text || null, item.photo_id || null, item.doc_id || null, item.doc_name || null, now()).run();
  await env.DB.prepare(
    `INSERT INTO support_tickets (user_id, status, user_read, updated_at) VALUES (?, 'answered', 0, ?)
     ON CONFLICT(user_id) DO UPDATE SET status = 'answered', updated_at = excluded.updated_at`,
  ).bind(uid, now()).run();
  const media = item.photo_id || item.doc_id;
  const r = await sendSupportItem(env, uid, item,
    `💬 <b>Ответ поддержки</b>\n${LINE}\n${esc(clipText(text, media ? 900 : 3500))}`,
    { inline_keyboard: [
      [{ text: '💬 Открыть чат', web_app: { url: supportAppUrl(env) } }, btn('✍️ Ответить', 'sup:write')],
    ] });
  // Остальные сотрудники видят, что на обращение уже ответили
  for (const a of await supportAgents(env)) {
    if (a === String(agent.id)) continue;
    await send(env, a, `↪️ <b>${esc(agent.first_name || 'Сотрудник')}</b> → ${userName(customer)}:\n${esc(clipText(text || '📎 вложение', 300))}`,
      { disable_notification: true });
  }
  return r.ok ? `✅ Ответ отправлен ${userName(customer)}.`
    : '⚠️ Ответ сохранён в чате поддержки в каталоге, но в бота не доставлен — покупатель остановил бота.';
}

async function supportClose(env, agent, uid) {
  const r = await env.DB.prepare("UPDATE support_tickets SET status = 'closed', updated_at = ? WHERE user_id = ? AND status != 'closed'")
    .bind(now(), uid).run();
  if (!r.meta.changes) return 'Обращение уже закрыто.';
  await send(env, uid, '✅ <b>Обращение в поддержку закрыто.</b>\n\nЕсли остались вопросы — просто напишите снова, мы на связи.',
    { reply_markup: { inline_keyboard: supportButtons(env) } });
  for (const a of await supportAgents(env)) {
    if (a !== String(agent.id)) await send(env, a, `✅ Обращение <code>${uid}</code> закрыто (${esc(agent.first_name || 'сотрудник')}).`, { disable_notification: true });
  }
  return 'Обращение закрыто, покупатель уведомлён.';
}

async function supportHistory(env, chatId, uid) {
  const customer = await env.DB.prepare('SELECT id, username, first_name FROM users WHERE id = ?').bind(uid).first();
  const { results } = await env.DB.prepare(
    'SELECT * FROM (SELECT * FROM support_messages WHERE user_id = ? ORDER BY id DESC LIMIT 15) ORDER BY id',
  ).bind(uid).all();
  const t = await env.DB.prepare('SELECT status FROM support_tickets WHERE user_id = ?').bind(uid).first();
  const status = { open: '🔴 ждёт ответа', answered: '🟢 отвечено', closed: '⚪️ закрыто' }[t?.status] || '—';
  const lines = results.map((m) => {
    const time = new Date(m.created_at * 1000).toISOString().slice(5, 16).replace('T', ' ');
    const att = m.photo_id ? '🖼 ' : m.doc_id ? `📎 ${esc(m.doc_name || 'файл')} ` : '';
    return `${m.from_staff ? '🛟' : '👤'} <i>${time}</i> ${att}${esc(clipText(m.text || '', 400))}`;
  });
  return send(env, chatId,
    `📜 <b>${userName(customer)}</b> · <code>${uid}</code>\nСтатус: ${status}\n${LINE}\n${lines.join('\n\n') || 'Сообщений нет.'}`.slice(0, 4000),
    { reply_markup: { inline_keyboard: [[btn('✍️ Ответить', `sup_r:${uid}`), btn('✅ Закрыть', `sup_c:${uid}`)]] } });
}

async function showTickets(env, chatId) {
  const { results } = await env.DB.prepare(
    `SELECT t.user_id, t.status, t.updated_at, u.first_name, u.username,
            (SELECT text FROM support_messages m WHERE m.user_id = t.user_id ORDER BY m.id DESC LIMIT 1) AS last
     FROM support_tickets t LEFT JOIN users u ON u.id = t.user_id
     WHERE t.status != 'closed' ORDER BY (t.status = 'open') DESC, t.updated_at DESC LIMIT 20`,
  ).all();
  if (!results.length) return send(env, chatId, '💬 <b>Обращения</b>\n\nОткрытых обращений нет 🎉');
  const waiting = results.filter((t) => t.status === 'open').length;
  const lines = results.map((t) =>
    `${t.status === 'open' ? '🔴' : '🟢'} <b>${userName(t)}</b> · <code>${t.user_id}</code>\n    ${esc(clipText(t.last || '📎 вложение', 80))}`);
  const kb = results.map((t) => [btn(`${t.status === 'open' ? '🔴' : '🟢'} ${t.first_name || t.user_id}`, `sup_h:${t.user_id}`)]);
  return send(env, chatId,
    `💬 <b>Обращения</b> · ждут ответа: <b>${waiting}</b>\n${LINE}\n${lines.join('\n')}\n\nНажмите, чтобы открыть переписку:`,
    { reply_markup: { inline_keyboard: kb } });
}

// Сообщения сотрудников: ответ на уведомление, режим «Ответить», /tickets
async function onStaffMessage(msg, text, env) {
  const uid = msg.from.id;
  const isCmd = text.startsWith('/');
  const cmd = isCmd ? text.split(/\s+/)[0].toLowerCase().replace(/@.*$/, '') : '';
  const replyTo = msg.reply_to_message?.message_id;
  const state = isCmd && cmd !== '/cancel' ? null : await getState(env, uid);
  if (cmd !== '/tickets' && !replyTo && state?.step !== 'sup_reply') return false;
  if (!(await isAgent(env, uid))) return false;
  const chatId = msg.chat.id;

  if (cmd === '/tickets') return done(showTickets(env, chatId));
  if (cmd === '/cancel') {
    if (state?.step !== 'sup_reply') return false;
    await clearState(env, uid);
    return done(send(env, chatId, '✖️ Ответ отменён.'));
  }
  if (isCmd) return false;

  let target = null;
  if (replyTo) {
    const link = await env.DB.prepare('SELECT user_id FROM support_links WHERE chat_id = ? AND message_id = ?').bind(chatId, replyTo).first();
    target = link?.user_id ?? null;
  }
  if (!target && state?.step === 'sup_reply') target = state.data.uid;
  if (!target) return false;
  const item = {
    text: msg.text || msg.caption || '',
    photo_id: msg.photo?.length ? msg.photo[msg.photo.length - 1].file_id : null,
    doc_id: msg.document?.file_id || null,
    doc_name: msg.document?.file_name || null,
  };
  const result = await supportReply(env, msg.from, target, item);
  if (state?.step === 'sup_reply' && result.startsWith('✅')) await clearState(env, uid);
  return done(send(env, chatId, result));
}

// Покупатель пишет в поддержку прямо в боте (после кнопки «Написать здесь»)
async function onSupportUserMessage(msg, env) {
  // Ответ (свайпом) на сообщение поддержки тоже уходит в поддержку
  const rt = msg.reply_to_message;
  const isReply = rt?.from?.is_bot && /^💬 Ответ поддержки/.test(rt.text || rt.caption || '');
  const state = isReply ? null : await getState(env, msg.from.id);
  if (!isReply && state?.step !== 'sup_msg') return false;
  const chatId = msg.chat.id;
  const item = {
    text: msg.text || msg.caption || '',
    photo_id: msg.photo?.length ? msg.photo[msg.photo.length - 1].file_id : null,
    doc_id: msg.document?.file_id || null,
    doc_name: msg.document?.file_name || null,
  };
  if (!item.text && !item.photo_id && !item.doc_id) return done(send(env, chatId, 'Пришлите текст, скриншот или файл.'));
  const r = await supportSubmit(env, msg.from, item);
  if (!r.ok) return done(send(env, chatId, `⚠️ ${esc(r.error)}`));
  if (state) await clearState(env, msg.from.id);
  return done(send(env, chatId,
    '✅ <b>Сообщение отправлено в поддержку.</b>\n\nОтвет придёт сюда. Вся переписка — в чате поддержки в каталоге.',
    { reply_markup: { inline_keyboard: [[{ text: '💬 Открыть чат', web_app: { url: supportAppUrl(env) } }], [btn('🏠 Меню', 'home')]] } }));
}

async function supportPrompt(env, chatId, uid) {
  await setState(env, uid, 'sup_msg');
  return send(env, chatId,
    `💬 <b>Поддержка</b>\n${LINE}\nОпишите вопрос или проблему одним сообщением — можно приложить скриншот или файл (например, лог сервера).\n\n` +
    'Ответ придёт в этот чат.',
    { reply_markup: { inline_keyboard: [[{ text: '💬 Открыть чат в каталоге', web_app: { url: supportAppUrl(env) } }], [btn('✖️ Отмена', 'sup:cancel')]] } });
}

async function onSupportCallback(q, env, data, chatId, msg) {
  let m;
  if (data === 'sup:write') {
    await supportPrompt(env, chatId, q.from.id);
    return undefined;
  }
  if (data === 'sup:cancel') {
    const st = await getState(env, q.from.id);
    if (st?.step === 'sup_msg') await clearState(env, q.from.id);
    if (msg) await tg(env, 'editMessageText', { chat_id: chatId, message_id: msg.message_id, text: '✖️ Отменено.' });
    return undefined;
  }
  if (!(await isAgent(env, q.from.id))) return undefined;
  if ((m = /^sup_r:(\d+)$/.exec(data))) {
    const customer = await env.DB.prepare('SELECT id, username, first_name FROM users WHERE id = ?').bind(Number(m[1])).first();
    await setState(env, q.from.id, 'sup_reply', { uid: Number(m[1]) });
    await send(env, chatId, `✍️ Напишите ответ для ${userName(customer)} — текст, фото или файл.\n/cancel — отмена`);
    return undefined;
  }
  if ((m = /^sup_h:(\d+)$/.exec(data))) {
    await supportHistory(env, chatId, Number(m[1]));
    return undefined;
  }
  if ((m = /^sup_c:(\d+)$/.exec(data))) return supportClose(env, q.from, Number(m[1]));
  return undefined;
}

// Админ: сотрудники поддержки
async function onAdminStaffCommand(env, chatId, text) {
  const settings = await getSettings(env);
  const ids = String(settings.support_ids || '').split(',').map((x) => x.trim()).filter(Boolean);
  const save = (list) => setSetting(env, 'support_ids', [...new Set(list)].join(','));
  let m;
  if (/^\/staff\s+invite$/i.test(text)) {
    if (!env.BOT_USERNAME) return send(env, chatId, 'Не задан BOT_USERNAME — ссылку собрать не получится.');
    const token = hex(crypto.getRandomValues(new Uint8Array(12)));
    await setSetting(env, 'support_invite', `${token}:${now() + 86400}`);
    return send(env, chatId,
      `🔗 <b>Приглашение в поддержку</b>\n${LINE}\nОтправьте эту ссылку сотруднику:\n` +
      `<code>https://t.me/${env.BOT_USERNAME}?start=staff_${token}</code>\n\n` +
      'Ссылка одноразовая и действует 24 часа. Сотрудник сможет только отвечать на обращения — продажи, плагины и настройки ему недоступны.');
  }
  if ((m = /^\/staff\s+(?:del|remove)\s+(\d+)$/i.exec(text))) {
    if (!ids.includes(m[1])) return send(env, chatId, 'Такого сотрудника нет.');
    await save(ids.filter((x) => x !== m[1]));
    await tg(env, 'deleteMyCommands', { scope: { type: 'chat', chat_id: Number(m[1]) } });
    await send(env, Number(m[1]), 'Доступ к обращениям поддержки отключён.');
    return send(env, chatId, `✅ Сотрудник <code>${m[1]}</code> удалён.`);
  }
  if ((m = /^\/staff\s+add\s+(\d+)$/i.exec(text))) {
    await save([...ids, m[1]]);
    await setAgentCommands(env, m[1]);
    return send(env, chatId, `✅ <code>${m[1]}</code> добавлен в поддержку. Он должен хотя бы раз написать боту /start, чтобы получать обращения.`);
  }
  const rows = ids.length
    ? (await env.DB.prepare(`SELECT id, username, first_name FROM users WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids.map(Number)).all()).results
    : [];
  const list = ids.map((id) => {
    const u = rows.find((r) => String(r.id) === id);
    return `• ${u ? userName(u) : 'не запускал бота'} · <code>${id}</code>`;
  });
  const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open'").first();
  return send(env, chatId,
    `👥 <b>Поддержка</b>\n${LINE}\n` +
    `Ждут ответа: <b>${open.n}</b> — /tickets\n\n` +
    `<b>Сотрудники</b> (админы получают обращения всегда):\n${list.join('\n') || '• пока никого'}\n\n` +
    '<code>/staff invite</code> — ссылка-приглашение для сотрудника\n' +
    '<code>/staff add ID</code> · <code>/staff del ID</code>\n\n' +
    'Покупатель видит в ответах только «Поддержка» — имена и контакты сотрудников не показываются.');
}

async function acceptStaffInvite(env, from, token) {
  const settings = await getSettings(env);
  const [saved, exp] = String(settings.support_invite || '').split(':');
  if (!saved || !safeEqual(saved, token) || now() > Number(exp)) {
    return send(env, from.id, 'Ссылка-приглашение недействительна или устарела. Попросите новую.');
  }
  await setSetting(env, 'support_invite', '');
  const ids = String(settings.support_ids || '').split(',').map((x) => x.trim()).filter(Boolean);
  await setSetting(env, 'support_ids', [...new Set([...ids, String(from.id)])].join(','));
  await setAgentCommands(env, from.id);
  for (const a of adminIds(env)) await send(env, a, `👥 ${userName(from)} · <code>${from.id}</code> теперь в поддержке.`);
  return send(env, from.id,
    `🛟 <b>Вы в команде поддержки!</b>\n${LINE}\n` +
    'Обращения покупателей будут приходить сюда.\n\n' +
    '• Чтобы ответить — ответьте на сообщение с обращением (свайп влево) или нажмите «✍️ Ответить»\n' +
    '• Можно отправлять текст, фото и файлы\n' +
    '• Покупатель видит только «Поддержка», без вашего имени\n' +
    '• /tickets — все открытые обращения');
}

// ── API чата поддержки для мини-приложения ──
async function supportSig(env, id) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`supimg:${env.BOT_TOKEN}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(String(id)))).slice(0, 32);
}

async function appSupportGet(request, env) {
  const user = await checkInitData(env, request.headers.get('X-Init-Data'));
  if (!user) return Response.json({ ok: false, error: 'Откройте каталог из бота в Telegram' }, { status: 401 });
  const after = Number(new URL(request.url).searchParams.get('after')) || 0;
  const { results } = await env.DB.prepare(
    'SELECT * FROM (SELECT * FROM support_messages WHERE user_id = ? AND id > ? ORDER BY id DESC LIMIT 100) ORDER BY id',
  ).bind(user.id, after).all();
  const messages = [];
  for (const m of results) {
    messages.push({
      id: m.id, mine: !m.from_staff, text: m.text || '', at: m.created_at,
      img: m.photo_id ? `/app/supimg/${m.id}?s=${await supportSig(env, m.id)}` : null,
      file: m.doc_id ? m.doc_name || 'файл' : null,
    });
  }
  const t = await env.DB.prepare('SELECT status FROM support_tickets WHERE user_id = ?').bind(user.id).first();
  if (t && results.some((m) => m.from_staff)) {
    await env.DB.prepare(
      'UPDATE support_tickets SET user_read = (SELECT COALESCE(MAX(id), 0) FROM support_messages WHERE user_id = ? AND from_staff = 1) WHERE user_id = ?',
    ).bind(user.id, user.id).run();
  }
  return Response.json({ ok: true, messages, status: t?.status || 'new' }, { headers: { 'cache-control': 'no-store' } });
}

async function appSupportPost(request, env) {
  const fail = (error, status = 400) => Response.json({ ok: false, error }, { status });
  let initData, text, photo;
  try {
    if ((request.headers.get('content-type') || '').includes('multipart/form-data')) {
      const form = await request.formData();
      initData = form.get('initData');
      text = form.get('text');
      photo = form.get('photo');
    } else {
      ({ initData, text } = await request.json());
    }
  } catch {
    return fail('bad request');
  }
  const user = await checkInitData(env, initData);
  if (!user) return fail('Откройте каталог из бота в Telegram', 401);
  await saveUser(env, user);
  const item = { text: typeof text === 'string' ? text : '' };
  if (photo && typeof photo !== 'string') {
    if (!/^image\/(jpeg|png|webp)$/.test(photo.type)) return fail('Можно прикрепить картинку JPG или PNG');
    if (photo.size > SUPPORT_MAX_PHOTO) return fail('Картинка слишком большая (до 8 МБ)');
    item.photoData = await photo.arrayBuffer();
    item.photoType = photo.type;
  }
  const r = await supportSubmit(env, user, item);
  return r.ok ? Response.json(r) : fail(r.error, 429);
}

async function appSupportImage(request, env, ctx, id, sig) {
  if (!sig || !safeEqual(sig, await supportSig(env, id))) return new Response('forbidden', { status: 403 });
  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  const m = await env.DB.prepare('SELECT photo_id FROM support_messages WHERE id = ?').bind(id).first();
  if (!m?.photo_id) return new Response('not found', { status: 404 });
  const f = await tg(env, 'getFile', { file_id: m.photo_id });
  if (!f.ok) return new Response('not found', { status: 404 });
  const img = await fetch(`${env.TG_API || 'https://api.telegram.org'}/file/bot${env.BOT_TOKEN}/${f.result.file_path}`);
  if (!img.ok) return new Response('not found', { status: 404 });
  const res = new Response(img.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable' } });
  ctx?.waitUntil(cache.put(request, res.clone()));
  return res;
}

// ───────────────────────────── Бесплатный плагин за рассылку ─────────────────────────────
// Пользователь рассылает текст о магазине по беседам про Minecraft и присылает скриншоты.
// Админ проверяет каждый скрин. 10 засчитанных — любой плагин из каталога, 30 — плагин на заказ.

const PROMO_PLUGIN = 10;
const PROMO_ORDER = 30;
const PROMO_MAX_PENDING = 15;

const promoReward = (env, uid, kind) =>
  env.DB.prepare("SELECT * FROM promo_rewards WHERE user_id = ? AND kind = ? AND status = 'ready'").bind(uid, kind).first();

async function promoStats(env, uid) {
  const r = await env.DB.prepare(
    `SELECT SUM(status = 'ok') AS ok, SUM(status = 'review') AS review FROM promo_proofs WHERE user_id = ?`,
  ).bind(uid).first();
  const refs = await env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE ref_by = ?').bind(uid).first();
  return { ok: r?.ok || 0, review: r?.review || 0, refs: refs?.n || 0 };
}

const promoLink = (env, uid) => (env.BOT_USERNAME ? `https://t.me/${env.BOT_USERNAME}?start=r_${uid}` : '');

// Кто пришёл по личной ссылке — только новые пользователи (для статистики участника)
async function trackReferral(env, uid, refBy) {
  if (refBy === uid) return;
  await env.DB.prepare('UPDATE users SET ref_by = ? WHERE id = ? AND ref_by IS NULL AND created_at >= ?')
    .bind(refBy, uid, now() - 120).run();
}

function progressBar(n, total) {
  const filled = Math.min(10, Math.round((Math.min(n, total) / total) * 10));
  return '▰'.repeat(filled) + '▱'.repeat(10 - filled);
}

async function showPromo(env, chatId, msg, from) {
  const st = await promoStats(env, from.id);
  const plugin = await env.DB.prepare('SELECT status FROM promo_rewards WHERE user_id = ? AND kind = ?').bind(from.id, 'plugin').first();
  const order = await env.DB.prepare('SELECT status FROM promo_rewards WHERE user_id = ? AND kind = ?').bind(from.id, 'order').first();
  const goal = st.ok < PROMO_PLUGIN ? PROMO_PLUGIN : PROMO_ORDER;
  const caption =
    `🎁 <b>Бесплатный плагин</b>\n${LINE}\n` +
    'Расскажите о магазине в беседах про Minecraft — и получите плагин бесплатно.\n\n' +
    '<b>Как это работает</b>\n' +
    '1. Нажмите «Текст для рассылки» и скопируйте его\n' +
    '2. Отправьте в беседу про Minecraft (ВК, Telegram, Discord) или другу, у которого есть сервер\n' +
    '3. Сделайте скриншот, где видно ваше сообщение и название беседы\n' +
    '4. Пришлите скриншоты сюда — мы проверим\n\n' +
    '<b>Награды</b>\n' +
    `${plugin ? '✅' : '🎁'} ${PROMO_PLUGIN} скринов — любой плагин из каталога\n` +
    `${order ? '✅' : '🛠'} ${PROMO_ORDER} скринов — плагин на заказ под ваш сервер\n\n` +
    `<b>Ваш прогресс:</b> ${progressBar(st.ok, goal)} ${Math.min(st.ok, PROMO_ORDER)}/${goal}\n` +
    (st.review ? `⏳ На проверке: ${st.review}\n` : '') +
    (st.refs ? `👥 По вашей ссылке пришло: ${st.refs}\n` : '') +
    (plugin?.status === 'ready' ? '\n🎉 <b>Награда ждёт!</b> Откройте любой плагин и нажмите «🎁 Забрать бесплатно».\n' : '') +
    (order?.status === 'ready' ? '\n🎉 <b>Следующий заказ — бесплатно!</b> Оформите заявку в «🛠 Плагин на заказ».\n' : '') +
    '\n<i>Один скрин — одна беседа или один человек. Беседа должна быть про Minecraft. ' +
    'Повторы, чужие скрины и спам не засчитываются.</i>';
  const kb = [];
  if (st.ok < PROMO_ORDER) {
    kb.push([btn('📋 Текст для рассылки', 'promo:text')]);
    kb.push([btn('📸 Отправить скриншоты', 'promo:send')]);
  }
  if (plugin?.status === 'ready') kb.push([appButton(env, '🎁 Выбрать плагин')]);
  if (order?.status === 'ready') kb.push([btn('🛠 Оформить бесплатный заказ', 'ord:new')]);
  kb.push([btn('🏠 Меню', 'home')]);
  return render(env, chatId, msg, image(env, 'promo'), caption, kb);
}

function promoText(env, uid) {
  return (
    'Плагины для серверов Minecraft PE / BE\n\n' +
    'Есть идея для сервера, но нет плагина под неё? Реализуем её и воплотим в готовый плагин.\n\n' +
    '— Плагины на заказ: экономика, приват, кейсы, ранги, мини-игры — любая механика под ваш сервер\n' +
    '— Сборки серверов: подберём и настроим плагины, чтобы сервер был готов к запуску\n' +
    '— Боты для VK, Telegram и Discord: управление сервером через RCON, онлайн, донат\n\n' +
    'Готовые плагины приходят сразу после оплаты. Всё на русском, правки 7 дней — бесплатно.\n\n' +
    (promoLink(env, uid) || `https://t.me/${env.BOT_USERNAME || ''}`)
  );
}

async function promoPrompt(env, chatId, uid) {
  const st = await promoStats(env, uid);
  if (st.ok >= PROMO_ORDER) return send(env, chatId, 'Вы уже получили все награды — спасибо! 🙌');
  await setState(env, uid, 'promo_shot');
  return send(env, chatId,
    `📸 <b>Присылайте скриншоты</b>\n${LINE}\nМожно по одному или сразу несколько (альбомом). ` +
    'На каждом должно быть видно ваше сообщение и название беседы.\n\nКогда закончите — нажмите «Готово».',
    { reply_markup: { inline_keyboard: [[btn('✅ Готово', 'promo:done')]] } });
}

async function onPromoMessage(msg, env) {
  const state = await getState(env, msg.from.id);
  if (state?.step !== 'promo_shot') return false;
  const chatId = msg.chat.id;
  const photo = msg.photo?.length ? msg.photo[msg.photo.length - 1] : null;
  const imgDoc = msg.document && /^image\//.test(msg.document.mime_type || '') ? msg.document : null;
  const file = photo || imgDoc;
  if (!file) {
    return done(send(env, chatId, 'Нужен скриншот (фото). Когда закончите — «Готово».',
      { reply_markup: { inline_keyboard: [[btn('✅ Готово', 'promo:done')]] } }));
  }
  return done(submitProof(env, msg.from, file, !!imgDoc, chatId));
}

async function submitProof(env, from, file, isDoc, chatId) {
  const dup = await env.DB.prepare('SELECT id FROM promo_proofs WHERE file_unique_id = ?').bind(file.file_unique_id || file.file_id).first();
  if (dup) return send(env, chatId, '⚠️ Этот скриншот уже отправлялся — он не засчитается повторно.');
  const st = await promoStats(env, from.id);
  if (st.ok >= PROMO_ORDER) return send(env, chatId, 'Вы уже получили все награды — спасибо! 🙌');
  if (st.review >= PROMO_MAX_PENDING) return send(env, chatId, `⏳ На проверке уже ${st.review} скринов. Дождитесь проверки и присылайте дальше.`);
  const r = await env.DB.prepare(
    "INSERT INTO promo_proofs (user_id, file_id, file_unique_id, is_doc, status, created_at) VALUES (?, ?, ?, ?, 'review', ?)",
  ).bind(from.id, file.file_id, file.file_unique_id || file.file_id, isDoc ? 1 : 0, now()).run();
  const id = r.meta.last_row_id;
  const caption =
    `📸 <b>Скрин за бесплатный плагин #${id}</b>\n` +
    `👤 ${userName(from)} · <code>${from.id}</code>\n` +
    `Засчитано: ${st.ok} · на проверке: ${st.review + 1} · по ссылке пришло: ${st.refs}\n\n` +
    '<i>Засчитывайте, если видно сообщение о магазине в беседе или переписке про Minecraft.</i>';
  const kb = { inline_keyboard: [[btn('✅ Засчитать', `pr_ok:${id}`), btn('❌ Отклонить', `pr_no:${id}`)]] };
  for (const a of adminIds(env)) {
    await tg(env, isDoc ? 'sendDocument' : 'sendPhoto', { chat_id: a, [isDoc ? 'document' : 'photo']: file.file_id, caption, parse_mode: 'HTML', reply_markup: kb });
  }
  return send(env, chatId, `✅ Скрин #${id} принят на проверку (на проверке: ${st.review + 1}).`);
}

async function decideProof(env, admin, id, approve) {
  const r = await env.DB.prepare("UPDATE promo_proofs SET status = ?, decided_by = ? WHERE id = ? AND status = 'review'")
    .bind(approve ? 'ok' : 'no', admin.id, id).run();
  const p = await env.DB.prepare('SELECT * FROM promo_proofs WHERE id = ?').bind(id).first();
  if (!p) return 'Скрин не найден.';
  if (!r.meta.changes) return `Скрин #${id} уже ${p.status === 'ok' ? 'засчитан' : 'отклонён'}.`;
  if (!approve) {
    await send(env, p.user_id,
      `❌ <b>Скрин #${id} не засчитан.</b>\n\nНе видно сообщения о магазине, беседа не про Minecraft или скрин повторяется. Пришлите другой.`,
      { reply_markup: { inline_keyboard: [[btn('🎁 Мой прогресс', 'promo')]] } });
    return `Скрин #${id} отклонён.`;
  }
  const st = await promoStats(env, p.user_id);
  let extra = '';
  for (const [kind, need] of [['plugin', PROMO_PLUGIN], ['order', PROMO_ORDER]]) {
    if (st.ok < need) continue;
    const ins = await env.DB.prepare(
      "INSERT OR IGNORE INTO promo_rewards (user_id, kind, status, created_at) VALUES (?, ?, 'ready', ?)",
    ).bind(p.user_id, kind, now()).run();
    if (!ins.meta.changes) continue;
    extra = kind === 'plugin'
      ? `\n\n🎉 <b>Вы собрали ${PROMO_PLUGIN} скринов — любой плагин ваш!</b>\nОткройте каталог, выберите плагин и нажмите «🎁 Забрать бесплатно».`
      : `\n\n🎉 <b>${PROMO_ORDER} скринов — следующий плагин на заказ бесплатно!</b>\nОформите заявку в «🛠 Плагин на заказ».`;
    for (const a of adminIds(env)) {
      await send(env, a, `🎁 <code>${p.user_id}</code> получил награду: ${kind === 'plugin' ? 'плагин из каталога' : 'плагин на заказ'}.`);
    }
  }
  const goal = st.ok <= PROMO_PLUGIN ? PROMO_PLUGIN : PROMO_ORDER;
  const kb = [];
  if (extra.includes('любой плагин')) kb.push([appButton(env, '🎁 Выбрать плагин')]);
  else if (extra) kb.push([btn('🛠 Оформить заказ', 'ord:new')]);
  kb.push([btn('🎁 Мой прогресс', 'promo')]);
  await send(env, p.user_id,
    `✅ Скрин #${id} засчитан: <b>${Math.min(st.ok, PROMO_ORDER)}/${goal}</b> ${progressBar(st.ok, goal)}${extra}`,
    { reply_markup: { inline_keyboard: kb } });
  return `Скрин #${id} засчитан (${st.ok}).`;
}

async function claimFreePlugin(env, user, p) {
  if (!p || !p.active || isService(p)) return 'Этот плагин нельзя забрать бесплатно.';
  if (await owns(env, user.id, p.id)) return 'Этот плагин уже у вас — выберите другой.';
  const reward = await promoReward(env, user.id, 'plugin');
  if (!reward) return 'Награды нет: соберите скриншоты в разделе «🎁 Бесплатный плагин».';
  const u = await env.DB.prepare("UPDATE promo_rewards SET status = 'used', product_id = ?, used_at = ? WHERE id = ? AND status = 'ready'")
    .bind(p.id, now(), reward.id).run();
  if (!u.meta.changes) return 'Награда уже использована.';
  await env.DB.prepare(
    `INSERT OR IGNORE INTO purchases (user_id, product_id, amount, charge_id, method, amount_kzt, created_at)
     VALUES (?, ?, 0, ?, 'promo', 0, ?)`,
  ).bind(user.id, p.id, `promo_${reward.id}`, now()).run();
  await send(env, user.id, `🎁 <b>Плагин «${esc(p.title)}» ваш!</b>\n\nСпасибо, что рассказали о нас. Файл ниже 👇 Он навсегда в «📦 Мои покупки».`);
  await sendFile(env, user.id, p);
  for (const a of adminIds(env)) await send(env, a, `🎁 ${userName(user)} · <code>${user.id}</code> забрал бесплатно «${esc(p.title)}».`);
  return true;
}

async function onPromoCallback(q, env, data, chatId, msg) {
  let m;
  if (data === 'promo') return void (await showPromo(env, chatId, msg, q.from));
  if (data === 'promo:text') {
    await send(env, chatId,
      '📋 <b>Скопируйте текст</b> (нажмите на него) и отправьте в беседу. В конце — ваша личная ссылка:');
    await send(env, chatId, `<code>${esc(promoText(env, q.from.id))}</code>`);
    return undefined;
  }
  if (data === 'promo:send') return void (await promoPrompt(env, chatId, q.from.id));
  if (data === 'promo:done') {
    const st = await getState(env, q.from.id);
    if (st?.step === 'promo_shot') await clearState(env, q.from.id);
    return void (await showPromo(env, chatId, null, q.from));
  }
  if ((m = /^free:(\d+)$/.exec(data))) {
    const r = await claimFreePlugin(env, q.from, await getProduct(env, Number(m[1])));
    return r === true ? undefined : r;
  }
  if ((m = /^pr_(ok|no):(\d+)$/.exec(data)) && isAdmin(env, q.from.id)) {
    const notice = await decideProof(env, q.from, Number(m[2]), m[1] === 'ok');
    if (msg) await tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: msg.message_id, reply_markup: { inline_keyboard: [] } });
    return notice;
  }
  return undefined;
}

async function onAdminPromoCommand(env, chatId, text) {
  if (/^\/promo\s+review$/i.test(text)) {
    const { results } = await env.DB.prepare("SELECT * FROM promo_proofs WHERE status = 'review' ORDER BY id LIMIT 10").all();
    if (!results.length) return send(env, chatId, 'Скринов на проверке нет.');
    for (const p of results) {
      await tg(env, p.is_doc ? 'sendDocument' : 'sendPhoto', {
        chat_id: chatId, [p.is_doc ? 'document' : 'photo']: p.file_id,
        caption: `📸 Скрин #${p.id} от <code>${p.user_id}</code>`, parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[btn('✅ Засчитать', `pr_ok:${p.id}`), btn('❌ Отклонить', `pr_no:${p.id}`)]] },
      });
    }
    return undefined;
  }
  const s = await env.DB.prepare(
    "SELECT SUM(status = 'review') AS review, SUM(status = 'ok') AS ok, SUM(status = 'no') AS no, COUNT(DISTINCT user_id) AS users FROM promo_proofs",
  ).first();
  const rw = await env.DB.prepare("SELECT kind, COUNT(*) AS n FROM promo_rewards GROUP BY kind").all();
  const rew = Object.fromEntries(rw.results.map((r) => [r.kind, r.n]));
  const refs = await env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE ref_by IS NOT NULL').first();
  return send(env, chatId,
    `🎁 <b>Бесплатный плагин за рассылку</b>\n${LINE}\n` +
    `Участников: <b>${s.users || 0}</b>\n` +
    `Скринов: ⏳ ${s.review || 0} на проверке · ✅ ${s.ok || 0} · ❌ ${s.no || 0}\n` +
    `Наград: плагинов ${rew.plugin || 0} · заказов ${rew.order || 0}\n` +
    `Пришло по личным ссылкам: ${refs.n}\n\n` +
    `${PROMO_PLUGIN} скринов — плагин из каталога, ${PROMO_ORDER} — плагин на заказ.\n` +
    '<code>/promo review</code> — прислать скрины на проверке ещё раз');
}
