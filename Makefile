CLUSTER_NAME ?= abacachat
NAMESPACE    ?= abacachat
OVERLAY      ?= k8s/overlays/kind
KIND_CONFIG  ?= k8s/kind-config.yaml
JOBS         ?= 4
SEED_URL     ?= http://localhost:3030
SEED_PASSWORD ?= Abaca@123

SERVICES ?= gateway user audit authentication notes notification recommendation kernel topics reactions frontend
TARGET_SERVICES := $(if $(SVC),$(SVC),$(SERVICES))

.PHONY: help up cluster-up build load deploy ensure-dbs restart status logs port-forward seed down destroy

help: ## Mostra os comandos disponíveis
	@echo "Comandos disponíveis:"
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  make %-15s %s\n", $$1, $$2}'
	@echo ""
	@echo "Variáveis úteis:"
	@echo "  SVC=<nome>   Aplica build/load/restart/logs apenas em um serviço (ex: make restart SVC=gateway)"
	@echo "  JOBS=4       Número de builds Docker em paralelo (padrão: 4)"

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

deploy: ## Aplica os manifestos Kustomize e aguarda todos os rollouts
	kubectl apply -k "$(OVERLAY)"
	kubectl -n "$(NAMESPACE)" rollout status statefulset/postgres --timeout=180s
	$(MAKE) ensure-dbs
	kubectl -n "$(NAMESPACE)" rollout status statefulset/rabbitmq --timeout=300s
	kubectl -n "$(NAMESPACE)" rollout status deployment/redis --timeout=180s
	@for svc in $(SERVICES); do \
		kubectl -n "$(NAMESPACE)" rollout status "deployment/$$svc" --timeout=300s || exit 1; \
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

status: ## Lista pods e services do namespace abacachat
	kubectl -n "$(NAMESPACE)" get pods,svc -o wide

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
