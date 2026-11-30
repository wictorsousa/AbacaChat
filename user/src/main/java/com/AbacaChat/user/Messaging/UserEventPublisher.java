package com.AbacaChat.user.Messaging;

import lombok.RequiredArgsConstructor;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

@Component
@RequiredArgsConstructor
public class UserEventPublisher {

    private final RabbitTemplate rabbitTemplate;

    @Value("${app.rabbitmq.events-exchange}")
    private String exchange;

    public void publishFollow(UUID targetUserId, UUID followerId, String followerName) {
        publish("USER_FOLLOWED", Map.of(
                "targetUserId", targetUserId.toString(),
                "followerId", followerId.toString(),
                "followerName", followerName));
    }

    public void publishUnfollow(UUID targetUserId, UUID followerId) {
        publish("USER_UNFOLLOWED", Map.of(
                "targetUserId", targetUserId.toString(),
                "followerId", followerId.toString()));
    }

    private void publish(String event, Map<String, Object> payload) {
        Map<String, Object> body = new HashMap<>(payload);
        body.put("event", event);
        rabbitTemplate.convertAndSend(exchange, routingKey(event), body);
    }

    private String routingKey(String event) {
        return event.toLowerCase(Locale.ROOT).replace('_', '.');
    }
}
