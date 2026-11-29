<?php

declare(strict_types=1);

namespace wmpe;

use SQLite3;
use function in_array;
use function time;
use const SQLITE3_ASSOC;
use const SQLITE3_INTEGER;
use const SQLITE3_TEXT;

/**
 * users.db access. Fully compatible with the old wAuth table:
 * nickname, password, ipReg, ipLast, clientId, clientIdLast
 * New columns (regDate, lastLogin, autoLogin) are added automatically.
 */
final class Storage{

    private SQLite3 $db;

    public function __construct(string $path){
        $this->db = new SQLite3($path);
        $this->db->busyTimeout(3000);
        $this->db->exec("PRAGMA journal_mode = WAL;");
        $this->db->exec("CREATE TABLE IF NOT EXISTS users (
            nickname TEXT PRIMARY KEY,
            password TEXT,
            ipReg TEXT,
            ipLast TEXT,
            clientId TEXT,
            clientIdLast TEXT
        );");

        $columns = [];
        $res = $this->db->query("PRAGMA table_info(users);");
        while($res !== false && ($row = $res->fetchArray(SQLITE3_ASSOC)) !== false){
            $columns[] = $row["name"];
        }
        foreach(["regDate" => "INTEGER NOT NULL DEFAULT 0", "lastLogin" => "INTEGER NOT NULL DEFAULT 0", "autoLogin" => "INTEGER NOT NULL DEFAULT 1"] as $name => $type){
            if(!in_array($name, $columns, true)){
                $this->db->exec("ALTER TABLE users ADD COLUMN $name $type;");
            }
        }
    }

    /** @return array<string, mixed>|null */
    public function get(string $nick) : ?array{
        $st = $this->db->prepare("SELECT * FROM users WHERE nickname = :n");
        $st->bindValue(":n", $nick, SQLITE3_TEXT);
        $res = $st->execute();
        $row = $res !== false ? $res->fetchArray(SQLITE3_ASSOC) : false;
        $st->close();
        return $row === false ? null : $row;
    }

    public function create(string $nick, string $hash, string $ip, string $cid) : void{
        $st = $this->db->prepare("INSERT INTO users (nickname, password, ipReg, ipLast, clientId, clientIdLast, regDate, lastLogin, autoLogin)
            VALUES (:n, :p, :ip, :ip, :cid, :cid, :t, :t, 1)");
        $st->bindValue(":n", $nick, SQLITE3_TEXT);
        $st->bindValue(":p", $hash, SQLITE3_TEXT);
        $st->bindValue(":ip", $ip, SQLITE3_TEXT);
        $st->bindValue(":cid", $cid, SQLITE3_TEXT);
        $st->bindValue(":t", time(), SQLITE3_INTEGER);
        $st->execute();
        $st->close();
    }

    public function updateLogin(string $nick, string $ip, string $cid) : void{
        $st = $this->db->prepare("UPDATE users SET ipLast = :ip, clientIdLast = :cid, lastLogin = :t WHERE nickname = :n");
        $st->bindValue(":ip", $ip, SQLITE3_TEXT);
        $st->bindValue(":cid", $cid, SQLITE3_TEXT);
        $st->bindValue(":t", time(), SQLITE3_INTEGER);
        $st->bindValue(":n", $nick, SQLITE3_TEXT);
        $st->execute();
        $st->close();
    }

    public function setPassword(string $nick, string $hash) : void{
        $st = $this->db->prepare("UPDATE users SET password = :p WHERE nickname = :n");
        $st->bindValue(":p", $hash, SQLITE3_TEXT);
        $st->bindValue(":n", $nick, SQLITE3_TEXT);
        $st->execute();
        $st->close();
    }

    public function setAutoLogin(string $nick, bool $enabled) : void{
        $st = $this->db->prepare("UPDATE users SET autoLogin = :a WHERE nickname = :n");
        $st->bindValue(":a", $enabled ? 1 : 0, SQLITE3_INTEGER);
        $st->bindValue(":n", $nick, SQLITE3_TEXT);
        $st->execute();
        $st->close();
    }

    /** Forget remembered devices: next join will ask for the password everywhere. */
    public function clearSessions(string $nick) : void{
        $st = $this->db->prepare("UPDATE users SET clientIdLast = '', lastLogin = 0 WHERE nickname = :n");
        $st->bindValue(":n", $nick, SQLITE3_TEXT);
        $st->execute();
        $st->close();
    }

    public function delete(string $nick) : bool{
        $st = $this->db->prepare("DELETE FROM users WHERE nickname = :n");
        $st->bindValue(":n", $nick, SQLITE3_TEXT);
        $st->execute();
        $st->close();
        return $this->db->changes() > 0;
    }

    public function close() : void{
        $this->db->close();
    }
}
