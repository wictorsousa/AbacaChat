CLUSTER_NAME ?= abacachat
NAMESPACE    ?= abacachat
OVERLAY      ?= k8s/overlays/kind
KIND_CONFIG  ?= k8s/kind-config.yaml
JOBS         ?= 4
REPLICAS     ?= 1
SEED_URL     ?= http://localhost:3030
SEED_PASSWORD ?= Abaca@123

GATEWAY_REPLICAS        ?= $(REPLICAS)
USER_REPLICAS           ?= $(REPLICAS)
AUDIT_REPLICAS          ?= $(REPLICAS)
AUTHENTICATION_REPLICAS ?= $(REPLICAS)
NOTES_REPLICAS          ?= $(REPLICAS)
NOTIFICATION_REPLICAS   ?= $(REPLICAS)
RECOMMENDATION_REPLICAS ?= $(REPLICAS)
KERNEL_REPLICAS         ?= $(REPLICAS)
TOPICS_REPLICAS         ?= $(REPLICAS)
REACTIONS_REPLICAS      ?= $(REPLICAS)
FRONTEND_REPLICAS       ?= $(REPLICAS)

SERVICES ?= gateway user audit authentication notes notification recommendation kernel topics reactions frontend
SERVICE_REPLICAS := \
	gateway:$(GATEWAY_REPLICAS) \
	user:$(USER_REPLICAS) \
	audit:$(AUDIT_REPLICAS) \
	authentication:$(AUTHENTICATION_REPLICAS) \
	notes:$(NOTES_REPLICAS) \
	notification:$(NOTIFICATION_REPLICAS) \
	recommendation:$(RECOMMENDATION_REPLICAS) \
	kernel:$(KERNEL_REPLICAS) \
	topics:$(TOPICS_REPLICAS) \
	reactions:$(REACTIONS_REPLICAS) \
	frontend:$(FRONTEND_REPLICAS)
TARGET_SERVICES := $(if $(SVC),$(SVC),$(SERVICES))

.PHONY: help up cluster-up build load deploy ensure-dbs restart start scale finish kill status watch logs port-forward seed down destroy

help: ## Mostra os comandos disponíveis
	@echo "Comandos disponíveis:"
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  make %-15s %s\n", $$1, $$2}'
	@echo ""
	@echo "Variáveis úteis:"
	@echo "  SVC=<nome>              Aplica build/load/restart/start/scale/finish/kill/watch/logs apenas em um serviço (ex: make restart SVC=gateway)"
	@echo "  N=<n>                   Quantidade de pods a derrubar no make finish ou make kill (se omitido, derruba todos)"
	@echo "  REPLICAS=<n>            Número padrão de réplicas dos serviços no make up/deploy e alvo do make scale (padrão: 1)"
	@echo "  <SERVICO>_REPLICAS=<n>  Sobrescreve réplicas de um serviço no make up/deploy (ex: make up KERNEL_REPLICAS=3 GATEWAY_REPLICAS=2)"
	@echo "  JOBS=4                  Número de builds Docker em paralelo (padrão: 4)"

up: cluster-up build load deploy ## Sobe cluster kind, builda imagens, carrega e implanta tudo
	@echo ""
	@echo "AbacaChat disponível em:"
	@echo "  Frontend:       http://localhost:5173"
	@echo "  Gateway Health: http://localhost:3030/health"
	@echo "  Swagger UI:     http://localhost:3030/docs"
	@echo "  RabbitMQ UI:    http://localhost:15672 (guest/guest)"

cluster-up: ## Cria o cluster kind com mapeamento de portas (se não existir)
	@if kind get clusters | grep -qx "$(CLUSTER_NAME)"; then \
		echo "Cluster kind '$(CLUSTER_NAME)' já existe."; \
	else \
		kind create cluster --name "$(CLUSTER_NAME)" --config "$(KIND_CONFIG)" --wait 180s; \
	fi

build: ## Builda todas as imagens Docker (ou apenas SVC=<nome>)
	@echo "Buildando imagens ($(TARGET_SERVICES)) com $(JOBS) job(s) em paralelo..."
	@printf '%s\n' $(TARGET_SERVICES) | xargs -P "$(JOBS)" -I{} sh -c ' \
		svc="$$1"; \
		dir="./$$svc"; \
		[ "$$svc" = "recommendation" ] && dir="./recomandation"; \
		echo "==> docker build abacachat/$$svc:dev ($$dir)"; \
		docker build -t "abacachat/$$svc:dev" "$$dir" \
	' _ {}

load: ## Carrega as imagens no cluster kind (ou apenas SVC=<nome>)
	@for svc in $(TARGET_SERVICES); do \
		echo "==> kind load abacachat/$$svc:dev"; \
		kind load docker-image "abacachat/$$svc:dev" --name "$(CLUSTER_NAME)" || exit 1; \
	done

deploy: ## Aplica os manifestos Kustomize, ajusta réplicas e aguarda todos os rollouts
	@for pair in $(SERVICE_REPLICAS); do \
		svc="$${pair%%:*}"; \
		reps="$${pair#*:}"; \
		if ! printf '%s' "$$reps" | grep -Eq '^[0-9]+$$'; then \
			echo "Erro: número de réplicas inválido para '$$svc': '$$reps'"; exit 1; \
		fi; \
	done
	kubectl apply -k "$(OVERLAY)"
	kubectl -n "$(NAMESPACE)" rollout status statefulset/postgres --timeout=180s
	$(MAKE) ensure-dbs
	kubectl -n "$(NAMESPACE)" rollout status statefulset/rabbitmq --timeout=300s
	kubectl -n "$(NAMESPACE)" rollout status deployment/redis --timeout=180s
	@for pair in $(SERVICE_REPLICAS); do \
		svc="$${pair%%:*}"; \
		reps="$${pair#*:}"; \
		if [ "$$reps" != "1" ]; then \
			echo "==> Escalando deployment/$$svc para $$reps réplica(s)..."; \
			kubectl -n "$(NAMESPACE)" scale "deployment/$$svc" --replicas="$$reps" || exit 1; \
		fi; \
		if [ "$$reps" != "0" ]; then \
			kubectl -n "$(NAMESPACE)" rollout status "deployment/$$svc" --timeout=300s || exit 1; \
		fi; \
	done

ensure-dbs: ## Garante que todos os bancos da aplicação existem no Postgres
	@echo "Verificando bancos de dados no PostgreSQL..."
	@for db in abacachat_user abacachat_audit abacachat_notes abacachat_notification abacachat_auth abacachat_recommendation abacachat_kernel abacachat_topics abacachat_reactions; do \
		kubectl -n "$(NAMESPACE)" exec postgres-0 -- sh -c \
			"psql -U \"\$$POSTGRES_USER\" -d postgres -tc \"SELECT 1 FROM pg_database WHERE datname = '$$db'\" | grep -q 1 || psql -U \"\$$POSTGRES_USER\" -d postgres -c \"CREATE DATABASE $$db;\"" \
			|| exit 1; \
	done

restart: ## Rebuilda, carrega no kind e reinicia um serviço (ex: make restart SVC=gateway)
	@if [ -z "$(SVC)" ]; then echo "Erro: informe SVC=<nome> (ex: make restart SVC=gateway)"; exit 1; fi
	$(MAKE) build SVC="$(SVC)"
	$(MAKE) load SVC="$(SVC)"
	kubectl -n "$(NAMESPACE)" rollout restart "deployment/$(SVC)"
	kubectl -n "$(NAMESPACE)" rollout status "deployment/$(SVC)" --timeout=300s

start: ## Sobe um serviço derrubado anteriormente (ex: make start SVC=notes)
	@if [ -z "$(SVC)" ]; then echo "Erro: informe SVC=<nome> (ex: make start SVC=notes)"; exit 1; fi
	@if kubectl -n "$(NAMESPACE)" get deployment "$(SVC)" >/dev/null 2>&1; then \
		kubectl -n "$(NAMESPACE)" scale "deployment/$(SVC)" --replicas=1; \
		kubectl -n "$(NAMESPACE)" rollout status "deployment/$(SVC)" --timeout=300s; \
	elif kubectl -n "$(NAMESPACE)" get statefulset "$(SVC)" >/dev/null 2>&1; then \
		kubectl -n "$(NAMESPACE)" scale "statefulset/$(SVC)" --replicas=1; \
		kubectl -n "$(NAMESPACE)" rollout status "statefulset/$(SVC)" --timeout=300s; \
	else \
		echo "Erro: deployment ou statefulset '$(SVC)' não encontrado no namespace $(NAMESPACE)."; exit 1; \
	fi

scale: ## Escala um serviço em execução para N réplicas (ex: make scale SVC=kernel REPLICAS=3)
	@if [ -z "$(SVC)" ]; then echo "Erro: informe SVC=<nome> (ex: make scale SVC=kernel REPLICAS=3)"; exit 1; fi
	@if [ "$(origin REPLICAS)" = "file" ]; then echo "Erro: informe REPLICAS=<n> (ex: make scale SVC=$(SVC) REPLICAS=3)"; exit 1; fi
	@if ! printf '%s' "$(REPLICAS)" | grep -Eq '^[0-9]+$$'; then echo "Erro: REPLICAS deve ser um inteiro >= 0 (recebido: '$(REPLICAS)')"; exit 1; fi
	@if [ "$(SVC)" = "postgres" ] || [ "$(SVC)" = "rabbitmq" ] || [ "$(SVC)" = "redis" ]; then \
		if [ "$(REPLICAS)" -gt 1 ]; then \
			echo "Erro: '$(SVC)' roda em modo standalone e não suporta mais de 1 réplica."; exit 1; \
		fi; \
	fi
	@if kubectl -n "$(NAMESPACE)" get deployment "$(SVC)" >/dev/null 2>&1; then \
		kubectl -n "$(NAMESPACE)" scale "deployment/$(SVC)" --replicas="$(REPLICAS)"; \
		if [ "$(REPLICAS)" = "0" ]; then \
			kubectl -n "$(NAMESPACE)" wait --for=delete pod -l "app=$(SVC)" --timeout=60s || true; \
		else \
			kubectl -n "$(NAMESPACE)" rollout status "deployment/$(SVC)" --timeout=300s; \
		fi; \
	elif kubectl -n "$(NAMESPACE)" get statefulset "$(SVC)" >/dev/null 2>&1; then \
		kubectl -n "$(NAMESPACE)" scale "statefulset/$(SVC)" --replicas="$(REPLICAS)"; \
		if [ "$(REPLICAS)" = "0" ]; then \
			kubectl -n "$(NAMESPACE)" wait --for=delete pod -l "app=$(SVC)" --timeout=60s || true; \
		else \
			kubectl -n "$(NAMESPACE)" rollout status "statefulset/$(SVC)" --timeout=300s; \
		fi; \
	else \
		echo "Erro: deployment ou statefulset '$(SVC)' não encontrado no namespace $(NAMESPACE)."; exit 1; \
	fi

finish: ## Derruba todos os pods de um serviço (ou N pods se N=<n> for informado, ex: make finish SVC=frontend N=1)
	@if [ -z "$(SVC)" ]; then echo "Erro: informe SVC=<nome> (ex: make finish SVC=notes)"; exit 1; fi
	@if [ -n "$(N)" ] && ! printf '%s' "$(N)" | grep -Eq '^[1-9][0-9]*$$'; then \
		echo "Erro: N deve ser um inteiro >= 1 (recebido: '$(N)')"; exit 1; \
	fi
	@kind=""; \
	if kubectl -n "$(NAMESPACE)" get deployment "$(SVC)" >/dev/null 2>&1; then \
		kind="deployment"; \
	elif kubectl -n "$(NAMESPACE)" get statefulset "$(SVC)" >/dev/null 2>&1; then \
		kind="statefulset"; \
	else \
		echo "Erro: deployment ou statefulset '$(SVC)' não encontrado no namespace $(NAMESPACE)."; exit 1; \
	fi; \
	if [ -z "$(N)" ]; then \
		target=0; \
	else \
		current=$$(kubectl -n "$(NAMESPACE)" get "$$kind/$(SVC)" -o jsonpath='{.spec.replicas}'); \
		current=$${current:-0}; \
		drop="$(if $(N),$(N),0)"; \
		target=$$((current - drop)); \
		[ "$$target" -lt 0 ] && target=0; \
		echo "==> Reduzindo $$kind/$(SVC) de $$current para $$target réplica(s)..."; \
	fi; \
	kubectl -n "$(NAMESPACE)" scale "$$kind/$(SVC)" --replicas="$$target"; \
	if [ "$$target" -eq 0 ]; then \
		kubectl -n "$(NAMESPACE)" wait --for=delete pod -l "app=$(SVC)" --timeout=60s || true; \
	else \
		kubectl -n "$(NAMESPACE)" rollout status "$$kind/$(SVC)" --timeout=300s; \
	fi

kill: ## Deleta pods de um serviço para testar auto-recuperação (opcional: N=<n>, ex: make kill SVC=postgres N=1)
	@if [ -z "$(SVC)" ]; then echo "Erro: informe SVC=<nome> (ex: make kill SVC=postgres)"; exit 1; fi
	@if [ -n "$(N)" ] && ! printf '%s' "$(N)" | grep -Eq '^[1-9][0-9]*$$'; then \
		echo "Erro: N deve ser um inteiro >= 1 (recebido: '$(N)')"; exit 1; \
	fi
	@targets=$$(kubectl -n "$(NAMESPACE)" get pods -l "app=$(SVC)" -o name); \
	if [ -z "$$targets" ]; then \
		echo "Erro: nenhum pod encontrado para 'app=$(SVC)' no namespace $(NAMESPACE)."; exit 1; \
	fi; \
	if [ -n "$(N)" ]; then \
		targets=$$(printf '%s\n' "$$targets" | head -n "$(N)"); \
	fi; \
	count=$$(printf '%s\n' "$$targets" | wc -l | tr -d ' '); \
	echo "==> Deletando $$count pod(s) de $(SVC)..."; \
	kubectl -n "$(NAMESPACE)" delete $$targets

status: ## Lista pods e services do namespace abacachat
	kubectl -n "$(NAMESPACE)" get pods,svc -o wide

watch: ## Acompanha os pods em tempo real (opcional: SVC=<nome>, ex: make watch SVC=postgres)
	@if [ -n "$(SVC)" ]; then \
		kubectl -n "$(NAMESPACE)" get pods -l "app=$(SVC)" -w; \
	else \
		kubectl -n "$(NAMESPACE)" get pods -w; \
	fi

logs: ## Acompanha logs de um serviço (ex: make logs SVC=gateway)
	@if [ -z "$(SVC)" ]; then echo "Erro: informe SVC=<nome> (ex: make logs SVC=gateway)"; exit 1; fi
	kubectl -n "$(NAMESPACE)" logs -f "deploy/$(SVC)"

port-forward: ## Fallback de port-forward manual caso o cluster não use extraPortMappings
	kubectl -n "$(NAMESPACE)" port-forward svc/gateway 3030:3030

seed: ## Popula o sistema via API (usuários, notas, comunidades, posts, enquetes e threads)
	python3 scripts/seed.py --url "$(SEED_URL)" --password "$(SEED_PASSWORD)"

down: ## Remove os recursos do Kubernetes mantendo o cluster e PVCs
	kubectl delete -k "$(OVERLAY)" --ignore-not-found

destroy: ## Remove o cluster kind por completo
	kind delete cluster --name "$(CLUSTER_NAME)"
