<?php

declare(strict_types=1);

namespace PluginsShop\__PLUGIN__\form;

use pocketmine\form\Form;
use pocketmine\player\Player;

/**
 * Форма с полями ввода. В обработчик приходит массив «ключ поля => значение».
 */
final class CustomForm implements Form{
	/** @var list<array<string, mixed>> */
	private array $elements = [];
	/** @var list<string|null> */
	private array $keys = [];

	/** @param \Closure(Player, array<string, mixed>) : void $onSubmit */
	public function __construct(
		private string $title,
		private \Closure $onSubmit
	){}

	public function addLabel(string $text) : self{
		return $this->add(null, ["type" => "label", "text" => $text]);
	}

	public function addInput(string $key, string $text, string $placeholder = "", string $default = "") : self{
		return $this->add($key, ["type" => "input", "text" => $text, "placeholder" => $placeholder, "default" => $default]);
	}

	public function addToggle(string $key, string $text, bool $default = false) : self{
		return $this->add($key, ["type" => "toggle", "text" => $text, "default" => $default]);
	}

	public function addSlider(string $key, string $text, int $min, int $max, int $step = 1, ?int $default = null) : self{
		return $this->add($key, [
			"type" => "slider", "text" => $text, "min" => $min, "max" => max($min, $max), "step" => $step, "default" => $default ?? $min
		]);
	}

	/** @param list<string> $options */
	public function addDropdown(string $key, string $text, array $options, int $default = 0) : self{
		return $this->add($key, ["type" => "dropdown", "text" => $text, "options" => $options, "default" => $default]);
	}

	/** @param array<string, mixed> $element */
	private function add(?string $key, array $element) : self{
		$this->elements[] = $element;
		$this->keys[] = $key;
		return $this;
	}

	public function jsonSerialize() : array{
		return [
			"type" => "custom_form",
			"title" => $this->title,
			"content" => $this->elements
		];
	}

	public function handleResponse(Player $player, $data) : void{
		if(!is_array($data)){
			return;
		}
		$result = [];
		foreach($this->keys as $i => $key){
			if($key !== null){
				$result[$key] = $data[$i] ?? null;
			}
		}
		($this->onSubmit)($player, $result);
	}
}
