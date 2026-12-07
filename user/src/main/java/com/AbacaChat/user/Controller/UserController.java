package com.AbacaChat.user.Controller;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.AbacaChat.user.DTO.UserCreateRequest;
import com.AbacaChat.user.DTO.UserResponse;
import com.AbacaChat.user.DTO.UserSummaryResponse;
import com.AbacaChat.user.DTO.UserUpdateRequest;
import com.AbacaChat.user.Service.UserService;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/users")
@RequiredArgsConstructor
public class UserController {

    private final UserService userService;

    @PostMapping
    public ResponseEntity<UserResponse> create(@Valid @RequestBody UserCreateRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(userService.create(request));
    }

    @GetMapping("/search")
    public ResponseEntity<List<UserSummaryResponse>> search(
            @RequestParam("q") String q,
            @RequestParam(value = "limit", defaultValue = "20") int limit) {
        return ResponseEntity.ok(userService.search(q, limit));
    }

    @GetMapping("/{id}")
    public ResponseEntity<UserResponse> getById(@PathVariable UUID id) {
        return ResponseEntity.ok(userService.findById(id));
    }

    @PutMapping("/{id}")
    public ResponseEntity<UserResponse> update(
            @PathVariable UUID id,
            @RequestHeader(value = "X-User-Id", required = false) UUID actorId,
            @Valid @RequestBody UserUpdateRequest request) {
        requireSelf(actorId, id);
        return ResponseEntity.ok(userService.update(id, request));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(
            @PathVariable UUID id,
            @RequestHeader(value = "X-User-Id", required = false) UUID actorId) {
        requireSelf(actorId, id);
        userService.delete(id);
        return ResponseEntity.noContent().build();
    }

    // --- Endpoints de Imagem (Profile & Banner) ---

    @PatchMapping(value = "/profile/{id}", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Void> uploadProfile(
            @PathVariable UUID id,
            @RequestHeader(value = "X-User-Id", required = false) UUID actorId,
            @RequestParam("file") MultipartFile file)
            throws IOException {
        requireSelf(actorId, id);
        userService.updateMedia(id, file, false);
        return ResponseEntity.noContent().build();
    }

    @GetMapping(value = "/profile/{id}")
    public ResponseEntity<byte[]> getProfile(@PathVariable UUID id) {
        byte[] data = userService.getMedia(id, false);
        return ResponseEntity.ok().contentType(detectImageMediaType(data)).body(data);
    }

    @PatchMapping(value = "/banner/{id}", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Void> uploadBanner(
            @PathVariable UUID id,
            @RequestHeader(value = "X-User-Id", required = false) UUID actorId,
            @RequestParam("file") MultipartFile file)
            throws IOException {
        requireSelf(actorId, id);
        userService.updateMedia(id, file, true);
        return ResponseEntity.noContent().build();
    }

    @GetMapping(value = "/banner/{id}")
    public ResponseEntity<byte[]> getBanner(@PathVariable UUID id) {
        byte[] data = userService.getMedia(id, true);
        return ResponseEntity.ok().contentType(detectImageMediaType(data)).body(data);
    }

    // --- Endpoints de Following ---

    @PostMapping("/{followerId}/follow/{followingId}")
    public ResponseEntity<Void> follow(
            @PathVariable UUID followerId,
            @PathVariable UUID followingId,
            @RequestHeader(value = "X-User-Id", required = false) UUID actorId,
            @RequestParam(defaultValue = "true") boolean notify) {
        requireSelf(actorId, followerId);
        userService.follow(followerId, followingId, notify);
        return ResponseEntity.status(HttpStatus.CREATED).build();
    }

    @DeleteMapping("/{followerId}/follow/{followingId}")
    public ResponseEntity<Void> unfollow(
            @PathVariable UUID followerId,
            @PathVariable UUID followingId,
            @RequestHeader(value = "X-User-Id", required = false) UUID actorId) {
        requireSelf(actorId, followerId);
        userService.unfollow(followerId, followingId);
        return ResponseEntity.noContent().build();
    }

    private void requireSelf(UUID actorId, UUID targetId) {
        if (actorId == null || !actorId.equals(targetId)) {
            throw new SecurityException("Operação permitida apenas para o próprio usuário.");
        }
    }

    private MediaType detectImageMediaType(byte[] data) {
        if (data != null && data.length >= 4) {
            if (data[0] == (byte) 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47) {
                return MediaType.IMAGE_PNG;
            }
            if (data[0] == 0x47 && data[1] == 0x49 && data[2] == 0x46) {
                return MediaType.IMAGE_GIF;
            }
            if (data.length >= 12 && data[0] == 'R' && data[1] == 'I' && data[2] == 'F' && data[3] == 'F'
                    && data[8] == 'W' && data[9] == 'E' && data[10] == 'B' && data[11] == 'P') {
                return MediaType.valueOf("image/webp");
            }
        }
        return MediaType.IMAGE_JPEG;
    }

    @GetMapping("/followers/{id}")
    public ResponseEntity<List<UserResponse>> getFollowers(@PathVariable UUID id) {
        return ResponseEntity.ok(userService.listFollowers(id));
    }

    @GetMapping("/following/{id}")
    public ResponseEntity<List<UserResponse>> getFollowing(@PathVariable UUID id) {
        return ResponseEntity.ok(userService.listFollowing(id));
    }
}