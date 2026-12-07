<?php

declare(strict_types=1);

namespace PluginsShop\PSRegions;

use pocketmine\command\Command;
use pocketmine\command\CommandSender;
use pocketmine\event\block\BlockBreakEvent;
use pocketmine\event\block\BlockBurnEvent;
use pocketmine\event\block\BlockPlaceEvent;
use pocketmine\event\entity\EntityDamageByEntityEvent;
use pocketmine\event\entity\EntityExplodeEvent;
use pocketmine\event\Listener;
use pocketmine\event\player\PlayerBucketEmptyEvent;
use pocketmine\event\player\PlayerBucketFillEvent;
use pocketmine\event\player\PlayerInteractEvent;
use pocketmine\event\player\PlayerMoveEvent;
use pocketmine\event\player\PlayerQuitEvent;
use pocketmine\item\Item;
use pocketmine\item\VanillaItems;
use pocketmine\player\Player;
use pocketmine\plugin\PluginBase;
use pocketmine\utils\Config;
use pocketmine\world\Position;

final class Main extends PluginBase implements Listener{
	private const WAND_TAG = "psregions_wand";
	private const WORLD_MIN_Y = -64;
	private const WORLD_MAX_Y = 320;

	private Config $storage;
	/** @var array<string, Region> название в нижнем регистре => регион */
	private array $regions = [];
	/** @var array<string, array{1?: Position, 2?: Position}> выделения игроков */
	private array $selections = [];
	/** @var array<string, string> последний регион, в котором стоял игрок */
	private array $lastRegion = [];

	protected function onEnable() : void{
		$this->saveDefaultConfig();
		$this->storage = new Config($this->getDataFolder() . "regions.json", Config::JSON);
		foreach($this->storage->getAll() as $data){
			if(is_array($data) && ($region = Region::fromArray($data)) !== null){
				$this->regions[strtolower($region->name)] = $region;
			}
		}
		$this->getServer()->getPluginManager()->registerEvents($this, $this);
		$this->getLogger()->info("Загружено регионов: " . count($this->regions));
	}

	private function save() : void{
		$this->storage->setAll(array_map(fn(Region $r) : array => $r->toArray(), $this->regions));
		$this->storage->save();
	}

	/** @param array<string, string|int> $vars */
	private function msg(string $key, array $vars = [], bool $prefix = true) : string{
		$text = (string) $this->getConfig()->getNested("messages." . $key, $key);
		foreach($vars as $name => $value){
			$text = str_replace("{" . $name . "}", (string) $value, $text);
		}
		return ($prefix ? (string) $this->getConfig()->get("prefix", "") : "") . $text;
	}

	// ───────────── API ─────────────

	public function getRegionAt(Position $pos) : ?Region{
		$world = $pos->getWorld()->getFolderName();
		$x = $pos->getFloorX();
		$y = $pos->getFloorY();
		$z = $pos->getFloorZ();
		foreach($this->regions as $region){
			if($region->contains($world, $x, $y, $z)){
				return $region;
			}
		}
		return null;
	}

	/** Может ли игрок строить в этой точке. */
	public function canBuild(Player $player, Position $pos, bool $notify = true) : bool{
		$region = $this->getRegionAt($pos);
		if($region === null || $region->isMember($player->getName()) || $player->hasPermission("psregions.bypass")){
			return true;
		}
		if($notify){
			$player->sendPopup($this->msg("protected", ["owner" => $region->owner], false));
		}
		return false;
	}

	// ───────────── Топорик выделения ─────────────

	private function makeWand() : Item{
		$wand = VanillaItems::WOODEN_AXE();
		$wand->setCustomName($this->msg("wand-name", [], false));
		$tag = $wand->getNamedTag();
		$tag->setByte(self::WAND_TAG, 1);
		$wand->setNamedTag($tag);
		return $wand;
	}

	private static function isWand(Item $item) : bool{
		return $item->getNamedTag()->getTag(self::WAND_TAG) !== null;
	}

	private function select(Player $player, int $point, Position $pos) : void{
		$this->selections[strtolower($player->getName())][$point] = Position::fromObject($pos->floor(), $pos->getWorld());
		$player->sendMessage($this->msg("pos" . $point, ["x" => $pos->getFloorX(), "y" => $pos->getFloorY(), "z" => $pos->getFloorZ()]));
	}

	// ───────────── Защита ─────────────

	public function onInteract(PlayerInteractEvent $event) : void{
		$player = $event->getPlayer();
		$block = $event->getBlock();
		if(self::isWand($event->getItem())){
			$event->cancel();
			$this->select($player, $event->getAction() === PlayerInteractEvent::LEFT_CLICK_BLOCK ? 1 : 2, $block->getPosition());
			return;
		}
		if($event->getAction() !== PlayerInteractEvent::RIGHT_CLICK_BLOCK){
			return;
		}
		$region = $this->getRegionAt($block->getPosition());
		if($region !== null && !$region->getFlag("use") && !$region->isMember($player->getName()) && !$player->hasPermission("psregions.bypass")){
			$event->cancel();
			$player->sendPopup($this->msg("protected", ["owner" => $region->owner], false));
		}
	}

	public function onBreak(BlockBreakEvent $event) : void{
		if(self::isWand($event->getItem()) || !$this->canBuild($event->getPlayer(), $event->getBlock()->getPosition())){
			$event->cancel();
		}
	}

	public function onPlace(BlockPlaceEvent $event) : void{
		$player = $event->getPlayer();
		$world = $player->getWorld();
		foreach($event->getTransaction()->getBlocks() as [$x, $y, $z, $block]){
			if(!$this->canBuild($player, new Position($x, $y, $z, $world))){
				$event->cancel();
				return;
			}
		}
	}

	public function onBucketEmpty(PlayerBucketEmptyEvent $event) : void{
		if(!$this->canBuild($event->getPlayer(), $event->getBlockClicked()->getPosition())){
			$event->cancel();
		}
	}

	public function onBucketFill(PlayerBucketFillEvent $event) : void{
		if(!$this->canBuild($event->getPlayer(), $event->getBlockClicked()->getPosition())){
			$event->cancel();
		}
	}

	public function onDamage(EntityDamageByEntityEvent $event) : void{
		$victim = $event->getEntity();
		$damager = $event->getDamager();
		if(!$victim instanceof Player || !$damager instanceof Player){
			return;
		}
		foreach([$victim, $damager] as $entity){
			$region = $this->getRegionAt($entity->getPosition());
			if($region !== null && !$region->getFlag("pvp")){
				$event->cancel();
				$damager->sendPopup($this->msg("pvp-disabled", [], false));
				return;
			}
		}
	}

	public function onExplode(EntityExplodeEvent $event) : void{
		if(!(bool) $this->getConfig()->get("protect-explosions", true)){
			return;
		}
		$event->setBlockList(array_values(array_filter(
			$event->getBlockList(),
			fn($block) : bool => $this->getRegionAt($block->getPosition()) === null
		)));
	}

	public function onBurn(BlockBurnEvent $event) : void{
		if((bool) $this->getConfig()->get("protect-fire", true) && $this->getRegionAt($event->getBlock()->getPosition()) !== null){
			$event->cancel();
		}
	}

	public function onMove(PlayerMoveEvent $event) : void{
		if(!(bool) $this->getConfig()->get("enter-messages", true)){
			return;
		}
		$from = $event->getFrom();
		$to = $event->getTo();
		if($from->getFloorX() === $to->getFloorX() && $from->getFloorZ() === $to->getFloorZ() && $from->getFloorY() === $to->getFloorY()){
			return;
		}
		$player = $event->getPlayer();
		$key = strtolower($player->getName());
		$region = $this->getRegionAt($to);
		$current = $region?->name ?? "";
		$previous = $this->lastRegion[$key] ?? "";
		if($current === $previous){
			return;
		}
		$this->lastRegion[$key] = $current;
		if($region !== null){
			$player->sendTip($this->msg("enter", ["name" => $region->name, "owner" => $region->owner], false));
		}elseif($previous !== ""){
			$player->sendTip($this->msg("leave", ["name" => $previous], false));
		}
	}

	public function onQuit(PlayerQuitEvent $event) : void{
		$key = strtolower($event->getPlayer()->getName());
		unset($this->selections[$key], $this->lastRegion[$key]);
	}

	// ───────────── Команды ─────────────

	public function onCommand(CommandSender $sender, Command $command, string $label, array $args) : bool{
		if(!$sender instanceof Player){
			$sender->sendMessage($this->msg("only-player"));
			return true;
		}
		$sub = strtolower($args[0] ?? "");
		switch($sub){
			case "wand":
				$sender->getInventory()->addItem($this->makeWand());
				$sender->sendMessage($this->msg("wand-given"));
				break;
			case "create":
				$this->create($sender, (string) ($args[1] ?? ""));
				break;
			case "delete":
			case "remove":
				$region = $this->ownedRegion($sender, (string) ($args[1] ?? ""));
				if($region !== null){
					unset($this->regions[strtolower($region->name)]);
					$this->save();
					$sender->sendMessage($this->msg("deleted", ["name" => $region->name]));
				}
				break;
			case "addmember":
			case "removemember":
				$region = $this->ownedRegion($sender, (string) ($args[1] ?? ""));
				$member = strtolower((string) ($args[2] ?? ""));
				if($region === null){
					break;
				}
				if($member === ""){
					$sender->sendMessage($this->msg("help", [], false));
					break;
				}
				if($sub === "addmember"){
					$online = $this->getServer()->getPlayerByPrefix($member);
					$member = strtolower($online !== null ? $online->getName() : $member);
					if(!in_array($member, $region->members, true)){
						$region->members[] = $member;
					}
					$sender->sendMessage($this->msg("member-added", ["player" => $member, "name" => $region->name]));
				}else{
					if(!in_array($member, $region->members, true)){
						$sender->sendMessage($this->msg("member-missing", ["player" => $member]));
						break;
					}
					$region->members = array_values(array_diff($region->members, [$member]));
					$sender->sendMessage($this->msg("member-removed", ["player" => $member, "name" => $region->name]));
				}
				$this->save();
				break;
			case "list":
				$own = array_filter($this->regions, fn(Region $r) : bool => $r->isOwner($sender->getName()));
				$sender->sendMessage($own === []
					? $this->msg("list-empty")
					: $this->msg("list", ["list" => implode("§f, §e", array_map(fn(Region $r) : string => $r->name, $own))]));
				break;
			case "info":
				$region = $this->getRegionAt($sender->getPosition());
				$sender->sendMessage($region === null ? $this->msg("info-none") : $this->msg("info", [
					"name" => $region->name,
					"owner" => $region->owner,
					"members" => $region->members === [] ? "—" : implode(", ", $region->members),
					"pvp" => $region->getFlag("pvp") ? "§aвкл" : "§cвыкл",
					"use" => $region->getFlag("use") ? "§aвсем" : "§cтолько друзьям"
				]));
				break;
			case "flag":
				$region = $this->ownedRegion($sender, (string) ($args[1] ?? ""));
				$flag = strtolower((string) ($args[2] ?? ""));
				$value = strtolower((string) ($args[3] ?? ""));
				if($region === null){
					break;
				}
				if(!in_array($flag, ["pvp", "use"], true) || !in_array($value, ["on", "off"], true)){
					$sender->sendMessage($this->msg("flag-unknown"));
					break;
				}
				$region->flags[$flag] = $value === "on";
				$this->save();
				$sender->sendMessage($this->msg("flag-set", ["flag" => $flag, "name" => $region->name, "value" => $value === "on" ? "§aвкл" : "§cвыкл"]));
				break;
			default:
				$sender->sendMessage($this->msg("help", [], false));
		}
		return true;
	}

	/** Регион, которым игрок может управлять (владелец или админ). */
	private function ownedRegion(Player $player, string $name) : ?Region{
		$region = $this->regions[strtolower($name)] ?? null;
		if($region === null){
			$player->sendMessage($this->msg("not-found", ["name" => $name]));
			return null;
		}
		if(!$region->isOwner($player->getName()) && !$player->hasPermission("psregions.bypass")){
			$player->sendMessage($this->msg("not-owner"));
			return null;
		}
		return $region;
	}

	private function create(Player $player, string $name) : void{
		if(preg_match('/^[\p{L}\p{N}_-]{3,16}$/u', $name) !== 1){
			$player->sendMessage($this->msg("invalid-name"));
			return;
		}
		if(isset($this->regions[strtolower($name)])){
			$player->sendMessage($this->msg("name-taken", ["name" => $name]));
			return;
		}
		$selection = $this->selections[strtolower($player->getName())] ?? [];
		if(!isset($selection[1], $selection[2])){
			$player->sendMessage($this->msg("select-first"));
			return;
		}
		[$a, $b] = [$selection[1], $selection[2]];
		if(!$a->isValid() || !$b->isValid() || $a->getWorld() !== $b->getWorld()){
			$player->sendMessage($this->msg("select-world"));
			return;
		}
		$fullHeight = (bool) $this->getConfig()->get("full-height", true);
		$region = new Region(
			$name, $player->getName(), $a->getWorld()->getFolderName(),
			min($a->getFloorX(), $b->getFloorX()),
			$fullHeight ? self::WORLD_MIN_Y : min($a->getFloorY(), $b->getFloorY()),
			min($a->getFloorZ(), $b->getFloorZ()),
			max($a->getFloorX(), $b->getFloorX()),
			$fullHeight ? self::WORLD_MAX_Y : max($a->getFloorY(), $b->getFloorY()),
			max($a->getFloorZ(), $b->getFloorZ()),
			[],
			array_map("boolval", (array) $this->getConfig()->get("default-flags", ["pvp" => false, "use" => false]))
		);
		$unlimited = $player->hasPermission("psregions.unlimited");
		$maxArea = (int) $this->getConfig()->get("max-area", 10000);
		if(!$unlimited && $region->area() > $maxArea){
			$player->sendMessage($this->msg("too-big", ["area" => $region->area(), "max" => $maxArea]));
			return;
		}
		$maxRegions = (int) $this->getConfig()->get("max-regions", 3);
		$owned = count(array_filter($this->regions, fn(Region $r) : bool => $r->isOwner($player->getName())));
		if(!$unlimited && $owned >= $maxRegions){
			$player->sendMessage($this->msg("too-many", ["max" => $maxRegions]));
			return;
		}
		foreach($this->regions as $other){
			if($region->intersects($other)){
				$player->sendMessage($this->msg("overlap", ["name" => $other->name]));
				return;
			}
		}
		$this->regions[strtolower($name)] = $region;
		unset($this->selections[strtolower($player->getName())]);
		$this->save();
		$player->sendMessage($this->msg("created", ["name" => $name, "area" => $region->area()]));
	}
}
