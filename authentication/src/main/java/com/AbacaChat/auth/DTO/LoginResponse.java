package com.AbacaChat.auth.DTO;

public record LoginResponse(
        String accessToken,
        String tokenType,
        long expiresIn,
        VerifiedUserResponse user) {
}
