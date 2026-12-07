package com.AbacaChat.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import com.AbacaChat.auth.DTO.LoginRequest;
import com.AbacaChat.auth.DTO.LoginResponse;
import com.AbacaChat.auth.DTO.MeResponse;
import com.AbacaChat.auth.DTO.RegisterRequest;
import com.AbacaChat.auth.DTO.VerifiedUserResponse;
import com.AbacaChat.auth.Domain.Entity.AuthCredential;
import com.AbacaChat.auth.Exception.InvalidCredentialsException;
import com.AbacaChat.auth.Messaging.AuditEventPublisher;
import com.AbacaChat.auth.Repository.AuthCredentialRepository;
import com.AbacaChat.auth.Service.AuthService;
import com.AbacaChat.auth.Service.JwtService;
import com.AbacaChat.auth.Service.UserClient;

class AuthServiceTest {

    private AuthCredentialRepository credentialRepository;
    private UserClient userClient;
    private PasswordEncoder passwordEncoder;
    private JwtService jwtService;
    private AuditEventPublisher auditPublisher;
    private AuthService authService;

    @BeforeEach
    void setUp() {
        credentialRepository = mock(AuthCredentialRepository.class);
        userClient = mock(UserClient.class);
        passwordEncoder = new BCryptPasswordEncoder();
        jwtService = new JwtService("test-secret-with-at-least-32-chars!!", "abacachat-auth", 3600);
        auditPublisher = mock(AuditEventPublisher.class);
        authService = new AuthService(credentialRepository, userClient, passwordEncoder, jwtService, auditPublisher);
    }

    @Test
    void shouldRegisterUserAndPersistLocalCredential() {
        UUID userId = UUID.randomUUID();
        RegisterRequest req = new RegisterRequest("Gabriel", "gabriel", "gabriel@example.com", "segredo123", null, null, null);
        VerifiedUserResponse created = new VerifiedUserResponse(userId, "Gabriel", "gabriel", "gabriel@example.com");

        when(credentialRepository.existsByEmailIgnoreCaseOrHandleIgnoreCase("gabriel@example.com", "gabriel"))
                .thenReturn(false);
        when(userClient.createUser(req)).thenReturn(created);

        LoginResponse response = authService.register(req);

        assertThat(response.accessToken()).isNotBlank();
        assertThat(response.user().id()).isEqualTo(userId);
        verify(credentialRepository).save(any(AuthCredential.class));
        verify(auditPublisher).publish(eq("AUTH_REGISTER_SUCCESS"), eq(userId.toString()), eq(userId.toString()), any());
    }

    @Test
    void shouldLoginLocallyUsingOwnDatabase() {
        UUID userId = UUID.randomUUID();
        AuthCredential cred = AuthCredential.builder()
                .userId(userId)
                .nickname("Gabriel")
                .handle("gabriel")
                .email("gabriel@example.com")
                .passwordHash(passwordEncoder.encode("segredo123"))
                .active(true)
                .build();

        when(credentialRepository.findByEmailIgnoreCaseOrHandleIgnoreCase("gabriel@example.com", "gabriel@example.com"))
                .thenReturn(Optional.of(cred));

        LoginResponse response = authService.login(new LoginRequest("gabriel@example.com", "segredo123"));

        assertThat(response.accessToken()).isNotBlank();
        assertThat(response.user().handle()).isEqualTo("gabriel");
        verify(auditPublisher).publish(eq("AUTH_LOGIN_SUCCESS"), eq(userId.toString()), eq(userId.toString()), any());
    }

    @Test
    void shouldRejectInactiveCredentialAfterSoftDelete() {
        AuthCredential inactive = AuthCredential.builder()
                .userId(UUID.randomUUID())
                .nickname("Gabriel")
                .handle("gabriel")
                .email("gabriel@example.com")
                .passwordHash(passwordEncoder.encode("segredo123"))
                .active(false)
                .build();

        when(credentialRepository.findByEmailIgnoreCaseOrHandleIgnoreCase("gabriel", "gabriel"))
                .thenReturn(Optional.of(inactive));

        assertThatThrownBy(() -> authService.login(new LoginRequest("gabriel", "segredo123")))
                .isInstanceOf(InvalidCredentialsException.class);
    }

    @Test
    void shouldReturnMeWhenCredentialExistsAndIsActive() {
        UUID userId = UUID.randomUUID();
        VerifiedUserResponse user = new VerifiedUserResponse(userId, "Gabriel", "gabriel", "gabriel@example.com");
        String token = jwtService.generateToken(user);
        AuthCredential cred = AuthCredential.builder()
                .userId(userId)
                .nickname("Gabriel Atualizado")
                .handle("gabriel")
                .email("gabriel@example.com")
                .passwordHash("hash")
                .active(true)
                .build();

        when(credentialRepository.findById(userId)).thenReturn(Optional.of(cred));

        MeResponse me = authService.me("Bearer " + token);

        assertThat(me.id()).isEqualTo(userId.toString());
        assertThat(me.nickname()).isEqualTo("Gabriel Atualizado");
    }

    @Test
    void shouldRejectMeWhenUserDoesNotExistInDatabase() {
        UUID userId = UUID.randomUUID();
        String token = jwtService.generateToken(
                new VerifiedUserResponse(userId, "Fantasma", "fantasma", "fantasma@example.com"));

        when(credentialRepository.findById(userId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> authService.me("Bearer " + token))
                .isInstanceOf(InvalidCredentialsException.class);
    }

    @Test
    void shouldRejectMeWhenCredentialIsInactive() {
        UUID userId = UUID.randomUUID();
        String token = jwtService.generateToken(
                new VerifiedUserResponse(userId, "Gabriel", "gabriel", "gabriel@example.com"));
        AuthCredential inactive = AuthCredential.builder()
                .userId(userId)
                .nickname("Gabriel")
                .handle("gabriel")
                .email("gabriel@example.com")
                .passwordHash("hash")
                .active(false)
                .build();

        when(credentialRepository.findById(userId)).thenReturn(Optional.of(inactive));

        assertThatThrownBy(() -> authService.me("Bearer " + token))
                .isInstanceOf(InvalidCredentialsException.class);
    }
}
