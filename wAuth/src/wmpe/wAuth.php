<?php

declare(strict_types=1);

namespace wmpe;

use pocketmine\command\Command;
use pocketmine\command\CommandSender;
use pocketmine\entity\effect\EffectInstance;
use pocketmine\entity\effect\VanillaEffects;
use pocketmine\entity\projectile\Projectile;
use pocketmine\event\block\BlockBreakEvent;
use pocketmine\event\block\BlockPlaceEvent;
use pocketmine\event\entity\EntityDamageByEntityEvent;
use pocketmine\event\entity\EntityDamageEvent;
use pocketmine\event\entity\EntityItemPickupEvent;
use pocketmine\event\entity\EntityTeleportEvent;
use pocketmine\event\entity\ProjectileLaunchEvent;
use pocketmine\event\inventory\CraftItemEvent;
use pocketmine\event\inventory\InventoryTransactionEvent;
use pocketmine\event\Listener;
use pocketmine\event\player\PlayerChatEvent;
use pocketmine\event\player\PlayerDropItemEvent;
use pocketmine\event\player\PlayerInteractEvent;
use pocketmine\event\player\PlayerItemConsumeEvent;
use pocketmine\event\player\PlayerItemUseEvent;
use pocketmine\event\player\PlayerJoinEvent;
use pocketmine\event\player\PlayerLoginEvent;
use pocketmine\event\player\PlayerMoveEvent;
use pocketmine\event\player\PlayerQuitEvent;
use pocketmine\event\server\CommandEvent;
use pocketmine\network\mcpe\protocol\LevelEventPacket;
use pocketmine\network\mcpe\protocol\types\LevelEvent;
use pocketmine\player\Player;
use pocketmine\plugin\PluginBase;
use pocketmine\scheduler\ClosureTask;
use pocketmine\utils\Config;
use pocketmine\world\sound\XpLevelUpSound;
use wmpe\form\CustomForm;
use wmpe\form\SimpleForm;
use function array_map;
use function count;
use function date;
use function explode;
use function hash_equals;
use function implode;
use function in_array;
use function is_string;
use function mb_strlen;
use function mb_strtolower;
use function password_hash;
use function password_needs_rehash;
use function password_verify;
use function str_contains;
use function str_replace;
use function str_starts_with;
use function strtolower;
use function time;
use function trim;
use const PASSWORD_BCRYPT;

class wAuth extends PluginBase implements Listener{

    private static wAuth $instance;

    /** Kept public for compatibility with other plugins that read them. */
    public array $regList = [];
    public array $logList = [];

    private Storage $storage;
    private Config $messages;
    private Config $blocked;

    /** @var array<string, true> authorised players (lowercase nick) */
    private array $users = [];
    /** @var array<string, array{mode: string, deadline: int, firstPass: ?string}> players waiting to log in / register */
    private array $pending = [];
    /** @var array<string, int> wrong password attempts per nick */
    private array $attempts = [];
    /** @var array<string, int> anti-spam for "log in first" messages */
    private array $lastNotice = [];

    /* ================================================================ lifecycle */

    public function onLoad() : void{
        self::$instance = $this;
    }

    public static function getInstance() : wAuth{
        return self::$instance;
    }

    public function onEnable() : void{
        $this->saveDefaultConfig();
        $this->saveResource("messages.yml");
        $this->messages = new Config($this->getDataFolder() . "messages.yml", Config::YAML);
        $this->storage = new Storage($this->getDataFolder() . "users.db");

        $this->blocked = new Config($this->getDataFolder() . "blocked_players.json", Config::JSON);
        $this->cleanupBlocks();

        $this->getServer()->getPluginManager()->registerEvents($this, $this);

        // timer: action bar countdown + kick on timeout
        $this->getScheduler()->scheduleRepeatingTask(new ClosureTask(function() : void{
            $now = time();
            foreach($this->pending as $nick => $state){
                $player = $this->getServer()->getPlayerExact($nick);
                if($player === null){
                    unset($this->pending[$nick]);
                    continue;
                }
                $left = $state["deadline"] - $now;
                if($left <= 0){
                    $player->kick($this->msg("msg.timeout-kick"));
                    continue;
                }
                $player->sendActionBarMessage($this->msg("actionbar.timer", ["time" => (string) $left]));
            }
        }), 20);
    }

    public function onDisable() : void{
        if(isset($this->storage)){
            $this->storage->close();
        }
    }

    /* ================================================================ public API (compatible with the old plugin) */

    public function hasLogined(Player $player) : bool{
        return isset($this->users[strtolower($player->getName())]);
    }

    public function getDeviceId(Player $player) : string{
        $data = $player->getPlayerInfo()->getExtraData();
        return is_string($data["DeviceId"] ?? null) ? $data["DeviceId"] : "";
    }

    /** Changes the password of an online player (stores a bcrypt hash). */
    public function changePassword(Player $player, string $newPassword) : void{
        $this->storage->setPassword(strtolower($player->getName()), $this->hash($newPassword));
    }

    /* ================================================================ helpers */

    private function msg(string $key, array $vars = []) : string{
        $text = $this->messages->getNested($key, $key);
        $text = is_string($text) ? $text : $key;
        $vars += [
            "server" => (string) $this->messages->get("server-name", ""),
            "support" => (string) $this->messages->get("support", ""),
            "min" => (string) $this->getConfig()->getNested("password.min-length", 6),
            "max" => (string) $this->getConfig()->getNested("password.max-length", 32),
            "hours" => (string) $this->getConfig()->getNested("autologin.session-hours", 24),
        ];
        foreach($vars as $k => $v){
            $text = str_replace("{" . $k . "}", (string) $v, $text);
        }
        return $text;
    }

    private function send(CommandSender $to, string $key, array $vars = []) : void{
        $to->sendMessage($this->messages->get("prefix", "") . $this->msg($key, $vars));
    }

    private function hash(string $password) : string{
        return password_hash($password, PASSWORD_BCRYPT, ["cost" => (int) $this->getConfig()->getNested("password.bcrypt-cost", 10)]);
    }

    /** Checks the password; old plain-text passwords are upgraded to a hash on the fly. */
    private function verify(string $nick, string $input, string $stored) : bool{
        $hashed = str_starts_with($stored, '$2y$') || str_starts_with($stored, '$argon2');
        $ok = $hashed ? password_verify($input, $stored) : ($stored !== "" && hash_equals($stored, $input));
        if($ok && (!$hashed || password_needs_rehash($stored, PASSWORD_BCRYPT, ["cost" => (int) $this->getConfig()->getNested("password.bcrypt-cost", 10)]))){
            $this->storage->setPassword($nick, $this->hash($input));
        }
        return $ok;
    }

    /** @return string|null error message key, or null if the password is fine */
    private function validateNewPassword(string $nick, string $password) : ?string{
        $cfg = $this->getConfig();
        $len = mb_strlen($password);
        if(str_contains($password, " ")) return "msg.no-spaces";
        if($len < (int) $cfg->getNested("password.min-length", 6)) return "msg.too-short";
        if($len > (int) $cfg->getNested("password.max-length", 32)) return "msg.too-long";
        if(mb_strtolower($password) === mb_strtolower($nick)) return "msg.same-as-nick";
        $blacklist = array_map("mb_strtolower", (array) $cfg->getNested("password.blacklist", []));
        if(in_array(mb_strtolower($password), $blacklist, true)) return "msg.too-simple";
        return null;
    }

    private function formatTime(int $seconds) : string{
        $m = (int) ($seconds / 60);
        $s = $seconds % 60;
        return $m > 0 ? "$m мин. $s с." : "$s с.";
    }

    private function notAuthed(Player $player) : bool{
        return !isset($this->users[strtolower($player->getName())]);
    }

    /** "Log in first" with anti-spam; also reopens the form so the player is never stuck. */
    private function nudge(Player $player, string $key = "msg.not-authed-action") : void{
        $nick = strtolower($player->getName());
        $now = time();
        if(($this->lastNotice[$nick] ?? 0) + 3 > $now) return;
        $this->lastNotice[$nick] = $now;
        $this->send($player, $key);
        $this->openAuthForm($player);
    }

    /* ================================================================ blocks */

    private function cleanupBlocks() : void{
        $changed = false;
        foreach($this->blocked->getAll() as $key => $until){
            if((int) $until <= time()){
                $this->blocked->remove($key);
                $changed = true;
            }
        }
        if($changed) $this->blocked->save();
    }

    /** @return string[] keys used to block this player */
    private function blockKeys(Player $player) : array{
        $ip = $player->getNetworkSession()->getIp();
        $cid = $this->getDeviceId($player);
        return match((string) $this->getConfig()->getNested("login.block-by", "device")){
            "ip" => [$ip],
            "both" => $cid !== "" ? [$ip, $cid] : [$ip],
            default => $cid !== "" ? [$cid] : [$ip],
        };
    }

    private function blockedFor(Player $player) : int{
        $until = 0;
        foreach([$player->getNetworkSession()->getIp(), $this->getDeviceId($player)] as $key){
            if($key !== "" && $this->blocked->exists($key)){
                $until = max($until, (int) $this->blocked->get($key));
            }
        }
        return $until - time();
    }

    private function blockPlayer(Player $player) : void{
        $minutes = (int) $this->getConfig()->getNested("login.block-minutes", 15);
        foreach($this->blockKeys($player) as $key){
            $this->blocked->set($key, time() + 60 * $minutes);
        }
        $this->blocked->save();
        unset($this->attempts[strtolower($player->getName())]);
        $player->kick($this->msg("msg.blocked-kick", ["time" => $this->formatTime(60 * $minutes)]), null);
    }

    /* ================================================================ auto login */

    private function ipMatches(string $a, string $b) : bool{
        return match((string) $this->getConfig()->getNested("autologin.ip-check", "subnet")){
            "none" => true,
            "full" => $a === $b,
            default => implode(".", array_slice(explode(".", $a), 0, 2)) === implode(".", array_slice(explode(".", $b), 0, 2))
                || implode(":", array_slice(explode(":", $a), 0, 4)) === implode(":", array_slice(explode(":", $b), 0, 4)) && str_contains($a, ":"),
        };
    }

    /** @param array<string, mixed> $user */
    private function canAutoLogin(Player $player, array $user) : bool{
        $cfg = $this->getConfig();
        if(!(bool) $cfg->getNested("autologin.enabled", true)) return false;
        if((int) ($user["autoLogin"] ?? 1) !== 1) return false;
        $cid = $this->getDeviceId($player);
        $lastCid = (string) ($user["clientIdLast"] ?? "");
        if($cid === "" || $lastCid === "" || !hash_equals($lastCid, $cid)) return false;
        $lastLogin = (int) ($user["lastLogin"] ?? 0);
        if($lastLogin <= 0 || $lastLogin + 3600 * (int) $cfg->getNested("autologin.session-hours", 24) < time()) return false;
        return $this->ipMatches($player->getNetworkSession()->getIp(), (string) ($user["ipLast"] ?? ""));
    }

    /* ================================================================ freeze / authorise */

    private function freeze(Player $player, string $mode) : void{
        $nick = strtolower($player->getName());
        $this->pending[$nick] = [
            "mode" => $mode,
            "deadline" => time() + (int) $this->getConfig()->getNested("login.timeout", 90),
            "firstPass" => null,
        ];
        if((bool) $this->getConfig()->getNested("effects.blindness", true)){
            $player->getEffects()->add(new EffectInstance(VanillaEffects::BLINDNESS(), 20 * 60 * 60, 0, false));
        }
        $player->setNoClientPredictions(true);
        $player->sendTitle($this->msg("title.join"), $this->msg("title.join-sub"), 10, 50, 10);
        $this->getScheduler()->scheduleDelayedTask(new ClosureTask(function() use ($player) : void{
            if($player->isOnline() && $this->notAuthed($player)){
                $this->openAuthForm($player);
            }
        }), 20);
    }

    /** @param string $type register|login|auto */
    private function authorise(Player $player, string $type, ?bool $remember = null) : void{
        $nick = strtolower($player->getName());
        $this->users[$nick] = true;
        unset($this->pending[$nick], $this->attempts[$nick], $this->regList[$player->getName()], $this->logList[$player->getName()]);

        $this->storage->updateLogin($nick, $player->getNetworkSession()->getIp(), $this->getDeviceId($player));
        if($remember !== null){
            $this->storage->setAutoLogin($nick, $remember);
        }

        $player->setNoClientPredictions(false);
        $player->getEffects()->remove(VanillaEffects::BLINDNESS());

        $isNew = $type === "register";
        if($isNew){
            // newcomers get the full welcome
            $this->send($player, "msg.registered");
            $player->sendMessage($this->msg("msg.welcome"));
            $player->sendMessage($this->msg("links"));
        }else{
            // returning players: a single short line, nothing else in chat
            $this->send($player, match(true){
                $type === "auto" => "msg.auto-logged-in",
                $remember === true => "msg.logged-in-remember",
                default => "msg.logged-in",
            });
        }
        $player->sendTitle(
            $this->msg($isNew ? "title.welcome-new" : "title.welcome-back", ["player" => $player->getName()]),
            $this->msg($isNew ? "title.welcome-new-sub" : "title.welcome-back-sub"), 10, 50, 20
        );
        if((bool) $this->getConfig()->getNested("effects.guardian", true)){
            $player->getNetworkSession()->sendDataPacket(LevelEventPacket::create(LevelEvent::GUARDIAN_CURSE, 0, $player->getPosition()));
        }
        if((bool) $this->getConfig()->getNested("effects.sound", true)){
            $player->getWorld()->addSound($player->getPosition(), new XpLevelUpSound(30), [$player]);
        }
    }

    /* ================================================================ register / login logic */

    private function tryRegister(Player $player, string $pass, string $confirm, bool $rulesAccepted) : bool{
        $nick = strtolower($player->getName());
        if($this->storage->get($nick) !== null){
            $this->pending[$nick]["mode"] = "login";
            $this->openAuthForm($player);
            return false;
        }
        if(($err = $this->validateNewPassword($player->getName(), $pass)) !== null){
            $this->send($player, $err);
            return false;
        }
        if($pass !== $confirm){
            $this->send($player, "msg.passwords-mismatch");
            return false;
        }
        if(!$rulesAccepted){
            $this->send($player, "msg.rules-required");
            return false;
        }
        $cid = $this->getDeviceId($player);
        $this->storage->create($nick, $this->hash($pass), $player->getNetworkSession()->getIp(), $cid);
        $this->authorise($player, "register");
        return true;
    }

    private function tryLogin(Player $player, string $pass, ?bool $remember) : bool{
        $nick = strtolower($player->getName());
        $user = $this->storage->get($nick);
        if($user === null){                                   // account was removed meanwhile
            $this->pending[$nick]["mode"] = "register";
            $this->openAuthForm($player);
            return false;
        }
        if($this->verify($nick, $pass, (string) ($user["password"] ?? ""))){
            $this->authorise($player, "login", $remember);
            return true;
        }
        $max = (int) $this->getConfig()->getNested("login.max-attempts", 3);
        $this->attempts[$nick] = ($this->attempts[$nick] ?? 0) + 1;
        $left = $max - $this->attempts[$nick];
        if($left <= 0){
            $this->blockPlayer($player);
            return false;
        }
        $this->send($player, "msg.wrong-password", ["left" => (string) $left]);
        return false;
    }

    /* ================================================================ forms */

    private function reopenLater(Player $player, int $ticks = 10) : void{
        $this->getScheduler()->scheduleDelayedTask(new ClosureTask(function() use ($player) : void{
            if($player->isOnline() && $this->notAuthed($player)){
                $this->openAuthForm($player);
            }
        }), $ticks);
    }

    private function onFormClosed(Player $player) : void{
        $nick = strtolower($player->getName());
        if(!isset($this->pending[$nick])) return;
        if((bool) $this->getConfig()->getNested("login.chat-input", true)){
            $this->send($player, $this->pending[$nick]["mode"] === "register" ? "msg.register-hint" : "msg.login-hint");
        }else{
            $this->reopenLater($player, 20);
        }
    }

    public function openAuthForm(Player $player) : void{
        $nick = strtolower($player->getName());
        if(!isset($this->pending[$nick])) return;
        $this->pending[$nick]["mode"] === "register" ? $this->openRegisterForm($player) : $this->openLoginForm($player);
    }

    private function openRegisterForm(Player $player) : void{
        $requireRules = (bool) $this->getConfig()->getNested("register.require-rules", true);
        $form = new CustomForm(
            $this->msg("form.register-title"),
            function(Player $player, array $data) use ($requireRules) : void{
                $pass = trim((string) ($data[1] ?? ""));
                $confirm = trim((string) ($data[2] ?? ""));
                $rules = $requireRules ? (bool) ($data[3] ?? false) : true;
                if(!$this->tryRegister($player, $pass, $confirm, $rules) && $this->notAuthed($player)){
                    $this->reopenLater($player);
                }
            },
            fn(Player $player) => $this->onFormClosed($player)
        );
        $form->addLabel($this->msg("form.register-text", ["player" => $player->getName()]))
            ->addInput($this->msg("form.register-password"), $this->msg("form.placeholder"))
            ->addInput($this->msg("form.register-confirm"), $this->msg("form.placeholder"));
        if($requireRules){
            $form->addToggle($this->msg("form.register-rules"));
        }
        $player->sendForm($form);
    }

    private function openLoginForm(Player $player) : void{
        $nick = strtolower($player->getName());
        $max = (int) $this->getConfig()->getNested("login.max-attempts", 3);
        $left = $max - ($this->attempts[$nick] ?? 0);
        $autologin = (bool) $this->getConfig()->getNested("autologin.enabled", true);

        $form = new CustomForm(
            $this->msg("form.login-title"),
            function(Player $player, array $data) use ($autologin) : void{
                $pass = trim((string) ($data[1] ?? ""));
                $remember = $autologin ? (bool) ($data[2] ?? true) : null;
                if(!$this->tryLogin($player, $pass, $remember) && $player->isOnline() && $this->notAuthed($player)){
                    $this->reopenLater($player);
                }
            },
            fn(Player $player) => $this->onFormClosed($player)
        );
        $text = $this->msg("form.login-text", ["player" => $player->getName()]) . "\n" . $this->msg("form.login-attempts", ["left" => (string) $left]);
        $form->addLabel($text)
            ->addInput($this->msg("form.login-password"), $this->msg("form.placeholder"));
        if($autologin){
            $form->addToggle($this->msg("form.login-remember"), true);
        }
        $form->addLabel($this->msg("form.login-support"));
        $player->sendForm($form);
    }

    private function openAccountMenu(Player $player) : void{
        $user = $this->storage->get(strtolower($player->getName()));
        if($user === null) return;
        $auto = (int) ($user["autoLogin"] ?? 1) === 1;
        $fmt = fn(int $t) => $t > 0 ? date("d.m.Y H:i", $t) : "—";
        $form = new SimpleForm(
            $this->msg("form.account-title"),
            $this->msg("form.account-text", [
                "player" => $player->getName(),
                "reg" => $fmt((int) ($user["regDate"] ?? 0)),
                "last" => $fmt((int) ($user["lastLogin"] ?? 0)),
                "autologin" => $auto ? "§aвключён" : "§cвыключен",
            ]),
            function(Player $player, string $id) : void{
                $nick = strtolower($player->getName());
                switch($id){
                    case "change":
                        $this->openChangePasswordForm($player);
                        break;
                    case "auto_on":
                        $this->storage->setAutoLogin($nick, true);
                        $this->storage->updateLogin($nick, $player->getNetworkSession()->getIp(), $this->getDeviceId($player));
                        $this->send($player, "msg.autologin-enabled");
                        break;
                    case "auto_off":
                        $this->storage->setAutoLogin($nick, false);
                        $this->send($player, "msg.autologin-disabled");
                        break;
                    case "forget":
                        $this->storage->clearSessions($nick);
                        $this->send($player, "msg.sessions-cleared");
                        break;
                }
            }
        );
        $form->addButton("change", $this->msg("form.account-change"));
        $form->addButton($auto ? "auto_off" : "auto_on", $this->msg($auto ? "form.account-autologin-off" : "form.account-autologin-on"));
        $form->addButton("forget", $this->msg("form.account-logout-all"));
        $player->sendForm($form);
    }

    private function openChangePasswordForm(Player $player) : void{
        $form = new CustomForm(
            $this->msg("form.change-title"),
            function(Player $player, array $data) : void{
                $this->tryChangePassword($player, trim((string) ($data[0] ?? "")), trim((string) ($data[1] ?? "")), trim((string) ($data[2] ?? "")));
            }
        );
        $form->addInput($this->msg("form.change-current"), $this->msg("form.placeholder"))
            ->addInput($this->msg("form.change-new"), $this->msg("form.placeholder"))
            ->addInput($this->msg("form.change-confirm"), $this->msg("form.placeholder"));
        $player->sendForm($form);
    }

    private function tryChangePassword(Player $player, string $current, string $new, string $confirm) : void{
        $nick = strtolower($player->getName());
        $user = $this->storage->get($nick);
        if($user === null || !$this->verify($nick, $current, (string) ($user["password"] ?? ""))){
            $this->send($player, "msg.wrong-current");
            return;
        }
        if(($err = $this->validateNewPassword($player->getName(), $new)) !== null){
            $this->send($player, $err);
            return;
        }
        if($new !== $confirm){
            $this->send($player, "msg.passwords-mismatch");
            return;
        }
        $this->storage->setPassword($nick, $this->hash($new));
        $this->send($player, "msg.password-changed");          // the new password is never echoed back
    }

    /* ================================================================ events: join / quit */

    public function onLogin(PlayerLoginEvent $event) : void{
        $player = $event->getPlayer();
        $left = $this->blockedFor($player);
        if($left > 0){
            $event->setKickMessage($this->msg("msg.blocked-login", ["time" => $this->formatTime($left)]));
            $event->cancel();
            return;
        }
        $exists = $this->storage->get(strtolower($player->getName())) !== null;
        if($exists) $this->logList[$player->getName()] = "yes";
        else $this->regList[$player->getName()] = "yes";
    }

    public function onJoin(PlayerJoinEvent $event) : void{
        $player = $event->getPlayer();
        $user = $this->storage->get(strtolower($player->getName()));
        if($user !== null && $this->canAutoLogin($player, $user)){
            $this->authorise($player, "auto");
            return;
        }
        $this->freeze($player, $user === null ? "register" : "login");
    }

    public function onQuit(PlayerQuitEvent $event) : void{
        $player = $event->getPlayer();
        $nick = strtolower($player->getName());
        unset($this->users[$nick], $this->pending[$nick], $this->lastNotice[$nick], $this->regList[$player->getName()], $this->logList[$player->getName()]);
    }

    /* ================================================================ events: chat password input */

    /**
     * @priority LOWEST
     */
    public function onChat(PlayerChatEvent $event) : void{
        $player = $event->getPlayer();
        if(!$this->notAuthed($player)) return;
        $event->cancel();                                      // the password never reaches the chat or other plugins

        $nick = strtolower($player->getName());
        if(!isset($this->pending[$nick])) return;
        if(!(bool) $this->getConfig()->getNested("login.chat-input", true)){
            $this->openAuthForm($player);
            return;
        }
        $pass = trim(explode(" ", trim($event->getMessage()))[0] ?? "");
        if($pass === "") return;

        if($this->pending[$nick]["mode"] === "login"){
            $this->tryLogin($player, $pass, null);
            return;
        }
        $first = $this->pending[$nick]["firstPass"];
        if($first === null){
            if(($err = $this->validateNewPassword($player->getName(), $pass)) !== null){
                $this->send($player, $err);
                return;
            }
            $this->pending[$nick]["firstPass"] = $pass;
            $this->send($player, "msg.register-confirm-chat");
            return;
        }
        $this->pending[$nick]["firstPass"] = null;
        $this->tryRegister($player, $first, $pass, true);
    }

    /**
     * @priority LOWEST
     */
    public function onCommandEvent(CommandEvent $event) : void{
        $sender = $event->getSender();
        if($sender instanceof Player && $this->notAuthed($sender)){
            $event->cancel();
            $this->nudge($sender, "msg.not-authed-command");
        }
    }

    /* ================================================================ commands */

    public function onCommand(CommandSender $sender, Command $command, string $label, array $args) : bool{
        switch($command->getName()){
            case "account":
            case "chp":
                if(!$sender instanceof Player){
                    $this->send($sender, "msg.only-ingame");
                    return true;
                }
                if($this->notAuthed($sender)) return true;
                if($command->getName() === "chp" && count($args) >= 2){
                    // old syntax: /chp <current> <new>
                    $this->tryChangePassword($sender, $args[0], $args[1], $args[1]);
                    return true;
                }
                $command->getName() === "chp" ? $this->openChangePasswordForm($sender) : $this->openAccountMenu($sender);
                return true;

            case "wauth":
                return $this->adminCommand($sender, $args);
        }
        return false;
    }

    private function adminCommand(CommandSender $sender, array $args) : bool{
        $sub = strtolower($args[0] ?? "");
        $target = strtolower($args[1] ?? "");
        $p = (string) $this->messages->get("prefix", "");
        switch($sub){
            case "info":
                if($target === "") break;
                $u = $this->storage->get($target);
                if($u === null){
                    $sender->sendMessage($p . "§cИгрок §e$target §cне зарегистрирован.");
                    return true;
                }
                $fmt = fn(int $t) => $t > 0 ? date("d.m.Y H:i", $t) : "—";
                $sender->sendMessage(implode("\n", [
                    $p . "§fАккаунт §6" . $u["nickname"],
                    "§7Регистрация: §f" . $fmt((int) ($u["regDate"] ?? 0)) . " §7с IP §f" . ($u["ipReg"] ?? "—"),
                    "§7Последний вход: §f" . $fmt((int) ($u["lastLogin"] ?? 0)) . " §7с IP §f" . ($u["ipLast"] ?? "—"),
                    "§7Автовход: " . ((int) ($u["autoLogin"] ?? 1) === 1 ? "§aвкл" : "§cвыкл"),
                    "§7Пароль: " . (str_starts_with((string) $u["password"], '$2y$') ? "§aзахеширован" : "§eстарый формат (обновится при входе)"),
                ]));
                return true;

            case "unregister":
                if($target === "") break;
                if(!$this->storage->delete($target)){
                    $sender->sendMessage($p . "§cИгрок §e$target §cне зарегистрирован.");
                    return true;
                }
                $sender->sendMessage($p . "§aАккаунт §e$target §aудалён.");
                $online = $this->getServer()->getPlayerExact($target);
                $online?->kick($this->msg("msg.reset-kick"), null);
                return true;

            case "setpass":
                if($target === "" || !isset($args[2])) break;
                if($this->storage->get($target) === null){
                    $sender->sendMessage($p . "§cИгрок §e$target §cне зарегистрирован.");
                    return true;
                }
                $this->storage->setPassword($target, $this->hash($args[2]));
                $this->storage->clearSessions($target);
                $sender->sendMessage($p . "§aПароль игрока §e$target §aизменён, автовход сброшен.");
                return true;

            case "unblock":
                if($target === "") break;
                $keys = [$args[1]];
                if(($u = $this->storage->get($target)) !== null){
                    $keys[] = (string) $u["ipLast"];
                    $keys[] = (string) $u["clientIdLast"];
                }
                $removed = 0;
                foreach($keys as $k){
                    if($k !== "" && $this->blocked->exists($k)){
                        $this->blocked->remove($k);
                        $removed++;
                    }
                }
                $this->blocked->save();
                $sender->sendMessage($p . ($removed > 0 ? "§aБлокировка снята." : "§eБлокировок не найдено."));
                return true;

            case "reload":
                $this->reloadConfig();
                $this->messages->reload();
                $sender->sendMessage($p . "§aКонфиг и сообщения перезагружены.");
                return true;
        }
        $sender->sendMessage(implode("\n", [
            $p . "§fКоманды администрации:",
            "§6/wauth info <ник> §7— информация об аккаунте",
            "§6/wauth unregister <ник> §7— удалить аккаунт (игрок зарегистрируется заново)",
            "§6/wauth setpass <ник> <пароль> §7— задать новый пароль",
            "§6/wauth unblock <ник|IP> §7— снять блокировку за неверные пароли",
            "§6/wauth reload §7— перезагрузить config.yml и messages.yml",
        ]));
        return true;
    }

    /* ================================================================ events: block actions until authorised */

    public function onMove(PlayerMoveEvent $event) : void{
        if($this->notAuthed($event->getPlayer())){
            $from = $event->getFrom();
            $to = $event->getTo();
            if($from->x !== $to->x || $from->y !== $to->y || $from->z !== $to->z){
                $event->cancel();                              // still allow looking around
            }
        }
    }

    public function onInteract(PlayerInteractEvent $event) : void{
        if($this->notAuthed($event->getPlayer())){
            $event->cancel();
            $this->nudge($event->getPlayer());
        }
    }

    public function onItemUse(PlayerItemUseEvent $event) : void{
        if($this->notAuthed($event->getPlayer())) $event->cancel();
    }

    public function onBreak(BlockBreakEvent $event) : void{
        if($this->notAuthed($event->getPlayer())) $event->cancel();
    }

    public function onPlace(BlockPlaceEvent $event) : void{
        if($this->notAuthed($event->getPlayer())) $event->cancel();
    }

    public function onDrop(PlayerDropItemEvent $event) : void{
        if($this->notAuthed($event->getPlayer())) $event->cancel();
    }

    public function onConsume(PlayerItemConsumeEvent $event) : void{
        if($this->notAuthed($event->getPlayer())) $event->cancel();
    }

    public function onCraft(CraftItemEvent $event) : void{
        if($this->notAuthed($event->getPlayer())) $event->cancel();
    }

    public function onTransaction(InventoryTransactionEvent $event) : void{
        if($this->notAuthed($event->getTransaction()->getSource())) $event->cancel();
    }

    public function onPickup(EntityItemPickupEvent $event) : void{
        $entity = $event->getEntity();
        if($entity instanceof Player && $this->notAuthed($entity)) $event->cancel();
    }

    public function onDamage(EntityDamageEvent $event) : void{
        $victim = $event->getEntity();
        if($event instanceof EntityDamageByEntityEvent){
            $damager = $event->getDamager();
            if($damager instanceof Player && $this->notAuthed($damager)){
                $event->cancel();
                return;
            }
        }
        if($victim instanceof Player && $this->notAuthed($victim)){
            $event->cancel();
        }
    }

    public function onTeleport(EntityTeleportEvent $event) : void{
        $entity = $event->getEntity();
        if($entity instanceof Player && $this->notAuthed($entity)) $event->cancel();
    }

    public function onProjectile(ProjectileLaunchEvent $event) : void{
        $entity = $event->getEntity();
        $owner = $entity instanceof Projectile ? $entity->getOwningEntity() : null;
        if($owner instanceof Player && $this->notAuthed($owner)) $event->cancel();
    }
}
