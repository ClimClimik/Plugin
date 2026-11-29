<?php

declare(strict_types=1);

namespace wmpe\form;

use Closure;
use pocketmine\form\Form;
use pocketmine\form\FormValidationException;
use pocketmine\player\Player;
use function is_int;

/**
 * Minimal button menu. onSubmit(Player, string $buttonId).
 */
final class SimpleForm implements Form{

    /** @var array<int, array{text: string}> */
    private array $buttons = [];
    /** @var string[] */
    private array $ids = [];

    public function __construct(
        private string $title,
        private string $content,
        private Closure $onSubmit
    ){}

    public function addButton(string $id, string $text) : self{
        $this->buttons[] = ["text" => $text];
        $this->ids[] = $id;
        return $this;
    }

    public function handleResponse(Player $player, $data) : void{
        if($data === null){
            return;
        }
        if(!is_int($data) || !isset($this->ids[$data])){
            throw new FormValidationException("Invalid button index");
        }
        ($this->onSubmit)($player, $this->ids[$data]);
    }

    public function jsonSerialize() : array{
        return [
            "type" => "form",
            "title" => $this->title,
            "content" => $this->content,
            "buttons" => $this->buttons
        ];
    }
}
