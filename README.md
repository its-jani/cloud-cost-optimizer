# Cloud Cost Optimizer

![CI](https://github.com/its-jani/cloud-cost-optimizer/actions/workflows/ci.yml/badge.svg)

A non-custodial AWS cost visibility and optimization tool. It connects to customer AWS accounts via cross-account `sts:AssumeRole` (External ID), scans resources, estimates monthly waste, and surfaces actionable recommendations.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design details: STS AssumeRole + ExternalId trust flow, async HTTP 202 scanning and backoff, 3NF data model, FinOps scoring rules, and REST endpoints.

## Architecture Overview

- **Frontend (`frontend/`)** — React + Vite SPA (Tailwind). Talks to the API via `/api`. Built as static assets and served by Nginx in production (`frontend/nginx.conf` also reverse-proxies `/api` to the backend service).
- **Backend (`src/`)** — Node.js/Express API (Prisma ORM). Key routes: `/api/auth` (connect/list/remove accounts), `/api/scan` (trigger + poll status), `/api/resources`, `/api/recommendations`, `/api/summary`, `/api/export` (CSV), `/api/health`.
- **Data** — PostgreSQL (Prisma schema in `prisma/schema.prisma`). Scans run asynchronously (202 + polling) and rebuild OPEN recommendations on completion.
- **AWS access** — Non-custodial: the backend assumes a read-only role in the target account using an External ID. Target-account role template: `infra/terraform/target-account-role/`.
- **Platform hosting (`infra/terraform/platform/`)** — AWS Terraform stack: VPC (2 AZs, public + private subnets, NAT), RDS PostgreSQL 16 (private, encrypted), ECR (backend/frontend), ECS Fargate cluster + 2 services behind an ALB. ALB routes `/api/*` -> backend target group (port 5000, health `/api/health`) and `/*` -> frontend Nginx target group (port 80). DB credentials are stored in Secrets Manager and injected as `DATABASE_URL`. ECS services use deployment circuit breaker with rollback; the backend task role has `sts:AssumeRole` permission for customer roles.

## Local Development

### One-command local stack (Docker)

Requires Docker with Compose. The stack uses placeholder demo credentials from `.env.example` by default; no real credentials are needed.

```bash
docker compose up --build
```

- Frontend (Nginx): http://localhost:3000
- Backend API: http://localhost:5000/api/health
- PostgreSQL 16: localhost:5432 (schema migrations applied on first start with a fresh volume)

### Prerequisites
- Node.js 20+
- PostgreSQL (or a reachable `DATABASE_URL`)

### Backend
```bash
cp .env.example .env   # set DATABASE_URL
npm ci
npm run setup          # prisma generate + migrate + seed
npm run dev            # http://localhost:5000
```

### Frontend
```bash
cd frontend
npm ci
npm run dev            # Vite dev server (proxies /api per local config)
```

### Tests / checks
```bash
npm test               # node --test (backend unit tests)
npx prisma validate
cd frontend && npm run build
```

## Terraform Deployment Guide

There are two Terraform modules:

1. `infra/terraform/target-account-role` — deployed in the **customer/target AWS account**. Creates the read-only IAM role trusted by the scanner account (External ID guarded).
2. `infra/terraform/platform` — deployed in the **platform/scanner AWS account**. Provisions the hosting stack (VPC, RDS, ALB, ECR, ECS Fargate, IAM, logs, secrets).

### 1) Provision platform infrastructure

```bash
cd infra/terraform/platform
terraform init
terraform plan
terraform apply
```

Note the outputs (`ecr_backend_repository_url`, `ecr_frontend_repository_url`, `alb_url`, `backend_task_role_arn`).

### 2) Bootstrap ECR images before ECS services stabilize (important)

The ECS services reference images in ECR. On a fresh stack the repositories exist but contain no images, so tasks cannot start until images are pushed. Bootstrap order:

1. Run `terraform apply` (creates ECR repos, RDS, ALB, ECS cluster/services, etc.). ECS services may not reach steady state yet because the image tags do not exist.
2. Authenticate Docker to ECR and push both images (use the ECR repo URL outputs; tag must match `backend_image_tag` / `frontend_image_tag`, default `latest`):

```bash
aws ecr get-login-password --region <region> | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com

# backend (repo root Dockerfile)
docker build -t <ecr_backend_repository_url>:latest .
docker push <ecr_backend_repository_url>:latest

# frontend
docker build -t <ecr_frontend_repository_url>:latest -f frontend/Dockerfile .
docker push <ecr_frontend_repository_url>:latest
```

3. Force a new deployment so ECS pulls the pushed images (or re-run `terraform apply`):

```bash
aws ecs update-service --cluster <cluster> --service <backend_service_name> --force-new-deployment
aws ecs update-service --cluster <cluster> --service <frontend_service_name> --force-new-deployment
```

Once images are present, the services stabilize behind the ALB (`/api/health` must return 200).

### 3) Onboard a target account

Deploy `infra/terraform/target-account-role` in the target account (or use the IAM trust policy shown in the app's Settings page). Trust the platform scanner account / backend task role as appropriate for your setup, and supply the generated External ID when connecting the account in the UI.

## CI/CD

GitHub Actions (`.github/workflows/ci.yml`) runs on pushes to `main` and all pull requests with parallel jobs:

- **backend-test** — Node 20, `npm ci`, `npx prisma validate`, `npm test`
- **frontend-build** — Node 20, `npm ci && npm run build` in `frontend/`
- **terraform-validate** — `terraform fmt -check -recursive` + `terraform init -backend=false` + `terraform validate` for `infra/terraform/target-account-role` and `infra/terraform/platform`
- **docker-build** — Docker Buildx builds root backend `Dockerfile` and `frontend/Dockerfile` (no push)