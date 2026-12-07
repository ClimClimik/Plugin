// Мини-приложение каталога (Telegram Web App): поиск, категории, сортировка, карточки с картинками.
// Отдаётся воркером по адресу /app, данные берёт из /app/api/catalog.

export function appHtml(shopName) {
  const title = String(shopName).replace(/[<>&"]/g, '');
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
  @keyframes sk { from { background-position: 200% 0; } to { background-position: -200% 0; } }
</style>
</head>
<body>
<header>
  <div class="search">
    <span>🔎</span>
    <input id="q" type="search" placeholder="Поиск плагинов…" autocomplete="off" enterkeyhint="search">
    <button class="clear" id="clear" aria-label="Очистить">✕</button>
  </div>
  <div class="chips" id="cats"></div>
  <div class="chips" id="plats"></div>
</header>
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
    cheap: (a, b) => a.price - b.price,
    exp: (a, b) => b.price - a.price,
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
    body.appendChild(el('div', 'meta', (data.categories[p.category] || '') + ' · ' + data.platforms[p.platform]));
    body.appendChild(priceNode(p));
    card.appendChild(body);
    card.onclick = () => { haptic(); openProduct(p); };
    grid.appendChild(card);
  });
}

function update() { renderChips(); renderGrid(); }

function closeProduct() {
  $('sheet').classList.remove('open'); $('actions').classList.remove('open');
  if (tg) tg.BackButton.hide();
  history.replaceState(null, '', location.pathname);
}

function openProduct(p) {
  const s = $('sheet'); s.textContent = '';
  const wrap = el('div', 'wrap');
  const img = el('img', 'cover'); img.src = p.img; wrap.appendChild(img);
  if (!tg) { const back = el('button', 'back', '‹'); back.onclick = closeProduct; wrap.appendChild(back); }
  s.appendChild(wrap);
  const c = el('div', 'content');
  c.appendChild(el('h1', null, p.title));
  const tags = el('div', 'tags');
  [data.platforms[p.platform], data.categories[p.category], p.version && 'v' + p.version, p.sold && '🔥 Купили: ' + p.sold, p.is_new && '🆕 Новинка']
    .filter(Boolean).forEach((t) => tags.appendChild(el('span', 'tag', t)));
  c.appendChild(tags);
  c.appendChild(priceNode(p));
  c.appendChild(el('p', 'desc', p.description));
  s.appendChild(c);

  const a = $('actions'); a.textContent = '';
  const add = (cls, label, fn) => { const b = el('button', cls, label); b.onclick = () => { haptic(); fn(b); }; a.appendChild(b); };
  if (p.owned) {
    add('primary', '📥 Получить файл в чат', () => act(p, 'download'));
  } else {
    add('primary', '⭐ Купить за ' + p.price + ' Stars', () => act(p, 'invoice'));
    if (data.payments.kaspi || data.payments.crypto) {
      const other = [data.payments.kaspi && 'Kaspi', data.payments.crypto && 'крипта'].filter(Boolean).join(' / ');
      add('secondary', '💳 Другие способы (' + other + ')', () => act(p, 'card'));
    }
  }
  s.classList.add('open'); a.classList.add('open'); s.scrollTop = 0;
  if (tg) { tg.BackButton.show(); }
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
    if (action === 'card') setTimeout(() => tg.close(), 900);
  }
}

$('q').addEventListener('input', (e) => {
  state.q = e.target.value; $('clear').style.display = state.q ? 'block' : 'none'; renderGrid();
});
$('clear').onclick = () => { $('q').value = ''; state.q = ''; $('clear').style.display = 'none'; renderGrid(); };
$('sort').onchange = (e) => { state.sort = e.target.value; renderGrid(); };
if (tg) tg.BackButton.onClick(closeProduct);

fetch('/app/api/catalog', { headers: { 'X-Init-Data': initData } })
  .then((r) => r.json())
  .then((d) => {
    data = d; update();
    const id = Number(new URLSearchParams(location.search).get('p'));
    const p = id && data.products.find((x) => x.id === id);
    if (p) openProduct(p);
  })
  .catch(() => { $('grid').textContent = ''; $('grid').appendChild(el('div', 'empty', 'Не удалось загрузить каталог. Закройте и откройте снова.')); });
</script>
</body>
</html>`;
}
