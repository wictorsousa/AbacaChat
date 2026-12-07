# Relatório de Correções P0 — AbacaChat

Documento técnico consolidado com as **8 correções críticas (P0)** aplicadas ao projeto, detalhando a causa raiz, os arquivos alterados e como cada solução foi implementada.

---

## Resumo Executivo

| # | Módulo(s) | Problema | Solução aplicada |
|---|---|---|---|
| 1 | `audit/` | `DateTimeParseException` + loop infinito de requeue em eventos com timezone | Suporte a `OffsetDateTime` (convertido para UTC) + fallback seguro em `parseTimestamp` |
| 2 | `notes/` | Falha de desserialização JSON no `audit-service` | Adição de `content_type="application/json"` em todas as publicações `aio_pika.Message` |
| 3 | `reactions/` | Código morto impedia limpeza de notas expiradas e tópicos deletados | Reordenação da checagem de `noteId` + binding `audit.topics.#` para `TOPIC_DELETED` |
| 4 | `recomandation/`, `notification/` | Comunidades removidas/atualizadas mantinham estado obsoleto | Tratamento de `ROOM_UPDATED` e `ROOM_DELETED` nos consumidores RabbitMQ |
| 5 | `user/` | URLs de mídia invertidas em `UserResponse` (`404`) | Alinhamento para `/users/profile/{id}` e `/users/banner/{id}` |
| 6 | `user/` | Limite padrão de 1 MB rejeitava uploads válidos (até 2 MB) | Configuração `spring.servlet.multipart.max-file-size` e `max-request-size` para `5MB` |
| 7 | `frontend/` | Previews quebravam em `<StrictMode>` e PDFs em `data:` eram bloqueados | Criação/revogação de `ObjectURL` em `useEffect` + conversão de anexos para `Blob` URL |
| 8 | `gateway/` | `USER_MODULE_URL` local sem `/users` causava `404` fora do Kubernetes | Inclusão do path `/users` na configuração padrão e no `.env` local |

---

## Detalhamento Técnico das Correções

### 1. `audit/` — Aceitação de timestamps ISO-8601 com timezone
- **Arquivo:** `audit/src/main/java/com/AbacaChat/audit/Service/AuditService.java`
- **Causa raiz:** `parseTimestamp` usava apenas `LocalDateTime.parse(...)`, que lança `DateTimeParseException` ao receber strings com offset (`+00:00` ou `Z`) enviadas pelos serviços Python (`kernel`, `topics`, `reactions`). Sem tratamento no listener, o RabbitMQ reentregava a mensagem em loop infinito.
- **Como foi corrigido:**
  - `parseTimestamp` passou a tentar `OffsetDateTime.parse(value).withOffsetSameInstant(ZoneOffset.UTC).toLocalDateTime()`.
  - Caso não possua offset, tenta `LocalDateTime.parse(value)`.
  - Se ainda assim for inválido, registra um `log.warn` e retorna `LocalDateTime.now()`, evitando loop de requeue.

---

### 2. `notes/` — `content_type="application/json"` nas mensagens RabbitMQ
- **Arquivo:** `notes/app/rabbitmq.py`
- **Causa raiz:** `aio_pika.Message(...)` era instanciado sem `content_type="application/json"` em `publish_note_created`, `publish_note_removed` e `publish_audit`. O `JacksonJsonMessageConverter` do Spring AMQP (`audit-service`) depende desse cabeçalho para desserializar o payload para `Map<String, Object>`.
- **Como foi corrigido:**
  - Adicionado `content_type="application/json"` em todas as publicações (`abacachat.events`, `audit.exchange` e `notes.delay.queue`).

---

### 3. `reactions/` — Limpeza de notas expiradas e tópicos deletados
- **Arquivo:** `reactions/app/rabbitmq.py`
- **Causa raiz:**
  1. Em `handle_event`, o retorno antecipado `if not event_type: return` ficava **antes** do `elif "noteId" in data`, tornando inalcançável o tratamento do payload `{"noteId": ..., "userId": ...}` enviado pelo `notes.delay.queue` (`note.expired.trigger`).
  2. A fila `reactions.queue` não possuía binding em `audit.topics.#`, ignorando `TOPIC_DELETED`.
- **Como foi corrigido:**
  - Movida a verificação `if not event_type and "noteId" in data:` para antes do `return`, executando `_mark_deleted(session, "NOTE", ...)` e `commit`.
  - Adicionado `await queue.bind(self.audit_exchange, routing_key="audit.topics.#")` e o ramo `elif event_type == "TOPIC_DELETED":` chamando `_mark_deleted(session, "TOPIC", ...)`.

---

### 4. `recomandation/` e `notification/` — Sincronização de `ROOM_UPDATED` e `ROOM_DELETED`
- **Arquivos:**
  - `recomandation/app/consumer.py`
  - `notification/app/consumer.py`
- **Causa raiz:** O `kernel` publica `ROOM_UPDATED` e `ROOM_DELETED` na `abacachat.events` (`chat.room.*`), mas ambos os consumidores ignoravam esses eventos, mantendo comunidades deletadas nas recomendações e membros órfãos em `room_members`.
- **Como foi corrigido:**
  - **Em `recomandation/app/consumer.py`:**
    - `ROOM_UPDATED`: executa `UPDATE rec_room_members SET room_name = ... WHERE room_id = ...`.
    - `ROOM_DELETED`: remove registros da comunidade em `rec_room_members` e `rec_community_topics`.
  - **Em `notification/app/consumer.py`:**
    - `ROOM_DELETED`: incluído no roteamento de `start()` e tratado em `handle_room_membership`, removendo todas as linhas da comunidade em `room_members`.

---

### 5. `user/` — Alinhamento das URLs de mídia em `UserResponse`
- **Arquivo:** `user/src/main/java/com/AbacaChat/user/DTO/UserResponse.java`
- **Causa raiz:** O DTO retornava `"/users/" + user.getId() + "/profile"` e `"/users/" + user.getId() + "/banner"`, enquanto `UserController` expõe `/users/profile/{id}` e `/users/banner/{id}`.
- **Como foi corrigido:**
  - Ajustados `profileUrl` e `bannerUrl` para `"/users/profile/" + user.getId()` e `"/users/banner/" + user.getId()`.

---

### 6. `user/` — Alinhamento do limite de upload multipart (5 MB)
- **Arquivo:** `user/src/main/resources/application.yml`
- **Causa raiz:** O gateway permite payloads até `5 MB` e o frontend permite avatares até `2 MB`, mas o Spring Boot no `user-service` aplicava o limite padrão de `1 MB`, rejeitando uploads entre `1 MB` e `2 MB`.
- **Como foi corrigido:**
  - Adicionadas as propriedades em `spring.servlet.multipart`:
    - `max-file-size: 5MB`
    - `max-request-size: 5MB`

---

### 7. `frontend/` — Previews em `<StrictMode>` e abertura segura de anexos PDF
- **Arquivos:**
  - `frontend/src/utils/media.js`
  - `frontend/src/components/AttachmentBlock.jsx`
  - `frontend/src/pages/CreateAccountStepOne.jsx`
  - `frontend/src/pages/CreateAccountStepTwo.jsx`
  - `frontend/src/pages/CreateCommunityWall.jsx`
- **Causa raiz:**
  1. O `URL.createObjectURL(file)` era criado dentro de `useMemo` e revogado no cleanup de `useEffect`. Na dupla montagem do `<StrictMode>` do React 19, o cleanup revogava a URL e a remontagem reutilizava a mesma referência revogada do `useMemo`, quebrando o preview.
  2. Links `target="_blank"` apontavam para `data:application/pdf;base64,...`, bloqueado por navegadores modernos por segurança.
- **Como foi corrigido:**
  - Substituído `useMemo` + `useEffect` por `useState('')` + `useEffect` (criando e revogando a `ObjectURL` dentro do próprio ciclo do efeito) nos 4 componentes afetados.
  - Criado o helper `base64ToBlobUrl(value)` em `frontend/src/utils/media.js` e usado via `useEffect` + `useState` em `AttachmentPreview` para abrir/baixar PDFs e anexos via `Blob` URL (`blob:...`).

---

### 8. `gateway/` — URL padrão do `user-service` fora do Kubernetes
- **Arquivos:**
  - `gateway/src/configs/config.ts`
  - `gateway/.env`
- **Causa raiz:** O `UserController` mapeia `@RequestMapping("/users")` e o `router.ts` do gateway remove o prefixo `/user`. Sem `/users` no `USER_MODULE_URL` local, chamadas como `GET /user/{id}` chegavam como `GET /{id}` no `user-service` e retornavam `404`.
- **Como foi corrigido:**
  - Atualizado o fallback em `config.ts` para `http://localhost:3032/users` e `gateway/.env` para `http://localhost:3000/users`, alinhado ao `k8s/base/configmap.yaml`.

---

## Verificações Executadas

- `audit/`: `.\mvnw.cmd clean test-compile` — **BUILD SUCCESS**
- `user/`: `.\mvnw.cmd test-compile` — **BUILD SUCCESS**
- `notes/`, `reactions/`, `recomandation/`, `notification/`: `python -m py_compile` — **OK**
- `gateway/`: leitura de `config.ts` via `tsx` confirmando `USER_MODULE_URL: http://localhost:3000/users` — **OK**
- `frontend/`: `npm run build` (Vite) — **OK**
