package com.AbacaChat.auth.DTO;

import jakarta.validation.constraints.NotBlank;

public record LoginRequest(
        @NotBlank(message = "Identificador (e-mail ou handle) é obrigatório") String identifier,
        @NotBlank(message = "Senha é obrigatória") String password) {
}
