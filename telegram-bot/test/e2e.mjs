// Сквозной тест: запускает бота в `wrangler dev` с локальной D1 и поддельным Telegram API,
// прогоняет сценарий админа и покупателя и проверяет вызовы Bot API.
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import assert from 'node:assert/strict';

const MOCK_PORT = 9931;
const BOT_PORT = 8931;
const SECRET = 'test-secret';
const ADMIN = 1001;
const BUYER = 2002;
const PERSIST = '.wrangler-test';
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };

// ── поддельный Telegram API ──
let calls = [];
let msgId = 1;
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    let params;
    try { params = JSON.parse(body || '{}'); } catch { params = { raw: body }; }
    calls.push({ method, params });
    res.setHeader('content-type', 'application/json');
    const result = { message_id: msgId++ };
    // Как настоящий Telegram: на отправку фото возвращаем file_id (для картинок бота — TG_<имя>)
    const media = params.photo ?? params.media?.media;
    if (typeof media === 'string') {
      const m = /\/(\w+)\.jpg/.exec(media);
      result.photo = [{ file_id: 'small' }, { file_id: m ? `TG_${m[1]}` : media }];
    }
    res.end(JSON.stringify({ ok: true, result }));
  });
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ── локальная база и запуск воркера ──
rmSync(PERSIST, { recursive: true, force: true });
execFileSync('npx', ['wrangler', 'd1', 'execute', 'mc-plugin-shop', '--local', '--persist-to', PERSIST, '--file=schema.sql'],
  { env, stdio: 'ignore' });
const worker = spawn('npx', ['wrangler', 'dev', '--port', String(BOT_PORT), '--persist-to', PERSIST,
  '--var', `TG_API:http://127.0.0.1:${MOCK_PORT}`, '--var', 'BOT_TOKEN:123:TEST',
  '--var', `WEBHOOK_SECRET:${SECRET}`, '--var', `ADMIN_IDS:${ADMIN}`, '--var', 'BOT_USERNAME:test_shop_bot', '--var', 'SUPPORT_CONTACT:@support_test'],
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
    kb: p.reply_markup.inline_keyboard, data: p.reply_markup.inline_keyboard.flat().map((b) => b.callback_data || b.url) };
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
    for (const name of ['banner', 'pe', 'bedrock', 'avatar']) {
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
    assert.match(s.caption, /В каталоге: <b>0<\/b> плагинов/);
    assert.deepEqual(s.data.slice(0, 3), ['cat:pe:0', 'cat:bedrock:0', 'cat:all:0']);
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
    assert.match(screen().caption, /Выберите раздел/);
  });

  await step('non-admin cannot use /add', async () => {
    await text(BUYER, '/add');
    assert.doesNotMatch(texts(), /Шаг/);
    assert.match(screen().caption, /Выберите раздел/);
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
    assert.deepEqual(s.data, ['buy:1', 'desc:1', 'cat:pe:0', 'home']);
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

  await step('help and terms screens', async () => {
    await click(BUYER, 'help');
    assert.match(screen().caption, /Как купить плагин/);
    assert.ok(screen().data.includes('https://t.me/support_test'));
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

  await step('/setup registers webhook and bot profile', async () => {
    calls = [];
    assert.equal((await fetch(`http://127.0.0.1:${BOT_PORT}/setup?secret=nope`)).status, 403);
    await fetch(`http://127.0.0.1:${BOT_PORT}/setup?secret=${SECRET}`);
    assert.equal(call('setWebhook').params.secret_token, SECRET);
    assert.match(call('setWebhook').params.url, /\/webhook$/);
    const cmds = calls.filter((c) => c.method === 'setMyCommands');
    assert.equal(cmds.length, 2);
    assert.deepEqual(cmds[1].params.scope, { type: 'chat', chat_id: ADMIN });
    assert.ok(call('setMyDescription').params.description.length <= 512);
    assert.ok(call('setMyShortDescription').params.short_description.length <= 120);
    assert.ok(!call('setMyProfilePhoto'));
  });

  await step('/setup&avatar=1 uploads the avatar', async () => {
    calls = [];
    await fetch(`http://127.0.0.1:${BOT_PORT}/setup?secret=${SECRET}&avatar=1`);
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
