package com.AbacaChat.auth.DTO;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record RegisterRequest(
        @NotBlank(message = "Nickname é obrigatório") String nickname,
        @NotBlank(message = "Handle é obrigatório") @Size(min = 3, max = 30, message = "Handle deve ter entre 3 e 30 caracteres") String handle,
        @NotBlank(message = "E-mail é obrigatório") @Email(message = "E-mail inválido") String email,
        @NotBlank(message = "Senha é obrigatória") @Size(min = 6, message = "Senha deve ter no mínimo 6 caracteres") String password,
        String description,
        String gender,
        String pronouns) {
}
