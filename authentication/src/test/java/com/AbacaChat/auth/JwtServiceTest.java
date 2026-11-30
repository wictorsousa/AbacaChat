package com.AbacaChat.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.AbacaChat.auth.DTO.MeResponse;
import com.AbacaChat.auth.DTO.VerifiedUserResponse;
import com.AbacaChat.auth.Exception.InvalidCredentialsException;
import com.AbacaChat.auth.Service.JwtService;

class JwtServiceTest {

    @Test
    void shouldGenerateAndVerifyToken() {
        JwtService jwtService = new JwtService("test-secret-with-at-least-32-chars!!", "abacachat-auth", 3600);
        UUID userId = UUID.randomUUID();
        VerifiedUserResponse user = new VerifiedUserResponse(userId, "Gabriel", "gabriel", "gabriel@example.com");

        String token = jwtService.generateToken(user);
        MeResponse me = jwtService.verifyAndExtract(token);

        assertThat(me.id()).isEqualTo(userId.toString());
        assertThat(me.handle()).isEqualTo("gabriel");
        assertThat(me.email()).isEqualTo("gabriel@example.com");
        assertThat(me.nickname()).isEqualTo("Gabriel");
    }

    @Test
    void shouldRejectTokenWithInvalidSignature() {
        JwtService issuer = new JwtService("secret-one-with-at-least-32-chars!!", "abacachat-auth", 3600);
        JwtService other = new JwtService("secret-two-with-at-least-32-chars!!", "abacachat-auth", 3600);
        VerifiedUserResponse user = new VerifiedUserResponse(UUID.randomUUID(), "Gabriel", "gabriel", "g@example.com");

        String token = issuer.generateToken(user);

        assertThatThrownBy(() -> other.verifyAndExtract(token))
                .isInstanceOf(InvalidCredentialsException.class);
    }
}
