package com.AbacaChat.auth.Service;

import java.time.Instant;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.AbacaChat.auth.DTO.MeResponse;
import com.AbacaChat.auth.DTO.VerifiedUserResponse;
import com.AbacaChat.auth.Exception.InvalidCredentialsException;
import com.auth0.jwt.JWT;
import com.auth0.jwt.JWTVerifier;
import com.auth0.jwt.algorithms.Algorithm;
import com.auth0.jwt.exceptions.JWTVerificationException;
import com.auth0.jwt.interfaces.DecodedJWT;

@Service
public class JwtService {

    private final Algorithm algorithm;
    private final JWTVerifier verifier;
    private final String issuer;
    private final long expirationSeconds;

    public JwtService(
            @Value("${app.jwt.secret}") String secret,
            @Value("${app.jwt.issuer}") String issuer,
            @Value("${app.jwt.expiration-seconds}") long expirationSeconds) {
        this.algorithm = Algorithm.HMAC256(secret);
        this.issuer = issuer;
        this.expirationSeconds = expirationSeconds;
        this.verifier = JWT.require(this.algorithm)
                .withIssuer(this.issuer)
                .build();
    }

    public String generateToken(VerifiedUserResponse user) {
        Instant now = Instant.now();
        return JWT.create()
                .withIssuer(issuer)
                .withSubject(user.id().toString())
                .withClaim("handle", user.handle())
                .withClaim("email", user.email())
                .withClaim("nickname", user.nickname())
                .withIssuedAt(now)
                .withExpiresAt(now.plusSeconds(expirationSeconds))
                .sign(algorithm);
    }

    public MeResponse verifyAndExtract(String token) {
        try {
            DecodedJWT decoded = verifier.verify(token);
            return new MeResponse(
                    decoded.getSubject(),
                    decoded.getClaim("handle").asString(),
                    decoded.getClaim("email").asString(),
                    decoded.getClaim("nickname").asString());
        } catch (JWTVerificationException ex) {
            throw new InvalidCredentialsException("Token inválido ou expirado.");
        }
    }

    public long getExpirationSeconds() {
        return expirationSeconds;
    }
}
