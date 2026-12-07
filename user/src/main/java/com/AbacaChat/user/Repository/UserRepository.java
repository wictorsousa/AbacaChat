package com.AbacaChat.user.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.AbacaChat.user.Domain.Entity.User;

public interface UserRepository extends JpaRepository<User, UUID> {
    Optional<User> findByHandle(String handle);

    Optional<User> findBySlug(String slug);

    boolean existsBySlug(String slug);

    @Query(value = "SELECT COUNT(*) > 0 FROM users WHERE LOWER(email) = LOWER(:email) OR LOWER(handle) = LOWER(:handle)", nativeQuery = true)
    boolean existsAnyByEmailOrHandle(@Param("email") String email, @Param("handle") String handle);

    boolean existsByEmailOrHandle(String email, String handle);

    @Query("""
            SELECT u FROM User u
            WHERE LOWER(u.nickname) LIKE LOWER(CONCAT('%', :q, '%'))
               OR LOWER(u.handle) LIKE LOWER(CONCAT('%', :q, '%'))
            ORDER BY
                CASE
                    WHEN LOWER(u.handle) = LOWER(:q) THEN 0
                    WHEN LOWER(u.handle) LIKE LOWER(CONCAT(:q, '%')) THEN 1
                    WHEN LOWER(u.nickname) LIKE LOWER(CONCAT(:q, '%')) THEN 2
                    ELSE 3
                END,
                u.nickname ASC
            """)
    List<User> search(@Param("q") String q, Pageable pageable);
}