<?php

declare(strict_types=1);

namespace PluginsShop\PSEssentials;

use pocketmine\inventory\ArmorInventory;
use pocketmine\item\enchantment\EnchantmentInstance;
use pocketmine\item\enchantment\StringToEnchantmentParser;
use pocketmine\item\Item;
use pocketmine\item\StringToItemParser;
use pocketmine\player\Player;

final class Kit{
	public const SLOTS = ["helmet", "chestplate", "leggings", "boots"];

	/** @param list<array{item: Item, slot: string}> $items */
	public function __construct(
		public readonly string $id,
		public readonly string $display,
		public readonly string $icon,
		public readonly string $permission,
		public readonly int $cooldown,
		private array $items
	){}

	/**
	 * @param array<string, mixed> $data
	 * @param \Closure(string) : void $warn
	 */
	public static function fromConfig(string $id, array $data, \Closure $warn) : self{
		$items = [];
		foreach((array) ($data["items"] ?? []) as $entry){
			if(!is_array($entry) || !isset($entry["id"])){
				continue;
			}
			$item = StringToItemParser::getInstance()->parse((string) $entry["id"]);
			if($item === null){
				$warn("Набор $id: неизвестный предмет \"" . $entry["id"] . "\" — пропущен");
				continue;
			}
			$item->setCount(max(1, (int) ($entry["count"] ?? 1)));
			if(isset($entry["name"])){
				$item->setCustomName((string) $entry["name"]);
			}
			foreach((array) ($entry["enchantments"] ?? []) as $name => $level){
				$enchantment = StringToEnchantmentParser::getInstance()->parse((string) $name);
				if($enchantment === null){
					$warn("Набор $id: неизвестное зачарование \"$name\" — пропущено");
					continue;
				}
				$item->addEnchantment(new EnchantmentInstance($enchantment, max(1, (int) $level)));
			}
			$slot = strtolower((string) ($entry["slot"] ?? ""));
			$items[] = ["item" => $item, "slot" => in_array($slot, self::SLOTS, true) ? $slot : ""];
		}
		return new self(
			$id,
			(string) ($data["display"] ?? $id),
			(string) ($data["icon"] ?? ""),
			(string) ($data["permission"] ?? ""),
			(int) ($data["cooldown"] ?? 0),
			$items
		);
	}

	public function canUse(Player $player) : bool{
		return $this->permission === "" || $player->hasPermission($this->permission);
	}

	/** Выдаёт набор. Возвращает true, если что-то не поместилось и выпало на землю. */
	public function give(Player $player) : bool{
		$inventory = $player->getInventory();
		$armor = $player->getArmorInventory();
		$dropped = false;
		foreach($this->items as $entry){
			$item = clone $entry["item"];
			$slot = match($entry["slot"]){
				"helmet" => ArmorInventory::SLOT_HEAD,
				"chestplate" => ArmorInventory::SLOT_CHEST,
				"leggings" => ArmorInventory::SLOT_LEGS,
				"boots" => ArmorInventory::SLOT_FEET,
				default => null
			};
			$equipped = false;
			if($slot !== null && $armor->getItem($slot)->isNull()){
				$armor->setItem($slot, $item);
				$equipped = true;
			}
			if($equipped){
				continue;
			}
			foreach($inventory->addItem($item) as $leftover){
				$player->getWorld()->dropItem($player->getPosition(), $leftover);
				$dropped = true;
			}
		}
		return $dropped;
	}
}
