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

namespace sex\guard\command;

use sex\guard\Manager;

use pocketmine\Player;
use pocketmine\command\Command;
use pocketmine\command\CommandSender;

#[\AllowDynamicProperties]
class OldGuardCommand extends Command
{
	private $api;

	private $argument = [];

	function __construct( Manager $api, array $argument )
	{
		$this->api      = $api;
		$this->argument = $argument;

		parent::__construct('rg');
		$this->setPermission('sexguard.command.rg');
	}

	function execute( CommandSender $sender, string $label, array $args ): bool
	{
		$api = $this->api;

		if( !($sender instanceof Player) )
		{
			$sender->sendMessage($api->getValue('no_console'));
			return FALSE;
		}

		if( !$this->testPermissionSilent($sender) )
		{
			$sender->sendMessage($api->getValue('no_permission'));
			return FALSE;
		}

		if( count($args) < 1 )
		{
			$sender->sendMessage($api->getValue('rg_help'));
			return FALSE;
		}

		$args = array_map('strtolower', $args);
		$name = array_shift($args);

		if( !isset($this->argument[$name]) )
		{
			$sender->sendMessage($api->getValue('rg_help'));
			return FALSE;
		}

		return $this->argument[$name]->execute($sender, $args);
	}
}
