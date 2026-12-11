# AbacaChat
Trabalho final da disciplina Sistemas Distribuídos

## Kubernetes local (`kind`) — Jeito rápido

Execute os comandos na raiz do repositório.

### Pré-requisitos

Tenha instalados nesta máquina:

- **Docker** com o daemon em execução;
- **kubectl**;
- **kind**;
- **make**.

Não é necessário ter Node/npm, Java/Maven ou Python instalados localmente: os builds dos serviços rodam dentro das imagens Docker.

Verifique com:

```bash
docker version && kubectl version --client && kind version && make --version
```

### Subir tudo com 1 comando

```bash
make up
```

O `make up` faz automaticamente:
1. Cria o cluster `kind` usando [`k8s/kind-config.yaml`](k8s/kind-config.yaml) (expondo `5173`, `3030` e `15672` direto no `localhost`, sem precisar de `port-forward`);
2. Builda as 11 imagens em paralelo (`gateway`, `user`, `audit`, `authentication`, `notes`, `notification`, `recommendation` a partir de `./recomandation`, `kernel`, `topics`, `reactions` e `frontend`);
3. Carrega as imagens no `kind`;
4. Aplica [`k8s/overlays/kind`](k8s/overlays/kind/kustomization.yaml) (namespace, ConfigMap, Secret de dev, Postgres, RabbitMQ, Redis, todos os microsserviços, gateway e frontend);
5. Garante os 9 bancos no PostgreSQL e aguarda o rollout de todos os pods.

Após finalizar, acesse direto:
- **Frontend:** `http://localhost:5173`
- **Gateway Health:** `http://localhost:3030/health`
- **Swagger agregado:** `http://localhost:3030/docs` (e `/openapi.json`)
- **RabbitMQ Management:** `http://localhost:15672` (`guest` / `guest`)

> Se você já tinha um cluster `kind` antigo chamado `abacachat` criado antes do `kind-config.yaml`, rode `make destroy && make up` uma vez para ativar o acesso direto nas portas `3030`/`15672`, ou use `make port-forward` em um terminal separado.

### Comandos do dia a dia

| Ação | Comando | Observação |
| --- | --- | --- |
| Subir tudo | `make up` | Cria cluster, builda, carrega e implanta os 11 serviços + infra. |
| Popular dados iniciais | `make seed` | Executa `scripts/seed.py` criando usuários, notas, comunidades, posts, enquetes e threads via API. |
| Atualizar 1 serviço | `make restart SVC=gateway` | Rebuilda, carrega no `kind` e reinicia só o deployment informado. |
| Matar 1 serviço | `make finish SVC=notes` | Escala o serviço (deployment ou statefulset, incluindo `rabbitmq`, `redis`, `postgres`) para `0` réplicas, encerrando seu pod. |
| Religar 1 serviço | `make start SVC=notes` | Escala o serviço de volta para `1` réplica e aguarda ficar pronto (ou use `make deploy` para restaurar todos). |
| Ver status | `make status` | Mostra pods e services do namespace `abacachat`. |
| Ver logs | `make logs SVC=gateway` | Segue os logs do deployment informado (`user`, `authentication`, `audit`, `notes`, `notification`, `recommendation`, `kernel`, `topics`, `reactions`, `frontend`). |
| Só reaplicar YAML | `make deploy` | Reaplica `k8s/overlays/kind` e aguarda os rollouts. |
| Derrubar deployments | `make down` | Remove os recursos aplicados mantendo o cluster. |
| Apagar cluster | `make destroy` | Encerra e remove o cluster `kind` por completo. |
| Listar comandos | `make help` | Exibe todos os alvos e variáveis (`SVC`, `JOBS`). |

### Uso sem o overlay `kind` (outro cluster Kubernetes)

A base em `k8s/` continua independente de `kind`. Para aplicar em outro cluster:

1. Crie o Secret `abacachat-secrets` a partir de `k8s/secrets.example.yaml`;
2. Aplique tudo com `kubectl apply -k k8s`.

Os serviços possuem `initContainers` aguardando Postgres, RabbitMQ (e Redis no `notification`), então não é necessário aplicar consumidores antes de produtores manualmente.
