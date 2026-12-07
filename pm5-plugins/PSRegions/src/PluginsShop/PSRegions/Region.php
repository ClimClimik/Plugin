<?php

declare(strict_types=1);

namespace PluginsShop\PSRegions;

final class Region{
	/**
	 * @param list<string> $members ники друзей в нижнем регистре
	 * @param array<string, bool> $flags
	 */
	public function __construct(
		public readonly string $name,
		public readonly string $owner,
		public readonly string $world,
		public readonly int $minX,
		public readonly int $minY,
		public readonly int $minZ,
		public readonly int $maxX,
		public readonly int $maxY,
		public readonly int $maxZ,
		public array $members = [],
		public array $flags = []
	){}

	public function contains(string $world, int $x, int $y, int $z) : bool{
		return $world === $this->world
			&& $x >= $this->minX && $x <= $this->maxX
			&& $y >= $this->minY && $y <= $this->maxY
			&& $z >= $this->minZ && $z <= $this->maxZ;
	}

	public function intersects(Region $other) : bool{
		return $other->world === $this->world
			&& $this->minX <= $other->maxX && $this->maxX >= $other->minX
			&& $this->minY <= $other->maxY && $this->maxY >= $other->minY
			&& $this->minZ <= $other->maxZ && $this->maxZ >= $other->minZ;
	}

	public function area() : int{
		return ($this->maxX - $this->minX + 1) * ($this->maxZ - $this->minZ + 1);
	}

	public function isOwner(string $player) : bool{
		return strtolower($player) === strtolower($this->owner);
	}

	public function isMember(string $player) : bool{
		return $this->isOwner($player) || in_array(strtolower($player), $this->members, true);
	}

	public function getFlag(string $flag) : bool{
		return $this->flags[$flag] ?? false;
	}

	/** @return array<string, mixed> */
	public function toArray() : array{
		return [
			"name" => $this->name,
			"owner" => $this->owner,
			"world" => $this->world,
			"min" => [$this->minX, $this->minY, $this->minZ],
			"max" => [$this->maxX, $this->maxY, $this->maxZ],
			"members" => array_values($this->members),
			"flags" => $this->flags
		];
	}

	/** @param array<string, mixed> $data */
	public static function fromArray(array $data) : ?self{
		if(!isset($data["name"], $data["owner"], $data["world"], $data["min"], $data["max"])){
			return null;
		}
		$min = array_map("intval", (array) $data["min"]);
		$max = array_map("intval", (array) $data["max"]);
		if(count($min) !== 3 || count($max) !== 3){
			return null;
		}
		return new self(
			(string) $data["name"], (string) $data["owner"], (string) $data["world"],
			$min[0], $min[1], $min[2], $max[0], $max[1], $max[2],
			array_values(array_map("strval", (array) ($data["members"] ?? []))),
			array_map("boolval", (array) ($data["flags"] ?? []))
		);
	}
}
