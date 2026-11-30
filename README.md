# AbacaChat
Trabalho final da disciplina Sistemas Distribuídos

## Kubernetes local (kind)

Execute os comandos na raiz do repositório.

### Pré-requisitos

Antes de executar a tabela, tenha instalado nesta máquina:

- **Docker** com o daemon em execução;
- **kubectl** ;
- **kind**.

Não é necessário ter Node/npm, Java/Maven ou Python instalados localmente: os builds dos serviços rodam dentro das imagens Docker.

Verifique com:

`docker version && kubectl version --client && kind version`

### Ordem para subir tudo

Execute os blocos abaixo na sequência, na raiz do repositório. Pule o bloco 1 se o cluster já existir e o bloco 4 se o namespace/ConfigMap já estiverem aplicados.

1. **Criar cluster**

   ```bash
   kind create cluster --name abacachat --wait 180s
   ```

2. **Buildar imagens**

   ```bash
   for svc in gateway user audit notes notification; do docker build -t abacachat/$svc:dev ./$svc || exit 1; done
   ```

3. **Carregar imagens no kind**

   ```bash
   for svc in gateway user audit notes notification; do kind load docker-image abacachat/$svc:dev --name abacachat || exit 1; done
   ```

4. **Namespace e ConfigMap**

   ```bash
   kubectl apply -f k8s/namespace.yaml
   kubectl apply -f k8s/configmap.yaml
   ```

5. **Secret de desenvolvimento** — se já existir, rode `kubectl -n abacachat delete secret abacachat-secrets` antes.

   ```bash
   kubectl -n abacachat create secret generic abacachat-secrets \
     --from-literal=POSTGRES_USER=postgres \
     --from-literal=POSTGRES_PASSWORD=postgres \
     --from-literal=RABBITMQ_USER=guest \
     --from-literal=RABBITMQ_PASSWORD=guest \
     --from-literal=JWT_SECRET=dev-secret
   ```

6. **Infraestrutura e espera**

   ```bash
   kubectl apply -k k8s/infra
   kubectl -n abacachat rollout status statefulset/postgres --timeout=180s
   kubectl -n abacachat rollout status statefulset/rabbitmq --timeout=300s
   kubectl -n abacachat rollout status deployment/redis --timeout=180s
   ```

7. **Consumidores primeiro** (`audit` e `notification`)

   ```bash
   kubectl -n abacachat apply -f k8s/services/audit.yaml -f k8s/services/notification.yaml
   kubectl -n abacachat rollout status deployment/audit --timeout=300s
   kubectl -n abacachat rollout status deployment/notification --timeout=300s
   ```

8. **Produtores depois** (`user` e `notes`)

   ```bash
   kubectl -n abacachat apply -f k8s/services/user.yaml -f k8s/services/notes.yaml
   kubectl -n abacachat rollout status deployment/user --timeout=300s
   kubectl -n abacachat rollout status deployment/notes --timeout=300s
   ```

9. **Gateway**

   ```bash
   kubectl -n abacachat apply -f k8s/gateway/deployment.yaml -f k8s/gateway/service.yaml
   kubectl -n abacachat rollout status deployment/gateway --timeout=300s
   ```

10. **Conferir pods**

    ```bash
    kubectl -n abacachat get pods -o wide
    ```

11. **Expor o gateway em um terminal**

    ```bash
    kubectl -n abacachat port-forward svc/gateway 3030:3030
    ```

12. **Validar em outro terminal**

    ```bash
    curl http://127.0.0.1:3030/health
    curl http://127.0.0.1:3030/openapi.json
    ```

Swagger agregado: `http://127.0.0.1:3030/docs`.

| Categoria | Ação | Comando | Observação |
| --- | --- | --- | --- |
| Subir | Criar cluster | `kind create cluster --name abacachat --wait 180s` | Pule se o cluster já existir. |
| Subir | Build das imagens | `for svc in gateway user audit notes notification; do docker build -t abacachat/$svc:dev ./$svc || exit 1; done` | Refaça após alterar código de qualquer serviço. |
| Subir | Carregar imagens no kind | `for svc in gateway user audit notes notification; do kind load docker-image abacachat/$svc:dev --name abacachat || exit 1; done` | Necessário porque o cluster não usa imagens do host diretamente. |
| Subir | Namespace e ConfigMap | `kubectl apply -f k8s/namespace.yaml && kubectl apply -f k8s/configmap.yaml` | O ConfigMap contém hosts, portas e URLs dos documentos OpenAPI. |
| Subir | Secret de desenvolvimento | `kubectl -n abacachat create secret generic abacachat-secrets --from-literal=POSTGRES_USER=postgres --from-literal=POSTGRES_PASSWORD=postgres --from-literal=RABBITMQ_USER=guest --from-literal=RABBITMQ_PASSWORD=guest --from-literal=JWT_SECRET=dev-secret` | Troque os valores em produção; se já existir, delete antes. |
| Subir | Infraestrutura | `kubectl apply -k k8s/infra` | Sobe Postgres, RabbitMQ e Redis. |
| Subir | Microsserviços | `kubectl apply -k k8s/services` | Sobe `audit`, `notification`, `user` e `notes`. |
| Subir | Gateway | `kubectl apply -k k8s/gateway` | Sobe o gateway e expõe a rota `/audit`. |
| Subir | Acessar o gateway | `kubectl -n abacachat port-forward svc/gateway 3030:3030` | Depois acesse `http://127.0.0.1:3030/health`. |
| Subir | Swagger agregado | Abra `http://127.0.0.1:3030/docs` | Também disponível em `/swagger`, `/swagger-ui.html` e `/openapi.json`. |
| Subir | Aplicar tudo de uma vez | `kubectl apply -k k8s` | O Secret precisa existir antes; `secrets.example.yaml` não é aplicado. |
| Utilitário | Ver pods | `kubectl -n abacachat get pods -o wide` | Use para conferir se tudo está `Running`/`Ready`. |
| Utilitário | Logs em tempo real | `kubectl -n abacachat logs -f deploy/gateway`<br>`kubectl -n abacachat logs -f statefulset/rabbitmq` | Substitua por `deploy/user`, `deploy/audit`, `deploy/notes`, `deploy/notification` etc. |
| Utilitário | Logs de todos os pods de um app | `kubectl -n abacachat logs -f -l app=user --max-log-requests=10` | Útil quando há mais de uma réplica. |
| Utilitário | Detalhes de um pod | `kubectl -n abacachat describe pod <nome-do-pod>` | Mostra eventos, probes, env e montagens. |
| Utilitário | Shell em um serviço | `kubectl -n abacachat exec -it deploy/user -- sh` | Substitua o deployment conforme necessário. |
| Utilitário | PSQL no Postgres | `kubectl -n abacachat exec -it postgres-0 -- psql -U postgres -d abacachat_audit` | Troque o database por `abacachat_user`, `abacachat_notes` ou `abacachat_notification`. |
| Utilitário | Port-forward direto | `kubectl -n abacachat port-forward svc/user 3000:3000`<br>`kubectl -n abacachat port-forward svc/audit 8082:8082`<br>`kubectl -n abacachat port-forward svc/notes 8083:8083`<br>`kubectl -n abacachat port-forward svc/notification 8084:8084` | Use quando quiser acessar um serviço sem passar pelo gateway. |
| Utilitário | Restart após mudar imagem/config | `docker build -t abacachat/gateway:dev ./gateway && kind load docker-image abacachat/gateway:dev --name abacachat && kubectl -n abacachat rollout restart deploy/gateway` | Substitua `gateway` pelo serviço alterado. |
| Utilitário | Aguardar rollout | `kubectl -n abacachat rollout status deploy/gateway --timeout=300s` | Substitua por `statefulset/postgres`, `statefulset/rabbitmq` etc. |
| Utilitário | Renderizar manifests | `kubectl kustomize k8s > /tmp/abacachat.yaml` | Confere o YAML final com namespace aplicado. |
| Descer | Parar port-forward | `Ctrl+C` | Fecha só o túnel local; os pods continuam rodando. |
| Descer | Descer gateway | `kubectl delete -k k8s/gateway` | Não derruba os outros serviços. |
| Descer | Descer microsserviços | `kubectl delete -k k8s/services` | Remove `user`, `audit`, `notes` e `notification`. |
| Descer | Descer infraestrutura | `kubectl delete -k k8s/infra` | Remove Postgres, RabbitMQ e Redis; PVCs são retidos. |
| Descer | Apagar namespace | `kubectl delete namespace abacachat` | Remove tudo que estiver no namespace, incluindo PVCs. |
| Descer | Apagar cluster | `kind delete cluster --name abacachat` | Encerra todo o ambiente local. |
