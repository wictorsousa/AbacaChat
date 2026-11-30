package com.AbacaChat.auth.DTO;

public record MeResponse(
        String id,
        String handle,
        String email,
        String nickname) {
}
