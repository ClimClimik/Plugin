// Мини-приложение каталога (Telegram Web App): поиск, категории, сортировка, карточки с картинками.
// Отдаётся воркером по адресу /app, данные берёт из /app/api/catalog.

export function appHtml(shopName, contact = '') {
  const title = String(shopName).replace(/[<>&"]/g, '');
  const live = /^@\w{4,}$/.test(contact) ? contact : '';
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>${title}</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
  :root {
    --bg: var(--tg-theme-bg-color, #17212b);
    --bg2: var(--tg-theme-secondary-bg-color, #0e1621);
    --text: var(--tg-theme-text-color, #f5f5f5);
    --hint: var(--tg-theme-hint-color, #8b9aa8);
    --link: var(--tg-theme-link-color, #6ab3f3);
    --btn: var(--tg-theme-button-color, #5288c1);
    --btn-text: var(--tg-theme-button-text-color, #fff);
    --card: var(--tg-theme-section-bg-color, #1e2c3a);
    --green: #5fbf4a;
    --gold: #f6c846;
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body { margin: 0; background: var(--bg2); color: var(--text);
    font: 15px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  header { position: sticky; top: 0; z-index: 5; background: var(--bg2); padding: 10px 12px 6px; }
  .search { display: flex; align-items: center; gap: 8px; background: var(--card); border-radius: 12px; padding: 0 12px; }
  .search input { flex: 1; border: 0; outline: 0; background: transparent; color: var(--text); font-size: 16px; padding: 11px 0; }
  .search input::-webkit-search-cancel-button, .search input::-webkit-search-decoration { -webkit-appearance: none; appearance: none; }
  .search input::placeholder { color: var(--hint); }
  .clear { border: 0; background: none; color: var(--hint); font-size: 18px; padding: 4px; display: none; }
  .chips { display: flex; gap: 6px; overflow-x: auto; padding: 8px 0 2px; scrollbar-width: none; }
  .chips::-webkit-scrollbar { display: none; }
  .chip { flex: none; border: 0; border-radius: 16px; padding: 6px 12px; background: var(--card); color: var(--text);
    font-size: 14px; white-space: nowrap; }
  .chip.on { background: var(--btn); color: var(--btn-text); }
  .chip small { opacity: .65; margin-left: 4px; }
  .bar { display: flex; justify-content: space-between; align-items: center; padding: 4px 12px; color: var(--hint); font-size: 13px; }
  .bar select { background: var(--card); color: var(--text); border: 0; border-radius: 8px; padding: 5px 8px; font-size: 13px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 10px; padding: 6px 12px 24px; }
  .card { background: var(--card); border-radius: 14px; overflow: hidden; display: flex; flex-direction: column; cursor: pointer;
    transition: transform .12s; }
  .card:active { transform: scale(.97); }
  .cover { aspect-ratio: 2 / 1; width: 100%; object-fit: cover; background: #243447; display: block; }
  .body { padding: 8px 10px 10px; display: flex; flex-direction: column; gap: 4px; flex: 1; }
  .name { font-weight: 600; font-size: 14px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .meta { color: var(--hint); font-size: 12px; }
  .price { margin-top: auto; font-weight: 700; font-size: 14px; }
  .price .kzt { color: var(--hint); font-weight: 500; font-size: 12px; }
  .badges { position: absolute; top: 6px; left: 6px; display: flex; gap: 4px; }
  .badge { font-size: 11px; font-weight: 700; padding: 2px 6px; border-radius: 6px; background: rgba(0,0,0,.6); color: #fff; }
  .badge.new { background: var(--gold); color: #3a2a00; }
  .badge.own { background: var(--green); }
  .wrap { position: relative; }
  .empty { text-align: center; color: var(--hint); padding: 50px 20px; }
  .empty b { display: block; font-size: 40px; margin-bottom: 8px; }
  /* карточка товара */
  .sheet { position: fixed; inset: 0; z-index: 10; background: var(--bg); overflow-y: auto; display: none; }
  .sheet.open { display: block; }
  .sheet .cover { aspect-ratio: 2 / 1; }
  .sheet .content { padding: 14px 16px 120px; }
  .sheet h1 { font-size: 20px; margin: 0 0 8px; }
  .tags { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .tag { background: var(--card); border-radius: 8px; padding: 4px 8px; font-size: 13px; }
  .desc { white-space: pre-wrap; word-wrap: break-word; color: var(--text); opacity: .92; }
  .actions { position: fixed; left: 0; right: 0; bottom: 0; padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
    background: var(--bg); display: none; flex-direction: column; gap: 8px; box-shadow: 0 -4px 16px rgba(0,0,0,.25); z-index: 11; }
  .actions.open { display: flex; }
  .actions button { border: 0; border-radius: 12px; padding: 13px; font-size: 16px; font-weight: 600; }
  .primary { background: var(--btn); color: var(--btn-text); }
  .secondary { background: var(--card); color: var(--text); }
  .back { position: absolute; top: 10px; left: 10px; border: 0; border-radius: 50%; width: 36px; height: 36px;
    background: rgba(0,0,0,.55); color: #fff; font-size: 20px; }
  .toast { position: fixed; left: 50%; bottom: 140px; transform: translateX(-50%); background: rgba(0,0,0,.85); color: #fff;
    padding: 10px 16px; border-radius: 12px; font-size: 14px; z-index: 20; display: none; max-width: 90%; text-align: center; }
  .skeleton { background: linear-gradient(90deg, var(--card), #2a3b4d, var(--card)); background-size: 200% 100%;
    animation: sk 1.2s infinite; border-radius: 14px; height: 190px; }
  .top { display: flex; gap: 8px; align-items: center; }
  .top .search { flex: 1; }
  .supbtn { position: relative; flex: none; border: 0; border-radius: 12px; background: var(--card); color: var(--text);
    height: 42px; padding: 0 12px; font-size: 14px; font-weight: 600; }
  .dot { position: absolute; top: -4px; right: -4px; min-width: 18px; height: 18px; border-radius: 9px; background: #e5484d;
    color: #fff; font-size: 11px; line-height: 18px; text-align: center; padding: 0 4px; display: none; }
  /* чат поддержки */
  .chat { position: fixed; inset: 0; z-index: 30; background: var(--bg2); display: none; flex-direction: column;
    height: var(--tg-viewport-stable-height, 100vh); }
  .chat.open { display: flex; }
  .chat-head { display: flex; align-items: center; gap: 10px; padding: 10px 14px; background: var(--bg); }
  .chat-head .ava { width: 38px; height: 38px; border-radius: 50%; background: var(--btn); display: grid; place-items: center; font-size: 20px; }
  .chat-head b { display: block; }
  .chat-head small { color: var(--hint); }
  .chat-head .x { margin-left: auto; border: 0; background: none; color: var(--hint); font-size: 22px; }
  .promo { display: flex; align-items: center; gap: 10px; margin: 4px 12px 2px; padding: 10px 12px; border-radius: 12px;
    background: linear-gradient(90deg, #6b2357, #3a1531); color: #fff; font-size: 14px; border: 0; width: calc(100% - 24px); text-align: left; }
  .promo b { display: block; font-size: 15px; }
  .promo span:first-child { font-size: 26px; }
  .live { display: block; padding: 8px 14px; background: var(--card); color: var(--link); text-decoration: none; font-size: 14px; }
  .msgs { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 6px; }
  .msg { max-width: 82%; padding: 8px 11px; border-radius: 14px; white-space: pre-wrap; word-wrap: break-word; }
  .msg.me { align-self: flex-end; background: var(--btn); color: var(--btn-text); border-bottom-right-radius: 4px; }
  .msg.them { align-self: flex-start; background: var(--card); border-bottom-left-radius: 4px; }
  .msg .who { font-size: 12px; font-weight: 700; color: var(--link); margin-bottom: 2px; }
  .msg .t { font-size: 11px; opacity: .6; text-align: right; margin-top: 2px; }
  .msg img { display: block; max-width: 100%; border-radius: 10px; margin-bottom: 4px; }
  .msg .file { opacity: .85; font-size: 13px; }
  .hello { color: var(--hint); text-align: center; padding: 24px 18px; font-size: 14px; }
  .hello b { display: block; font-size: 36px; margin-bottom: 8px; }
  .note { align-self: center; color: var(--hint); font-size: 12px; background: var(--card); border-radius: 10px; padding: 4px 10px; }
  .composer { display: flex; align-items: flex-end; gap: 8px; padding: 8px 10px calc(8px + env(safe-area-inset-bottom)); background: var(--bg); }
  .composer textarea { flex: 1; resize: none; border: 0; outline: 0; border-radius: 18px; padding: 9px 14px; max-height: 120px;
    background: var(--card); color: var(--text); font: inherit; font-size: 16px; }
  .composer button { flex: none; border: 0; width: 40px; height: 40px; border-radius: 50%; font-size: 18px; }
  .attach { background: var(--card); color: var(--text); }
  .sendb { background: var(--btn); color: var(--btn-text); }
  .sendb:disabled { opacity: .5; }
  .preview { display: none; align-items: center; gap: 8px; padding: 6px 12px; background: var(--bg); color: var(--hint); font-size: 13px; }
  .preview img { width: 44px; height: 44px; object-fit: cover; border-radius: 8px; }
  .preview button { margin-left: auto; border: 0; background: none; color: var(--hint); font-size: 18px; }
  .ask { background: none; border: 0; color: var(--link); font-size: 15px; padding: 6px 0; }
  @keyframes sk { from { background-position: 200% 0; } to { background-position: -200% 0; } }
</style>
</head>
<body>
<header>
  <div class="top">
    <div class="search">
      <span>🔎</span>
      <input id="q" type="search" placeholder="Поиск плагинов…" autocomplete="off" enterkeyhint="search">
      <button class="clear" id="clear" aria-label="Очистить">✕</button>
    </div>
    <button class="supbtn" id="supBtn">💬 Помощь<span class="dot" id="supDot"></span></button>
  </div>
  <div class="chips" id="cats"></div>
  <div class="chips" id="plats"></div>
</header>
<button class="promo" id="promo"><span>🎁</span><span id="promoText"><b>Плагин бесплатно</b>Расскажите о нас в беседах — получите любой плагин</span></button>
<div class="bar"><span id="count"></span>
  <select id="sort">
    <option value="new">🆕 Новые</option>
    <option value="pop">🔥 Популярные</option>
    <option value="cheap">💸 Дешевле</option>
    <option value="exp">💎 Дороже</option>
    <option value="name">🔤 По названию</option>
  </select>
</div>
<main class="grid" id="grid">
  <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>
</main>
<section class="sheet" id="sheet"></section>
<div class="actions" id="actions"></div>
<section class="chat" id="chat">
  <div class="chat-head">
    <div class="ava">🛟</div>
    <div><b>Поддержка</b><small>Ответ придёт сюда и в чат с ботом</small></div>
    <button class="x" id="chatClose" aria-label="Закрыть">✕</button>
  </div>
  ${live ? `<a class="live" id="live" href="https://t.me/${live.slice(1)}">👤 Живая техподдержка: <b>${live}</b></a>` : ''}
  <div class="msgs" id="msgs"></div>
  <div class="preview" id="preview"><img id="previewImg" alt=""><span>Фото прикреплено</span><button id="previewDel">✕</button></div>
  <div class="composer">
    <button class="attach" id="attach" aria-label="Прикрепить фото">📎</button>
    <input type="file" id="file" accept="image/*" hidden>
    <textarea id="text" rows="1" maxlength="2000" placeholder="Сообщение…"></textarea>
    <button class="sendb" id="sendBtn" aria-label="Отправить">➤</button>
  </div>
</section>
<div class="toast" id="toast"></div>
<script>
const tg = window.Telegram && window.Telegram.WebApp;
const initData = (tg && tg.initData) || '';
if (tg) { tg.ready(); tg.expand(); try { tg.setHeaderColor('secondary_bg_color'); } catch (e) {} }
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const fmt = (n) => String(n).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ' ');
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');
const haptic = (t) => { try { tg && tg.HapticFeedback.selectionChanged(); } catch (e) {} };
const state = { q: '', cat: 'all', plat: 'all', sort: 'new' };
let data = { products: [], categories: {}, platforms: {} };

function toast(text) {
  const t = $('toast'); t.textContent = text; t.style.display = 'block';
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.style.display = 'none'), 2600);
}

function chip(label, count, on, onClick) {
  const b = el('button', 'chip' + (on ? ' on' : ''), label);
  if (count != null) b.appendChild(el('small', null, count));
  b.onclick = () => { haptic(); onClick(); };
  return b;
}

function renderChips() {
  const cats = $('cats'); cats.textContent = '';
  const counts = {};
  data.products.forEach((p) => (counts[p.category] = (counts[p.category] || 0) + 1));
  cats.appendChild(chip('Все', data.products.length, state.cat === 'all', () => { state.cat = 'all'; update(); }));
  const owned = data.products.filter((p) => p.owned).length;
  if (owned) cats.appendChild(chip('✅ Мои', owned, state.cat === 'owned', () => { state.cat = 'owned'; update(); }));
  Object.entries(data.categories).forEach(([key, label]) => {
    if (counts[key]) cats.appendChild(chip(label, counts[key], state.cat === key, () => { state.cat = key; update(); }));
  });
  const plats = $('plats'); plats.textContent = '';
  [['all', 'Все платформы'], ['pe', '📱 PE'], ['bedrock', '🧱 Bedrock']].forEach(([key, label]) =>
    plats.appendChild(chip(label, null, state.plat === key, () => { state.plat = key; update(); })));
}

function filtered() {
  const words = norm(state.q).split(/\\s+/).filter(Boolean);
  let list = data.products.filter((p) => {
    if (state.cat === 'owned' ? !p.owned : state.cat !== 'all' && p.category !== state.cat) return false;
    if (state.plat !== 'all' && p.platform !== state.plat && p.platform !== 'both') return false;
    const hay = norm(p.title + ' ' + p.description + ' ' + (data.categories[p.category] || ''));
    return words.every((w) => hay.includes(w));
  });
  const by = {
    new: (a, b) => b.created_at - a.created_at,
    pop: (a, b) => b.sold - a.sold || b.created_at - a.created_at,
    cheap: (a, b) => (a.service ? 1 : 0) - (b.service ? 1 : 0) || a.price - b.price,
    exp: (a, b) => (a.service ? 1 : 0) - (b.service ? 1 : 0) || b.price - a.price,
    name: (a, b) => a.title.localeCompare(b.title, 'ru'),
  }[state.sort];
  if (words.length) {
    // при поиске выше те, где слово есть в названии
    const inTitle = (p) => (words.every((w) => norm(p.title).includes(w)) ? 0 : 1);
    list.sort((a, b) => inTitle(a) - inTitle(b) || by(a, b));
  } else list.sort(by);
  return list;
}

function priceNode(p) {
  if (p.service) return el('div', 'price', '💬 Цена по договорённости');
  const d = el('div', 'price', p.price + ' ⭐');
  if (p.kzt) d.appendChild(el('span', 'kzt', ' · ' + fmt(p.kzt) + ' ₸'));
  return d;
}

function renderGrid() {
  const grid = $('grid'); grid.textContent = '';
  const list = filtered();
  $('count').textContent = list.length ? 'Найдено: ' + list.length : '';
  if (!list.length) {
    const e = el('div', 'empty'); e.style.gridColumn = '1 / -1';
    e.appendChild(el('b', null, '🔍'));
    e.appendChild(document.createTextNode(data.products.length ? 'Ничего не найдено. Попробуйте другое слово или категорию.' : 'Каталог пока пуст — скоро здесь появятся плагины.'));
    grid.appendChild(e);
    return;
  }
  list.forEach((p) => {
    const card = el('div', 'card');
    const wrap = el('div', 'wrap');
    const img = el('img', 'cover'); img.loading = 'lazy'; img.src = p.img; img.alt = '';
    wrap.appendChild(img);
    const badges = el('div', 'badges');
    if (p.owned) badges.appendChild(el('span', 'badge own', '✓ куплено'));
    else if (p.is_new) badges.appendChild(el('span', 'badge new', 'NEW'));
    if (p.sold >= 3 && !p.owned) badges.appendChild(el('span', 'badge', '🔥 ' + p.sold));
    wrap.appendChild(badges);
    card.appendChild(wrap);
    const body = el('div', 'body');
    body.appendChild(el('div', 'name', p.title));
    body.appendChild(el('div', 'meta', p.service ? 'VK · Telegram · Discord' : (data.categories[p.category] || '') + ' · ' + data.platforms[p.platform]));
    body.appendChild(priceNode(p));
    card.appendChild(body);
    card.onclick = () => { haptic(); openProduct(p); };
    grid.appendChild(card);
  });
}

function update() { renderChips(); renderGrid(); }

function syncBack() {
  if (!tg) return;
  const any = $('chat').classList.contains('open') || $('sheet').classList.contains('open');
  any ? tg.BackButton.show() : tg.BackButton.hide();
}
function closeProduct() {
  $('sheet').classList.remove('open'); $('actions').classList.remove('open');
  syncBack();
  history.replaceState(null, '', location.pathname);
}
function goBack() { $('chat').classList.contains('open') ? closeChat() : closeProduct(); }

function openProduct(p) {
  const s = $('sheet'); s.textContent = '';
  const wrap = el('div', 'wrap');
  const img = el('img', 'cover'); img.src = p.img; wrap.appendChild(img);
  if (!tg) { const back = el('button', 'back', '‹'); back.onclick = closeProduct; wrap.appendChild(back); }
  s.appendChild(wrap);
  const c = el('div', 'content');
  c.appendChild(el('h1', null, p.title));
  const tags = el('div', 'tags');
  (p.service ? [data.categories[p.category]] : [data.platforms[p.platform], data.categories[p.category], p.version && 'v' + p.version, p.sold && '🔥 Купили: ' + p.sold, p.is_new && '🆕 Новинка'])
    .filter(Boolean).forEach((t) => tags.appendChild(el('span', 'tag', t)));
  c.appendChild(tags);
  c.appendChild(priceNode(p));
  c.appendChild(el('p', 'desc', p.description));
  const ask = el('button', 'ask', p.service ? '💬 Задать вопрос' : '💬 Задать вопрос по плагину');
  ask.onclick = () => { haptic(); openChat('По плагину «' + p.title + '»: '); };
  c.appendChild(ask);
  s.appendChild(c);

  const a = $('actions'); a.textContent = '';
  const add = (cls, label, fn) => { const b = el('button', cls, label); b.onclick = () => { haptic(); fn(b); }; a.appendChild(b); };
  if (p.service) {
    add('primary', '📝 Оформить заказ', () => act(p, 'order'));
  } else if (!p.owned && data.free_plugin) {
    add('primary', '🎁 Забрать бесплатно (награда)', () => act(p, 'claim'));
    add('secondary', '⭐ Купить за ' + p.price + ' Stars', () => act(p, 'invoice'));
  } else if (p.owned) {
    add('primary', '📥 Получить файл в чат', () => act(p, 'download'));
  } else {
    add('primary', '⭐ Купить за ' + p.price + ' Stars', () => act(p, 'invoice'));
    if (data.payments.kaspi || data.payments.crypto) {
      const other = [data.payments.kaspi && 'Kaspi', data.payments.crypto && 'крипта'].filter(Boolean).join(' / ');
      add('secondary', '💳 Другие способы (' + other + ')', () => act(p, 'card'));
    }
  }
  s.classList.add('open'); a.classList.add('open'); s.scrollTop = 0;
  syncBack();
  history.replaceState(null, '', '?p=' + p.id);
}

async function act(p, action) {
  if (!initData) { toast('Откройте каталог из бота в Telegram'); return; }
  let r;
  try {
    r = await fetch('/app/api/action', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ initData, id: p.id, action }) }).then((x) => x.json());
  } catch (e) { r = { ok: false, error: 'Нет связи, попробуйте ещё раз' }; }
  if (!r.ok) { toast(r.error || 'Ошибка'); return; }
  if (action === 'invoice') {
    tg.openInvoice(r.link, (status) => {
      if (status === 'paid') {
        p.owned = true; toast('🎉 Оплачено! Файл уже в чате с ботом');
        try { tg.HapticFeedback.notificationOccurred('success'); } catch (e) {}
        openProduct(p); renderChips();
      } else if (status === 'failed') toast('Оплата не прошла');
    });
  } else {
    toast(r.message || 'Готово');
    if (action === 'claim') { p.owned = true; data.free_plugin = false; openProduct(p); renderChips(); renderGrid(); }
    if (action === 'card' || action === 'order' || action === 'promo') setTimeout(() => tg.close(), 900);
  }
}

$('q').addEventListener('input', (e) => {
  state.q = e.target.value; $('clear').style.display = state.q ? 'block' : 'none'; renderGrid();
});
$('clear').onclick = () => { $('q').value = ''; state.q = ''; $('clear').style.display = 'none'; renderGrid(); };
$('sort').onchange = (e) => { state.sort = e.target.value; renderGrid(); };
if (tg) tg.BackButton.onClick(goBack);

// ── чат поддержки ──
const chat = { last: 0, timer: null, photo: null, sending: false, loaded: false };
function setUnread(n) { const d = $('supDot'); d.textContent = n; d.style.display = n ? 'block' : 'none'; }
const hhmm = (ts) => { const d = new Date(ts * 1000); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

function addMsg(m) {
  const box = $('msgs');
  const hello = box.querySelector('.hello'); if (hello) hello.remove();
  const b = el('div', 'msg ' + (m.mine ? 'me' : 'them'));
  if (!m.mine) b.appendChild(el('div', 'who', '🛟 Поддержка'));
  if (m.img) { const i = el('img'); i.src = m.img; i.alt = ''; i.onload = () => scrollDown(); b.appendChild(i); }
  if (m.file) b.appendChild(el('div', 'file', '📎 ' + m.file + ' — отправлен в чат с ботом'));
  if (m.text) b.appendChild(document.createTextNode(m.text));
  b.appendChild(el('div', 't', hhmm(m.at)));
  box.appendChild(b);
}
function scrollDown() { const box = $('msgs'); box.scrollTop = box.scrollHeight; }

function hello() {
  const h = el('div', 'hello'); h.appendChild(el('b', null, '👋'));
  h.appendChild(document.createTextNode('Здравствуйте! Напишите вопрос или опишите проблему — поможем с выбором, установкой, настройкой и оплатой. Можно прикрепить скриншот 📎'));
  return h;
}

async function loadChat() {
  if (!initData) return;
  let r;
  try { r = await fetch('/app/api/support?after=' + chat.last, { headers: { 'X-Init-Data': initData } }).then((x) => x.json()); }
  catch (e) { return; }
  if (!r.ok) return;
  if (!chat.loaded) { chat.loaded = true; if (!r.messages.length) $('msgs').appendChild(hello()); }
  const fresh = r.messages.filter((m) => m.id > chat.last);
  fresh.forEach((m) => { addMsg(m); chat.last = Math.max(chat.last, m.id); });
  if (fresh.length) { scrollDown(); if (fresh.some((m) => !m.mine)) { try { tg.HapticFeedback.notificationOccurred('success'); } catch (e) {} } }
  setUnread(0);
}

function openChat(draft) {
  $('chat').classList.add('open'); syncBack();
  if (!initData) { $('msgs').textContent = ''; $('msgs').appendChild(el('div', 'hello', 'Откройте каталог из бота в Telegram, чтобы написать в поддержку.')); return; }
  if (draft && !$('text').value) $('text').value = draft;
  loadChat().then(scrollDown);
  clearInterval(chat.timer); chat.timer = setInterval(loadChat, 5000);
}
function closeChat() { $('chat').classList.remove('open'); clearInterval(chat.timer); syncBack(); }

// фото ужимаем на телефоне до 1600px — быстрее загрузка
function shrink(file) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => resolve(b || file), 'image/jpeg', 0.85);
    };
    img.onerror = () => resolve(file);
    img.src = URL.createObjectURL(file);
  });
}
function clearPhoto() { chat.photo = null; $('preview').style.display = 'none'; $('file').value = ''; }

async function sendChat() {
  const text = $('text').value.trim();
  if ((!text && !chat.photo) || chat.sending) return;
  chat.sending = true; $('sendBtn').disabled = true;
  const form = new FormData();
  form.append('initData', initData); form.append('text', text);
  if (chat.photo) form.append('photo', chat.photo, 'photo.jpg');
  let r;
  try { r = await fetch('/app/api/support', { method: 'POST', body: form }).then((x) => x.json()); }
  catch (e) { r = { ok: false, error: 'Нет связи, попробуйте ещё раз' }; }
  chat.sending = false; $('sendBtn').disabled = false;
  if (!r.ok) { toast(r.error || 'Не отправлено'); return; }
  $('text').value = ''; $('text').style.height = ''; clearPhoto();
  try { tg.HapticFeedback.impactOccurred('light'); } catch (e) {}
  await loadChat();
}

if ($('live')) $('live').onclick = (e) => { if (tg && tg.openTelegramLink) { e.preventDefault(); tg.openTelegramLink($('live').href); } };
$('promo').onclick = () => { haptic(); if (!data.free_plugin) act({ id: 0 }, 'promo'); };
$('supBtn').onclick = () => { haptic(); openChat(); };
$('chatClose').onclick = closeChat;
$('sendBtn').onclick = sendChat;
$('attach').onclick = () => $('file').click();
$('previewDel').onclick = clearPhoto;
$('file').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  if (!/^image\\//.test(f.type)) { toast('Можно прикрепить только картинку'); return; }
  chat.photo = await shrink(f);
  $('previewImg').src = URL.createObjectURL(chat.photo); $('preview').style.display = 'flex';
};
$('text').addEventListener('input', (e) => { e.target.style.height = ''; e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px'; });
if (new URLSearchParams(location.search).get('support')) openChat();

fetch('/app/api/catalog', { headers: { 'X-Init-Data': initData } })
  .then((r) => r.json())
  .then((d) => {
    data = d; update(); setUnread(d.support_unread || 0);
    if (d.free_plugin) $('promoText').innerHTML = '<b>Награда ждёт!</b>Выберите любой плагин и нажмите «Забрать бесплатно»';
    if (new URLSearchParams(location.search).get('support')) return;
    const id = Number(new URLSearchParams(location.search).get('p'));
    const p = id && data.products.find((x) => x.id === id);
    if (p) openProduct(p);
  })
  .catch(() => { $('grid').textContent = ''; $('grid').appendChild(el('div', 'empty', 'Не удалось загрузить каталог. Закройте и откройте снова.')); });
</script>
</body>
</html>`;
}
