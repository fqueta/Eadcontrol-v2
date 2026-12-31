<?php

namespace App\Exceptions;

use RuntimeException;

/**
 * Lançada quando o canal Brevo não consegue enviar o e-mail
 * (ex.: cota diária esgotada, chave inválida, erro HTTP).
 */
class BrevoChannelException extends RuntimeException
{
    public function __construct(string $message = 'Falha ao enviar e-mail pelo Brevo.', int $status = 0, public ?array $response = null)
    {
        parent::__construct($message, $status);
    }
}
