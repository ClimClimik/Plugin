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

namespace sex\guard\data;

use sex\guard\Manager;

use pocketmine\math\Vector3;
use pocketmine\level\Level;
use pocketmine\Player;

#[\AllowDynamicProperties]

class Region
{
	private $api;

	private $name;

	private $property = [];

	function __construct( Manager $api, string $name, array $data )
	{
		$this->api      = $api;
		$this->name     = $name;
		$this->property = $data;
	}

	function addMember( string $nick )
	{
		$this->property['member'][] = strtolower($nick);

		$this->save();
	}

	function removeMember( string $nick )
	{
		$key = array_search(strtolower($nick), $this->property['member']);

		unset($this->property['member'][$key]);
		$this->save();
	}

	function setOwner( string $nick )
	{
		$this->property['owner'] = strtolower($nick);

		$this->save();
	}

	function setFlag( string $flag, bool $value )
	{
		$flag = strtolower($flag);

		if( isset($this->property['flag'][$flag]) )
		{
			$this->property['flag'][$flag] = $value;

			$this->save();
		}
	}

	function getRegionName( ): string
	{
		return strtolower($this->name);
	}

	function getOwner( ): string
	{
		return strtolower($this->property['owner']);
	}

	function getMemberList( ): array
	{
		return $this->property['member'];
	}

	function getMin( string $coord ): int
	{
		return $this->property['min'][strtolower($coord)] ?? 0;
	}

	function getMax( string $coord ): int
	{
		return $this->property['max'][strtolower($coord)] ?? 0;
	}

	function getLevel( )
	{
		return $this->api->getServer()->getLevelByName($this->property['level']);
	}

	function getLevelName( ): string
	{
		return $this->property['level'] ?? 'undefined';
	}

	function getFlagValue( string $flag ): bool
	{
		$flag = strtolower($flag);

		return $this->property['flag'][$flag] ?? Manager::DEFAULT_FLAG[$flag] ?? FALSE;
	}

	private function save( )
	{
		$this->api->saveData($this->name, $this->property);
	}
}
