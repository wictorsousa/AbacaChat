package com.AbacaChat.auth.Service;

import java.util.Map;
import java.util.Optional;

import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.AbacaChat.auth.DTO.LoginRequest;
import com.AbacaChat.auth.DTO.LoginResponse;
import com.AbacaChat.auth.DTO.MeResponse;
import com.AbacaChat.auth.DTO.RegisterRequest;
import com.AbacaChat.auth.DTO.VerifiedUserResponse;
import com.AbacaChat.auth.Domain.Entity.AuthCredential;
import com.AbacaChat.auth.Exception.InvalidCredentialsException;
import com.AbacaChat.auth.Messaging.AuditEventPublisher;
import com.AbacaChat.auth.Repository.AuthCredentialRepository;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class AuthService {

    private static final String DUMMY_BCRYPT_HASH = "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

    private final AuthCredentialRepository credentialRepository;
    private final UserClient userClient;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final AuditEventPublisher auditPublisher;

    @Transactional
    public LoginResponse register(RegisterRequest request) {
        String email = request.email().trim();
        String handle = request.handle().trim();

        if (credentialRepository.existsByEmailIgnoreCaseOrHandleIgnoreCase(email, handle)) {
            throw new IllegalArgumentException("Email ou handle já em uso.");
        }

        VerifiedUserResponse createdUser = userClient.createUser(request);

        AuthCredential credential = AuthCredential.builder()
                .userId(createdUser.id())
                .nickname(createdUser.nickname())
                .handle(createdUser.handle())
                .email(createdUser.email())
                .passwordHash(passwordEncoder.encode(request.password()))
                .active(true)
                .build();

        credentialRepository.save(credential);

        String token = jwtService.generateToken(createdUser);

        auditPublisher.publish(
                "AUTH_REGISTER_SUCCESS",
                createdUser.id().toString(),
                createdUser.id().toString(),
                Map.of("handle", createdUser.handle(), "email", createdUser.email()));

        return new LoginResponse(
                token,
                "Bearer",
                jwtService.getExpirationSeconds(),
                createdUser);
    }

    @Transactional(readOnly = true)
    public LoginResponse login(LoginRequest request) {
        String identifier = request.identifier().trim();
        Optional<AuthCredential> credOpt = credentialRepository
                .findByEmailIgnoreCaseOrHandleIgnoreCase(identifier, identifier);

        if (credOpt.isEmpty() || !credOpt.get().isActive()) {
            passwordEncoder.matches(request.password(), DUMMY_BCRYPT_HASH);
            publishLoginFailed(identifier);
            throw new InvalidCredentialsException("Credenciais inválidas.");
        }

        AuthCredential cred = credOpt.get();
        if (!passwordEncoder.matches(request.password(), cred.getPasswordHash())) {
            publishLoginFailed(identifier);
            throw new InvalidCredentialsException("Credenciais inválidas.");
        }

        VerifiedUserResponse user = new VerifiedUserResponse(
                cred.getUserId(),
                cred.getNickname(),
                cred.getHandle(),
                cred.getEmail());

        String token = jwtService.generateToken(user);

        auditPublisher.publish(
                "AUTH_LOGIN_SUCCESS",
                user.id().toString(),
                user.id().toString(),
                Map.of("handle", user.handle(), "email", user.email()));

        return new LoginResponse(
                token,
                "Bearer",
                jwtService.getExpirationSeconds(),
                user);
    }

    public MeResponse me(String authorizationHeader) {
        if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
            throw new InvalidCredentialsException("Header Authorization Bearer ausente.");
        }
        String token = authorizationHeader.substring(7).trim();
        if (token.isEmpty()) {
            throw new InvalidCredentialsException("Token vazio.");
        }
        return jwtService.verifyAndExtract(token);
    }

    private void publishLoginFailed(String identifier) {
        auditPublisher.publish(
                "AUTH_LOGIN_FAILED",
                "UNKNOWN",
                "SYSTEM",
                Map.of("identifier", identifier));
    }
}
