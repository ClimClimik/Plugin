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

#[\AllowDynamicProperties]
class FlagArgument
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
		$list = $api->getAllowedFlag();

		if( count($args) < 2 )
		{
			$sender->sendMessage(str_replace('{flag_list}', implode(' ', $list), $api->getValue('flag_help')));
			return FALSE;
		}

		$region = $api->getRegionByName($args[0]);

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

		$flag = $args[1];

		if( !in_array($flag, $list) )
		{
			$sender->sendMessage($api->getValue('flag_not_exist'));
			return FALSE;
		}

		if( $region->getFlagValue($flag) )
		{
			$region->setFlag($flag, FALSE);
			$sender->sendMessage(str_replace('{flag}', $flag, $api->getValue('flag_off')));
		}

		else
		{
			$region->setFlag($flag, TRUE);
			$sender->sendMessage(str_replace('{flag}', $flag, $api->getValue('flag_on')));
		}

		return TRUE;
	}
}
