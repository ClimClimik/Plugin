<?php

declare(strict_types=1);

namespace PluginsShop\PSEssentials;

use pocketmine\lang\Translatable;
use pocketmine\player\chat\ChatFormatter;

/** Форматирует сообщение в чате по шаблону ранга: «§c[Админ] §e{name} » {message}». */
final class RankChatFormatter implements ChatFormatter{
	public function __construct(private string $format){}

	public function format(string $username, string $message) : Translatable|string{
		return str_replace(["{name}", "{message}"], [$username, $message], $this->format);
	}
}
