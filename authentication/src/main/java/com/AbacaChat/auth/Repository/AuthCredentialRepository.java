package com.AbacaChat.auth.Repository;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.AbacaChat.auth.Domain.Entity.AuthCredential;

public interface AuthCredentialRepository extends JpaRepository<AuthCredential, UUID> {

    Optional<AuthCredential> findByEmailIgnoreCaseOrHandleIgnoreCase(String email, String handle);

    boolean existsByEmailIgnoreCaseOrHandleIgnoreCase(String email, String handle);
}
