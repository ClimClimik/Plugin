<?php

declare(strict_types=1);

namespace PluginsShop\PSEssentials;

use pocketmine\command\Command;
use pocketmine\command\CommandSender;
use pocketmine\event\Listener;
use pocketmine\event\player\PlayerChatEvent;
use pocketmine\event\player\PlayerJoinEvent;
use pocketmine\event\player\PlayerQuitEvent;
use pocketmine\player\Player;
use pocketmine\plugin\PluginBase;
use pocketmine\scheduler\ClosureTask;
use pocketmine\utils\Config;
use pocketmine\utils\TextFormat;
use PluginsShop\PSEssentials\form\SimpleForm;

final class Main extends PluginBase implements Listener{
	/** @var array<string, Kit> */
	private array $kits = [];
	private Config $cooldowns;
	private Config $ranks;
	private Config $players;
	/** @var array<string, float> время последнего сообщения в чате */
	private array $lastChat = [];

	protected function onEnable() : void{
		$this->saveDefaultConfig();
		$this->cooldowns = new Config($this->getDataFolder() . "cooldowns.json", Config::JSON);
		$this->ranks = new Config($this->getDataFolder() . "ranks.json", Config::JSON);
		$this->players = new Config($this->getDataFolder() . "players.json", Config::JSON);
		$warn = function(string $message) : void{
			$this->getLogger()->warning($message);
		};
		foreach((array) $this->getConfig()->get("kits", []) as $id => $data){
			if(is_array($data)){
				$this->kits[strtolower((string) $id)] = Kit::fromConfig((string) $id, $data, $warn);
			}
		}
		$this->getServer()->getPluginManager()->registerEvents($this, $this);
	}

	protected function onDisable() : void{
		$this->cooldowns->save();
	}

	/** @param array<string, string|int> $vars */
	private function msg(string $key, array $vars = []) : string{
		return (string) $this->getConfig()->get("prefix", "") . $this->fill((string) $this->getConfig()->getNested("messages." . $key, $key), $vars);
	}

	/** @param array<string, string|int> $vars */
	private function fill(string $text, array $vars) : string{
		foreach($vars as $name => $value){
			$text = str_replace("{" . $name . "}", (string) $value, $text);
		}
		return $text;
	}

	private function placeholders(Player $player) : array{
		return [
			"name" => $player->getName(),
			"online" => count($this->getServer()->getOnlinePlayers()),
			"max" => $this->getServer()->getMaxPlayers(),
			"total" => count($this->players->getAll()),
			"server" => $this->getServer()->getMotd()
		];
	}

	// ───────────── Ранги ─────────────

	/** @return array<string, mixed> */
	private function rankData(string $rank) : array{
		$data = $this->getConfig()->getNested("ranks.list." . $rank);
		return is_array($data) ? $data : [];
	}

	public function getRank(string $player) : string{
		$rank = (string) $this->ranks->get(strtolower($player), "");
		if($rank === "" || $this->rankData($rank) === []){
			$rank = (string) $this->getConfig()->getNested("ranks.default", "player");
		}
		return $rank;
	}

	private function applyNameTag(Player $player) : void{
		$format = (string) ($this->rankData($this->getRank($player->getName()))["nametag"] ?? "{name}");
		$player->setNameTag(str_replace("{name}", $player->getName(), $format));
	}

	// ───────────── События ─────────────

	public function onJoin(PlayerJoinEvent $event) : void{
		$player = $event->getPlayer();
		$key = strtolower($player->getName());
		$firstJoin = !$this->players->exists($key);
		if($firstJoin){
			$this->players->set($key, time());
			$this->players->save();
		}
		$vars = $this->placeholders($player);
		$event->setJoinMessage($this->fill((string) $this->getConfig()->getNested("join.message", ""), $vars));
		$this->applyNameTag($player);

		foreach((array) $this->getConfig()->getNested("join.welcome", []) as $line){
			$player->sendMessage($this->fill((string) $line, $vars));
		}
		if($firstJoin){
			$broadcast = (string) $this->getConfig()->getNested("join.first-join-broadcast", "");
			if($broadcast !== ""){
				$this->getServer()->broadcastMessage($this->fill($broadcast, $vars));
			}
			$kitId = strtolower((string) $this->getConfig()->getNested("join.first-join-kit", ""));
			if(isset($this->kits[$kitId])){
				$this->giveKit($player, $this->kits[$kitId], true);
			}
		}
		// Титр показываем через секунду: сразу после входа клиент ещё грузит мир
		$title = $this->fill((string) $this->getConfig()->getNested("join.title", ""), $vars);
		$subtitle = $this->fill((string) $this->getConfig()->getNested("join.subtitle", ""), $vars);
		if($title !== "" || $subtitle !== ""){
			$this->getScheduler()->scheduleDelayedTask(new ClosureTask(function() use ($player, $title, $subtitle) : void{
				if($player->isConnected()){
					$player->sendTitle($title, $subtitle, 10, 60, 20);
				}
			}), 20);
		}
	}

	public function onQuit(PlayerQuitEvent $event) : void{
		$player = $event->getPlayer();
		unset($this->lastChat[strtolower($player->getName())]);
		$event->setQuitMessage($this->fill((string) $this->getConfig()->getNested("join.quit-message", ""), $this->placeholders($player)));
	}

	/** @priority HIGH */
	public function onChat(PlayerChatEvent $event) : void{
		$player = $event->getPlayer();
		$key = strtolower($player->getName());
		$cooldown = (float) $this->getConfig()->getNested("chat.cooldown", 2);
		if($cooldown > 0 && !$player->hasPermission("psessentials.chat.bypass")){
			$now = microtime(true);
			if(isset($this->lastChat[$key]) && $now - $this->lastChat[$key] < $cooldown){
				$event->cancel();
				$player->sendMessage((string) $this->getConfig()->getNested("chat.cooldown-message", ""));
				return;
			}
			$this->lastChat[$key] = $now;
		}
		if(!$player->hasPermission("psessentials.chat.color")){
			$event->setMessage(TextFormat::clean($event->getMessage()));
		}
		$format = (string) ($this->rankData($this->getRank($player->getName()))["chat"] ?? "{name} » {message}");
		$event->setFormatter(new RankChatFormatter($format));
	}

	// ───────────── Наборы ─────────────

	private static function formatTime(int $seconds) : string{
		$parts = [];
		foreach([86400 => "д", 3600 => "ч", 60 => "мин"] as $size => $unit){
			if($seconds >= $size){
				$parts[] = intdiv($seconds, $size) . " " . $unit;
				$seconds %= $size;
			}
		}
		if($parts === [] || ($seconds > 0 && count($parts) < 2)){
			$parts[] = $seconds . " сек";
		}
		return implode(" ", array_slice($parts, 0, 2));
	}

	/** Сколько секунд осталось до набора: 0 — можно брать, -1 — уже получен (одноразовый). */
	private function remaining(Player $player, Kit $kit) : int{
		if($player->hasPermission("psessentials.kit.nocooldown") || $kit->cooldown === 0){
			return 0;
		}
		$last = $this->cooldowns->getNested(strtolower($player->getName()) . "." . $kit->id);
		if($last === null){
			return 0;
		}
		if($kit->cooldown < 0){
			return -1;
		}
		return max(0, (int) $last + $kit->cooldown - time());
	}

	private function giveKit(Player $player, Kit $kit, bool $silentChecks = false) : void{
		if(!$silentChecks){
			if(!$kit->canUse($player)){
				$player->sendMessage($this->msg("kit-no-permission", ["kit" => $kit->display]));
				return;
			}
			$left = $this->remaining($player, $kit);
			if($left === -1){
				$player->sendMessage($this->msg("kit-once", ["kit" => $kit->display]));
				return;
			}
			if($left > 0){
				$player->sendMessage($this->msg("kit-cooldown", ["kit" => $kit->display, "time" => self::formatTime($left)]));
				return;
			}
		}
		$dropped = $kit->give($player);
		$this->cooldowns->setNested(strtolower($player->getName()) . "." . $kit->id, time());
		$this->cooldowns->save();
		$player->sendMessage($this->msg("kit-received", ["kit" => $kit->display]));
		if($dropped){
			$player->sendMessage($this->msg("kit-dropped"));
		}
	}

	private function openKits(Player $player) : void{
		$form = new SimpleForm("§lНаборы", "Выберите набор:", function(Player $player, mixed $id) : void{
			$kit = $this->kits[(string) $id] ?? null;
			if($kit !== null){
				$this->giveKit($player, $kit);
			}
		});
		foreach($this->kits as $id => $kit){
			if(!$kit->canUse($player)){
				$status = "§cНедоступен";
			}else{
				$left = $this->remaining($player, $kit);
				$status = match(true){
					$left === -1 => "§7Уже получен",
					$left > 0 => "§6Через " . self::formatTime($left),
					default => "§2Можно забрать"
				};
			}
			$form->addButton("§l" . $kit->display . "\n§r" . $status, $id, $kit->icon);
		}
		$player->sendForm($form);
	}

	// ───────────── Команды ─────────────

	public function onCommand(CommandSender $sender, Command $command, string $label, array $args) : bool{
		switch($command->getName()){
			case "kit":
				if(!$sender instanceof Player){
					$sender->sendMessage($this->msg("only-player"));
					return true;
				}
				if(!isset($args[0])){
					$this->openKits($sender);
					return true;
				}
				$kit = $this->kits[strtolower($args[0])] ?? null;
				if($kit === null){
					$sender->sendMessage($this->msg("kit-not-found", ["kit" => $args[0]]));
					return true;
				}
				$this->giveKit($sender, $kit);
				return true;
			case "setrank":
				if(count($args) < 2){
					return false;
				}
				$rank = strtolower($args[1]);
				$data = $this->rankData($rank);
				if($data === []){
					$sender->sendMessage($this->msg("rank-not-found", ["rank" => $args[1]]));
					return true;
				}
				$target = $this->getServer()->getPlayerByPrefix($args[0]);
				$name = $target !== null ? $target->getName() : $args[0];
				$this->ranks->set(strtolower($name), $rank);
				$this->ranks->save();
				$display = (string) ($data["display"] ?? $rank);
				$sender->sendMessage($this->msg("rank-set", ["player" => $name, "rank" => $display]));
				if($target !== null){
					$this->applyNameTag($target);
					$target->sendMessage($this->msg("rank-received", ["rank" => $display]));
				}
				return true;
			case "ranks":
				$list = [];
				foreach((array) $this->getConfig()->getNested("ranks.list", []) as $id => $data){
					$list[] = (is_array($data) ? (string) ($data["display"] ?? $id) : (string) $id) . " §7(" . $id . ")";
				}
				$sender->sendMessage($this->msg("ranks-list", ["list" => implode("§f, ", $list)]));
				return true;
		}
		return false;
	}
}
