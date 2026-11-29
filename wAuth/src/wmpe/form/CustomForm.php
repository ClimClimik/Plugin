<?php

declare(strict_types=1);

namespace wmpe\form;

use Closure;
use pocketmine\form\Form;
use pocketmine\form\FormValidationException;
use pocketmine\player\Player;
use function is_array;

/**
 * Minimal custom form (inputs, toggles, labels) without external dependencies.
 * onSubmit(Player, array $data) — $data keeps element indexes (labels come back as null).
 * onClose(Player) — called when the player closes the form.
 */
final class CustomForm implements Form{

    /** @var array<int, array<string, mixed>> */
    private array $elements = [];

    public function __construct(
        private string $title,
        private Closure $onSubmit,
        private ?Closure $onClose = null
    ){}

    public function addLabel(string $text) : self{
        $this->elements[] = ["type" => "label", "text" => $text];
        return $this;
    }

    public function addInput(string $text, string $placeholder = "", string $default = "") : self{
        $this->elements[] = ["type" => "input", "text" => $text, "placeholder" => $placeholder, "default" => $default];
        return $this;
    }

    public function addToggle(string $text, bool $default = false) : self{
        $this->elements[] = ["type" => "toggle", "text" => $text, "default" => $default];
        return $this;
    }

    public function handleResponse(Player $player, $data) : void{
        if($data === null){
            if($this->onClose !== null){
                ($this->onClose)($player);
            }
            return;
        }
        if(!is_array($data)){
            throw new FormValidationException("Expected an array response");
        }
        ($this->onSubmit)($player, $data);
    }

    public function jsonSerialize() : array{
        return [
            "type" => "custom_form",
            "title" => $this->title,
            "content" => $this->elements
        ];
    }
}
