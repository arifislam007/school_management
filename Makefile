# Docker Compose shortcuts. On Windows without `make`, use the matching `pnpm dc:*` scripts.
COMPOSE = docker compose -f infra/docker-compose.yml --env-file .env

.PHONY: up down build logs ps migrate seed test dev db

up:            ## Build and start everything (http://localhost:8080)
	$(COMPOSE) up -d --build

down:          ## Stop everything (data is kept in volumes)
	$(COMPOSE) down

build:
	$(COMPOSE) build

logs:          ## make logs s=api
	$(COMPOSE) logs -f $(s)

ps:
	$(COMPOSE) ps

migrate:       ## Apply database migrations in the running API container
	$(COMPOSE) exec api ./node_modules/.bin/prisma migrate deploy

seed:          ## Re-run the (idempotent) seed
	$(COMPOSE) exec api ./node_modules/.bin/ts-node --transpile-only prisma/seed.ts

test:
	pnpm test

db:            ## Start only PostgreSQL, for local development with `pnpm dev`
	$(COMPOSE) -f infra/docker-compose.dev.yml up -d postgres

dev: db
	pnpm dev
