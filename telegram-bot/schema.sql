/* Схема базы данных D1 для бота-магазина плагинов.
   Комментарии только в стиле слэш-звёздочка: консоль D1 склеивает строки,
   и комментарии с двумя дефисами ломают запрос. */

CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', platform TEXT NOT NULL CHECK (platform IN ('pe', 'bedrock', 'both')), version TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL CHECK (price >= 1), file_id TEXT NOT NULL, file_name TEXT NOT NULL DEFAULT '', photo_id TEXT, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS purchases (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, product_id INTEGER NOT NULL, amount INTEGER NOT NULL, charge_id TEXT NOT NULL UNIQUE, refunded INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS idx_purchases_user ON purchases (user_id, product_id);

CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT, first_name TEXT, created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS admin_state (user_id INTEGER PRIMARY KEY, step TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}');

/* Плагины на заказ */
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, username TEXT, core TEXT NOT NULL, version TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, description TEXT NOT NULL, budget TEXT NOT NULL, deadline TEXT NOT NULL, attachment TEXT, attachment_type TEXT, status TEXT NOT NULL DEFAULT 'new', price INTEGER, charge_id TEXT, created_at INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS idx_orders_user ON orders (user_id);

/* Кэш file_id картинок бота в Telegram (чтобы не перекачивать их при каждом показе) */
CREATE TABLE IF NOT EXISTS media (key TEXT PRIMARY KEY, file_id TEXT NOT NULL);

/* Если база создана старой версией (без photo_id), выполните один раз:
   ALTER TABLE products ADD COLUMN photo_id TEXT;
   CREATE TABLE IF NOT EXISTS media (key TEXT PRIMARY KEY, file_id TEXT NOT NULL); */
