# 🛒 Бот-магазин плагинов Minecraft PE / Bedrock

Telegram-бот для продажи плагинов (PocketMine-MP, аддоны Bedrock и т.п.).
**VPS не нужен**: бот работает на бесплатном тарифе Cloudflare Workers.

## Возможности

**Для покупателей**
- Каталог с разделами 📱 Pocket Edition / 🧱 Bedrock Edition / все плагины, листание страниц
- Карточка плагина: описание, платформа, версия, цена
- Оплата в **Telegram Stars ⭐**. Telegram требует Stars для цифровых товаров, а платёжный провайдер не нужен
- Файл приходит сразу после оплаты
- «📦 Мои покупки»: повторное скачивание, всегда последняя версия файла
- Обязательные для платежей команды `/paysupport` и `/terms`
- Ссылки на конкретный товар: `https://t.me/ВАШ_БОТ?start=p_ID`

**Для админа** (`/admin`)
- `/add` — пошаговое добавление плагина: файл → название → описание → платформа → версия → цена
- `/products`, `/set ID поле значение`, `/hide ID`, `/show ID`
- `/update ID` — загрузить новую версию файла, покупатели получат её в «Мои покупки»
- `/stats`, `/sales` — статистика и последние продажи
- `/refund ID_платежа` — вернуть Stars покупателю
- Уведомление о каждой продаже

Файлы плагинов хранятся прямо в Telegram (по `file_id`), поэтому отдельное хранилище не нужно.

## Установка (≈10 минут)

Нужны Node.js 18+ и бесплатный аккаунт на [cloudflare.com](https://dash.cloudflare.com/sign-up).

1. **Создайте бота** у [@BotFather](https://t.me/BotFather) (`/newbot`) и сохраните токен.
2. **Установите зависимости и войдите в Cloudflare:**
   ```bash
   cd telegram-bot
   npm install
   npx wrangler login
   ```
3. **Создайте базу данных:**
   ```bash
   npx wrangler d1 create mc-plugin-shop
   ```
   Скопируйте `database_id` из вывода в `wrangler.toml`, затем создайте таблицы:
   ```bash
   npm run db:init
   ```
4. **Настройте `wrangler.toml`** (раздел `[vars]`):
   - `ADMIN_IDS` — ваш Telegram ID (узнать: [@userinfobot](https://t.me/userinfobot)); несколько ID пишутся через запятую
   - `SUPPORT_CONTACT` — ваш @username для поддержки
   - `BOT_USERNAME` — username бота без `@`
5. **Добавьте секреты:**
   ```bash
   npx wrangler secret put BOT_TOKEN        # токен от BotFather
   npx wrangler secret put WEBHOOK_SECRET   # любая длинная строка из латиницы, цифр, _ и -
   ```
6. **Опубликуйте бота:**
   ```bash
   npm run deploy
   ```
   Wrangler покажет адрес вида `https://mc-plugin-shop-bot.ИМЯ.workers.dev`.
7. **Подключите вебхук.** Откройте в браузере
   `https://mc-plugin-shop-bot.ИМЯ.workers.dev/setup?secret=ВАШ_WEBHOOK_SECRET`.
   В ответе должно быть `"ok": true`.
8. Напишите боту `/admin`, затем `/add`, и добавьте первый плагин 🎉

## Деньги

Stars копятся на балансе бота. Вывести их можно через [Fragment](https://fragment.com) (в TON) в разделе
бота у @BotFather. Telegram удерживает Stars 21 день после покупки.

## Тест

```bash
npm test
```
Тест запускает бота локально с поддельным Telegram API и проверяет весь путь: добавление плагина,
каталог, счёт, оплату, выдачу файла, повторное скачивание, изменение и возврат.

## Лимиты бесплатного тарифа

Cloudflare Workers Free даёт 100 000 запросов в сутки, D1 — 5 ГБ и 5 млн чтений в сутки. Для магазина
плагинов этого хватит с большим запасом. Пользователям не нужен доступ к `workers.dev`: туда обращаются
только серверы Telegram.
