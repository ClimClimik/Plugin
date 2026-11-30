<?php

/*
 * ╭━╮╭━╮╱╱╱╱╱╭╮╱╱╱╱╭━┳╮╭━╮╱╭╮
 * ┃┃╰╯┃┃╱╱╱╱╭╯╰╮╱╱╱┃╭╯┃┃┃╰╮┃┃
 * ┃╭╮╭╮┣╮╭┳━┻╮╭╋━━┳╯╰╮┃┃╭╮╰╯┃
 * ┃┃┃┃┃┃┃┃┃━━┫┃┃╭╮┣╮╭┫┃┃┃╰╮┃┃
 * ┃┃┃┃┃┃╰╯┣━━┃╰┫╭╮┃┃┣╯╰┫┃╱┃┃┃
 * ╰╯╰╯╰┻━━┻━━┻━┻╯╰╯╰┻━━┻╯╱╰━╯
 *
 * This program is private software. No license required.
 * Publication of this program is forbidden and will be punished.
 *
 * @author tg: user_cpp
 */

namespace sex\guard\listener;

use sex\guard\Manager;

use pocketmine\Player;
use pocketmine\item\Item;
use pocketmine\block\Block;
use pocketmine\math\Vector3;
use pocketmine\level\Position;

use pocketmine\event\Listener;
use pocketmine\event\player\PlayerQuitEvent;
use pocketmine\event\player\PlayerChatEvent;
use pocketmine\event\player\PlayerInteractEvent;
use pocketmine\event\player\PlayerDropItemEvent;
use pocketmine\event\player\PlayerBedEnterEvent;
use pocketmine\event\player\PlayerBucketFillEvent;
use pocketmine\event\player\PlayerBucketEmptyEvent;

#[\AllowDynamicProperties]
class PlayerGuard implements Listener
{
	private $api;

	function __construct( Manager $api )
	{
		$this->api = $api;
	}

	/**
	 * @priority NORMAL
	 * @ignoreCancelled FALSE
	 */
	function onQuit( PlayerQuitEvent $event )
	{
		$nick = strtolower($event->getPlayer()->getName());
		$api  = $this->api;

		if( isset($api->position[0][$nick]) )
		{
			unset($api->position[0][$nick]);
		}

		if( isset($api->position[1][$nick]) )
		{
			unset($api->position[1][$nick]);
		}
	}

	/**
	 * @priority NORMAL
	 * @ignoreCancelled TRUE
	 */
	function onChat( PlayerChatEvent $event )
	{
		$player = $event->getPlayer();

		if( $this->isFlagDenied($player, 'chat') )
		{
			$event->setCancelled();
		}
	}

	/**
	 * @priority NORMAL
	 * @ignoreCancelled FALSE
	 */
	function onTouch( PlayerInteractEvent $event )
	{
		if( $event->getAction() !== PlayerInteractEvent::RIGHT_CLICK_BLOCK )
		{
			return false;
		}

		if( $event->isCancelled() )
		{
			return false;
		}

		$player = $event->getPlayer();
		$block  = $event->getBlock();
		$nick   = strtolower($player->getName());
		$api    = $this->api;

		if( $block->getId() == Block::SIGN_POST or $block->getId() == Block::WALL_SIGN )
		{
			if( count($api->sign->getAll()) == 0 or $api->getValue('allow_sell', 'config') === FALSE )
			{
				return false;
			}

			foreach( $api->sign->getAll() as $name => $data )
			{
				$pos = new Vector3($data['pos'][0], $data['pos'][1], $data['pos'][2]);
				$lvl = $data['level'];

				if( $block->equals($pos) and $block->getLevel()->getName() == $lvl )
				{
					if( isset($api->extension['economyapi']) )
					{
						$economy = $api->extension['economyapi'];
						$money   = $economy->myMoney($nick);
					}

					if( isset($api->extension['universalmoney']) )
					{
						$economy = $api->extension['universalmoney'];
						$money   = $economy->getMoney($nick);
					}

					if( !isset($economy) )
					{
						return false;
					}

					$region = $api->getRegion($block);

					if( !isset($region) )
					{
						return false;
					}

					$price = intval($data['price']);

					if( $nick == $region->getOwner() )
					{
						$player->sendMessage($api->getValue('player_already_owner'));
						return false;
					}

					$val = $api->getGroupValue($player);

					if( count($api->getRegionList($nick)) > $val['max_count'] )
					{
						$player->sendMessage(str_replace('{max_count}', $val['max_count'], $api->getValue('rg_overcount')));
						return false;
					}

					if( $money >= $price )
					{
						$economy->reduceMoney($nick, $price);
						$economy->addMoney($region->getOwner(), $price);
						$region->setOwner($nick);
						$api->sign->remove($name);
						$block->getLevel()->setBlock($pos, Block::get(Block::AIR));

						$player->sendMessage(str_replace('{region}', $region->getRegionName(), $api->getValue('player_buy_rg')));
					}

					else {
						$player->sendMessage(str_replace('{price}', $price, $api->getValue('player_have_not_money')));
					}
				}
			}

			return false;
		}

		$item = $event->getItem();

		if( $item->getId() == Item::STICK )
		{
			$event->setCancelled();

			$region = $api->getRegion($block);

			if( !isset($region) )
			{
				$player->sendMessage($api->getValue('rg_not_exist'));
				return false;
			}

			$msg = str_replace('{region}', $region->getRegionName(), $api->getValue('rg_info'));
			$msg = str_replace('{owner}',  $region->getOwner(), $msg);
			$msg = str_replace('{member}', implode(' ', $region->getMemberList()), $msg);

			$player->sendMessage($msg);
			return false;
		}

		if( $item->getId() == Item::WOODEN_AXE )
		{
			$event->setCancelled();

			$region = $api->getRegion($block);

			if( $region !== NULL and !$player->hasPermission('sexguard.all') )
			{
				if( $region->getOwner() != $nick )
				{
					$player->sendMessage($api->getValue('rg_override'));
					return false;
				}
			}

			if( !isset($api->position[0][$nick]) )
			{
				$api->position[0][$nick] = $block;

				$player->sendMessage($api->getValue('pos_1_set'));
				return false;
			}

			if( !isset($api->position[1][$nick]) )
			{
				if( $api->position[0][$nick]->getLevel()->getName() != $block->getLevel()->getName() )
				{
					unset($api->position[0][$nick]);
					$player->sendMessage($api->getValue('pos_another_world'));
					return false;
				}

				$val  = $api->getGroupValue($player);
				$size = $api->calculateSize($api->position[0][$nick], $block);

				if( $size > $val['max_size'] and !$player->hasPermission('sexguard.all') )
				{
					$msg = str_replace('{max_size}', $val['max_size'], $api->getValue('rg_oversize'));

					$player->sendMessage($msg);
					return false;
				}

				$api->position[1][$nick] = $block;

				$player->sendMessage($api->getValue('pos_2_set'));
				return false;
			}

			if( isset($api->position[0][$nick]) and isset($api->position[1][$nick]) )
			{
				$api->position[0][$nick] = $block;

				unset($api->position[1][$nick]);
				$player->sendMessage($api->getValue('pos_1_set'));
				return false;
			}
		}

		if( $block->getId() == Block::CHEST )
		{
			$flag = 'chest';
		}

		elseif( $block->getId() == Block::ITEM_FRAME_BLOCK )
		{
			$flag = 'frame';
		}

		if( $this->isFlagDenied($player, $flag ?? 'interact', $block) )
		{
			$event->setCancelled();
		}
	}

	/**
	 * @priority NORMAL
	 * @ignoreCancelled FALSE
	 */
	function onDrop( PlayerDropItemEvent $event )
	{
		if( $event->isCancelled() )
		{
			return false;
		}

		$player = $event->getPlayer();

		if( $this->isFlagDenied($player, 'drop') )
		{
			$event->setCancelled();
		}
	}

	/**
	 * @priority NORMAL
	 * @ignoreCancelled FALSE
	 */
	function onSleep( PlayerBedEnterEvent $event )
	{
		if( $event->isCancelled() )
		{
			return false;
		}

		$player = $event->getPlayer();

		if( $this->isFlagDenied($player, 'sleep') )
		{
			$event->setCancelled();
		}
	}

	/**
	 * @priority NORMAL
	 * @ignoreCancelled FALSE
	 */
	function onBucketFill( PlayerBucketFillEvent $event )
	{
		if( $event->isCancelled() )
		{
			return false;
		}

		$player = $event->getPlayer();
		$block  = $event->getBlockClicked();

		if( !$this->canUseBucket($player, $block, $this->api->getOption('bucket_fill_outside_region', TRUE) === TRUE) )
		{
			$event->setCancelled();
		}
	}

	/**
	 * @priority NORMAL
	 * @ignoreCancelled FALSE
	 */
	function onBucketEmpty( PlayerBucketEmptyEvent $event )
	{
		if( $event->isCancelled() )
		{
			return false;
		}

		$player = $event->getPlayer();
		$target = $event->getBlockClicked()->getSide($event->getBlockFace());

		if( !$this->canUseBucket($player, $target, FALSE) )
		{
			$event->setCancelled();
		}
	}

	private function canUseBucket( Player $player, Block $block, bool $allowOutside ): bool
	{
		$api = $this->api;

		if( $player->hasPermission('sexguard.noflag') )
		{
			return TRUE;
		}

		$region = $api->getRegion($block);

		if( !isset($region) )
		{
			if( $allowOutside or $api->getOption('bucket_only_in_region', TRUE) !== TRUE )
			{
				return TRUE;
			}

			$api->sendWarning($player, $api->getText('warn_bucket_no_region', '§l§c- §fGUARD §c- Разливать воду можно только в своём привате§r'));
			return FALSE;
		}

		if( $this->isFlagDenied($player, 'bucket', $block) )
		{
			$api->sendWarning($player, $api->getText('warn_flag_bucket', '§l§c- §fGUARD §c- Использование ведер в данном регионе ограничено§r'));
			return FALSE;
		}

		return TRUE;
	}

	private function isFlagDenied( Player $player, string $flag, Block $block = NULL ): bool
	{
		if( $player->hasPermission('sexguard.noflag') )
		{
			return FALSE;
		}

		$api    = $this->api;
		$region = $api->getRegion($block ?? $player);

		if( !isset($region) )
		{
			return FALSE;
		}

		$val = $api->getGroupValue($player);

		if( in_array($flag, $val['ignored_flag']) )
		{
			if( !in_array($region->getRegionName(), $val['ignored_region']) )
			{
				return FALSE;
			}
		}

		if( $region->getFlagValue($flag) )
		{
			return FALSE;
		}

		$nick = strtolower($player->getName());

		if( $nick != $region->getOwner() )
		{
			if( !in_array($nick, $region->getMemberList()) )
			{
				return TRUE;
			}
		}

		return FALSE;
	}
}
