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
class PositionArgument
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
			$sender->sendMessage($api->getValue('pos_help'));
			return FALSE;
		}

		$pos = new Position(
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

		if( $args[0] == '1' )
		{
			if( isset($api->position[1][$nick]) )
			{
				unset($api->position[1][$nick]);
			}

			$api->position[0][$nick] = $pos;

			$sender->sendMessage($api->getValue('pos_1_set'));
			return TRUE;
		}

		elseif( $args[0] == '2' )
		{
			if( !isset($api->position[0][$nick]) )
			{
				$sender->sendMessage($api->getValue('pos_help'));
				return FALSE;
			}

			if( $api->position[0][$nick]->getLevel()->getName() != $sender->getLevel()->getName() )
			{
				unset($api->position[0][$nick]);
				$sender->sendMessage($api->getValue('pos_another_world'));
				return FALSE;
			}

			$val  = $api->getGroupValue($sender);
			$size = $api->calculateSize($api->position[0][$nick], $pos);

			if( $size > $val['max_size'] and !$sender->hasPermission('sexguard.all') )
			{
				$sender->sendMessage(str_replace('{max_size}', $val['max_size'], $api->getValue('rg_oversize')));
				return FALSE;
			}

			$api->position[1][$nick] = $pos;

			$sender->sendMessage($api->getValue('pos_2_set'));
			return TRUE;
		}

		else
		{
			$sender->sendMessage($api->getValue('pos_help'));
			return FALSE;
		}
	}
}
