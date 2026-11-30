<?php

namespace sex\guard\listener;

use sex\guard\Manager;

use pocketmine\block\Liquid;
use pocketmine\event\Listener;
use pocketmine\event\block\BlockSpreadEvent;

#[\AllowDynamicProperties]
class LiquidGuard implements Listener
{
	private $api;

	function __construct( Manager $api )
	{
		$this->api = $api;
	}

	/**
	 * @priority NORMAL
	 * @ignoreCancelled TRUE
	 */
	function onSpread( BlockSpreadEvent $event )
	{
		$source = $event->getSource();

		if( !($source instanceof Liquid) )
		{
			return false;
		}

		$api = $this->api;

		if( $api->getOption('liquid_stay_in_region', TRUE) !== TRUE )
		{
			return false;
		}

		$from = $api->getRegion($source);
		$to   = $api->getRegion($event->getBlock());

		if( $from === $to )
		{
			return false;
		}

		if( isset($from) and isset($to) and $from->getOwner() == $to->getOwner() )
		{
			return false;
		}

		$event->setCancelled();
	}
}
