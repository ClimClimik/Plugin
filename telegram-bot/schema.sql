/* Схема базы данных D1 для бота-магазина плагинов.
   Комментарии только в стиле слэш-звёздочка: консоль D1 склеивает строки,
   и комментарии с двумя дефисами ломают запрос. */

CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', platform TEXT NOT NULL CHECK (platform IN ('pe', 'bedrock', 'both')), version TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL CHECK (price >= 1), file_id TEXT NOT NULL, file_name TEXT NOT NULL DEFAULT '', photo_id TEXT, price_kzt INTEGER, category TEXT NOT NULL DEFAULT 'other', active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS purchases (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, product_id INTEGER NOT NULL, amount INTEGER NOT NULL, charge_id TEXT NOT NULL UNIQUE, refunded INTEGER NOT NULL DEFAULT 0, method TEXT NOT NULL DEFAULT 'stars', amount_kzt INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS idx_purchases_user ON purchases (user_id, product_id);

CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT, first_name TEXT, created_at INTEGER NOT NULL, ref_by INTEGER);

CREATE TABLE IF NOT EXISTS admin_state (user_id INTEGER PRIMARY KEY, step TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}');

/* Плагины на заказ */
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, username TEXT, core TEXT NOT NULL, version TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, description TEXT NOT NULL, budget TEXT NOT NULL, deadline TEXT NOT NULL, attachment TEXT, attachment_type TEXT, status TEXT NOT NULL DEFAULT 'new', price INTEGER, price_kzt INTEGER, charge_id TEXT, promo INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS idx_orders_user ON orders (user_id);

/* Кэш file_id картинок бота в Telegram (чтобы не перекачивать их при каждом показе) */
CREATE TABLE IF NOT EXISTS media (key TEXT PRIMARY KEY, file_id TEXT NOT NULL);

/* Настройки магазина (оплата Kaspi и т.п.) */
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

/* Оплаты через Kaspi: проверяются админом вручную */
CREATE TABLE IF NOT EXISTS kaspi_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, username TEXT, product_id INTEGER NOT NULL, order_id INTEGER, amount INTEGER NOT NULL, phone TEXT, receipt TEXT, receipt_type TEXT, status TEXT NOT NULL DEFAULT 'review', created_at INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS idx_kaspi_user ON kaspi_payments (user_id, product_id);

/* Счета @CryptoBot (Crypto Pay API) */
CREATE TABLE IF NOT EXISTS crypto_invoices (invoice_id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, username TEXT, product_id INTEGER, order_id INTEGER, amount_kzt INTEGER NOT NULL, pay_url TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', paid_asset TEXT, paid_amount TEXT, created_at INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS idx_crypto_user ON crypto_invoices (user_id, status);

/* Рассылки: копия сообщения админа всем пользователям, отправляется порциями */
CREATE TABLE IF NOT EXISTS broadcasts (id INTEGER PRIMARY KEY AUTOINCREMENT, admin_chat INTEGER NOT NULL, message_id INTEGER NOT NULL, with_button INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'sending', total INTEGER NOT NULL DEFAULT 0, sent INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, last_user_id INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, finished_at INTEGER);

/* Если база создана старой версией (без photo_id), выполните один раз:
   ALTER TABLE products ADD COLUMN photo_id TEXT;
   CREATE TABLE IF NOT EXISTS media (key TEXT PRIMARY KEY, file_id TEXT NOT NULL);
   Для оплаты Kaspi (база до её появления):
   ALTER TABLE products ADD COLUMN price_kzt INTEGER;
   ALTER TABLE purchases ADD COLUMN method TEXT NOT NULL DEFAULT 'stars';
   ALTER TABLE purchases ADD COLUMN amount_kzt INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE orders ADD COLUMN price_kzt INTEGER;
   ALTER TABLE products ADD COLUMN category TEXT NOT NULL DEFAULT 'other';
   и две таблицы выше: settings, kaspi_payments
   (если kaspi_payments уже создана: ALTER TABLE kaspi_payments ADD COLUMN order_id INTEGER;) */

-- Техподдержка: переписка покупателя с сотрудниками
CREATE TABLE IF NOT EXISTS support_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  from_staff INTEGER NOT NULL DEFAULT 0,
  staff_id INTEGER,
  text TEXT,
  photo_id TEXT,
  doc_id TEXT,
  doc_name TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_user ON support_messages (user_id, id);
-- status: open (ждёт ответа) / answered / closed; user_read — последний прочитанный ответ
CREATE TABLE IF NOT EXISTS support_tickets (
  user_id INTEGER PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'open',
  user_read INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
-- какое уведомление у какого сотрудника относится к какому покупателю (для ответа реплаем)
CREATE TABLE IF NOT EXISTS support_links (
  chat_id INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  PRIMARY KEY (chat_id, message_id)
);

-- Бесплатный плагин за рассылку: скриншоты (проверяет админ) и награды
CREATE TABLE IF NOT EXISTS promo_proofs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  file_id TEXT NOT NULL,
  file_unique_id TEXT NOT NULL UNIQUE,
  is_doc INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'review', -- review / ok / no
  decided_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_promo_user ON promo_proofs (user_id, status);
CREATE TABLE IF NOT EXISTS promo_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL, -- plugin / order
  status TEXT NOT NULL DEFAULT 'ready', -- ready / used
  product_id INTEGER,
  order_id INTEGER,
  created_at INTEGER NOT NULL,
  used_at INTEGER,
  UNIQUE (user_id, kind)
);
/* Обновление существующей базы для бесплатного плагина:
   ALTER TABLE users ADD COLUMN ref_by INTEGER;
   ALTER TABLE orders ADD COLUMN promo INTEGER NOT NULL DEFAULT 0;
   и две таблицы выше */
