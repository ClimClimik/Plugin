<?php

declare(strict_types=1);

namespace PluginsShop\PSEconomy;

use pocketmine\item\Item;
use pocketmine\item\StringToItemParser;
use pocketmine\player\Player;
use PluginsShop\PSEconomy\form\CustomForm;
use PluginsShop\PSEconomy\form\SimpleForm;

/**
 * Магазин с формами: категории → товары → покупка / продажа.
 */
final class Shop{
	/** @var list<array{name: string, icon: string, items: list<ShopItem>}> */
	private array $categories = [];

	public function __construct(private Main $plugin){
		$categories = $plugin->getConfig()->getNested("shop.categories", []);
		if(!is_array($categories)){
			return;
		}
		foreach($categories as $category){
			if(!is_array($category)){
				continue;
			}
			$items = [];
			foreach((array) ($category["items"] ?? []) as $entry){
				if(!is_array($entry) || !isset($entry["id"])){
					continue;
				}
				$item = StringToItemParser::getInstance()->parse((string) $entry["id"]);
				if($item === null){
					$plugin->getLogger()->warning("Магазин: неизвестный предмет \"" . $entry["id"] . "\" — пропущен");
					continue;
				}
				$items[] = new ShopItem(
					$item->setCount(1),
					isset($entry["name"]) ? (string) $entry["name"] : $item->getName(),
					max(1, (int) ($entry["count"] ?? 1)),
					max(0, (int) ($entry["buy"] ?? 0)),
					max(0, (int) ($entry["sell"] ?? 0))
				);
			}
			$this->categories[] = [
				"name" => (string) ($category["name"] ?? "Категория"),
				"icon" => (string) ($category["icon"] ?? ""),
				"items" => $items
			];
		}
	}

	private function title() : string{
		return (string) $this->plugin->getConfig()->getNested("shop.title", "Магазин");
	}

	public function open(Player $player) : void{
		$form = new SimpleForm(
			$this->title(),
			"§fВаш баланс: §a" . $this->plugin->format($this->plugin->getBalance($player->getName())) . "\n§7Выберите категорию:",
			function(Player $player, mixed $index) : void{
				$this->openCategory($player, (int) $index);
			}
		);
		foreach($this->categories as $i => $category){
			$form->addButton($category["name"] . "\n§8" . count($category["items"]) . " товаров", $i, $category["icon"]);
		}
		$player->sendForm($form);
	}

	private function openCategory(Player $player, int $index) : void{
		$category = $this->categories[$index] ?? null;
		if($category === null){
			return;
		}
		$form = new SimpleForm(
			$this->title() . " §r§8» " . $category["name"],
			"§fВаш баланс: §a" . $this->plugin->format($this->plugin->getBalance($player->getName())),
			function(Player $player, mixed $value) use ($index) : void{
				if($value === "back"){
					$this->open($player);
					return;
				}
				$this->openItem($player, $index, (int) $value);
			}
		);
		foreach($category["items"] as $i => $shopItem){
			$prices = [];
			if($shopItem->buy > 0){
				$prices[] = "§2Купить " . $this->plugin->format($shopItem->buy);
			}
			if($shopItem->sell > 0){
				$prices[] = "§4Продать " . $this->plugin->format($shopItem->sell);
			}
			$form->addButton("§l" . $shopItem->name . " §r§8x" . $shopItem->count . "\n" . implode(" §8| ", $prices), $i);
		}
		$form->addButton("§7« Назад", "back");
		$player->sendForm($form);
	}

	private function openItem(Player $player, int $categoryIndex, int $itemIndex) : void{
		$shopItem = $this->categories[$categoryIndex]["items"][$itemIndex] ?? null;
		if($shopItem === null){
			return;
		}
		$actions = [];
		if($shopItem->buy > 0){
			$actions["buy"] = "Купить";
		}
		if($shopItem->sell > 0){
			$actions["sell"] = "Продать";
		}
		if($actions === []){
			return;
		}
		$maxSets = max(1, (int) $this->plugin->getConfig()->get("max-sets-per-purchase", 16));
		$form = new CustomForm($shopItem->name, function(Player $player, array $data) use ($shopItem, $actions) : void{
			$action = array_keys($actions)[(int) ($data["action"] ?? 0)] ?? null;
			$sets = max(1, (int) ($data["sets"] ?? 1));
			if($action === "buy"){
				$this->buy($player, $shopItem, $sets);
			}elseif($action === "sell"){
				$this->sell($player, $shopItem, $sets);
			}
		});
		$form->addLabel(
			"§fТовар: §e" . $shopItem->name . "\n" .
			"§fВ наборе: §e" . $shopItem->count . " шт.\n" .
			($shopItem->buy > 0 ? "§fЦена покупки: §a" . $this->plugin->format($shopItem->buy) . "\n" : "") .
			($shopItem->sell > 0 ? "§fЦена продажи: §c" . $this->plugin->format($shopItem->sell) . "\n" : "") .
			"§fВаш баланс: §a" . $this->plugin->format($this->plugin->getBalance($player->getName()))
		);
		$form->addDropdown("action", "Действие", array_values($actions));
		$form->addSlider("sets", "Количество наборов", 1, $maxSets);
		$player->sendForm($form);
	}

	private function buy(Player $player, ShopItem $shopItem, int $sets) : void{
		$count = $shopItem->count * $sets;
		$price = $shopItem->buy * $sets;
		$item = (clone $shopItem->item)->setCount($count);
		if(!$player->getInventory()->canAddItem($item)){
			$player->sendMessage($this->plugin->msg("shop-no-space"));
			return;
		}
		if(!$this->plugin->reduceMoney($player->getName(), $price)){
			$player->sendMessage($this->plugin->msg("not-enough-money", [
				"amount" => $this->plugin->format($price),
				"balance" => $this->plugin->format($this->plugin->getBalance($player->getName()))
			]));
			return;
		}
		$player->getInventory()->addItem($item);
		$player->sendMessage($this->plugin->msg("shop-bought", [
			"item" => $shopItem->name, "count" => $count, "price" => $this->plugin->format($price)
		]));
	}

	private function countInInventory(Player $player, Item $template) : int{
		$have = 0;
		foreach($player->getInventory()->getContents() as $slot){
			if($slot->equals($template, true, false)){
				$have += $slot->getCount();
			}
		}
		return $have;
	}

	private function removeFromInventory(Player $player, Item $template, int $count) : void{
		$inventory = $player->getInventory();
		foreach($inventory->getContents() as $index => $slot){
			if($count <= 0){
				break;
			}
			if(!$slot->equals($template, true, false)){
				continue;
			}
			$take = min($count, $slot->getCount());
			$count -= $take;
			$inventory->setItem($index, $slot->setCount($slot->getCount() - $take));
		}
	}

	private function sell(Player $player, ShopItem $shopItem, int $sets) : void{
		$count = $shopItem->count * $sets;
		if($this->countInInventory($player, $shopItem->item) < $count){
			$player->sendMessage($this->plugin->msg("shop-not-enough-items", ["item" => $shopItem->name, "count" => $count]));
			return;
		}
		$price = $shopItem->sell * $sets;
		$this->removeFromInventory($player, $shopItem->item, $count);
		$this->plugin->addMoney($player->getName(), $price);
		$player->sendMessage($this->plugin->msg("shop-sold", [
			"item" => $shopItem->name, "count" => $count, "price" => $this->plugin->format($price)
		]));
	}

	/** /sell и /sell all — продажа предмета в руке по цене из магазина. */
	public function sellHand(Player $player, bool $all) : void{
		$hand = $player->getInventory()->getItemInHand();
		if($hand->isNull()){
			$player->sendMessage($this->plugin->msg("sell-empty-hand"));
			return;
		}
		$shopItem = null;
		foreach($this->categories as $category){
			foreach($category["items"] as $candidate){
				if($candidate->sell > 0 && $hand->equals($candidate->item, true, false)){
					$shopItem = $candidate;
					break 2;
				}
			}
		}
		if($shopItem === null){
			$player->sendMessage($this->plugin->msg("sell-not-sellable"));
			return;
		}
		$count = $all ? $this->countInInventory($player, $shopItem->item) : $hand->getCount();
		$price = intdiv($shopItem->sell * $count, $shopItem->count);
		if($price <= 0){
			$player->sendMessage($this->plugin->msg("shop-not-enough-items", ["item" => $shopItem->name, "count" => $shopItem->count]));
			return;
		}
		if($all){
			$this->removeFromInventory($player, $shopItem->item, $count);
		}else{
			$player->getInventory()->setItemInHand($hand->setCount(0));
		}
		$this->plugin->addMoney($player->getName(), $price);
		$player->sendMessage($this->plugin->msg("shop-sold", [
			"item" => $shopItem->name, "count" => $count, "price" => $this->plugin->format($price)
		]));
	}
}
