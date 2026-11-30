package com.AbacaChat.auth.Messaging;

import java.util.Map;
import java.util.UUID;

import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.AbacaChat.auth.Repository.AuthCredentialRepository;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Slf4j
@Component
@RequiredArgsConstructor
public class UserEventListener {

    private final AuthCredentialRepository credentialRepository;

    @Transactional
    @RabbitListener(queues = "${app.rabbitmq.queue}")
    public void handleUserEvent(Map<String, Object> payload) {
        if (payload == null) {
            return;
        }

        String action = asString(payload.get("action"));
        String entityIdStr = asString(payload.get("entityId"));
        if (action == null || entityIdStr == null || entityIdStr.isBlank()) {
            return;
        }

        UUID userId;
        try {
            userId = UUID.fromString(entityIdStr);
        } catch (IllegalArgumentException ex) {
            return;
        }

        if ("USER_DELETED".equals(action)) {
            credentialRepository.findById(userId).ifPresent(cred -> {
                cred.setActive(false);
                credentialRepository.save(cred);
                log.info("Credencial desativada após USER_DELETED: userId={}", userId);
            });
        } else if ("USER_UPDATED".equals(action)) {
            Object rawMetadata = payload.get("metadata");
            if (rawMetadata instanceof Map<?, ?> metadata) {
                String nickname = asString(metadata.get("nickname"));
                if (nickname != null && !nickname.isBlank()) {
                    credentialRepository.findById(userId).ifPresent(cred -> {
                        cred.setNickname(nickname);
                        credentialRepository.save(cred);
                    });
                }
            }
        }
    }

    private String asString(Object value) {
        return value != null ? String.valueOf(value) : null;
    }
}
