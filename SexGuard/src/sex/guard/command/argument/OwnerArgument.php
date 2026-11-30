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

namespace sex\guard\command\argument;

use sex\guard\Manager;

use pocketmine\Player;
use pocketmine\level\Position;

#[\AllowDynamicProperties]
class OwnerArgument
{
	private $api;

	function __construct( Manager $api )
	{
		$this->api = $api;
	}

	function execute( Player $sender, array $args ): bool
	{
		$nick = strtolower($sender->getName());
		$api  = $this->api;

		if( count($args) < 1 )
		{
			$sender->sendMessage($api->getValue('owner_help'));
			return FALSE;
		}

		$region = $api->getRegionByName($args[0]);

		if( !isset($region) )
		{
			$sender->sendMessage($api->getValue('rg_not_exist'));
			return FALSE;
		}

		if( !isset($region) )
		{
			$sender->sendMessage($api->getValue('rg_not_exist'));
			return FALSE;
		}

		if( $region->getOwner() != $nick and !$sender->hasPermission('sexguard.all') )
		{
			$sender->sendMessage($api->getValue('player_not_owner'));
			return FALSE;
		}

		$owner = $args[1];

		if( !isset($owner) )
		{
			$sender->sendMessage($api->getValue('owner_help'));
			return FALSE;
		}

		$player = $api->getServer()->getPlayerExact($owner);

		if( !($player instanceof Player) )
		{
			$sender->sendMessage($api->getValue('player_not_exist'));
			return FALSE;
		}

		$val = $api->getGroupValue($player);

		if( count($api->getRegionList($owner)) > $val['max_count'] )
		{
			$sender->sendMessage(str_replace('{max_count}', $val['max_count'], $api->getValue('rg_overcount')));
			return FALSE;
		}

		$region->setOwner($owner);
		$sender->sendMessage(str_replace('{player}', $owner, $api->getValue('owner_change')));
		return TRUE;
	}
}
