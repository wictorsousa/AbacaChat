package com.AbacaChat.user.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.AbacaChat.user.Domain.Entity.Following;

public interface FollowingRepository extends JpaRepository<Following, UUID> {
    Optional<Following> findByFollowerIdAndFollowingId(UUID followerId, UUID followingId);

    @Query(value = "SELECT id FROM followings WHERE follower_id = :followerId AND following_id = :followingId LIMIT 1", nativeQuery = true)
    Optional<UUID> findAnyIdByFollowerAndFollowing(
            @Param("followerId") UUID followerId,
            @Param("followingId") UUID followingId);

    @Modifying
    @Query(value = "UPDATE followings SET deleted_at = NULL, notify = :notify, updated_at = NOW() WHERE id = :id", nativeQuery = true)
    void restoreFollowing(@Param("id") UUID id, @Param("notify") boolean notify);

    @Modifying
    @Query(value = "UPDATE followings SET deleted_at = NOW(), updated_at = NOW() WHERE (follower_id = :userId OR following_id = :userId) AND deleted_at IS NULL", nativeQuery = true)
    void softDeleteAllByUserId(@Param("userId") UUID userId);

    List<Following> findAllByFollowerId(UUID followerId);

    List<Following> findAllByFollowingId(UUID followingId);

    long countByFollowingId(UUID followingId);

    long countByFollowerId(UUID followerId);
}