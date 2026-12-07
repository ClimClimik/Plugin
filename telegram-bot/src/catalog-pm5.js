// Готовые плагины для PocketMine-MP 5 из папки pm5-plugins/: админ добавляет их в каталог командой /import.
// Файлы и обложки встраиваются в воркер, при импорте загружаются в Telegram и дальше хранятся там по file_id.

import economyPhar from '../../pm5-plugins/dist/PSEconomy_v1.0.0.phar';
import teleportPhar from '../../pm5-plugins/dist/PSTeleport_v1.0.0.phar';
import regionsPhar from '../../pm5-plugins/dist/PSRegions_v1.0.0.phar';
import essentialsPhar from '../../pm5-plugins/dist/PSEssentials_v1.0.0.phar';
import economyJpg from '../../pm5-plugins/covers/economy.jpg';
import teleportJpg from '../../pm5-plugins/covers/teleport.jpg';
import regionsJpg from '../../pm5-plugins/covers/regions.jpg';
import essentialsJpg from '../../pm5-plugins/covers/essentials.jpg';

const FOOTER = '\n\n📦 Установка: положите .phar в папку plugins сервера и перезапустите его.\nЯдро: PocketMine-MP 5 · Язык: русский · Всё настраивается в config.yml';

export const PM5_PLUGINS = [
  {
    title: 'PSEconomy — Экономика и магазин',
    category: 'economy',
    price: 150,
    fileName: 'PSEconomy_v1.0.0.phar',
    file: economyPhar,
    cover: economyJpg,
    description:
      '💰 Полная экономика для сервера: баланс, переводы между игроками, топ богачей, магазин с категориями ' +
      'через меню-формы и продажа предметов из руки.\n\n' +
      'Команды: /money /pay /topmoney /shop /sell /sell all\n' +
      'Админ: /setmoney /addmoney /takemoney\n\n' +
      '✔ Стартовый баланс, валюта и цены — в конфиге\n' +
      '✔ Покупка и продажа наборами, количество — ползунком\n' +
      '✔ Автосохранение данных\n' +
      '✔ API для других плагинов' + FOOTER,
  },
  {
    title: 'PSTeleport — Дома, варпы, спавн',
    category: 'teleport',
    price: 100,
    fileName: 'PSTeleport_v1.0.0.phar',
    file: teleportPhar,
    cover: teleportJpg,
    description:
      '🏠 Все телепорты в одном плагине: дома, варпы с меню, спавн, запросы /tpa и возврат на место смерти.\n\n' +
      'Команды: /sethome /home /homes /delhome /warp /setwarp /delwarp /spawn /setspawn /tpa /tpahere /tpaccept /tpdeny /back\n\n' +
      '✔ Лимит домов (у VIP — больше)\n' +
      '✔ Задержка перед телепортом, отмена при движении\n' +
      '✔ Меню выбора дома и варпа\n' +
      '✔ Телепорт на спавн при входе (по желанию)' + FOOTER,
  },
  {
    title: 'PSRegions — Приват территорий',
    category: 'protect',
    price: 150,
    fileName: 'PSRegions_v1.0.0.phar',
    file: regionsPhar,
    cover: regionsJpg,
    description:
      '🛡 Защита построек от гриферов. Выделяешь территорию топориком — и никто чужой не сломает, ' +
      'не построит и не откроет сундук.\n\n' +
      'Команды: /rg wand /rg create /rg delete /rg addmember /rg removemember /rg list /rg info /rg flag\n\n' +
      '✔ Защита от взрывов, огня, лавы и воды\n' +
      '✔ Флаги PvP и использования (сундуки, двери)\n' +
      '✔ Друзья в регионе, надписи при входе и выходе\n' +
      '✔ Лимиты на количество и площадь регионов' + FOOTER,
  },
  {
    title: 'PSEssentials — Наборы, ранги, чат',
    category: 'essentials',
    price: 100,
    fileName: 'PSEssentials_v1.0.0.phar',
    file: essentialsPhar,
    cover: essentialsJpg,
    description:
      '⭐ Всё для старта сервера: наборы, ранги, красивый чат и приветствия.\n\n' +
      'Команды: /kit /setrank /ranks\n\n' +
      '✔ Наборы с кулдауном, зачарованиями и автонадеванием брони\n' +
      '✔ Ранги Игрок / VIP / Модер / Админ — префикс в чате и над головой\n' +
      '✔ Антиспам в чате\n' +
      '✔ Сообщения входа и выхода, титр, стартовый набор новичку' + FOOTER,
  },
];
