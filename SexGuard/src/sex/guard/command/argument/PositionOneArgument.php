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
class PositionOneArgument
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
		$pos  = new Position(
			$sender->getFloorX(),
			$sender->getFloorY(),
			$sender->getFloorZ(),
			$sender->getLevel()
		);

		$region = $api->getRegion($pos);

		if( $region !== NULL and !$sender->hasPermission('sexguard.all') )
		{
			if( $region->getOwner() != $nick )
			{
				$sender->sendMessage($api->getValue('rg_override'));
				return FALSE;
			}
		}

		if( isset($api->position[1][$nick]) )
		{
			unset($api->position[1][$nick]);
		}

		$api->position[0][$nick] = $pos;

		$sender->sendMessage($api->getValue('pos_1_set'));
		return TRUE;
	}
}
