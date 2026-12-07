<?php

declare(strict_types=1);

namespace PluginsShop\PSEconomy;

use pocketmine\command\Command;
use pocketmine\command\CommandSender;
use pocketmine\event\Listener;
use pocketmine\event\player\PlayerJoinEvent;
use pocketmine\player\Player;
use pocketmine\plugin\PluginBase;
use pocketmine\scheduler\ClosureTask;
use pocketmine\utils\Config;

final class Main extends PluginBase implements Listener{
	private static ?self $instance = null;

	private Config $balances;
	private Shop $shop;
	private bool $dirty = false;

	/** Доступ к экономике из других плагинов: Main::getInstance()?->addMoney("Steve", 100) */
	public static function getInstance() : ?self{
		return self::$instance;
	}

	protected function onEnable() : void{
		self::$instance = $this;
		$this->saveDefaultConfig();
		$this->balances = new Config($this->getDataFolder() . "balances.json", Config::JSON);
		$this->shop = new Shop($this);
		$this->getServer()->getPluginManager()->registerEvents($this, $this);
		// Автосохранение раз в 5 минут
		$this->getScheduler()->scheduleRepeatingTask(new ClosureTask(function() : void{
			$this->saveBalances();
		}), 20 * 60 * 5);
	}

	protected function onDisable() : void{
		$this->saveBalances();
		self::$instance = null;
	}

	public function saveBalances() : void{
		if($this->dirty){
			$this->balances->save();
			$this->dirty = false;
		}
	}

	// ───────────── API ─────────────

	public function hasAccount(string $player) : bool{
		return $this->balances->exists(strtolower($player));
	}

	public function getBalance(string $player) : int{
		return (int) $this->balances->get(strtolower($player), 0);
	}

	public function setBalance(string $player, int $amount) : void{
		$this->balances->set(strtolower($player), max(0, $amount));
		$this->dirty = true;
	}

	public function addMoney(string $player, int $amount) : void{
		$this->setBalance($player, $this->getBalance($player) + $amount);
	}

	/** Списывает деньги. Возвращает false, если не хватает. */
	public function reduceMoney(string $player, int $amount) : bool{
		$balance = $this->getBalance($player);
		if($balance < $amount){
			return false;
		}
		$this->setBalance($player, $balance - $amount);
		return true;
	}

	public function format(int $amount) : string{
		return number_format($amount, 0, ".", " ") . (string) $this->getConfig()->get("currency", "$");
	}

	/** @param array<string, string|int> $vars */
	public function msg(string $key, array $vars = []) : string{
		$text = (string) $this->getConfig()->getNested("messages." . $key, $key);
		foreach($vars as $name => $value){
			$text = str_replace("{" . $name . "}", (string) $value, $text);
		}
		return (string) $this->getConfig()->get("prefix", "") . $text;
	}

	// ───────────── События ─────────────

	public function onJoin(PlayerJoinEvent $event) : void{
		$name = $event->getPlayer()->getName();
		if(!$this->hasAccount($name)){
			$this->setBalance($name, (int) $this->getConfig()->get("start-balance", 500));
		}
	}

	// ───────────── Команды ─────────────

	public function onCommand(CommandSender $sender, Command $command, string $label, array $args) : bool{
		switch($command->getName()){
			case "money":
				return $this->cmdMoney($sender, $args);
			case "pay":
				return $this->cmdPay($sender, $args);
			case "topmoney":
				$this->cmdTop($sender, isset($args[0]) && ctype_digit($args[0]) ? max(1, (int) $args[0]) : 1);
				return true;
			case "setmoney":
			case "addmoney":
			case "takemoney":
				return $this->cmdAdmin($sender, $command->getName(), $args);
			case "shop":
				if(!$sender instanceof Player){
					$sender->sendMessage($this->msg("only-player"));
					return true;
				}
				$this->shop->open($sender);
				return true;
			case "sell":
				if(!$sender instanceof Player){
					$sender->sendMessage($this->msg("only-player"));
					return true;
				}
				$this->shop->sellHand($sender, strtolower($args[0] ?? "") === "all");
				return true;
		}
		return false;
	}

	/** Находит игрока онлайн по началу ника или аккаунт по точному нику. */
	private function resolveName(string $input) : ?string{
		$online = $this->getServer()->getPlayerByPrefix($input);
		if($online !== null){
			return $online->getName();
		}
		return $this->hasAccount($input) ? $input : null;
	}

	private static function parseAmount(string $value) : ?int{
		if(!ctype_digit($value) || strlen($value) > 12){
			return null;
		}
		$amount = (int) $value;
		return $amount > 0 ? $amount : null;
	}

	/** @param list<string> $args */
	private function cmdMoney(CommandSender $sender, array $args) : bool{
		if(!isset($args[0])){
			if(!$sender instanceof Player){
				return false;
			}
			$sender->sendMessage($this->msg("balance-self", ["balance" => $this->format($this->getBalance($sender->getName()))]));
			return true;
		}
		$name = $this->resolveName($args[0]);
		if($name === null){
			$sender->sendMessage($this->msg("player-not-found", ["player" => $args[0]]));
			return true;
		}
		$sender->sendMessage($this->msg("balance-other", ["player" => $name, "balance" => $this->format($this->getBalance($name))]));
		return true;
	}

	/** @param list<string> $args */
	private function cmdPay(CommandSender $sender, array $args) : bool{
		if(!$sender instanceof Player){
			$sender->sendMessage($this->msg("only-player"));
			return true;
		}
		if(count($args) < 2){
			return false;
		}
		$target = $this->resolveName($args[0]);
		if($target === null){
			$sender->sendMessage($this->msg("player-not-found", ["player" => $args[0]]));
			return true;
		}
		if(strtolower($target) === strtolower($sender->getName())){
			$sender->sendMessage($this->msg("pay-self"));
			return true;
		}
		$amount = self::parseAmount($args[1]);
		if($amount === null){
			$sender->sendMessage($this->msg("invalid-amount"));
			return true;
		}
		if(!$this->reduceMoney($sender->getName(), $amount)){
			$sender->sendMessage($this->msg("not-enough-money", [
				"amount" => $this->format($amount), "balance" => $this->format($this->getBalance($sender->getName()))
			]));
			return true;
		}
		$this->addMoney($target, $amount);
		$sender->sendMessage($this->msg("pay-sent", ["amount" => $this->format($amount), "player" => $target]));
		$this->getServer()->getPlayerExact($target)?->sendMessage(
			$this->msg("pay-received", ["amount" => $this->format($amount), "player" => $sender->getName()])
		);
		return true;
	}

	private function cmdTop(CommandSender $sender, int $page) : void{
		$all = array_map("intval", $this->balances->getAll());
		arsort($all);
		$size = max(1, (int) $this->getConfig()->get("top-page-size", 10));
		$pages = max(1, (int) ceil(count($all) / $size));
		$page = min($page, $pages);
		$sender->sendMessage(str_replace(
			["{page}", "{pages}"],
			[(string) $page, (string) $pages],
			(string) $this->getConfig()->getNested("messages.top-header")
		));
		$place = ($page - 1) * $size;
		foreach(array_slice($all, ($page - 1) * $size, $size, true) as $name => $balance){
			$place++;
			$sender->sendMessage(str_replace(
				["{place}", "{player}", "{balance}"],
				[(string) $place, (string) $name, $this->format($balance)],
				(string) $this->getConfig()->getNested("messages.top-line")
			));
		}
	}

	/** @param list<string> $args */
	private function cmdAdmin(CommandSender $sender, string $cmd, array $args) : bool{
		if(count($args) < 2){
			return false;
		}
		$target = $this->resolveName($args[0]);
		if($target === null){
			$sender->sendMessage($this->msg("player-not-found", ["player" => $args[0]]));
			return true;
		}
		$amount = $cmd === "setmoney" && $args[1] === "0" ? 0 : self::parseAmount($args[1]);
		if($amount === null){
			$sender->sendMessage($this->msg("invalid-amount"));
			return true;
		}
		match($cmd){
			"setmoney" => $this->setBalance($target, $amount),
			"addmoney" => $this->addMoney($target, $amount),
			default => $this->setBalance($target, $this->getBalance($target) - $amount)
		};
		$sender->sendMessage($this->msg("admin-set", ["player" => $target, "balance" => $this->format($this->getBalance($target))]));
		return true;
	}
}
