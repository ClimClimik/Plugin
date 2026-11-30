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
use pocketmine\item\Item;

#[\AllowDynamicProperties]
class ListArgument
{
	private $api;

	function __construct( Manager $api )
	{
		$this->api = $api;
	}

	function execute( Player $sender, array $args ): bool
	{
		$api  = $this->api;
		$list = $api->getRegionList($sender->getName());

		if( count($list) < 1 )
		{
			$sender->sendMessage($api->getValue('list_empty'));
			return TRUE;
		}

		$name = [];

		foreach( $list as $region )
		{
			$name[] = $region->getRegionName();
		}

		$message = $api->getValue('list_success');
		$message = str_replace('{list}', implode(', ', $name), $message);

		$sender->sendMessage($message);
		return TRUE;
	}
}
