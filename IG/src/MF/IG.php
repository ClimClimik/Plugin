<?php

namespace MF;

use pocketmine\plugin\PluginBase;
use pocketmine\Player;
use pocketmine\item\Item;
use pocketmine\event\Listener;
use pocketmine\event\player\PlayerInteractEvent;
use pocketmine\event\block\BlockPlaceEvent;
use pocketmine\nbt\tag\ByteTag;

class IG extends PluginBase implements Listener
{
	private $blocked = [];
	private $allowed = [];
	private $lastNotice = [];

	public function onEnable()
	{
		$this->saveDefaultConfig();
		$this->loadLists();
		$this->getServer()->getPluginManager()->registerEvents($this, $this);
	}

	private function loadLists()
	{
		$this->blocked = [];
		$this->allowed = [];

		foreach( (array) $this->getConfig()->get('blocked', []) as $entry )
		{
			$this->blocked[trim((string) $entry)] = true;
		}

		foreach( (array) $this->getConfig()->get('allowed', []) as $entry )
		{
			$this->allowed[trim((string) $entry)] = true;
		}
	}

	public function isBlocked( Item $item ): bool
	{
		$id = $item->getId();

		if( $id === 0 or $this->isVacuum($item) )
		{
			return false;
		}

		$full = $id . ':' . $item->getDamage();

		if( isset($this->allowed[$full]) )
		{
			return false;
		}

		return isset($this->blocked[$full]) or isset($this->blocked[(string) $id]);
	}

	/**
	 * @priority LOWEST
	 */
	public function onInteract( PlayerInteractEvent $event )
	{
		$player = $event->getPlayer();
		$item   = $player->getInventory()->getItemInHand();

		if( $this->isBlocked($item) and !$player->hasPermission('ig.bypass') )
		{
			$event->setCancelled(true);
			$this->punish($player, $item);
		}
	}

	/**
	 * @priority LOWEST
	 */
	public function onPlace( BlockPlaceEvent $event )
	{
		$player = $event->getPlayer();
		$item   = $event->getItem();

		if( $this->isBlocked($item) and !$player->hasPermission('ig.bypass') )
		{
			$event->setCancelled(true);
			$this->punish($player, $item);
		}
	}

	private function punish( Player $player, Item $item )
	{
		$remove = $this->getConfig()->get('remove_item', true) === true;

		if( $remove )
		{
			$player->getInventory()->setItemInHand(Item::get(Item::AIR, 0, 0));
		}

		$nick = strtolower($player->getName());
		$now  = time();

		if( isset($this->lastNotice[$nick]) and $this->lastNotice[$nick] + 2 > $now )
		{
			return;
		}

		$this->lastNotice[$nick] = $now;

		$text = (string) $this->getConfig()->get($remove ? 'message_removed' : 'message_blocked', '');

		if( $text === '' )
		{
			return;
		}

		$text = str_replace('{item}', $item->getName(), $text);

		switch( (string) $this->getConfig()->get('notify', 'message') )
		{
			case 'popup': $player->sendPopup($text); break;
			case 'tip':   $player->sendTip($text);   break;
			default:      $player->sendMessage($text); break;
		}
	}

	private function isVacuum( Item $item ): bool
	{
		if( $item->getId() !== 218 )
		{
			return false;
		}

		$tag = $item->getNamedTagEntry('pilesos');

		if( $tag instanceof ByteTag and $tag->getValue() === 1 )
		{
			return true;
		}

		return $item->getCustomName() === (string) $this->getConfig()->get('vacuum_name', 'Всасыватель');
	}

	public function onCommand( \pocketmine\command\CommandSender $sender, \pocketmine\command\Command $command, string $label, array $args ): bool
	{
		if( !$sender->hasPermission('ig.reload') )
		{
			return true;
		}

		$this->reloadConfig();
		$this->loadLists();
		$sender->sendMessage('§a✔ §fСписок запрещённых предметов перезагружен');

		return true;
	}
}
