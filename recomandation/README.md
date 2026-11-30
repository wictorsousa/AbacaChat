# Recommendation Service

Microsserviço de recomendações de usuários e comunidades do AbacaChat (**Python 3.12 + FastAPI**). Mantém uma projeção local própria no PostgreSQL alimentada por eventos do RabbitMQ (sem alterar o `user-service`) e publica sugestões em `abacachat.events` (`recommendation.created`) consumidas automaticamente pelo `notification-service`.

## Stack

- **Python 3.12** + **FastAPI** + **Uvicorn**
- **SQLAlchemy (async)** + **PostgreSQL (`asyncpg`)** — banco exclusivo `abacachat_recommendation` (porta `5437`)
- **aio-pika (RabbitMQ)** — consumo de `audit.exchange` (`audit.user`) e `abacachat.events` (`chat.room.*`, `user.*`), e publicação de `recommendation.created`
- **PyJWT** — autenticação via `X-User-Id` (gateway) ou `Authorization: Bearer <token>`

## Como funciona (sem alterar `user-service`)

O serviço declara a fila durável `recommendation.queue` ligada simultaneamente a duas exchanges topic:
- **`audit.exchange` (`audit.user`):** recebe `USER_CREATED`, `USER_UPDATED`, `USER_DELETED`, `USER_FOLLOWED`, `USER_UNFOLLOWED`, `INTEREST_ADDED` e `INTEREST_REMOVED` já publicados pelo `user-service`, sem interferir na fila do `audit-service`.
- **`abacachat.events` (`chat.room.*`, `user.followed`, `user.unfollowed`, `user.interest.*`):** recebe criação e participação em comunidades/salas (`ROOM_CREATED`, `ROOM_MEMBER_JOINED`, `ROOM_MEMBER_LEFT`).

### Pontuação

- **Usuários (`GET /users`):** `+3` por seguidor em comum (grafo de 2º grau), `+2` por interesse em comum, `+2` por comunidade em comum (excluindo o próprio usuário, quem já segue e dispensados; fallback para usuários ativos recentes em cold start).
- **Comunidades (`GET /communities`):** `+3` por seguido que participa da comunidade e `+1` por membro ativo (excluindo salas em que já participa e dispensadas).

## API REST

Base local: `http://localhost:8085` (via gateway em `/recommendation/*`). Docs interativas em `/docs`.

| Método | Rota | Rota no gateway | Descrição |
|---|---|---|---|
| `GET` | `/health` | `GET /recommendation/health` | Healthcheck |
| `GET` | `/users?limit=10` | `GET /recommendation/users` | Recomendações de usuários com `score` e `reason` |
| `GET` | `/communities?limit=10` | `GET /recommendation/communities` | Recomendações de comunidades/salas |
| `POST` | `/refresh` | `POST /recommendation/refresh` | Publica a principal recomendação em `recommendation.created` (acionando `notification-service`) |
| `POST` | `/dismiss` | `POST /recommendation/dismiss` | Dispensa uma recomendação (`targetId`, `targetType`: `USER` ou `COMMUNITY`) |

## Execução com Docker Compose

```bash
docker compose up -d --build postgres-recommendation recommendation
```
