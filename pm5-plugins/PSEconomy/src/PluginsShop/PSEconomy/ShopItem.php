<?php

declare(strict_types=1);

namespace PluginsShop\PSEconomy;

use pocketmine\item\Item;

final class ShopItem{
	public function __construct(
		public readonly Item $item,
		public readonly string $name,
		public readonly int $count,
		public readonly int $buy,
		public readonly int $sell
	){}
}
