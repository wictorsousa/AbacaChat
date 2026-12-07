package com.AbacaChat.auth.Service;

import java.util.UUID;

import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import com.AbacaChat.auth.DTO.RegisterRequest;
import com.AbacaChat.auth.DTO.VerifiedUserResponse;
import com.AbacaChat.auth.Exception.UpstreamServiceException;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Slf4j
@Component
@RequiredArgsConstructor
public class UserClient {

    private final RestClient userServiceRestClient;

    public VerifiedUserResponse createUser(RegisterRequest request) {
        try {
            VerifiedUserResponse created = userServiceRestClient.post()
                    .uri("/users")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(request)
                    .retrieve()
                    .body(VerifiedUserResponse.class);

            if (created == null || created.id() == null) {
                throw new UpstreamServiceException("Resposta inválida ao criar usuário no user-service.", null);
            }
            return created;
        } catch (HttpClientErrorException.BadRequest | HttpClientErrorException.Conflict ex) {
            throw new IllegalArgumentException("Email ou handle já em uso ou dados inválidos.");
        } catch (RestClientException ex) {
            throw new UpstreamServiceException("Erro ao comunicar com o user-service.", ex);
        }
    }

    public void deleteUserCompensating(UUID userId) {
        if (userId == null) {
            return;
        }
        try {
            userServiceRestClient.delete()
                    .uri("/users/{id}", userId)
                    .header("X-User-Id", userId.toString())
                    .retrieve()
                    .toBodilessEntity();
        } catch (RestClientException ex) {
            log.warn("Falha na compensação ao remover usuário órfão {}: {}", userId, ex.getMessage());
        }
    }
}
