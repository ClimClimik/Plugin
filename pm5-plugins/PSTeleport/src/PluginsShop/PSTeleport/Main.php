<?php

declare(strict_types=1);

namespace PluginsShop\PSTeleport;

use pocketmine\command\Command;
use pocketmine\command\CommandSender;
use pocketmine\entity\Location;
use pocketmine\event\Listener;
use pocketmine\event\player\PlayerDeathEvent;
use pocketmine\event\player\PlayerJoinEvent;
use pocketmine\event\player\PlayerMoveEvent;
use pocketmine\event\player\PlayerQuitEvent;
use pocketmine\player\Player;
use pocketmine\plugin\PluginBase;
use pocketmine\scheduler\ClosureTask;
use pocketmine\scheduler\TaskHandler;
use pocketmine\utils\Config;
use pocketmine\world\World;
use PluginsShop\PSTeleport\form\SimpleForm;

final class Main extends PluginBase implements Listener{
	private Config $homes;
	private Config $warps;
	private Config $spawn;

	/** @var array<string, array{task: TaskHandler, x: float, y: float, z: float}> ожидающие телепорты */
	private array $pending = [];
	/** @var array<string, array{from: string, type: string, time: int}> запросы tpa: цель => запрос */
	private array $requests = [];
	/** @var array<string, Location> места смерти */
	private array $deaths = [];

	protected function onEnable() : void{
		$this->saveDefaultConfig();
		$this->homes = new Config($this->getDataFolder() . "homes.json", Config::JSON);
		$this->warps = new Config($this->getDataFolder() . "warps.json", Config::JSON);
		$this->spawn = new Config($this->getDataFolder() . "spawn.json", Config::JSON);
		$this->getServer()->getPluginManager()->registerEvents($this, $this);
	}

	// ───────────── Утилиты ─────────────

	/** @param array<string, string|int> $vars */
	private function msg(string $key, array $vars = []) : string{
		$text = (string) $this->getConfig()->getNested("messages." . $key, $key);
		foreach($vars as $name => $value){
			$text = str_replace("{" . $name . "}", (string) $value, $text);
		}
		return (string) $this->getConfig()->get("prefix", "") . $text;
	}

	/** @return array{world: string, x: float, y: float, z: float, yaw: float, pitch: float} */
	private static function saveLocation(Location $loc) : array{
		return [
			"world" => $loc->getWorld()->getFolderName(),
			"x" => round($loc->x, 2), "y" => round($loc->y, 2), "z" => round($loc->z, 2),
			"yaw" => round($loc->yaw, 1), "pitch" => round($loc->pitch, 1)
		];
	}

	/** @param array<string, mixed> $data */
	private function loadLocation(array $data, CommandSender $sender) : ?Location{
		$worldName = (string) ($data["world"] ?? "");
		$world = $this->getWorld($worldName);
		if($world === null){
			$sender->sendMessage($this->msg("world-missing", ["world" => $worldName]));
			return null;
		}
		return new Location(
			(float) $data["x"], (float) $data["y"], (float) $data["z"], $world,
			(float) ($data["yaw"] ?? 0), (float) ($data["pitch"] ?? 0)
		);
	}

	private function getWorld(string $name) : ?World{
		$manager = $this->getServer()->getWorldManager();
		$world = $manager->getWorldByName($name);
		if($world === null && $manager->isWorldGenerated($name) && $manager->loadWorld($name)){
			$world = $manager->getWorldByName($name);
		}
		return $world;
	}

	private static function validName(string $name) : bool{
		return preg_match('/^[\p{L}\p{N}_-]{1,16}$/u', $name) === 1;
	}

	private function homeLimit(Player $player) : int{
		if($player->hasPermission("psteleport.homes.unlimited")){
			return PHP_INT_MAX;
		}
		if($player->hasPermission("psteleport.homes.vip")){
			return (int) $this->getConfig()->get("vip-max-homes", 10);
		}
		return (int) $this->getConfig()->get("max-homes", 3);
	}

	/** @return array<string, array<string, mixed>> */
	private function getHomes(Player $player) : array{
		$homes = $this->homes->get(strtolower($player->getName()), []);
		return is_array($homes) ? $homes : [];
	}

	// ───────────── Телепорт с задержкой ─────────────

	private function teleport(Player $player, Location $target, string $doneMessage) : void{
		$this->cancelPending($player, false);
		$delay = (int) $this->getConfig()->get("teleport-delay", 3);
		if($delay <= 0 || $player->hasPermission("psteleport.nodelay")){
			$this->doTeleport($player, $target, $doneMessage);
			return;
		}
		$player->sendMessage($this->msg("teleport-wait", ["seconds" => $delay]));
		$key = strtolower($player->getName());
		$position = $player->getPosition();
		$handler = $this->getScheduler()->scheduleDelayedTask(new ClosureTask(function() use ($player, $target, $doneMessage, $key) : void{
			unset($this->pending[$key]);
			if($player->isConnected()){
				$this->doTeleport($player, $target, $doneMessage);
			}
		}), $delay * 20);
		$this->pending[$key] = ["task" => $handler, "x" => $position->x, "y" => $position->y, "z" => $position->z];
	}

	private function doTeleport(Player $player, Location $target, string $doneMessage) : void{
		if(!$target->isValid()){
			$player->sendMessage($this->msg("world-missing", ["world" => "?"]));
			return;
		}
		$player->teleport($target);
		$player->sendMessage($doneMessage);
	}

	private function cancelPending(Player $player, bool $notify) : void{
		$key = strtolower($player->getName());
		if(isset($this->pending[$key])){
			$this->pending[$key]["task"]->cancel();
			unset($this->pending[$key]);
			if($notify){
				$player->sendMessage($this->msg("teleport-cancelled"));
			}
		}
	}

	// ───────────── События ─────────────

	public function onMove(PlayerMoveEvent $event) : void{
		$player = $event->getPlayer();
		$pending = $this->pending[strtolower($player->getName())] ?? null;
		if($pending === null){
			return;
		}
		$to = $event->getTo();
		$dx = $to->x - $pending["x"];
		$dy = $to->y - $pending["y"];
		$dz = $to->z - $pending["z"];
		if($dx * $dx + $dy * $dy + $dz * $dz > 0.8 * 0.8){
			$this->cancelPending($player, true);
		}
	}

	public function onDeath(PlayerDeathEvent $event) : void{
		if((bool) $this->getConfig()->get("back-on-death", true)){
			$player = $event->getPlayer();
			$this->deaths[strtolower($player->getName())] = $player->getLocation();
		}
	}

	public function onJoin(PlayerJoinEvent $event) : void{
		if((bool) $this->getConfig()->get("spawn-on-join", false)){
			$spawn = $this->getSpawn($event->getPlayer());
			if($spawn !== null){
				$event->getPlayer()->teleport($spawn);
			}
		}
	}

	public function onQuit(PlayerQuitEvent $event) : void{
		$player = $event->getPlayer();
		$this->cancelPending($player, false);
		$key = strtolower($player->getName());
		unset($this->requests[$key]);
		foreach($this->requests as $target => $request){
			if($request["from"] === $key){
				unset($this->requests[$target]);
			}
		}
	}

	private function getSpawn(CommandSender $sender) : ?Location{
		$data = $this->spawn->getAll();
		if(isset($data["world"])){
			return $this->loadLocation($data, $sender);
		}
		$world = $this->getServer()->getWorldManager()->getDefaultWorld();
		if($world === null){
			return null;
		}
		return Location::fromObject($world->getSafeSpawn(), $world);
	}

	// ───────────── Команды ─────────────

	public function onCommand(CommandSender $sender, Command $command, string $label, array $args) : bool{
		if(!$sender instanceof Player){
			$sender->sendMessage($this->msg("only-player"));
			return true;
		}
		$name = isset($args[0]) ? (string) $args[0] : null;
		switch($command->getName()){
			case "sethome":
				$this->setHome($sender, $name ?? "home");
				return true;
			case "home":
				$this->goHome($sender, $name);
				return true;
			case "delhome":
				if($name === null){
					return false;
				}
				$this->delHome($sender, $name);
				return true;
			case "homes":
				$this->listHomes($sender);
				return true;
			case "warp":
				$this->goWarp($sender, $name);
				return true;
			case "setwarp":
				if($name === null){
					return false;
				}
				if(!self::validName($name)){
					$sender->sendMessage($this->msg("invalid-name"));
					return true;
				}
				$this->warps->set(strtolower($name), self::saveLocation($sender->getLocation()) + ["name" => $name]);
				$this->warps->save();
				$sender->sendMessage($this->msg("warp-set", ["name" => $name]));
				return true;
			case "delwarp":
				if($name === null){
					return false;
				}
				if(!$this->warps->exists(strtolower($name))){
					$sender->sendMessage($this->msg("warp-not-found", ["name" => $name]));
					return true;
				}
				$this->warps->remove(strtolower($name));
				$this->warps->save();
				$sender->sendMessage($this->msg("warp-deleted", ["name" => $name]));
				return true;
			case "spawn":
				$spawn = $this->getSpawn($sender);
				if($spawn !== null){
					$this->teleport($sender, $spawn, $this->msg("spawn-teleported"));
				}
				return true;
			case "setspawn":
				$this->spawn->setAll(self::saveLocation($sender->getLocation()));
				$this->spawn->save();
				$sender->getWorld()->setSpawnLocation($sender->getPosition());
				$sender->sendMessage($this->msg("spawn-set"));
				return true;
			case "tpa":
			case "tpahere":
				if($name === null){
					return false;
				}
				$this->sendRequest($sender, $name, $command->getName());
				return true;
			case "tpaccept":
				$this->answerRequest($sender, true);
				return true;
			case "tpdeny":
				$this->answerRequest($sender, false);
				return true;
			case "back":
				$death = $this->deaths[strtolower($sender->getName())] ?? null;
				if($death === null || !$death->isValid()){
					$sender->sendMessage($this->msg("back-none"));
					return true;
				}
				unset($this->deaths[strtolower($sender->getName())]);
				$this->teleport($sender, $death, $this->msg("back-teleported"));
				return true;
		}
		return false;
	}

	private function setHome(Player $player, string $name) : void{
		if(!self::validName($name)){
			$player->sendMessage($this->msg("invalid-name"));
			return;
		}
		$homes = $this->getHomes($player);
		$key = strtolower($name);
		$limit = $this->homeLimit($player);
		if(!isset($homes[$key]) && count($homes) >= $limit){
			$player->sendMessage($this->msg("home-limit", ["limit" => $limit]));
			return;
		}
		$homes[$key] = self::saveLocation($player->getLocation()) + ["name" => $name];
		$this->homes->set(strtolower($player->getName()), $homes);
		$this->homes->save();
		$player->sendMessage($this->msg("home-set", ["name" => $name]));
	}

	private function goHome(Player $player, ?string $name) : void{
		$homes = $this->getHomes($player);
		if($homes === []){
			$player->sendMessage($this->msg("home-none"));
			return;
		}
		if($name === null){
			if(count($homes) === 1){
				$name = (string) array_key_first($homes);
			}else{
				$form = new SimpleForm("§lМои дома", "Куда телепортироваться?", function(Player $player, mixed $value) : void{
					$this->goHome($player, (string) $value);
				});
				foreach($homes as $key => $home){
					$form->addButton("§l" . ($home["name"] ?? $key) . "\n§r§8" . ($home["world"] ?? ""), $key, "textures/items/bed_red");
				}
				$player->sendForm($form);
				return;
			}
		}
		$home = $homes[strtolower($name)] ?? null;
		if(!is_array($home)){
			$player->sendMessage($this->msg("home-not-found", ["name" => $name]));
			return;
		}
		$location = $this->loadLocation($home, $player);
		if($location !== null){
			$this->teleport($player, $location, $this->msg("home-teleported", ["name" => (string) ($home["name"] ?? $name)]));
		}
	}

	private function delHome(Player $player, string $name) : void{
		$homes = $this->getHomes($player);
		if(!isset($homes[strtolower($name)])){
			$player->sendMessage($this->msg("home-not-found", ["name" => $name]));
			return;
		}
		unset($homes[strtolower($name)]);
		$this->homes->set(strtolower($player->getName()), $homes);
		$this->homes->save();
		$player->sendMessage($this->msg("home-deleted", ["name" => $name]));
	}

	private function listHomes(Player $player) : void{
		$homes = $this->getHomes($player);
		if($homes === []){
			$player->sendMessage($this->msg("home-none"));
			return;
		}
		$limit = $this->homeLimit($player);
		$names = array_map(fn(array $h) : string => (string) ($h["name"] ?? "?"), $homes);
		$player->sendMessage($this->msg("home-list", [
			"count" => count($homes), "limit" => $limit === PHP_INT_MAX ? "∞" : $limit, "list" => implode("§f, §e", $names)
		]));
	}

	private function goWarp(Player $player, ?string $name) : void{
		$warps = $this->warps->getAll();
		if($warps === []){
			$player->sendMessage($this->msg("warp-none"));
			return;
		}
		if($name === null){
			$form = new SimpleForm("§lВарпы", "Выберите место:", function(Player $player, mixed $value) : void{
				$this->goWarp($player, (string) $value);
			});
			foreach($warps as $key => $warp){
				$form->addButton("§l" . (is_array($warp) ? ($warp["name"] ?? $key) : $key), (string) $key, "textures/items/ender_pearl");
			}
			$player->sendForm($form);
			return;
		}
		$warp = $warps[strtolower($name)] ?? null;
		if(!is_array($warp)){
			$player->sendMessage($this->msg("warp-not-found", ["name" => $name]));
			return;
		}
		$location = $this->loadLocation($warp, $player);
		if($location !== null){
			$this->teleport($player, $location, $this->msg("warp-teleported", ["name" => (string) ($warp["name"] ?? $name)]));
		}
	}

	private function sendRequest(Player $player, string $targetName, string $type) : void{
		$target = $this->getServer()->getPlayerByPrefix($targetName);
		if($target === null){
			$player->sendMessage($this->msg("player-not-found", ["player" => $targetName]));
			return;
		}
		if($target === $player){
			$player->sendMessage($this->msg("tpa-self"));
			return;
		}
		$timeout = (int) $this->getConfig()->get("tpa-timeout", 60);
		$this->requests[strtolower($target->getName())] = ["from" => strtolower($player->getName()), "type" => $type, "time" => time()];
		$player->sendMessage($this->msg("tpa-sent", ["player" => $target->getName(), "seconds" => $timeout]));
		$target->sendMessage($this->msg($type === "tpa" ? "tpa-received" : "tpahere-received", ["player" => $player->getName()]));
	}

	private function answerRequest(Player $player, bool $accept) : void{
		$key = strtolower($player->getName());
		$request = $this->requests[$key] ?? null;
		unset($this->requests[$key]);
		$timeout = (int) $this->getConfig()->get("tpa-timeout", 60);
		$requester = $request !== null ? $this->getServer()->getPlayerExact($request["from"]) : null;
		if($request === null || $requester === null || time() - $request["time"] > $timeout){
			$player->sendMessage($this->msg("tpa-none"));
			return;
		}
		if(!$accept){
			$player->sendMessage($this->msg("tpa-you-denied"));
			$requester->sendMessage($this->msg("tpa-denied", ["player" => $player->getName()]));
			return;
		}
		$requester->sendMessage($this->msg("tpa-accepted", ["player" => $player->getName()]));
		if($request["type"] === "tpa"){
			$this->teleport($requester, $player->getLocation(), $this->msg("tpa-accepted", ["player" => $player->getName()]));
		}else{
			$this->teleport($player, $requester->getLocation(), $this->msg("tpa-accepted", ["player" => $player->getName()]));
		}
	}
}
