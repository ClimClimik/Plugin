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
class MemberArgument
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

		if( count($args) < 3 or !in_array($args[0], ['add', 'remove']) )
		{
			$sender->sendMessage($api->getValue('member_help'));
			return FALSE;
		}

		$region = $api->getRegionByName($args[1]);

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

		$member = $args[2];

		if( $args[0] == 'add' )
		{
			if( in_array($member, $region->getMemberList()) )
			{
				$sender->sendMessage($api->getValue('player_already_member'));
				return FALSE;
			}

			$region->addMember($member);
			$sender->sendMessage(str_replace('{player}', $member, $api->getValue('member_add')));
		}

		else
		{
			if( !in_array($member, $region->getMemberList()) )
			{
				$sender->sendMessage($api->getValue('player_not_exist'));
				return FALSE;
			}

			$region->removeMember($member);
			$sender->sendMessage(str_replace('{player}', $member, $api->getValue('member_remove')));
		}

		return TRUE;
	}
}
