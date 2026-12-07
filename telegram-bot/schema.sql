-- Схема базы данных D1 для бота-магазина плагинов

CREATE TABLE IF NOT EXISTS products (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT    NOT NULL,
  description TEXT    NOT NULL DEFAULT '',
  platform    TEXT    NOT NULL CHECK (platform IN ('pe', 'bedrock', 'both')),
  version     TEXT    NOT NULL DEFAULT '',
  price       INTEGER NOT NULL CHECK (price >= 1),   -- цена в Telegram Stars
  file_id     TEXT    NOT NULL,                      -- file_id документа в Telegram
  file_name   TEXT    NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1,            -- 0 = скрыт из каталога
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS purchases (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL,
  product_id  INTEGER NOT NULL,
  amount      INTEGER NOT NULL,
  charge_id   TEXT    NOT NULL UNIQUE,               -- telegram_payment_charge_id
  refunded    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_purchases_user ON purchases (user_id, product_id);

CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY,
  username    TEXT,
  first_name  TEXT,
  created_at  INTEGER NOT NULL
);

-- Состояние пошагового мастера для админа (Worker не хранит память между запросами)
CREATE TABLE IF NOT EXISTS admin_state (
  user_id     INTEGER PRIMARY KEY,
  step        TEXT    NOT NULL,
  data        TEXT    NOT NULL DEFAULT '{}'
);
