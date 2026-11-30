package com.AbacaChat.auth.Messaging;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.AmqpException;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.Map;

@Slf4j
@Component
@RequiredArgsConstructor
public class AuditEventPublisher {

    private final RabbitTemplate rabbitTemplate;

    @Value("${app.rabbitmq.exchange}")
    private String exchange;

    @Value("${app.rabbitmq.routing-key}")
    private String routingKey;

    public void publish(String action, String entityId, String actorId, Map<String, Object> metadata) {
        Map<String, Object> payload = Map.of(
                "service", "auth-service",
                "action", action,
                "entityType", "USER",
                "entityId", entityId != null ? entityId : "UNKNOWN",
                "actorId", actorId != null ? actorId : "SYSTEM",
                "metadata", metadata != null ? metadata : Map.of(),
                "timestamp", LocalDateTime.now().toString());
        try {
            rabbitTemplate.convertAndSend(exchange, routingKey, payload);
        } catch (AmqpException ex) {
            log.warn("Falha ao publicar evento de auditoria [{}]: {}", action, ex.getMessage());
        }
    }
}
