package com.AbacaChat.auth.DTO;

import java.util.UUID;

public record VerifiedUserResponse(
        UUID id,
        String nickname,
        String handle,
        String email) {
}
