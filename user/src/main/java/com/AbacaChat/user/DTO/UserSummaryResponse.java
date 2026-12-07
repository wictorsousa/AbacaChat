package com.AbacaChat.user.DTO;

import java.util.UUID;

import com.AbacaChat.user.Domain.Entity.User;

public record UserSummaryResponse(
        UUID id,
        String nickname,
        String handle,
        String description,
        String slug,
        String profileUrl) {
    public static UserSummaryResponse fromEntity(User user) {
        return new UserSummaryResponse(
                user.getId(),
                user.getNickname(),
                user.getHandle(),
                user.getDescription(),
                user.getSlug(),
                "/users/" + user.getId() + "/profile");
    }
}
