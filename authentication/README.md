# Authentication Service

Microsserviço de autenticação isolado do AbacaChat. Mantém **seu próprio banco PostgreSQL (`abacachat_auth`)** para credenciais (BCrypt), orquestra o cadastro via API pública do `user-service` (sem exigir alterações no `user/`), autentica logins **100% localmente**, emite/valida tokens **JWT (HS256)** e sincroniza exclusões (`USER_DELETED`) via RabbitMQ.

## Stack

- **Java 21** + **Spring Boot 4.1.2**
- **Spring Web MVC** (`RestClient` para orquestrar `POST /users` no `user-service`)
- **Spring Data JPA** + **PostgreSQL** (`abacachat_auth`, porta `5438`)
- **spring-security-crypto (BCrypt)** para hash de senha
- **java-jwt (`com.auth0:java-jwt`)** para emissão e validação de JWT HS256
- **RabbitMQ (AMQP)** — publica eventos de auditoria (`audit.auth`) e consome `audit.user` (`USER_DELETED`/`USER_UPDATED`)
- **SpringDoc OpenAPI / Swagger UI**
- **Lombok** + **Docker** (multi-stage, não-root)

## Fluxo

1. **Cadastro (`POST /authentication/register` — público no gateway):**
   - Valida unicidade local, chama `POST {USER_SERVICE_URL}/users` no `user-service`, salva a credencial (`user_id`, `handle`, `email`, `password_hash` BCrypt) no banco próprio `abacachat_auth`, publica `AUTH_REGISTER_SUCCESS` e já retorna `accessToken` + `user`.
2. **Login (`POST /authentication/login` — público no gateway):**
   - **100% local e independente do `user-service`:** consulta apenas `auth_credentials` no banco `abacachat_auth`, valida o BCrypt, publica `AUTH_LOGIN_SUCCESS` / `AUTH_LOGIN_FAILED` e retorna o JWT.
3. **Sincronização de exclusão (`USER_DELETED`):**
   - Consome `audit.user` em uma fila própria (`auth.user.events.queue`) ligada à `audit.exchange` e desativa (`active = false`) a credencial do usuário deletado no `user-service`.
4. **Rotas protegidas:**
   - O cliente envia `Authorization: Bearer <token>` ao gateway, que valida o JWT localmente e injeta `x-user-id`, `x-user-handle`, `x-user-email` e `x-user-nickname`.

## API

Base local: `http://localhost:8081` (ou via gateway em `/authentication`). Swagger UI em `/swagger-ui.html`.

| Método | Rota no serviço | Rota no gateway | Pública? | Descrição | Status |
|---|---|---|---|---|---|
| `POST` | `/register` | `POST /authentication/register` | Sim | Cria usuário no `user-service`, salva credencial própria e retorna JWT | `201` |
| `POST` | `/login` | `POST /authentication/login` | Sim | Autentica localmente (e-mail ou handle + senha) e retorna JWT | `200` |
| `GET` | `/me` | `GET /authentication/me` | Não | Valida o Bearer token e retorna os dados do usuário autenticado | `200` |

### Cadastro (`POST /register`)
```json
{
  "nickname": "Gabriel",
  "handle": "gabriel",
  "email": "gabriel@example.com",
  "password": "segredo123",
  "description": "Bio opcional",
  "gender": "MALE",
  "pronouns": "HE_HIM"
}
```

### Login (`POST /login`)
```json
{
  "identifier": "gabriel@example.com",
  "password": "segredo123"
}
```

### Resposta (`POST /register` e `POST /login`)
```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIs...",
  "tokenType": "Bearer",
  "expiresIn": 86400,
  "user": {
    "id": "uuid",
    "nickname": "Gabriel",
    "handle": "gabriel",
    "email": "gabriel@example.com"
  }
}
```

## Eventos de Auditoria (RabbitMQ)

Publicados em `audit.exchange` (`audit.auth`, `service = "auth-service"`):
- `AUTH_REGISTER_SUCCESS`
- `AUTH_LOGIN_SUCCESS`
- `AUTH_LOGIN_FAILED`

## Configuração

Arquivo: `authentication/src/main/resources/application.yml`.

| Variável | Padrão | Descrição |
|---|---|---|
| `SERVER_PORT` | `8081` | Porta HTTP |
| `SPRING_DATASOURCE_URL` / `DATABASE_URL` | `jdbc:postgresql://localhost:5438/abacachat_auth` | PostgreSQL próprio do auth |
| `SPRING_DATASOURCE_USERNAME` / `DB_USERNAME` | `postgres` | Usuário do banco |
| `SPRING_DATASOURCE_PASSWORD` / `DB_PASSWORD` | `postgres` | Senha do banco |
| `USER_SERVICE_URL` | `http://localhost:3000` | URL base do `user-service` |
| `JWT_SECRET` | `dev-jwt-secret-change-in-production-32bytes!` | Segredo HS256 compartilhado com o `gateway` |
| `JWT_ISSUER` | `abacachat-auth` | Emissor (`iss`) esperado no JWT |
| `JWT_EXPIRATION_SECONDS` | `86400` | Expiração do token em segundos |
| `APP_RABBITMQ_EXCHANGE` | `audit.exchange` | Exchange de auditoria |
| `AUTH_RABBITMQ_ROUTING_KEY` | `audit.auth` | Routing key de publicação |
| `AUTH_RABBITMQ_QUEUE` | `auth.user.events.queue` | Fila durável para escutar `USER_DELETED`/`USER_UPDATED` |

## Execução local

```bash
docker compose up -d postgres-auth rabbitmq
cd authentication
./mvnw spring-boot:run
```

Testes:
```bash
cd authentication
./mvnw test
```
