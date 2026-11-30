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
use pocketmine\block\Block;
use pocketmine\math\Vector3;
use pocketmine\tile\ItemFrame;

use pocketmine\event\Listener;
use pocketmine\event\block\SignChangeEvent;
use pocketmine\event\block\BlockBreakEvent;
use pocketmine\event\block\BlockPlaceEvent;
use pocketmine\event\block\LeavesDecayEvent;
use pocketmine\event\server\DataPacketReceiveEvent;

#[\AllowDynamicProperties]
class BlockGuard implements Listener
{
	private $api;

	function __construct( Manager $api )
	{
		$this->api = $api;
	}

	/**
	 * @priority HIGH
	 * @ignoreCancelled TRUE
	 */
	function onSign( SignChangeEvent $event )
	{
		if( $event->isCancelled() )
		{
			return false;
		}

		$player = $event->getPlayer();
		$block  = $event->getBlock();

		if( $this->isFlagDenied($block, 'place', $player) )
		{
			$event->setCancelled();
			return false;
		}

		$line = $event->getLines();
		$list = ['sell rg', 'rg sell', 'region sell', 'sell region'];

		if( !in_array($line[0], $list) or intval($line[1]) <= 0 )
		{
			return false;
		}

		$api = $this->api;

		if( $api->getValue('allow_sell', 'config') === FALSE )
		{
			return false;
		}

		$region = $api->getRegion($block);

		if( !isset($region) )
		{
			return false;
		}

		$rname = $region->getRegionName();

		if( strtolower($player->getName()) != $region->getOwner() and !$player->hasPermission('sexguard.all') )
		{
			$api->sendWarning($player, $api->getValue('player_not_owner'));
			return false;
		}

		$sign = $api->sign->get($rname, 'жопа');

		if( $sign !== 'жопа' )
		{
			$pos = $sign['pos'];

			if( $pos[0] != $block->getX() or $pos[1] != $block->getY() or $pos[2] != $block->getZ() )
			{
				$api->sendWarning($player, $api->getValue('sell_exist'));
				return false;
			}
		}

		$price = intval($line[1]);

		for( $i = 0; $i < 4; $i++ )
		{
			$text = str_replace('{region}', $rname, $api->getValue('sell_text_'.($i + 1)));
			$text = str_replace('{price}',  $price, $text);

			$event->setLine($i, $text);
		}

		$data = [
			'pos'   => [$block->getX(), $block->getY(), $block->getZ()],
			'level' => $block->getLevel()->getName(),
			'price' => $price
		];

		$api->sign->set($rname, $data);
		$api->sign->save(TRUE);
	}

	/**
	 * @priority NORMAL
	 * @ignoreCancelled FALSE
	 */
	function onBreak( BlockBreakEvent $event )
	{
		if( $event->isCancelled() )
		{
			return false;
		}

		$player = $event->getPlayer();
		$block  = $event->getBlock();

		if( $this->isFlagDenied($block, 'break', $player) )
		{
			$event->setCancelled();
			return false;
		}

		if( $block->getId() == Block::CHEST and $this->isFlagDenied($block, 'chest', $player) )
		{
			$event->setCancelled();
			return false;
		}

		if( $block->getId() != Block::SIGN_POST and $block->getId() != Block::WALL_SIGN )
		{
			return false;
		}

		$api = $this->api;

		if( count($api->sign->getAll()) > 0 or $api->getValue('allow_sell', 'config') === TRUE )
		{
			foreach( $api->sign->getAll() as $name => $data )
			{
				$pos = new Vector3($data['pos'][0], $data['pos'][1], $data['pos'][2]);
				$lvl = $data['level'];

				if( $block->equals($pos) and $block->getLevel()->getName() == $lvl )
				{
					$api->sign->remove($name);
					$api->sign->save(TRUE);
				}
			}
		}
	}

	/**
	 * @priority NORMAL
	 * @ignoreCancelled FALSE
	 */
	function onPlace( BlockPlaceEvent $event )
	{
		if( $event->isCancelled() )
		{
			return false;
		}

		$player = $event->getPlayer();
		$block  = $event->getBlock();

		if( $this->isFlagDenied($block, 'place', $player) )
		{
			$event->setCancelled();
		}
	}

	/**
	 * @priority NORMAL
	 * @ignoreCancelled FALSE
	 */
	function onDecay( LeavesDecayEvent $event )
	{
		if( $event->isCancelled() )
		{
			return false;
		}

		$block = $event->getBlock();

		if( $this->isFlagDenied($block, 'decay') )
		{
			$event->setCancelled();
		}
	}

	/**
	 * @priority NORMAL
	 * @ignoreCancelled TRUE
	 */
	function onPacketReceive( DataPacketReceiveEvent $event )
	{
		$pk = $event->getPacket();

		if( $pk->getName() != 'ItemFrameDropItemPacket' )
		{
			return false;
		}

		$player = $event->getPlayer();
		$tile   = $player->getLevel()->getTile(new Vector3($pk->x, $pk->y, $pk->z));

		if( !($tile instanceof ItemFrame) )
		{
			return false;
		}

		if( $tile->getLevel() === null )
		{
			return false;
		}

		$block = $tile->getBlock();

		if( $this->isFlagDenied($block, 'frame', $player) )
		{
			$event->setCancelled();
			$tile->spawnTo($player);
		}
	}

	private function isFlagDenied( Block $block, string $flag, Player $player = NULL ): bool
	{
		$api = $this->api;

		if( isset($player) )
		{
			if( $player->hasPermission('sexguard.noflag') )
			{
				return FALSE;
			}
		}

		$region = $api->getRegion($block);

		if( !isset($region) )
		{
			if( $api->getValue('safe_mode', 'config') === TRUE )
			{
				if( isset($player) )
				{
					if( $player->hasPermission('sexguard.all') )
					{
						return FALSE;
					}

					$api->sendWarning($player, $api->getValue('warn_safe_mode'));
				}

				return TRUE;
			}

			return FALSE;
		}

		if( isset($player) )
		{
			$val = $api->getGroupValue($player);

			if( in_array($flag, $val['ignored_flag']) )
			{
				if( !in_array($region->getRegionName(), $val['ignored_region']) )
				{
					return FALSE;
				}
			}
		}

		if( $region->getFlagValue($flag) )
		{
			return FALSE;
		}

		if( !isset($player) )
		{
			return TRUE;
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
