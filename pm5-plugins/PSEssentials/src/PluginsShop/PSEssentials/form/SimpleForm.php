<?php

declare(strict_types=1);

namespace PluginsShop\PSEssentials\form;

use pocketmine\form\Form;
use pocketmine\player\Player;

/**
 * Форма со списком кнопок. Каждой кнопке можно привязать значение,
 * которое придёт в обработчик при нажатии.
 */
final class SimpleForm implements Form{
	/** @var list<array<string, mixed>> */
	private array $buttons = [];
	/** @var list<mixed> */
	private array $values = [];

	/**
	 * @param \Closure(Player, mixed) : void $onSubmit
	 * @param (\Closure(Player) : void)|null $onClose
	 */
	public function __construct(
		private string $title,
		private string $content,
		private \Closure $onSubmit,
		private ?\Closure $onClose = null
	){}

	public function addButton(string $text, mixed $value = null, ?string $image = null) : self{
		$button = ["text" => $text];
		if($image !== null && $image !== ""){
			$button["image"] = [
				"type" => str_starts_with($image, "http") ? "url" : "path",
				"data" => $image
			];
		}
		$this->buttons[] = $button;
		$this->values[] = $value ?? count($this->values);
		return $this;
	}

	public function jsonSerialize() : array{
		return [
			"type" => "form",
			"title" => $this->title,
			"content" => $this->content,
			"buttons" => $this->buttons
		];
	}

	public function handleResponse(Player $player, $data) : void{
		if($data === null){
			if($this->onClose !== null){
				($this->onClose)($player);
			}
			return;
		}
		if(!is_int($data) || !array_key_exists($data, $this->values)){
			return;
		}
		($this->onSubmit)($player, $this->values[$data]);
	}
}
