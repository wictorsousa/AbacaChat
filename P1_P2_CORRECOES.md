# Relatório de Correções P1 e P2 — AbacaChat

Documento técnico consolidado com todas as correções de **alta prioridade (P1 — Segurança, Autorização e Sessão)** e **média/baixa prioridade (P2 — Confiabilidade, Performance e Infraestrutura)** aplicadas ao projeto.

---

## Parte 1 — Correções P1 (Segurança, Autorização e Sessão)

### 1.1 Controle de posse (*Ownership / IDOR*) no `user-service`
- **Arquivos:**
  - `user/src/main/java/com/AbacaChat/user/Controller/UserController.java`
  - `user/src/main/java/com/AbacaChat/user/Controller/GlobalExceptionHandler.java`
- **Problema:** Os endpoints de escrita (`PUT /users/{id}`, `DELETE /users/{id}`, `PATCH /users/profile/{id}`, `PATCH /users/banner/{id}`, `POST/DELETE /users/{followerId}/follow/{followingId}`) não validavam se o usuário autenticado (`X-User-Id` injetado pelo gateway) correspondia ao alvo da operação.
- **Como foi corrigido:**
  - Adicionado o helper `requireSelf(UUID actorId, UUID targetId)` verificando `X-User-Id` em todas as rotas de mutação do usuário e de follow/unfollow.
  - Em `GlobalExceptionHandler`, adicionado `@ExceptionHandler(SecurityException.class)` retornando `403 Forbidden`.

### 1.2 Autorização de voto em enquetes no `kernel/`
- **Arquivo:** `kernel/src/controllers/post.controller.py`
- **Problema:** `vote_in_poll` (`POST /posts/{post_id}/poll/vote`) não validava se o usuário era membro da comunidade, permitindo votos de não membros.
- **Como foi corrigido:**
  - Carregada a comunidade em `_get_active_post(post_id, include_community=True)` e adicionada chamada a `_ensure_community_member(post.community_id, user_id, ...)` antes de registrar o voto.

### 1.3 Alinhamento de `JWT_SECRET`, validação de UUID em `X-User-Id` e checagem de `iss`
- **Arquivos:**
  - `notes/app/auth.py`
  - `notification/app/auth.py`, `notification/app/config.py`
  - `recomandation/app/auth.py`, `recomandation/app/config.py`
  - `kernel/src/auth.py`
  - `docker-compose.yml`
- **Problema:**
  - `notes`, `notification` e `recomandation` usavam fallback `"secret"` enquanto os demais serviços e o gateway usavam `"dev-jwt-secret-change-in-production-32bytes!"`.
  - Os três serviços aceitavam qualquer string arbitrária em `X-User-Id` sem validar formato UUID.
  - `kernel/src/auth.py` declarava `JWT_ISSUER` mas não validava a claim `iss`.
- **Como foi corrigido:**
  - Alinhado o fallback de `JWT_SECRET` para `"dev-jwt-secret-change-in-production-32bytes!"` em todos os serviços e no `docker-compose.yml`.
  - Adicionada função `_validate_uuid(...)` retornando `401` para identificadores inválidos em `notes`, `notification` e `recomandation`.
  - Adicionada verificação da claim `iss` (quando presente no token) em `kernel/src/auth.py`.

### 1.4 Proteção contra XSS via `image/svg+xml` no `frontend/`
- **Arquivo:** `frontend/src/utils/media.js`
- **Problema:** `detectImageMimeFromBase64`, `base64ToImageSrc` e `base64ToBlobUrl` permitiam `image/svg+xml` (`PHN2Z` e `data:image/svg+xml`), possibilitando execução de scripts embutidos em SVGs.
- **Como foi corrigido:**
  - Removido o suporte a `image/svg+xml` na detecção de imagens para renderização inline.
  - `base64ToImageSrc` valida o MIME antes de retornar `data:`; `base64ToDownloadHref` e `base64ToBlobUrl` convertem `image/svg+xml` para `application/octet-stream` para download seguro.

### 1.5 Tratamento consistente de `401 Unauthorized` e limpeza completa de sessão no `frontend/`
- **Arquivos:**
  - `frontend/src/api/client.js`
  - `frontend/src/api/realtime.js`
  - `frontend/src/App.jsx`
- **Problema:**
  - `startRealtimeStream` (SSE) e `apiFetchBlobUrl` ignoravam HTTP `401` silenciosamente quando o JWT expirava.
  - `handleUnauthorized` em `App.jsx` limpava apenas `session`, deixando dados em memória do usuário anterior (`activeWall`, `memberCommunities`, `selectedProfileUser`, recomendações).
  - Na inicialização (`useEffect`), qualquer erro transitório (`502`/`503`/`429`/rede) deslogava o usuário.
- **Como foi corrigido:**
  - `apiRequest` agora anexa `err.status = response.status`.
  - `apiFetchBlobUrl` e `startRealtimeStream` limpam a sessão e disparam `abacachat:unauthorized` em `401` (e o SSE garante `reader.cancel()` / `releaseLock()` no `finally`).
  - `App.jsx` centralizou a limpeza completa em `resetSessionState()` (compartilhada por `handleLogout` e `handleUnauthorized`) e só limpa a sessão no boot quando `err.status` é `401` ou `403`.

---

## Parte 2 — Correções P2 (Confiabilidade, Integridade, Performance e Infra)

### 2.1 Resiliência de consumidores RabbitMQ em `notes/` e `notification/`
- **Arquivos:**
  - `notes/app/rabbitmq.py`
  - `notification/app/consumer.py`
- **Como foi corrigido:**
  - Adicionado loop de retry com backoff na função `connect()` de ambos os serviços, evitando queda na subida paralela antes do RabbitMQ abrir a porta `5672`.
  - Envolvido o processamento de cada mensagem em `try/except` com `logger.warning`, impedindo que uma mensagem malformada derrube definitivamente a task de consumo em background.

### 2.2 Integridade de dados, MIME dinâmico e `nickname` no `user-service`
- **Arquivos:**
  - `user/src/main/java/com/AbacaChat/user/Repository/UserRepository.java`
  - `user/src/main/java/com/AbacaChat/user/Repository/FollowingRepository.java`
  - `user/src/main/java/com/AbacaChat/user/Service/UserService.java`
  - `user/src/main/java/com/AbacaChat/user/Controller/UserController.java`
- **Como foi corrigido:**
  - Adicionado `existsAnyByEmailOrHandle` (considerando registros com soft delete para evitar `DataIntegrityViolationException` 500) e verificação de `existsBySlug` com sufixo único caso dois handles gerem o mesmo slug (ex.: `john_doe` e `john-doe`).
  - Incluído `"nickname"` no payload do evento `USER_CREATED` para auditoria/projeções.
  - Em `UserService.delete(id)`, adicionado `followingRepository.softDeleteAllByUserId(id)` para evitar `EntityNotFoundException` ao listar seguidores/seguidos de outros usuários.
  - Em `UserController`, `getProfile` e `getBanner` agora detectam o MIME real da imagem (`PNG`, `GIF`, `WEBP`, fallback `JPEG`) em vez de fixar `image/jpeg`.

### 2.3 Compensação de registro no `authentication/`
- **Arquivos:**
  - `authentication/src/main/java/com/AbacaChat/auth/Service/UserClient.java`
  - `authentication/src/main/java/com/AbacaChat/auth/Service/AuthService.java`
- **Como foi corrigido:**
  - Adicionado `deleteUserCompensating(UUID userId)` (enviando `X-User-Id`) em `UserClient` e bloco `try/catch` em `AuthService.register`: se a gravação da credencial em `abacachat_auth` falhar após criar o perfil no `user-service`, o serviço dispara a remoção compensatória para não deixar usuário órfão.

### 2.4 Soft delete em cascata e decremento atômico no `kernel/`
- **Arquivos:**
  - `kernel/src/controllers/community.controller.py`
  - `kernel/src/controllers/membership.controller.py`
- **Como foi corrigido:**
  - `delete_community` agora também aplica `deleted_at` em `message` pertencentes aos posts da comunidade removida.
  - `leave_community` passou a usar operação atômica `{"decrement": 1}` dentro de `db.tx()` (com proteção para não ficar negativo), evitando perda de atualização sob concorrência.

### 2.5 Padronização de portas, Dockerfiles e `/health` nos serviços Java
- **Arquivos:**
  - `kernel/.env.example`, `kernel/docker-compose.yml`: porta local do Postgres alterada de `5439` para `5440` (evitando conflito com `topics` na `5439`).
  - `.env.example`: renomeado `RABBITMQ_MGMT_PORT` para `RABBITMQ_MANAGEMENT_PORT` (alinhado ao `docker-compose.yml`).
  - `topics/Dockerfile`, `reactions/Dockerfile`, `notes/Dockerfile`, `notification/Dockerfile`, `recomandation/Dockerfile`: `CMD` atualizado para respeitar as variáveis `*_SERVER_PORT`.
  - `user/.../HealthController.java`, `audit/.../HealthController.java`, `authentication/.../HealthController.java`: adicionado endpoint `GET /health` nos três serviços Java.

### 2.6 Performance, Race Conditions, Deduplicação SSE e UX no `frontend/` + `scripts/seed.py`
- **`frontend/src/pages/ProfileWall.jsx`:** eliminada a tempestade **N+1** (até 100 requisições paralelas `/members`) usando diretamente `GET /kernel/communities?member_id=...&take=100`, removidas dependências instáveis de `loadProfileData` e adicionado controle de versão de requisição (`profileReqIdRef`) contra race conditions.
- **`frontend/src/pages/CommunityWall.jsx`:** adicionado `communityReqIdRef` para descartar respostas antigas ao trocar rapidamente de comunidade (incluindo `/reactions/summary`), deduplicação por `id` ao inserir posts/membros e remoção de IDs de `requestedUsersRef`/`requestedAvatarsRef` em caso de erro para permitir novas tentativas.
- **`frontend/src/components/MessagesSection.jsx`:** adicionados `mountedRef` e `reqIdRef`, deduplicação ao adicionar mensagem, sincronização de `revealSensitive` via `useEffect` e correção do botão Atualizar (`onClick={() => loadMessages()}` para não passar `SyntheticEvent`).
- **`frontend/src/components/PostCard.jsx`:** adicionados blocos `catch` com feedback de erro em `handleToggleComments` e `handleDelete`, além de sincronização de `revealSensitive` quando `post.sensitive_content` é atualizado via SSE.
- **`frontend/src/App.jsx`:** deduplicação ao adicionar nova comunidade em `communities`.
- **`frontend/src/pages/SettingsWall.jsx`:** `handleSaveInterests` migrado para `Promise.allSettled` com checagem por `err.status` (`409`/`404`) e atualização fiel de `savedInterestIds` mesmo em falhas parciais.
- **`frontend/vite.config.js` e `frontend/index.html`:** adicionado `allowedHosts: true` no servidor Vite e ajustado `<html lang="pt-BR">`.
- **`scripts/seed.py`:** adicionadas retentativas automáticas para códigos HTTP `502`, `503` e `504` em `GatewayClient.request`.

---

## Verificações Executadas

- `authentication/`: `.\mvnw.cmd test` — **BUILD SUCCESS** (8/8 testes passando)
- `user/`: `.\mvnw.cmd test-compile` — **BUILD SUCCESS**
- `audit/`: `.\mvnw.cmd test-compile` — **BUILD SUCCESS**
- `notes/`, `notification/`, `recomandation/`, `kernel/`, `scripts/seed.py`: `python -m py_compile` — **OK**
- `frontend/`: `npm run build` (`vite build`) — **OK**
