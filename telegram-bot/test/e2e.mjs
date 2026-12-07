// Сквозной тест: запускает бота в `wrangler dev` с локальной D1 и поддельным Telegram API,
// прогоняет сценарий админа и покупателя и проверяет вызовы Bot API.
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createHash, createHmac } from 'node:crypto';
import assert from 'node:assert/strict';

const MOCK_PORT = 9931;
const BOT_PORT = 8931;
const SECRET = 'test-secret';
const ADMIN = 1001;
const BUYER = 2002;
const PERSIST = '.wrangler-test';
const CRYPTO_TOKEN = '12345:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };

// ── поддельный Telegram API ──
let calls = [];
let msgId = 1;
// ── поддельный Crypto Pay API ──
let cryptoCalls = [];
const cryptoStatus = {};
let nextInvoice = 100;
function cryptoMock(req, res) {
  const u = new URL(req.url, 'http://x');
  const method = u.pathname.split('/').pop();
  const params = Object.fromEntries(u.searchParams);
  cryptoCalls.push({ method, params, token: req.headers['crypto-pay-api-token'] });
  let result;
  if (method === 'createInvoice') {
    const id = nextInvoice++;
    result = { invoice_id: id, status: 'active', mini_app_invoice_url: `https://t.me/CryptoBot/app?startapp=invoice-${id}` };
  } else if (method === 'getInvoices') {
    result = { items: params.invoice_ids.split(',').map((id) => ({ invoice_id: Number(id), status: cryptoStatus[id] || 'active',
      paid_asset: 'USDT', paid_amount: '3.28' })) };
  } else if (method === 'getMe') {
    result = { app_id: 1, name: 'TestShop' };
  }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ ok: true, result }));
}
const mock = http.createServer((req, res) => {
  if (req.url.startsWith('/crypto/')) return cryptoMock(req, res);
  // Скачивание файла с серверов Telegram (обложки для мини-приложения)
  if (req.url.startsWith('/file/')) {
    calls.push({ method: 'FILE', params: { url: req.url } });
    res.setHeader('content-type', 'application/octet-stream');
    return res.end(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
  }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    let params;
    try { params = JSON.parse(body || '{}'); } catch { params = { raw: body }; }
    const entry = { method, params };
    calls.push(entry);
    res.setHeader('content-type', 'application/json');
    // Пользователь 3004 заблокировал бота
    if (method === 'copyMessage' && params.chat_id == 3004) {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }));
    }
    if (method === 'getFile') return res.end(JSON.stringify({ ok: true, result: { file_id: params.file_id, file_path: `photos/${params.file_id}.jpg` } }));
    if (method === 'createInvoiceLink') return res.end(JSON.stringify({ ok: true, result: `https://t.me/$invoice-${params.payload}` }));
    const result = { message_id: msgId++ };
    // Загрузка файла multipart: возвращаем file_id, как Telegram
    if (params.raw !== undefined && method === 'sendDocument') result.document = { file_id: `UPDOC_${result.message_id}` };
    if (params.raw !== undefined && method === 'sendPhoto') result.photo = [{ file_id: 's' }, { file_id: `UPPHOTO_${result.message_id}` }];
    // Как настоящий Telegram: на отправку фото возвращаем file_id (для картинок бота — TG_<имя>)
    const media = params.photo ?? params.media?.media;
    if (typeof media === 'string') {
      const m = /\/(\w+)\.jpg/.exec(media);
      result.photo = [{ file_id: 'small' }, { file_id: m ? `TG_${m[1]}` : media }];
    }
    entry.result = result;
    res.end(JSON.stringify({ ok: true, result }));
  });
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ── локальная база и запуск воркера ──
rmSync(PERSIST, { recursive: true, force: true });
execFileSync('npx', ['wrangler', 'd1', 'execute', 'mc-plugin-shop', '--local', '--persist-to', PERSIST, '--file=schema.sql'],
  { env, stdio: 'ignore' });
const worker = spawn('npx', ['wrangler', 'dev', '--port', String(BOT_PORT), '--persist-to', PERSIST, '--test-scheduled',
  '--var', 'BROADCAST_BATCH:1',
  '--var', `TG_API:http://127.0.0.1:${MOCK_PORT}`, '--var', 'BOT_TOKEN:123:TEST',
  '--var', `WEBHOOK_SECRET:${SECRET}`, '--var', `ADMIN_IDS:${ADMIN}`, '--var', 'BOT_USERNAME:test_shop_bot', '--var', 'SUPPORT_CONTACT:@support_test',
  '--var', `CRYPTO_PAY_TOKEN:${CRYPTO_TOKEN}`, '--var', `CRYPTO_PAY_API:http://127.0.0.1:${MOCK_PORT}/crypto`],
  { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let log = '';
worker.stdout.on('data', (d) => (log += d));
worker.stderr.on('data', (d) => (log += d));

async function waitReady() {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`http://127.0.0.1:${BOT_PORT}/`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('worker did not start:\n' + log);
}

let updateId = 1;
async function update(u, secret = SECRET) {
  calls = [];
  const r = await fetch(`http://127.0.0.1:${BOT_PORT}/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify({ update_id: updateId++, ...u }),
  });
  return r.status;
}
const user = (id) => ({ id, first_name: id === ADMIN ? 'Admin' : 'Steve', username: id === ADMIN ? 'admin' : 'steve' });
const text = (from, t) => update({ message: { message_id: 1, from: user(from), chat: { id: from, type: 'private' }, text: t } });
const doc = (from) => update({ message: { message_id: 1, from: user(from), chat: { id: from, type: 'private' },
  document: { file_id: 'FILE_ABC', file_name: 'SuperShop.phar' } } });
// Нажатие кнопки под сообщением с картинкой (как в новом интерфейсе) или под обычным текстом
const click = (from, data, { photo = true } = {}) => update({ callback_query: { id: 'cb' + updateId, from: user(from), data,
  message: { message_id: 50, chat: { id: from, type: 'private' }, ...(photo ? { photo: [{ file_id: 'X' }] } : { text: 'old' }) } } });
const photoMsg = (from, fileId) => update({ message: { message_id: 1, from: user(from), chat: { id: from, type: 'private' },
  photo: [{ file_id: fileId + '_small' }, { file_id: fileId }] } });
// Последний показанный «экран» (сообщение с картинкой)
function screen() {
  const c = [...calls].reverse().find((x) => x.method === 'editMessageMedia' || x.method === 'sendPhoto');
  assert.ok(c, 'no screen rendered');
  const p = c.params;
  return { method: c.method, photo: p.media?.media ?? p.photo, caption: p.media?.caption ?? p.caption,
    kb: p.reply_markup.inline_keyboard, data: p.reply_markup.inline_keyboard.flat().map((b) => b.callback_data || b.url || b.web_app?.url) };
}
// Картинка бота: по ссылке (первый показ) или из кэша file_id (повторные)
const isImg = (photo, name) => photo.includes(`/${name}.jpg?v=`) || photo === `TG_${name}`;
const visible = (html) => html.replace(/<[^>]+>/g, '').replace(/&(lt|gt|amp);/g, '_').length;
const call = (m) => calls.find((c) => c.method === m);
const texts = () => calls.map((c) => c.params.text || c.params.caption || c.params.media?.caption).filter(Boolean).join('\n---\n');

let passed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('✔', name); }
  catch (e) { console.log('✘', name, '\n', e.message, '\n calls:', JSON.stringify(calls, null, 1)); throw e; }
}

try {
  await waitReady();
  const LONG_DESC = 'Магазин <для> сервера. ' + 'Очень подробное описание плагина. '.repeat(40);

  await step('webhook rejects wrong secret', async () => {
    assert.equal(await update({ message: {} }, 'wrong'), 403);
  });

  await step('images are served as static assets', async () => {
    for (const name of ['banner', 'pe', 'bedrock', 'avatar', 'order', 'about']) {
      const r = await fetch(`http://127.0.0.1:${BOT_PORT}/${name}.jpg?v=1`);
      assert.equal(r.status, 200, name);
      assert.match(r.headers.get('content-type'), /image\/jpeg/);
    }
  });

  await step('/start removes old keyboard and shows banner menu', async () => {
    await text(BUYER, '/start');
    assert.equal(call('sendMessage').params.reply_markup.remove_keyboard, true);
    assert.ok(call('deleteMessage'));
    const s = screen();
    assert.equal(s.method, 'sendPhoto');
    assert.match(s.photo, /\/banner\.jpg\?v=\d+$/); // первый показ — по ссылке
    assert.match(s.caption, /Привет, <b>Steve<\/b>/);
    assert.doesNotMatch(s.caption, /В каталоге: <b>/);
    assert.match(s.data[0], /\/app$/); // главная кнопка — каталог-приложение
    assert.equal(s.kb[0][0].text, '🛒 Открыть каталог');
    assert.ok(!s.data.some((d) => /^cat:/.test(d))); // старых разделов в меню нет
    assert.deepEqual(s.data.slice(1), ['promo', 'order', 'my', 'about', 'help']);
  });

  await step('navigation edits the same photo message', async () => {
    await click(BUYER, 'cat:pe:0');
    const s = screen();
    assert.equal(s.method, 'editMessageMedia');
    assert.ok(isImg(s.photo, 'pe'));
    assert.match(s.caption, /пусто/);
    assert.equal(call('editMessageMedia').params.message_id, 50);
  });

  await step('buttons under old text messages open a new screen', async () => {
    await click(BUYER, 'home', { photo: false });
    assert.equal(screen().method, 'sendPhoto');
  });

  await step('bot images are reused by Telegram file_id after first send', async () => {
    await click(BUYER, 'home');
    assert.equal(screen().photo, 'TG_banner');
    await click(BUYER, 'cat:pe:0');
    assert.equal(screen().photo, 'TG_pe');
  });

  await step('old bottom-keyboard buttons still work', async () => {
    await text(BUYER, '🛒 Каталог');
    assert.match(screen().caption, /Открыть каталог|поиск, категории/);
  });

  await step('non-admin cannot use /add', async () => {
    await text(BUYER, '/add');
    assert.doesNotMatch(texts(), /Шаг/);
    assert.match(screen().caption, /Открыть каталог|поиск, категории/);
  });

  await step('admin adds a plugin with the wizard', async () => {
    await text(ADMIN, '/add'); assert.match(texts(), /Шаг 1\/7/);
    await text(ADMIN, 'not a file'); assert.match(texts(), /Нужен файл/);
    await doc(ADMIN); assert.match(texts(), /Шаг 2\/7/);
    await text(ADMIN, 'SuperShop'); assert.match(texts(), /Шаг 3\/7/);
    await text(ADMIN, LONG_DESC.trim()); assert.match(texts(), /Шаг 4\/7/);
    await click(ADMIN, 'ap:pe'); assert.match(texts(), /Шаг 5\/7/);
    await text(ADMIN, '1.0'); assert.match(texts(), /Шаг 6\/7/);
    await text(ADMIN, 'abc'); assert.match(texts(), /целое число/);
    await text(ADMIN, '50'); assert.match(texts(), /Шаг 7\/7/);
    await text(ADMIN, 'картинки нет'); assert.match(texts(), /Пришлите картинку/);
    await text(ADMIN, '-');
    assert.match(texts(), /ID <b>1<\/b>/);
    assert.match(texts(), /t\.me\/test_shop_bot\?start=p_1/);
    const s = screen();
    assert.match(s.caption, /SuperShop/);
    assert.match(s.caption, /Магазин &lt;для&gt; сервера/); // HTML экранирован
  });

  await step('catalog lists plugin for PE and all, not Bedrock', async () => {
    await click(BUYER, 'cat:pe:0');
    assert.equal(screen().kb[0][0].text, '🆕 SuperShop · 50 ⭐');
    assert.match(screen().caption, /Плагинов: <b>1<\/b>/);
    await click(BUYER, 'cat:all:0');
    assert.equal(screen().kb[0][0].callback_data, 'p:1:all:0');
    await click(BUYER, 'cat:bedrock:0');
    assert.match(screen().caption, /пусто/);
  });

  await step('product card: layout, caption limit, buttons', async () => {
    await click(BUYER, 'p:1:pe:0');
    const s = screen();
    assert.ok(isImg(s.photo, 'pe')); // без своей картинки — обложка раздела
    assert.match(s.caption, /Версия: <b>1\.0<\/b>/);
    assert.match(s.caption, /<blockquote expandable>/);
    assert.ok(visible(s.caption) <= 1024, `caption too long: ${visible(s.caption)}`);
    assert.deepEqual(s.data.slice(0, 2), ['buy:1', 'desc:1']);
    assert.match(s.data[2], /\/app$/);
    assert.equal(s.data[3], 'home');
  });

  await step('full description opens and closes', async () => {
    await click(BUYER, 'desc:1');
    assert.ok(call('sendMessage').params.text.includes(LONG_DESC.trim().replace('<для>', '&lt;для&gt;')));
    await click(BUYER, 'close', { photo: false });
    assert.equal(call('deleteMessage').params.message_id, 50);
  });

  await step('buy sends a Stars invoice with picture', async () => {
    await click(BUYER, 'buy:1');
    const inv = call('sendInvoice').params;
    assert.equal(inv.currency, 'XTR');
    assert.equal(inv.payload, 'p:1');
    assert.deepEqual(inv.prices, [{ label: 'SuperShop', amount: 50 }]);
    assert.equal(inv.provider_token, undefined);
    assert.match(inv.photo_url, /\/pe\.jpg/);
  });

  const pre = (amount) => update({ pre_checkout_query: { id: 'pcq', from: user(BUYER), currency: 'XTR', total_amount: amount, invoice_payload: 'p:1' } });

  await step('pre-checkout rejects wrong amount, accepts right one', async () => {
    await pre(40);
    assert.equal(call('answerPreCheckoutQuery').params.ok, false);
    await pre(50);
    assert.equal(call('answerPreCheckoutQuery').params.ok, true);
  });

  const paid = () => update({ message: { message_id: 7, from: user(BUYER), chat: { id: BUYER, type: 'private' },
    successful_payment: { currency: 'XTR', total_amount: 50, invoice_payload: 'p:1', telegram_payment_charge_id: 'CHARGE_1' } } });

  await step('successful payment delivers file with install hint and notifies admin', async () => {
    assert.equal(await paid(), 200);
    const d = call('sendDocument').params;
    assert.equal(d.document, 'FILE_ABC');
    assert.match(d.caption, /plugins/);
    assert.ok(calls.some((c) => c.method === 'sendMessage' && c.params.chat_id == BUYER && /Спасибо за покупку/.test(c.params.text)));
    assert.ok(calls.some((c) => c.method === 'sendMessage' && c.params.chat_id == ADMIN && /Новая продажа/.test(c.params.text)));
  });

  await step('duplicate payment update does not double-count', async () => {
    await paid();
    assert.ok(!calls.some((c) => c.params.chat_id == ADMIN));
    await text(ADMIN, '/stats');
    assert.match(texts(), /Всего: <b>1<\/b> · 50 ⭐/);
  });

  await step('owned plugin: no second purchase, download works', async () => {
    await pre(50);
    assert.equal(call('answerPreCheckoutQuery').params.ok, false);
    await click(BUYER, 'buy:1');
    assert.ok(!call('sendInvoice'));
    assert.equal(call('answerCallbackQuery').params.show_alert, true);
    await click(BUYER, 'p:1:pe:0');
    assert.equal(screen().data[0], 'dl:1');
    assert.match(screen().caption, /уже у вас/);
    assert.match(screen().caption, /Купили: <b>1<\/b> раз/);
    await click(BUYER, 'cat:pe:0');
    assert.equal(screen().kb[0][0].text, '✅ SuperShop · 50 ⭐');
    await click(BUYER, 'dl:1');
    assert.equal(call('sendDocument').params.document, 'FILE_ABC');
    await text(BUYER, '/my');
    assert.equal(screen().data[0], 'dl:1');
    await click(BUYER, 'my');
    assert.equal(screen().method, 'editMessageMedia');
  });

  await step('stranger cannot download', async () => {
    await click(3003, 'dl:1');
    assert.ok(!call('sendDocument'));
    assert.equal(call('answerCallbackQuery').params.show_alert, true);
  });

  await step('admin edits, sets photo, updates file, hides', async () => {
    await text(ADMIN, '/set 1 price 70'); assert.match(texts(), /обновлено/);
    await text(ADMIN, '/set 1 price -5'); assert.match(texts(), /Неверное значение/);
    await text(ADMIN, '/set 1 platform both'); assert.match(texts(), /обновлено/);
    await click(BUYER, 'cat:bedrock:0');
    assert.equal(screen().kb[0][0].text, '✅ SuperShop · 70 ⭐');
    await text(ADMIN, '/photo 1');
    await photoMsg(ADMIN, 'PHOTO_X');
    assert.equal(screen().photo, 'PHOTO_X');
    await click(BUYER, 'p:1:all:0');
    assert.equal(screen().photo, 'PHOTO_X');
    await text(ADMIN, '/photo 1');
    await text(ADMIN, '-');
    assert.ok(isImg(screen().photo, 'banner')); // платформа both → общий баннер
    await text(ADMIN, '/update 1');
    await update({ message: { message_id: 1, from: user(ADMIN), chat: { id: ADMIN, type: 'private' }, document: { file_id: 'FILE_V2', file_name: 'x.phar' } } });
    await click(BUYER, 'dl:1');
    assert.equal(call('sendDocument').params.document, 'FILE_V2');
    await text(ADMIN, '/products'); assert.match(texts(), /#1<\/b> SuperShop[\s\S]*продаж: 1/);
    await text(ADMIN, '/hide 1');
    await click(BUYER, 'cat:all:0');
    assert.match(screen().caption, /пусто/);
    await text(ADMIN, '/show 1');
  });

  await step('about screen builds trust, no reviews', async () => {
    await click(BUYER, 'home');
    assert.ok(screen().data.includes('about'));
    await click(BUYER, 'about');
    const s = screen();
    assert.ok(isImg(s.photo, 'about'));
    assert.match(s.caption, /опытных разработчиков/);
    assert.match(s.caption, /вернём деньги/);
    assert.match(s.caption, /правки 7 дней/);
    assert.doesNotMatch(s.caption, /отзыв/i);
    assert.ok(visible(s.caption) <= 1024, `caption too long: ${visible(s.caption)}`);
    assert.ok(s.data.some((d) => /\/app\?support=1$/.test(d)));
    await text(BUYER, '/about');
    assert.match(screen().caption, /О магазине/);
  });

  await step('help and terms screens', async () => {
    await click(BUYER, 'help');
    assert.match(screen().caption, /Как купить плагин/);
    assert.ok(screen().data.includes('sup:write'));
    await click(BUYER, 'terms');
    assert.match(screen().caption, /Условия продажи/);
    await text(BUYER, '/paysupport');
    assert.match(screen().caption, /Как купить плагин/);
  });

  await step('refund via Stars', async () => {
    await text(ADMIN, '/sales'); assert.match(texts(), /CHARGE_1/);
    await text(ADMIN, '/refund CHARGE_1');
    assert.deepEqual(call('refundStarPayment').params, { user_id: BUYER, telegram_payment_charge_id: 'CHARGE_1' });
    await click(BUYER, 'dl:1');
    assert.ok(!call('sendDocument'));
    await text(ADMIN, '/refund CHARGE_1'); assert.match(texts(), /уже возвращён/);
  });

  await step('kaspi: hidden until configured, then shown on card', async () => {
    await click(BUYER, 'p:1:all:0');
    assert.ok(!screen().data.some((d) => d?.startsWith('kp:')));
    await text(ADMIN, '/kaspi'); assert.match(texts(), /выключена/);
    await text(ADMIN, '/kaspi on'); assert.match(texts(), /нет QR-кода/);
    await text(ADMIN, '/kaspi rate 10');
    await click(BUYER, 'p:1:all:0');
    assert.ok(!screen().data.includes('kp:1')); // без QR в режиме qr оплата не показывается
    await text(ADMIN, '/kaspi qr');
    await photoMsg(ADMIN, 'QR_IMG');
    assert.match(texts(), /🟢 включена/);
    assert.match(texts(), /1 ⭐ = 10 ₸/);
    await click(BUYER, 'p:1:all:0');
    assert.match(screen().caption, /В тенге: <b>700 ₸<\/b>/); // 70 ⭐ × 10
    assert.equal(screen().kb[1][0].text, '💳 Kaspi · 700 ₸');
    await text(ADMIN, '/set 1 kzt 1500');
    await click(BUYER, 'p:1:all:0');
    assert.match(screen().caption, /В тенге: <b>1 500 ₸<\/b>/);
    await click(BUYER, 'home');
    assert.doesNotMatch(screen().caption, /Оплата:/); // способы оплаты в меню не перечисляем
  });

  await step('kaspi qr mode: QR, receipt, admin approves, file delivered', async () => {
    await click(BUYER, 'kp:1');
    const qr = call('sendPhoto').params;
    assert.equal(qr.photo, 'QR_IMG');
    assert.match(qr.caption, /1 500 ₸/);
    assert.deepEqual(qr.reply_markup.inline_keyboard, [[{ text: '✖️ Отменить оплату', callback_data: 'kp:cancel' }]]);
    await text(BUYER, 'я оплатил'); assert.match(texts(), /скриншот или PDF/);
    await photoMsg(BUYER, 'RECEIPT');
    assert.ok(calls.some((c) => c.params.chat_id == BUYER && /Чек получен/.test(c.params.text)));
    const adm = calls.find((c) => c.method === 'sendPhoto' && c.params.chat_id == ADMIN).params;
    assert.equal(adm.photo, 'RECEIPT');
    assert.match(adm.caption, /Оплата Kaspi #1/);
    assert.match(adm.caption, /подделать/);
    assert.deepEqual(adm.reply_markup.inline_keyboard[0].map((b) => b.callback_data), ['kpa:1', 'kpr:1']);
    await click(BUYER, 'kp:1');
    assert.match(call('answerCallbackQuery').params.text, /уже на проверке/);
    await click(3003, 'kpa:1'); // не админ
    assert.ok(!call('sendDocument'));
    await click(ADMIN, 'kpa:1');
    assert.equal(call('sendDocument').params.chat_id, BUYER);
    assert.equal(call('sendDocument').params.document, 'FILE_V2');
    assert.ok(calls.some((c) => c.params.chat_id == BUYER && /Оплата подтверждена/.test(c.params.text)));
    assert.ok(call('editMessageReplyMarkup'));
    await click(ADMIN, 'kpa:1');
    assert.match(call('answerCallbackQuery').params.text, /уже обработана/);
    assert.ok(!call('sendDocument'));
    await click(BUYER, 'p:1:all:0');
    assert.equal(screen().data[0], 'dl:1');
  });

  await step('kaspi: stats, sales and manual refund', async () => {
    await text(ADMIN, '/stats'); assert.match(texts(), /Всего: <b>1<\/b> · 0 ⭐ \+ 1 500 ₸/);
    await text(ADMIN, '/sales'); assert.match(texts(), /💳 1 500 ₸/); assert.match(texts(), /kaspi_1/);
    await text(ADMIN, '/refund kaspi_1');
    assert.ok(!call('refundStarPayment'));
    assert.match(texts(), /Верните 1 500 ₸/);
    assert.ok(calls.some((c) => c.params.chat_id == BUYER && /вернутся на ваш Kaspi/.test(c.params.text)));
  });

  await step('kaspi invoice mode: phone, admin list, reject', async () => {
    await text(ADMIN, '/kaspi mode invoice');
    await click(BUYER, 'kp:1');
    const ask = call('sendMessage').params;
    assert.equal(ask.reply_markup.keyboard[0][0].request_contact, true);
    await text(BUYER, '123'); assert.match(texts(), /Не похоже/);
    await update({ message: { message_id: 1, from: user(BUYER), chat: { id: BUYER, type: 'private' },
      contact: { phone_number: '87771234567', user_id: BUYER } } });
    const adm = calls.find((c) => c.params.chat_id == ADMIN).params;
    assert.match(adm.text, /\+7 777 123 45 67/);
    assert.match(adm.text, /Kaspi Pay/);
    assert.ok(calls.some((c) => c.params.chat_id == BUYER && /Заявка #2 принята/.test(c.params.text) && c.params.reply_markup.remove_keyboard));
    await text(ADMIN, '/kaspi list'); assert.match(texts(), /#2<\/b> SuperShop — 1 500 ₸/);
    await text(ADMIN, '/kaspi no 2');
    assert.ok(calls.some((c) => c.params.chat_id == BUYER && /не подтверждена/.test(c.params.text)));
    await text(ADMIN, '/kaspi no 2'); assert.match(texts(), /уже обработана/);
  });

  await step('kaspi: cancel and turning off', async () => {
    await click(BUYER, 'kp:1');
    await text(BUYER, '✖️ Отмена'); assert.match(texts(), /Оплата отменена/);
    await text(BUYER, 'просто текст');
    assert.match(screen().caption, /Открыть каталог|поиск, категории/);
    await text(ADMIN, '/kaspi mode qr');
    await click(BUYER, 'kp:1');
    await click(BUYER, 'kp:cancel');
    assert.ok(call('deleteMessage'));
    await text(ADMIN, '/kaspi mode card'); assert.match(texts(), /не указана карта/);
    await text(ADMIN, '/kaspi card 1234'); assert.match(texts(), /16 цифр/);
    await text(ADMIN, '/kaspi card 4400 4300 0000 0001'); assert.match(texts(), /🟢 включена/); assert.match(texts(), /4400 •••• •••• 0001/);
    await text(ADMIN, '/kaspi rate 8'); assert.match(texts(), /2 000 ₸ ≈ 250 ⭐/);
    await click(BUYER, 'kp:1');
    const card = call('sendMessage').params;
    assert.match(card.text, /<code>4400 4300 0000 0001<\/code>/);
    assert.match(card.text, /1 500 ₸/);
    await update({ message: { message_id: 1, from: user(BUYER), chat: { id: BUYER, type: 'private' },
      document: { file_id: 'RECEIPT_PDF', file_name: 'check.pdf' } } });
    assert.equal(calls.find((c) => c.method === 'sendDocument' && c.params.chat_id == ADMIN).params.document, 'RECEIPT_PDF');
    await text(ADMIN, '/kaspi no 3');
    await text(ADMIN, '/kaspi mode qr');
    await text(ADMIN, '/kaspi rate 10');
    await text(ADMIN, '/kaspi off');
    await click(BUYER, 'p:1:all:0');
    assert.ok(!screen().data.includes('kp:1'));
    await click(BUYER, 'kp:1');
    assert.match(call('answerCallbackQuery').params.text, /недоступна/);
  });

  const cryptoHook = (body, sign = true) => fetch(`http://127.0.0.1:${BOT_PORT}/crypto-webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'crypto-pay-api-signature': sign
      ? createHmac('sha256', createHash('sha256').update(CRYPTO_TOKEN).digest()).update(body).digest('hex') : 'deadbeef' },
    body,
  }).then((r) => r.status);

  await step('crypto: invoice in KZT, check button, signed webhook delivers file', async () => {
    calls = [];
    await click(BUYER, 'p:1:all:0');
    assert.ok(screen().data.includes('cr:1'));
    assert.ok(screen().kb.flat().some((b) => b.text === '🪙 Криптой · 1 500 ₸'));
    cryptoCalls = [];
    await click(BUYER, 'cr:1');
    const ci = cryptoCalls.find((c) => c.method === 'createInvoice');
    assert.equal(ci.token, CRYPTO_TOKEN);
    assert.equal(ci.params.currency_type, 'fiat');
    assert.equal(ci.params.fiat, 'KZT');
    assert.equal(ci.params.amount, '1500');
    assert.equal(ci.params.payload, `p:1:${BUYER}`);
    assert.equal(ci.params.paid_btn_url, 'https://t.me/test_shop_bot');
    const kb = call('sendMessage').params.reply_markup.inline_keyboard;
    assert.equal(kb[0][0].url, 'https://t.me/CryptoBot/app?startapp=invoice-100');
    assert.equal(kb[1][0].callback_data, 'crc:100');
    cryptoCalls = [];
    await click(BUYER, 'cr:1'); // тот же счёт, без нового createInvoice
    assert.ok(!cryptoCalls.some((c) => c.method === 'createInvoice'));
    assert.equal(call('sendMessage').params.reply_markup.inline_keyboard[1][0].callback_data, 'crc:100');
    await click(BUYER, 'crc:100');
    assert.match(call('answerCallbackQuery').params.text, /ещё не поступила/);
    await click(3003, 'crc:100');
    assert.match(call('answerCallbackQuery').params.text, /не найден/);
    const body = JSON.stringify({ update_id: 1, update_type: 'invoice_paid', request_date: new Date().toISOString(),
      payload: { invoice_id: 100, status: 'paid', paid_asset: 'USDT', paid_amount: '3.28', payload: `p:1:${BUYER}` } });
    calls = [];
    assert.equal(await cryptoHook(body, false), 401);
    assert.equal(calls.length, 0);
    assert.equal(await cryptoHook(body), 200);
    assert.equal(call('sendDocument').params.chat_id, BUYER);
    assert.ok(calls.some((c) => c.params.chat_id == ADMIN && /Новая продажа/.test(c.params.text) && /3\.28 USDT/.test(c.params.text)));
    calls = [];
    assert.equal(await cryptoHook(body), 200); // повтор не дублирует
    assert.equal(calls.length, 0);
    await click(BUYER, 'crc:100');
    assert.match(call('answerCallbackQuery').params.text, /уже оплачен/);
    await click(BUYER, 'p:1:all:0');
    assert.equal(screen().data[0], 'dl:1');
    await text(ADMIN, '/sales'); assert.match(texts(), /🪙 1 500 ₸/);
    await text(ADMIN, '/refund crypto_100'); assert.match(texts(), /через @CryptoBot/);
  });

  await step('crypto: "I paid" button confirms via getInvoices; admin commands', async () => {
    await click(BUYER, 'cr:1');
    assert.equal(call('sendMessage').params.reply_markup.inline_keyboard[1][0].callback_data, 'crc:101');
    cryptoStatus['101'] = 'paid';
    await click(BUYER, 'crc:101');
    assert.equal(call('sendDocument').params.chat_id, BUYER);
    await text(ADMIN, '/crypto');
    assert.match(texts(), /🟢 включена/);
    assert.match(texts(), /\/crypto-webhook/);
    await text(ADMIN, '/crypto test'); assert.match(texts(), /TestShop/);
    await text(ADMIN, '/crypto assets usdt, ton');
    assert.match(texts(), /Монеты: USDT, TON/);
    await text(ADMIN, '/refund crypto_101');
    await text(ADMIN, '/crypto off');
    await click(BUYER, 'p:1:all:0');
    assert.ok(!screen().data.includes('cr:1'));
    await click(BUYER, 'cr:1');
    assert.match(call('answerCallbackQuery').params.text, /недоступна/);
    await text(ADMIN, '/crypto on');
    await text(ADMIN, '/crypto assets all');
  });

  await step('custom order: info screen and menu button', async () => {
    await click(BUYER, 'home');
    assert.ok(screen().data.includes('order'));
    await click(BUYER, 'order');
    assert.ok(isImg(screen().photo, 'order'));
    assert.match(screen().caption, /Плагин на заказ/);
    await text(BUYER, '/order');
    assert.match(screen().caption, /Как это работает/);
  });

  await step('custom order: form wizard with validation', async () => {
    await click(BUYER, 'ord:new');
    assert.match(texts(), /Шаг 1\/6/);
    assert.ok(JSON.stringify(call('sendMessage').params.reply_markup).includes('ord:core:pm5'));
    await text(BUYER, 'просто текст'); assert.match(texts(), /кнопкой выше/);
    await click(BUYER, 'ord:core:pm5', { photo: false }); assert.match(texts(), /Шаг 2\/6/);
    assert.ok(call('editMessageText'));
    await click(BUYER, 'ord:ver:skip', { photo: false }); assert.match(texts(), /Шаг 3\/6/);
    await text(BUYER, 'Кейсы с донатом'); assert.match(texts(), /Шаг 4\/6/);
    await text(BUYER, 'коротко'); assert.match(texts(), /подробнее/);
    await update({ message: { message_id: 1, from: user(BUYER), chat: { id: BUYER, type: 'private' },
      photo: [{ file_id: 's' }, { file_id: 'SCREENSHOT' }], caption: 'Кейсы открываются за монеты, внутри случайные предметы. Команда /case.' } });
    assert.match(texts(), /Шаг 5\/6/);
    await click(BUYER, 'ord:bud:b2', { photo: false }); assert.match(texts(), /Шаг 6\/6/);
    await click(BUYER, 'ord:dl:d2', { photo: false });
    const t = texts();
    assert.match(t, /Проверьте заявку/);
    assert.match(t, /PocketMine-MP 5/);
    assert.match(t, /100–300/);
    assert.match(t, /Вложение: есть/);
  });

  await step('custom order: submit notifies admin with attachment', async () => {
    await click(BUYER, 'ord:send', { photo: false });
    assert.match(texts(), /Заявка #1 отправлена/);
    const adminMsg = calls.find((c) => c.method === 'sendMessage' && c.params.chat_id == ADMIN);
    assert.match(adminMsg.params.text, /Новый заказ #1/);
    assert.match(adminMsg.params.text, /@steve/);
    assert.deepEqual(adminMsg.params.reply_markup.inline_keyboard[0].map((b) => b.callback_data), ['ord_a:1', 'ord_r:1']);
    assert.equal(call('sendPhoto').params.photo, 'SCREENSHOT');
    await text(BUYER, 'после заявки'); // анкета закрыта — обычное меню
    assert.match(screen().caption, /Открыть каталог|поиск, категории/);
  });

  await step('custom order: admin accepts, chats, invoices', async () => {
    await click(ADMIN, 'ord_a:1', { photo: false });
    assert.ok(calls.some((c) => c.params.chat_id == BUYER && /Заказ #1 принят/.test(c.params.text)));
    assert.ok(call('editMessageReplyMarkup'));
    await text(ADMIN, '/orders'); assert.match(texts(), /#1<\/b> Кейсы с донатом/);
    await text(ADMIN, '/order 1'); assert.match(texts(), /Принят/); assert.equal(call('sendPhoto').params.photo, 'SCREENSHOT');
    await text(ADMIN, '/reply 1 Сколько предметов в кейсе?');
    assert.ok(calls.some((c) => c.params.chat_id == BUYER && /Сколько предметов/.test(c.params.text)));
    await click(BUYER, 'ord:msg:1', { photo: false });
    await text(BUYER, 'Штук 10');
    assert.ok(calls.some((c) => c.params.chat_id == ADMIN && /Сообщение по заказу #1/.test(c.params.text) && /Штук 10/.test(c.params.text)));
    await text(ADMIN, '/invoice 1 300');
    const inv = call('sendInvoice').params;
    assert.equal(inv.chat_id, BUYER);
    assert.equal(inv.payload, 'o:1');
    assert.deepEqual(inv.prices, [{ label: 'Заказ #1', amount: 300 }]);
    await click(BUYER, 'ord:my');
    assert.match(screen().caption, /Ожидает оплаты · 300 ⭐/);
    assert.ok(screen().data.includes('ord:pay:1'));
    await click(BUYER, 'ord:pay:1');
    assert.equal(call('sendInvoice').params.payload, 'o:1');
  });

  const orderPre = (amount, from = BUYER) => update({ pre_checkout_query: { id: 'pcq2', from: user(from), currency: 'XTR', total_amount: amount, invoice_payload: 'o:1' } });
  const orderPaidUpd = () => update({ message: { message_id: 9, from: user(BUYER), chat: { id: BUYER, type: 'private' },
    successful_payment: { currency: 'XTR', total_amount: 300, invoice_payload: 'o:1', telegram_payment_charge_id: 'ORDER_CHARGE' } } });

  await step('custom order: payment, delivery, refund', async () => {
    await orderPre(200); assert.equal(call('answerPreCheckoutQuery').params.ok, false);
    await orderPre(300, 3003); assert.equal(call('answerPreCheckoutQuery').params.ok, false);
    await orderPre(300); assert.equal(call('answerPreCheckoutQuery').params.ok, true);
    await orderPaidUpd();
    assert.ok(calls.some((c) => c.params.chat_id == ADMIN && /Оплачен заказ #1/.test(c.params.text)));
    assert.ok(calls.some((c) => c.params.chat_id == BUYER && /Оплата получена/.test(c.params.text)));
    await orderPaidUpd();
    assert.equal(calls.filter((c) => c.method === 'sendMessage').length, 0); // повтор не дублирует
    await text(ADMIN, '/deliver 1');
    await update({ message: { message_id: 1, from: user(ADMIN), chat: { id: ADMIN, type: 'private' }, document: { file_id: 'ORDER_FILE', file_name: 'Cases.phar' } } });
    const d = call('sendDocument').params;
    assert.equal(d.chat_id, BUYER);
    assert.equal(d.document, 'ORDER_FILE');
    assert.match(d.caption, /Ваш плагин готов/);
    await click(BUYER, 'ord:my');
    assert.match(screen().caption, /Готов/);
    await text(ADMIN, '/refund ORDER_CHARGE');
    assert.deepEqual(call('refundStarPayment').params, { user_id: BUYER, telegram_payment_charge_id: 'ORDER_CHARGE' });
  });

  await step('custom order: pay via Kaspi', async () => {
    await click(BUYER, 'ord:new');
    await click(BUYER, 'ord:core:pm5', { photo: false });
    await click(BUYER, 'ord:ver:skip', { photo: false });
    await text(BUYER, 'Таймер рестарта');
    await text(BUYER, 'Нужен таймер рестарта сервера с предупреждениями в чат.');
    await click(BUYER, 'ord:bud:b1', { photo: false });
    await click(BUYER, 'ord:dl:d1', { photo: false });
    await click(BUYER, 'ord:send', { photo: false });
    assert.match(texts(), /Заявка #2 отправлена/);
    await text(ADMIN, '/kaspi on');
    await text(ADMIN, '/invoice 2 100');
    let m = calls.find((c) => c.params.chat_id == BUYER && /Цена заказа #2/.test(c.params.text)).params;
    assert.match(m.text, /или <b>1 000 ₸<\/b>/);
    assert.equal(m.reply_markup.inline_keyboard[0][0].callback_data, 'kpo:2');
    assert.equal(m.reply_markup.inline_keyboard[1][0].callback_data, 'cro:2');
    await text(ADMIN, '/invoice 2 100 2500');
    m = calls.find((c) => c.params.chat_id == BUYER && /Цена заказа #2/.test(c.params.text)).params;
    assert.match(m.text, /2 500 ₸/);
    assert.equal(call('sendInvoice').params.payload, 'o:2');
    await click(BUYER, 'ord:my');
    assert.ok(screen().data.includes('kpo:2'));
    await click(3003, 'kpo:2');
    assert.match(call('answerCallbackQuery').params.text, /неактуален/);
    await click(BUYER, 'kpo:2');
    const qr = call('sendPhoto').params;
    assert.equal(qr.photo, 'QR_IMG');
    assert.match(qr.caption, /Заказ #2: Таймер рестарта/);
    assert.match(qr.caption, /2 500 ₸/);
    await photoMsg(BUYER, 'RECEIPT2');
    const adm = calls.find((c) => c.method === 'sendPhoto' && c.params.chat_id == ADMIN).params;
    assert.match(adm.caption, /Заказ #2/);
    const kpa = adm.reply_markup.inline_keyboard[0][0].callback_data;
    await click(ADMIN, kpa);
    assert.ok(calls.some((c) => c.params.chat_id == BUYER && /Оплата получена/.test(c.params.text)));
    assert.match(call('answerCallbackQuery').params.text, /в работе/);
    await update({ pre_checkout_query: { id: 'pcq3', from: user(BUYER), currency: 'XTR', total_amount: 100, invoice_payload: 'o:2' } });
    assert.equal(call('answerPreCheckoutQuery').params.ok, false); // уже оплачен через Kaspi
    await click(BUYER, 'ord:my');
    assert.match(screen().caption, /в работе/);
    await text(ADMIN, `/refund kaspi_${kpa.split(':')[1]}`);
    assert.match(texts(), /Верните 2 500 ₸/);
    assert.ok(!call('refundStarPayment'));
    await text(ADMIN, '/kaspi off');
  });

  await step('custom order: pay via CryptoBot', async () => {
    await click(BUYER, 'ord:new');
    await click(BUYER, 'ord:core:pm5', { photo: false });
    await click(BUYER, 'ord:ver:skip', { photo: false });
    await text(BUYER, 'Скорборд');
    await text(BUYER, 'Скорборд справа: онлайн, баланс, ранг игрока.');
    await click(BUYER, 'ord:bud:b1', { photo: false });
    await click(BUYER, 'ord:dl:d1', { photo: false });
    await click(BUYER, 'ord:send', { photo: false });
    await text(ADMIN, '/invoice 3 100 900');
    const m = calls.find((c) => c.params.chat_id == BUYER && /Цена заказа #3/.test(c.params.text)).params;
    assert.deepEqual(m.reply_markup.inline_keyboard.map((r) => r[0].callback_data), ['cro:3']); // Kaspi выключен
    cryptoCalls = [];
    await click(BUYER, 'cro:3');
    const ci = cryptoCalls.find((c) => c.method === 'createInvoice').params;
    assert.equal(ci.amount, '900');
    assert.equal(ci.payload, `o:3:${BUYER}`);
    const id = /crc:(\d+)/.exec(JSON.stringify(call('sendMessage').params.reply_markup))[1];
    const body = JSON.stringify({ update_id: 2, update_type: 'invoice_paid', request_date: new Date().toISOString(),
      payload: { invoice_id: Number(id), status: 'paid', paid_asset: 'TON', paid_amount: '0.5' } });
    assert.equal(await cryptoHook(body), 200);
    assert.ok(calls.some((c) => c.params.chat_id == BUYER && /Оплата получена/.test(c.params.text)));
    assert.ok(calls.some((c) => c.params.chat_id == ADMIN && /Оплачен заказ #3/.test(c.params.text)));
    await click(BUYER, 'ord:my');
    assert.match(screen().caption, /#3<\/b> Скорборд\n⚙️ Оплачен/);
    await text(ADMIN, `/refund crypto_${id}`); assert.match(texts(), /0\.5 TON/);
  });

  await step('custom order: cancel and /start clear the form', async () => {
    await click(BUYER, 'ord:new');
    await click(BUYER, 'ord:cancel', { photo: false });
    assert.match(texts(), /Заявка отменена/);
    await text(BUYER, 'текст после отмены');
    assert.match(screen().caption, /Открыть каталог|поиск, категории/);
    await click(BUYER, 'ord:new');
    await text(BUYER, '/start');
    await text(BUYER, 'опять текст');
    assert.match(screen().caption, /Открыть каталог|поиск, категории/);
  });

  await step('/import adds ready PocketMine plugins once', async () => {
    await text(BUYER, '/import');
    assert.ok(!calls.some((c) => c.method === 'sendDocument'));
    await text(ADMIN, '/import');
    const uploads = calls.filter((c) => c.params.raw !== undefined);
    assert.equal(uploads.length, 8); // 4 файла + 4 обложки
    assert.ok(uploads.some((c) => /filename="PSRegions_v1\.0\.0\.phar"/.test(c.params.raw)));
    assert.equal(calls.filter((c) => c.method === 'deleteMessage').length, 8);
    const report = calls.at(-1).params.text;
    assert.equal((report.match(/✅/g) || []).length, 4);
    assert.match(report, /PSEconomy — Экономика и магазин — 150 ⭐/);
    const id = Number(/✅ #(\d+) PSTeleport/.exec(report)[1]);
    await click(BUYER, `p:${id}:pe:0`);
    assert.match(screen().photo, /^UPPHOTO_/);
    assert.match(screen().caption, /PSTeleport/);
    assert.match(screen().caption, /PE \+ Bedrock/);
    await click(BUYER, 'buy:' + id);
    assert.equal(call('sendInvoice').params.prices[0].amount, 100);
    await text(ADMIN, '/import');
    assert.equal((calls.at(-1).params.text.match(/уже в каталоге/g) || []).length, 4);
    assert.ok(!calls.some((c) => c.params.raw !== undefined));
  });

  const cron = async () => {
    calls = [];
    await fetch(`http://127.0.0.1:${BOT_PORT}/__scheduled?cron=*+*+*+*+*`);
    await new Promise((r) => setTimeout(r, 300)); // waitUntil
  };

  await step('broadcast: preview, first batch now, rest by timer, report', async () => {
    await text(3003, '/start');
    await text(3004, '/start');
    await text(BUYER, '/broadcast');
    assert.doesNotMatch(texts(), /Рассылка/);
    await text(ADMIN, '/broadcast');
    assert.match(texts(), /Получателей: <b>3<\/b>/);
    await update({ message: { message_id: 777, from: user(ADMIN), chat: { id: ADMIN, type: 'private' }, text: '🔥 Новый плагин в каталоге!' } });
    const pv = call('sendMessage').params;
    assert.equal(pv.reply_to_message_id, 777);
    assert.deepEqual(pv.reply_markup.inline_keyboard.map((r) => r[0].callback_data), ['bc:go', 'bc:gob', 'bc:cancel']);
    await click(BUYER, 'bc:gob', { photo: false }); // не админ
    assert.ok(!call('copyMessage'));
    await click(ADMIN, 'bc:gob', { photo: false });
    const first = calls.filter((c) => c.method === 'copyMessage');
    assert.equal(first.length, 1);
    assert.deepEqual(first[0].params, { chat_id: BUYER, from_chat_id: ADMIN, message_id: 777,
      reply_markup: { inline_keyboard: [[{ text: '🛒 Открыть магазин', callback_data: 'home' }]] } });
    assert.match(call('editMessageText').params.text, /запущена/);
    await text(ADMIN, '/broadcast'); assert.match(texts(), /Идёт рассылка[\s\S]*Доставлено: <b>1<\/b>/);
    await cron(); assert.equal(call('copyMessage').params.chat_id, 3003);
    await cron(); assert.equal(call('copyMessage').params.chat_id, 3004); // заблокировал — считается недоставленным
    await cron();
    assert.ok(!call('copyMessage'));
    const rep = call('sendMessage').params;
    assert.equal(rep.chat_id, ADMIN);
    assert.match(rep.text, /завершена[\s\S]*Доставлено: <b>2<\/b>[\s\S]*Не доставлено: 1/);
    await cron(); assert.equal(calls.length, 0);
  });

  await step('broadcast: cancel and stop', async () => {
    await text(ADMIN, '/broadcast');
    await update({ message: { message_id: 778, from: user(ADMIN), chat: { id: ADMIN, type: 'private' }, photo: [{ file_id: 'P' }], caption: 'Скидки!' } });
    await click(ADMIN, 'bc:cancel', { photo: false });
    assert.match(call('editMessageText').params.text, /отменена/);
    await click(ADMIN, 'bc:go', { photo: false });
    assert.ok(!call('copyMessage'));
    await text(ADMIN, '/broadcast');
    await update({ message: { message_id: 779, from: user(ADMIN), chat: { id: ADMIN, type: 'private' }, text: 'Акция' } });
    await click(ADMIN, 'bc:go', { photo: false });
    assert.equal(call('copyMessage').params.reply_markup, undefined);
    await text(ADMIN, '/broadcast stop'); assert.match(texts(), /остановлена. Отправлено: 1 из 3/);
    await cron(); assert.ok(!call('copyMessage'));
  });

  // ── мини-приложение каталога ──
  const APP = `http://127.0.0.1:${BOT_PORT}/app`;
  const initData = (u, { token = '123:TEST', age = 0 } = {}) => {
    const p = new URLSearchParams({ query_id: 'Q1', user: JSON.stringify(u), auth_date: String(Math.floor(Date.now() / 1000) - age) });
    const dcs = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(token).digest();
    p.set('hash', createHmac('sha256', secret).update(dcs).digest('hex'));
    return p.toString();
  };
  const FAN = 4005;
  const catalog = async (init) => {
    calls = [];
    const r = await fetch(`${APP}/api/catalog`, { headers: init ? { 'X-Init-Data': init } : {} });
    assert.equal(r.status, 200);
    return r.json();
  };
  const action = async (body) => {
    calls = [];
    const r = await fetch(`${APP}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };

  await step('mini app: page and public catalog', async () => {
    const r = await fetch(APP);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
    const html = await r.text();
    assert.match(html, /telegram-web-app\.js/);
    assert.match(html, /href="https:\/\/t\.me\/support_test"/);
    assert.match(html, /\/app\/api\/catalog/);
    const c = await catalog();
    assert.ok(c.products.length >= 5);
    const eco = c.products.find((p) => p.title.startsWith('PSEconomy'));
    assert.equal(eco.category, 'economy');
    assert.equal(eco.price, 150);
    assert.match(eco.img, /^\/app\/img\/\d+\?v=/);
    assert.equal(c.products.find((p) => p.id === 1).category, 'other');
    assert.ok(c.products.every((p) => !p.owned));
    assert.equal(c.categories.protect, '🛡 Защита');
    assert.equal(typeof c.payments.crypto, 'boolean');
    assert.ok(!('file_id' in eco) && !('photo_id' in eco)); // file_id наружу не отдаём
  });

  await step('mini app: buy via Stars link, then owned and download', async () => {
    const eco = (await catalog()).products.find((p) => p.title.startsWith('PSEconomy'));
    const inv = await action({ initData: initData(user(FAN)), id: eco.id, action: 'invoice' });
    assert.equal(inv.ok, true);
    assert.equal(inv.link, `https://t.me/$invoice-p:${eco.id}`);
    const p = call('createInvoiceLink').params;
    assert.equal(p.currency, 'XTR');
    assert.deepEqual(p.prices[0].amount, 150);
    // оплата приходит в бота как обычно
    await update({ message: { message_id: 9, from: user(FAN), chat: { id: FAN, type: 'private' },
      successful_payment: { currency: 'XTR', total_amount: 150, invoice_payload: `p:${eco.id}`, telegram_payment_charge_id: 'APP_1' } } });
    assert.equal(call('sendDocument').params.chat_id, FAN);
    const mine = (await catalog(initData(user(FAN)))).products.filter((x) => x.owned).map((x) => x.id);
    assert.deepEqual(mine, [eco.id]);
    const again = await action({ initData: initData(user(FAN)), id: eco.id, action: 'invoice' });
    assert.equal(again.ok, false);
    assert.match(again.error, /уже купили/);
    const dl = await action({ initData: initData(user(FAN)), id: eco.id, action: 'download' });
    assert.equal(dl.ok, true);
    assert.equal(call('sendDocument').params.chat_id, FAN);
    assert.match(call('sendDocument').params.document, /^UPDOC_/);
    const nope = await action({ initData: initData(user(FAN)), id: 1, action: 'download' });
    assert.equal(nope.ok, false);
    assert.ok(!call('sendDocument'));
  });

  await step('mini app: other payment methods open the card in chat', async () => {
    const r = await action({ initData: initData(user(FAN)), id: 1, action: 'card' });
    assert.equal(r.ok, true);
    const s = screen();
    assert.equal(s.method, 'sendPhoto');
    assert.equal(calls.find((c) => c.method === 'sendPhoto').params.chat_id, FAN);
    assert.match(s.caption, /SuperShop/);
    assert.match(s.caption, /🧩 Другое/);
  });

  await step('mini app: forged or stale initData is rejected', async () => {
    const forged = initData(user(FAN), { token: '999:FAKE' });
    assert.equal((await action({ initData: forged, id: 1, action: 'invoice' })).status, 401);
    assert.equal((await action({ initData: initData(user(FAN), { age: 2 * 86400 }), id: 1, action: 'invoice' })).status, 401);
    // подмена пользователя в подписанных данных ломает подпись
    const tampered = initData(user(FAN)).replace(encodeURIComponent(`"id":${FAN}`), encodeURIComponent('"id":1001'));
    assert.equal((await action({ initData: tampered, id: 1, action: 'invoice' })).status, 401);
    assert.equal((await action({ id: 1, action: 'invoice' })).status, 401);
    assert.ok(!call('createInvoiceLink'));
    const c = await catalog(forged);
    assert.ok(c.products.every((p) => !p.owned));
  });

  await step('mini app: covers are proxied without exposing the bot token', async () => {
    const eco = (await catalog()).products.find((p) => p.title.startsWith('PSEconomy'));
    calls = [];
    const r = await fetch(`http://127.0.0.1:${BOT_PORT}${eco.img}`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /image\/jpeg/);
    assert.equal((await r.arrayBuffer()).byteLength, 7);
    assert.match(call('getFile').params.file_id, /^UPPHOTO_/);
    assert.match(call('FILE').params.url, /^\/file\/bot123:TEST\/photos\/UPPHOTO_/);
    const plain = await fetch(`http://127.0.0.1:${BOT_PORT}/app/img/1`, { redirect: 'manual' });
    assert.equal(plain.status, 302);
    assert.match(plain.headers.get('location'), /\/banner\.jpg\?v=/);
    assert.equal((await fetch(`http://127.0.0.1:${BOT_PORT}/app/img/999`)).status, 404);
  });

  await step('chat search: any text finds plugins', async () => {
    await text(BUYER, 'приват');
    let s = screen();
    assert.match(s.caption, /Поиск: «приват»/);
    assert.match(s.kb[0][0].text, /^PSRegions/);
    assert.match(s.kb[0][0].callback_data, /^p:\d+:all:0$/);
    await text(BUYER, 'ТЕЛЕПОРТ');
    assert.match(screen().kb[0][0].text, /^PSTeleport/);
    await text(BUYER, '/search экономика');
    assert.match(screen().kb[0][0].text, /^PSEconomy/);
    await text(BUYER, 'qwertyzzz');
    assert.match(texts(), /ничего не нашлось/);
    assert.match(screen().caption, /Открыть каталог|поиск, категории/);
  });

  await step('admin sets plugin category', async () => {
    await text(ADMIN, '/set 1 cat pvp'); assert.match(texts(), /обновлено/);
    await text(ADMIN, '/set 1 cat nonsense'); assert.match(texts(), /Неверное значение/);
    assert.equal((await catalog()).products.find((p) => p.id === 1).category, 'pvp');
    await click(ADMIN, 'acat:1:minigames', { photo: false });
    assert.equal((await catalog()).products.find((p) => p.id === 1).category, 'minigames');
    await click(BUYER, 'acat:1:pvp', { photo: false }); // не админ
    assert.equal((await catalog()).products.find((p) => p.id === 1).category, 'minigames');
    await click(BUYER, 'p:1:all:0');
    assert.match(screen().caption, /🎮 Мини-игры/);
  });

  const toChat = (id) => calls.filter((c) => c.params.chat_id == id || new RegExp(`name="chat_id"\\r\\n\\r\\n${id}\\r\\n`).test(c.params.raw || ''));
  const textTo = (id) => toChat(id).map((c) => c.params.text || c.params.caption || c.params.raw || '').join('\n---\n');

  await step('services: price by agreement, order instead of purchase', async () => {
    const C = 3005;
    await text(ADMIN, '/set 1 cat services'); assert.match(texts(), /обновлено/);
    await click(C, 'p:1:all:0');
    let s = screen();
    assert.match(s.caption, /по договорённости/);
    assert.ok(isImg(s.photo, 'bots') || s.photo === 'PHOTO_X' || /^UPPHOTO/.test(s.photo));
    assert.equal(s.data[0], 'svc:1');
    assert.ok(!s.data.includes('buy:1') && !s.data.some((d) => /^(kp|cr):/.test(d)));
    await click(C, 'buy:1'); assert.ok(!call('sendInvoice'));
    await click(C, 'kp:1'); assert.match(call('answerCallbackQuery').params.text, /услуга/);
    await click(C, 'cat:all:0');
    assert.ok(screen().kb.flat().some((b) => /SuperShop · по договорённости/.test(b.text)));
    await click(C, 'svc:1', { photo: false });
    assert.match(texts(), /Заявка: SuperShop[\s\S]*Шаг 1\/3/);
    await text(C, 'Нужен RCON-бот в Discord: команды /kick /ban и онлайн сервера');
    assert.match(texts(), /Шаг 2\/3/);
    await click(C, 'ord:bud:b0', { photo: false }); assert.match(texts(), /Шаг 3\/3. Когда нужен бот/);
    await click(C, 'ord:dl:d2', { photo: false }); assert.match(texts(), /🤖 Услуга: <b>SuperShop/);
    await click(C, 'ord:send', { photo: false });
    const adm = calls.find((c) => c.params.chat_id == ADMIN && /Новый заказ/.test(c.params.text || '')).params.text;
    assert.match(adm, /🤖 Услуга[\s\S]*RCON-бот/);
    const c = await catalog();
    const sv = c.products.find((p) => p.id === 1);
    assert.equal(sv.service, true);
    assert.equal(sv.kzt, 0);
    assert.equal(c.categories.services, '🤖 Услуги');
    const inv = await action({ initData: initData(user(FAN)), id: 1, action: 'invoice' });
    assert.equal(inv.ok, false);
    const ord = await action({ initData: initData(user(FAN)), id: 1, action: 'order' });
    assert.equal(ord.ok, true);
    assert.match(textTo(FAN), /Шаг 1\/3/);
    await click(FAN, 'ord:cancel', { photo: false });
    await text(ADMIN, '/set 1 cat minigames');
  });

  await step('promo: screenshots for a free plugin and a free custom order', async () => {
    const P = 3006;
    await text(P, '/start r_2002');
    assert.match(screen().caption, /Бесплатный плагин/);
    assert.ok(isImg(screen().photo, 'promo'));
    await click(P, 'promo:text', { photo: false });
    assert.match(texts(), /start=r_3006/);
    await click(P, 'promo:send', { photo: false });
    await text(P, 'вот');
    assert.match(texts(), /Нужен скриншот/);
    const shot = async (n) => { await photoMsg(P, `SHOT_${n}`); return calls.find((c) => c.method === 'sendPhoto' && c.params.chat_id == ADMIN); };
    const first = await shot(1);
    assert.match(first.params.caption, /Скрин за бесплатный плагин #1/);
    assert.deepEqual(first.params.reply_markup.inline_keyboard[0].map((b) => b.callback_data), ['pr_ok:1', 'pr_no:1']);
    await photoMsg(P, 'SHOT_1');
    assert.match(texts(), /уже отправлялся/);
    await click(BUYER, 'pr_ok:1', { photo: false }); // не админ
    assert.ok(!toChat(P).length);
    await click(ADMIN, 'pr_no:1', { photo: false });
    assert.match(textTo(P), /не засчитан/);
    for (let i = 2; i <= 11; i++) await shot(i);
    for (let i = 2; i <= 10; i++) await click(ADMIN, `pr_ok:${i}`, { photo: false });
    assert.match(textTo(P), /засчитан: <b>9\/10<\/b>/);
    await click(ADMIN, 'pr_ok:11', { photo: false });
    assert.match(textTo(P), /10\/10[\s\S]*любой плагин ваш/);
    await click(ADMIN, 'pr_ok:11', { photo: false });
    assert.match(call('answerCallbackQuery').params.text, /уже засчитан/);
    // забираем плагин
    const c = await catalog(initData(user(P)));
    assert.equal(c.free_plugin, true);
    const tp = c.products.find((x) => x.title.startsWith('PSTeleport'));
    await click(P, `p:${tp.id}:all:0`);
    assert.equal(screen().data[0], `free:${tp.id}`);
    await click(P, `free:${tp.id}`);
    assert.match(call('sendDocument').params.caption, /PSTeleport/);
    assert.equal(call('sendDocument').params.chat_id, P);
    assert.match(textTo(ADMIN), /забрал бесплатно/);
    assert.equal((await catalog(initData(user(P)))).products.find((x) => x.id === tp.id).owned, true);
    const again = await action({ initData: initData(user(P)), id: 1, action: 'claim' });
    assert.equal(again.ok, false);
    // до 30 — бесплатный заказ
    await click(P, 'promo:send', { photo: false });
    for (let i = 12; i <= 27; i++) await shot(i);
    assert.match(texts(), /На проверке уже 15/); // лимит скринов на проверке
    for (let i = 12; i <= 26; i++) await click(ADMIN, `pr_ok:${i}`, { photo: false });
    for (let i = 27; i <= 32; i++) await shot(i);
    for (let i = 27; i <= 31; i++) await click(ADMIN, `pr_ok:${i}`, { photo: false });
    assert.match(textTo(P), /30\/30[\s\S]*плагин на заказ бесплатно/);
    await click(P, 'ord:new', { photo: false });
    await click(P, 'ord:core:pm5', { photo: false });
    await click(P, 'ord:ver:skip', { photo: false });
    await text(P, 'Кейсы');
    await text(P, 'Кейсы с наградами и анимацией открытия');
    await click(P, 'ord:bud:b0', { photo: false });
    await click(P, 'ord:dl:d1', { photo: false });
    await click(P, 'ord:send', { photo: false });
    assert.match(textTo(ADMIN), /Бесплатный заказ[\s\S]*deliver/);
    assert.match(texts(), /бесплатный/);
    await text(ADMIN, '/promo');
    assert.match(texts(), /Участников: <b>1<\/b>[\s\S]*✅ 30[\s\S]*плагинов 1 · заказов 1[\s\S]*по личным ссылкам: 1/);
    await click(P, 'promo');
    assert.match(screen().caption, /✅ 10 скринов[\s\S]*✅ 30 скринов/);
    assert.ok(!screen().data.includes('promo:send'));
  });

  // ── техподдержка ──
  const supGet = async (init) => {
    calls = [];
    const r = await fetch(`${APP}/api/support`, { headers: init ? { 'X-Init-Data': init } : {} });
    return { status: r.status, ...(await r.json()) };
  };
  const supPost = async (body) => {
    calls = [];
    const r = await fetch(`${APP}/api/support`, body instanceof FormData ? { method: 'POST', body }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };

  await step('support: mini app chat reaches admin, reply by swipe comes back', async () => {
    assert.equal((await supGet()).status, 401);
    let g = await supGet(initData(user(FAN)));
    assert.deepEqual(g.messages, []);
    assert.equal(g.status, 'new');
    const r = await supPost({ initData: initData(user(FAN)), text: 'Не запускается <плагин>' });
    assert.equal(r.ok, true);
    const note = toChat(ADMIN).find((c) => c.method === 'sendMessage');
    assert.match(note.params.text, /Новое обращение/);
    assert.match(note.params.text, /Не запускается &lt;плагин&gt;/);
    assert.match(note.params.text, /покупок: 1/);
    assert.deepEqual(note.params.reply_markup.inline_keyboard.flat().map((b) => b.callback_data), [`sup_r:${FAN}`, `sup_h:${FAN}`, `sup_c:${FAN}`]);
    // админ отвечает свайпом на уведомление
    await update({ message: { message_id: 5, from: user(ADMIN), chat: { id: ADMIN, type: 'private' }, text: 'Пришлите лог сервера',
      reply_to_message: { message_id: note.result.message_id, from: { id: 1, is_bot: true }, text: 'x' } } });
    const ans = toChat(FAN).find((c) => c.method === 'sendMessage').params;
    assert.match(ans.text, /^💬 <b>Ответ поддержки<\/b>/);
    assert.match(ans.text, /Пришлите лог сервера/);
    assert.doesNotMatch(ans.text, /Admin|vashenkow|support_test/); // имя сотрудника не видно
    assert.match(textTo(ADMIN), /✅ Ответ отправлен/);
    assert.equal((await catalog(initData(user(FAN)))).support_unread, 1);
    g = await supGet(initData(user(FAN)));
    assert.deepEqual(g.messages.map((m) => [m.mine, m.text]), [[true, 'Не запускается <плагин>'], [false, 'Пришлите лог сервера']]);
    assert.equal(g.status, 'answered');
    assert.equal((await catalog(initData(user(FAN)))).support_unread, 0);
    assert.equal((await supGet(initData(user(FAN)) )).messages.length, 2);
    const after = await fetch(`${APP}/api/support?after=${g.messages[1].id}`, { headers: { 'X-Init-Data': initData(user(FAN)) } }).then((x) => x.json());
    assert.deepEqual(after.messages, []);
  });

  await step('support: photo from mini app, signed image link', async () => {
    const form = new FormData();
    form.append('initData', initData(user(FAN)));
    form.append('text', 'Вот скрин ошибки');
    form.append('photo', new Blob([Buffer.from([0xff, 0xd8, 0xff, 1, 2])], { type: 'image/jpeg' }), 'a.jpg');
    const r = await supPost(form);
    assert.equal(r.ok, true);
    const up = calls.find((c) => c.method === 'sendPhoto' && c.params.raw);
    assert.match(up.params.raw, /Сообщение в поддержку/);
    assert.match(up.params.raw, /Вот скрин ошибки/);
    assert.match(up.params.raw, /sup_r:4005/);
    const g = await supGet(initData(user(FAN)));
    const last = g.messages.at(-1);
    assert.match(last.img, /^\/app\/supimg\/\d+\?s=[0-9a-f]{32}$/);
    const img = await fetch(`http://127.0.0.1:${BOT_PORT}${last.img}`);
    assert.equal(img.status, 200);
    assert.match(call('getFile').params.file_id, /^UPPHOTO_/);
    assert.equal((await fetch(`http://127.0.0.1:${BOT_PORT}${last.img.replace(/s=./, 's=0')}`)).status, 403);
    assert.equal((await fetch(`http://127.0.0.1:${BOT_PORT}/app/supimg/${last.id}`)).status, 403);
    const bad = new FormData();
    bad.append('initData', initData(user(FAN)));
    bad.append('photo', new Blob(['hi'], { type: 'text/plain' }), 'a.txt');
    assert.equal((await supPost(bad)).ok, false);
    const forged = await supPost({ initData: initData(user(FAN), { token: '1:X' }), text: 'hi' });
    assert.equal(forged.status, 401);
  });

  await step('support: help screen uses support chat instead of a personal contact', async () => {
    await click(BUYER, 'help');
    const s = screen();
    assert.ok(s.data.some((d) => /\/app\?support=1$/.test(d)));
    assert.ok(s.data.includes('sup:write'));
    assert.match(s.caption, /Живая техподдержка:<\/b> @support_test/);
    assert.ok(s.data.includes('https://t.me/support_test'));
    await click(BUYER, 'about');
    assert.match(screen().caption, /Живая техподдержка: @support_test/);
    assert.ok(screen().data.includes('https://t.me/support_test'));
    assert.ok(screen().data.some((d) => /\/app\?support=1$/.test(d)));
  });

  let staffToken;
  await step('support: staff invite link adds an agent', async () => {
    await text(ADMIN, '/staff invite');
    staffToken = /start=staff_([a-f0-9]+)/.exec(texts())[1];
    await text(3003, `/start staff_${staffToken}`);
    assert.match(textTo(3003), /Вы в команде поддержки/);
    assert.deepEqual(call('setMyCommands').params.scope, { type: 'chat', chat_id: 3003 });
    assert.match(textTo(ADMIN), /теперь в поддержке/);
    await text(3004, `/start staff_${staffToken}`);
    assert.match(textTo(3004), /недействительна/);
    await text(ADMIN, '/staff');
    assert.match(texts(), /<code>3003<\/code>/);
  });

  await step('support: buyer writes in chat, agent answers by button, buyer swipe-replies, close', async () => {
    await click(BUYER, 'sup:write', { photo: false });
    assert.match(texts(), /Опишите вопрос/);
    await text(BUYER, 'Где мой файл?');
    assert.match(textTo(BUYER), /отправлено в поддержку/);
    assert.match(textTo(ADMIN), /Новое обращение[\s\S]*Где мой файл/);
    assert.match(textTo(3003), /Где мой файл/);
    await text(BUYER, 'приват'); // состояние сброшено — снова поиск
    assert.match(screen().caption, /Поиск/);
    await click(3004, `sup_r:${BUYER}`, { photo: false }); // не сотрудник
    assert.ok(!call('sendMessage'));
    await click(3003, `sup_r:${BUYER}`, { photo: false });
    assert.match(texts(), /Напишите ответ для Steve/);
    await text(3003, 'Файл в «Мои покупки»');
    assert.match(textTo(BUYER), /Ответ поддержки[\s\S]*Мои покупки/);
    assert.match(textTo(ADMIN), /↪️ <b>Steve<\/b> → Steve/);
    assert.match(textTo(3003), /✅ Ответ отправлен/);
    await text(3003, 'просто текст'); // режим ответа закончился
    assert.ok(!toChat(BUYER).length);
    await update({ message: { message_id: 6, from: user(BUYER), chat: { id: BUYER, type: 'private' }, text: 'Спасибо, нашёл',
      reply_to_message: { message_id: 99, from: { id: 1, is_bot: true }, text: '💬 Ответ поддержки\n━━━\nФайл в «Мои покупки»' } } });
    assert.match(textTo(ADMIN), /Сообщение в поддержку[\s\S]*Спасибо, нашёл/);
    await text(3003, '/tickets');
    assert.match(texts(), /🔴 <b>Steve \(@steve\)<\/b> · <code>2002<\/code>/);
    await click(3003, `sup_h:${BUYER}`, { photo: false });
    assert.match(texts(), /Где мой файл[\s\S]*Мои покупки[\s\S]*Спасибо, нашёл/);
    await click(3003, `sup_c:${BUYER}`, { photo: false });
    assert.match(textTo(BUYER), /Обращение в поддержку закрыто/);
    assert.match(call('answerCallbackQuery').params.text, /закрыто/);
    await text(3003, '/tickets');
    assert.doesNotMatch(texts(), /2002/);
    assert.match(texts(), /4005/);
  });

  await step('support: admin removes agent', async () => {
    await text(ADMIN, '/staff del 3003');
    assert.match(texts(), /удалён/);
    assert.deepEqual(call('deleteMyCommands').params.scope, { type: 'chat', chat_id: 3003 });
    await text(3003, '/tickets');
    assert.doesNotMatch(texts(), /Обращения/);
  });

  await step('security: old setup link is gone, webhook synced automatically', async () => {
    calls = [];
    assert.equal((await fetch(`http://127.0.0.1:${BOT_PORT}/setup?secret=${SECRET}`)).status, 410);
    assert.equal((await fetch(`http://127.0.0.1:${BOT_PORT}/setup?secret=${SECRET}&avatar=1`)).status, 410);
    assert.equal(calls.length, 0);
    // При старте (GET /) вебхук уже подключён — повторно не трогаем
    await fetch(`http://127.0.0.1:${BOT_PORT}/`);
    assert.ok(!call('setWebhook'));
    // Неверный секрет той же длины и пустой — отклоняются
    assert.equal(await update({ message: {} }, SECRET.replace(/.$/, 'x')), 403);
    assert.equal(await update({ message: {} }, ''), 403);
  });

  await step('/setup command (admin only) registers webhook and bot profile', async () => {
    await text(BUYER, '/setup');
    assert.ok(!call('setWebhook'));
    await text(ADMIN, '/setup');
    assert.equal(call('setWebhook').params.secret_token, SECRET);
    assert.match(call('setWebhook').params.url, /\/webhook$/);
    const cmds = calls.filter((c) => c.method === 'setMyCommands');
    assert.equal(cmds.length, 2);
    assert.deepEqual(cmds[1].params.scope, { type: 'chat', chat_id: ADMIN });
    assert.ok(call('setMyDescription').params.description.length <= 512);
    assert.ok(call('setMyShortDescription').params.short_description.length <= 120);
    assert.ok(!call('setMyProfilePhoto'));
    const menus = calls.filter((c) => c.method === 'setChatMenuButton');
    assert.equal(menus[0].params.menu_button.type, 'web_app');
    assert.match(menus[0].params.menu_button.web_app.url, /\/app$/);
    assert.deepEqual(menus[1].params, { chat_id: ADMIN, menu_button: { type: 'commands' } });
    assert.match(calls.at(-1).params.text, /✅ Вебхук/);
  });

  await step('/setup avatar uploads the avatar', async () => {
    await text(ADMIN, '/setup avatar');
    const raw = call('setMyProfilePhoto').params.raw;
    assert.match(raw, /attach:\/\/avatar/);
    assert.match(raw, /filename="avatar\.jpg"/);
    assert.match(raw, /image\/jpeg/);
  });

  console.log(`\nВсе проверки пройдены: ${passed}`);
} catch {
  process.exitCode = 1;
} finally {
  try { process.kill(-worker.pid, 'SIGTERM'); } catch {}
  mock.closeAllConnections();
  mock.close();
  await new Promise((r) => setTimeout(r, 500));
  rmSync(PERSIST, { recursive: true, force: true });
  process.exit(process.exitCode ?? 0);
}
