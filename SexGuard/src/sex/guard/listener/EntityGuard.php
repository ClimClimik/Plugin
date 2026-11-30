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
use pocketmine\entity\Entity;

use pocketmine\event\Listener;
use pocketmine\event\entity\EntityDamageEvent;
use pocketmine\event\entity\EntityExplodeEvent;
use pocketmine\event\entity\EntityTeleportEvent;
use pocketmine\event\entity\EntityBlockChangeEvent;
use pocketmine\event\entity\EntityDamageByEntityEvent;

#[\AllowDynamicProperties]
class EntityGuard implements Listener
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
    function onDamage( EntityDamageEvent $event )
    {
        if( $event->isCancelled() )
        {
            return false;
        }

        $entity = $event->getEntity();

        if( $event instanceof EntityDamageByEntityEvent )
        {
            $damager = $event->getDamager();

            if( $entity instanceof Player )
            {
                if( $this->isFlagDenied($damager, 'pvp') )
                {
                    $event->setCancelled();
                }

                if( $this->isFlagDenied($entity, 'pvp', true) )
                {
                    $event->setCancelled();
                }
            }

            if( $this->isFlagDenied($damager, 'mob') )
            {
                $event->setCancelled();
            }

            if( $this->isFlagDenied($entity, 'mob') )
            {
                $event->setCancelled();
            }

            return false;
        }

        if( $this->isFlagDenied($entity, 'damage') )
        {
            $event->setCancelled();
        }
    }

    /**
     * @priority NORMAL
     * @ignoreCancelled FALSE
     */
    function onExplode( EntityExplodeEvent $event )
    {
        if( $event->isCancelled() )
        {
            return false;
        }

        $entity = $event->getEntity();

        if( $this->isFlagDenied($entity, 'explode') )
        {
            $event->setBlockList([]);
        }
    }

    /**
     * @priority NORMAL
     * @ignoreCancelled FALSE
     */
    function onTeleport( EntityTeleportEvent $event )
    {
        if( $event->isCancelled() )
        {
            return false;
        }

        $entity = $event->getEntity();

        if( $this->isFlagDenied($entity, 'teleport') )
        {
            $event->setCancelled();
        }
    }

    /**
     * @priority NORMAL
     * @ignoreCancelled FALSE
     */
    function onBlockChange( EntityBlockChangeEvent $event )
    {
        if( $event->isCancelled() )
        {
            return false;
        }

        $entity = $event->getEntity();

        if( $this->isFlagDenied($entity, 'change') )
        {
            $event->setCancelled();
        }
    }

    private function isFlagDenied( Entity $entity, string $flag, bool $ignore = FALSE ): bool
    {
        $api    = $this->api;
        $region = $api->getRegion($entity);

        if( !isset($region) )
        {
            return FALSE;
        }

        if( ($entity instanceof Player) and !$ignore )
        {
            $val = $api->getGroupValue($entity);

            if( in_array($flag, $val['ignored_flag']) )
            {
                if( !in_array($region->getRegionName(), $val['ignored_region']) )
                {
                    return FALSE;
                }
            }
        }

        if( !$region->getFlagValue($flag) )
        {
            return TRUE;
        }

        return FALSE;
    }
}
