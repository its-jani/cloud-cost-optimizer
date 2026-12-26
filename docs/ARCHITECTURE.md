# Architecture

Cloud Cost Optimizer is a non-custodial AWS cost visibility and optimization tool. The Express/Prisma backend reads customer AWS accounts via cross-account IAM roles, estimates monthly spend and waste, and serves a React SPA through Nginx.

## 1. Non-Custodial Cross-Account Access (STS AssumeRole + ExternalId)

The platform never stores customer AWS access keys. Access is delegated per account with a read-only IAM role in the customer account and short-lived STS credentials in the platform.

**Trust setup (customer account):**

- `infra/terraform/target-account-role` creates an IAM role whose trust policy allows `sts:AssumeRole` from the scanner account (`arn:aws:iam::<scanner-account-id>:root`).
- The trust policy requires `StringEquals` on `sts:ExternalId` matching the configured `external_id`. The ExternalId prevents confused-deputy issues when a role ARN is shared or guessed.
- The role's inline policy grants only read actions: `ec2:Describe*`, `cloudwatch:GetMetricStatistics`, `s3:ListAllMyBuckets` / `GetBucketLocation` / `GetBucketLifecycleConfiguration`, `iam:ListUsers` / `ListAccessKeys` / `GetAccessKeyLastUsed`, and `ce:GetCostAndUsage`.

**Platform side:**

- `infra/terraform/platform/iam.tf` gives the backend ECS task role permission to call `sts:AssumeRole` on customer roles following the `CloudCostOptimizerRead*` naming convention.
- On connect (`POST /api/auth/connect`), `verifyTrust()` calls `AssumeRole` with the supplied role ARN and ExternalId, then calls `GetCallerIdentity` with the temporary credentials to confirm the target account ID. Only then is the account persisted.
- During scans, `getSessionCredentials()` assumes the role with a 1-hour session (`DurationSeconds: 3600`) and caches the temporary credentials in process memory, refreshing them when less than 5 minutes remain. No AWS mutations are performed against customer accounts; recommendations are advisory only.

## 2. Async Scanning: HTTP 202 State Machine and Backoff

Scans are long-running aggregates over every enabled region, so they are decoupled from the HTTP request.

**State machine (`ScanRun.status`, Prisma enum `ScanStatus`):**

```
PENDING -> RUNNING -> COMPLETED
                  \-> FAILED
```

1. `POST /api/scan` (body `{ accountId }`) or `POST /api/scan/:accountId` validates the account, creates a `ScanRun` with `status: RUNNING`, schedules `runScan()` on the event loop, and immediately returns `202 Accepted` with `{ scanRunId, status }`.
2. The background worker obtains STS credentials, resolves regions (`regionFilter` or all enabled non-Gov/non-China regions), records `ScanRegion` rows, and collects EC2, EBS, EIP, CloudWatch CPU, S3, and IAM data. Each resource is upserted with a calculated monthly cost and its type-specific 1:1 detail row.
3. Cost Explorer spend is fetched best-effort after resource upserts; failure leaves `actualMonthlySpend` NULL and does not fail the scan.
4. Before completion, OPEN recommendations are rebuilt: stale OPEN rows are deleted while `APPLIED`/`DISMISSED` history is preserved, and current findings are upserted by `(resourceId, issueCode)`.
5. Success sets `COMPLETED`, `finishedAt`, `resourcesSeen`, and reports `actualMonthlySpend`; any uncaught error sets `FAILED`, `finishedAt`, and `error`. The router's background `.catch()` is a final safety net.

Clients poll `GET /api/scan/:id/status` until the run reaches `COMPLETED` or `FAILED`.

**Retry and backoff (`src/config/aws.js`):**

- Every AWS SDK client is wrapped so `client.send()` retries throttling errors (`ThrottlingException`, `RequestLimitExceeded`) only.
- `withRetry` uses exponential backoff: `delay = min(10s, 200ms * 2^attempt)` with random jitter in `[0, 25% of delay]`, up to 4 retries (5 total attempts). Non-throttling errors fail immediately.

## 3. Data Model (3NF PostgreSQL + Prisma)

Schema: `prisma/schema.prisma`; migrations: `prisma/migrations/`.

- **`AwsAccount` (`aws_accounts`)** - one row per connected account (`accountAlias` unique, `accountId`, `roleArn`, `externalId`, `regionFilter[]`). Parent of resources, scans, and recommendations.
- **`Region`** - canonical region codes.
- **`ScanRun` (`scan_runs`)** - one scan execution (`status`, timestamps, `error`, `resourcesSeen`, nullable `actualMonthlySpend`). Linked to regions through **`ScanRegion`** (composite PK `(scanId, regionCode)`).
- **`Resource` (`resources`)** - shared attributes for every discovered resource (`resourceId`, `type`, `regionCode`, `accountId`, `scanId`, `launchTime`, `monthlyCost`, `dismissed`). Uniqueness is `(accountId, type, resourceId, regionCode)`; indexed by `(accountId, type)`.
- **1:1 detail tables** - type-specific attributes are separated to avoid nullable-column sprawl and transitive dependencies: `Ec2Detail`, `EbsDetail`, `EipDetail`, `S3Detail`, `IamDetail`, each keyed by `resourceId` referencing `Resource.id` with `ON DELETE CASCADE`.
- **`Recommendation` (`recommendations`)** - one finding per `(resourceId, issueCode)` (unique), with `severity`, `title`, `detail`, `estimatedMonthlySaving`, and status `OPEN | APPLIED | DISMISSED`. Indexed by `(accountId, status)`.
- **`PricingRule` (`pricing_rules`)** - admin-editable unit prices unique on `(type, key, regionCode)` (`*` = global default), used before hard-coded fallback rates.

Enums (`ResourceType`, `IssueCode`, `ScanStatus`, `RecStatus`) constrain valid values at the database level. The model is in third normal form: every non-key attribute depends on its table's key, type-specific fields live only in their detail tables, and relationships are expressed by foreign keys / junction tables rather than duplicated columns.

## 4. Dollar-Weighted FinOps Scoring Rules

Rules live in `src/services/recommendations.js` as pure functions over a resource. Severity is derived solely from the estimated monthly dollar saving:

| Monthly saving | Severity |
| --- | --- |
| >= $200 | CRITICAL |
| >= $50 | HIGH |
| >= $15 | MEDIUM |
| < $15 | LOW |

| Issue code | Trigger | Estimated monthly saving |
| --- | --- | --- |
| `IDLE_EC2` | Running EC2 with monitoring available and 7-day average CPU < 5% | Full `monthlyCost` |
| `OVERSIZED_EC2` | Running EC2 with monitoring available and 5% <= CPU < 20% | 50% of `monthlyCost` |
| `UNATTACHED_EBS` | EBS volume in `available` state | Full `monthlyCost` |
| `UNUSED_EIP` | Elastic IP not associated with an instance | Full `monthlyCost` (fallback $3.60/mo) |
| `STALE_ACCESS_KEY` | IAM user's oldest access key >= 90 days | $0 (security-only finding) |
| `S3_NO_LIFECYCLE` | STANDARD bucket >= 500 GB without lifecycle rules | 30% of `monthlyCost` (60% tiered × 50% discount) |

Costs come from `PricingRule` overrides when present, otherwise a hard-coded on-demand fallback rate table (730 hours/month). Dashboard waste is the sum of OPEN recommendation savings. When Cost Explorer is available, real billed spend and monthly trends replace/augment estimates.

## 5. Key REST API Endpoints

All routes are mounted under `/api`; errors return JSON `{ error, message }` via a central handler.

| Area | Method and path | Purpose |
| --- | --- | --- |
| Health | `GET /api/health` | Liveness check: `{ status, message, timestamp }` |
| Accounts | `POST /api/auth/connect` | Verify role trust via STS and upsert account |
| Accounts | `GET /api/auth/accounts` | List connected accounts (ExternalId omitted) |
| Accounts | `DELETE /api/auth/accounts/:id` | Remove a connected account |
| Scans | `POST /api/scan` or `POST /api/scan/:accountId` | Start async scan; returns `202` with `scanRunId` |
| Scans | `GET /api/scan/:id/status` | Poll scan status, region list, resources seen, spend |
| Scans | `GET /api/scan/:accountId/runs` | Recent scan runs for an account (latest 20) |
| Recommendations | `GET /api/recommendations?accountId=&status=&severity=&sort=` | List findings (sort by saving or severity) |
| Recommendations | `PATCH /api/recommendations/:id` | Transition status to `OPEN`, `APPLIED`, or `DISMISSED` |
| Recommendations | `POST /api/recommendations/:id/dismiss` | Convenience shortcut to dismiss |
| Export | `GET /api/export/recommendations.csv` | Streamed CSV of recommendations |
| Export | `GET /api/export/inventory.csv` | Streamed CSV of resources with open savings |
| Export | `GET /api/export/executive-summary` | JSON KPIs, top opportunities, regional spend |
| Supporting | `GET /api/resources`, `GET /api/summary` | Inventory and dashboard aggregates |

Note: the conceptual accounts and scans routes (`/api/accounts`, `/api/scans`) are implemented under `/api/auth/accounts` and `/api/scan` respectively; `/api/health`, `/api/recommendations`, and `/api/export` match directly.
