-- Initial schema migration. Column types align exactly with prisma/schema.prisma.
-- Hand-written so the project can bootstrap without relying on the Prisma CLI
-- (v8 RC has a redesigned surface; v6 stable also works).

CREATE TYPE "ResourceType" AS ENUM ('EC2_INSTANCE','EBS_VOLUME','EIP','S3_BUCKET','IAM_USER');
CREATE TYPE "IssueCode"    AS ENUM ('IDLE_EC2','UNATTACHED_EBS','UNUSED_EIP','STALE_ACCESS_KEY','OVERSIZED_EC2','S3_NO_LIFECYCLE');
CREATE TYPE "ScanStatus"   AS ENUM ('PENDING','RUNNING','COMPLETED','FAILED');
CREATE TYPE "RecStatus"    AS ENUM ('OPEN','APPLIED','DISMISSED');

CREATE TABLE "aws_accounts" (
  "id"           SERIAL PRIMARY KEY,
  "accountAlias" TEXT NOT NULL UNIQUE,
  "accountId"    TEXT NOT NULL,
  "roleArn"      TEXT NOT NULL,
  "externalId"   TEXT NOT NULL,
  "regionFilter" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "createdAt"    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt"    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "regions" (
  "code"        TEXT PRIMARY KEY,
  "locality"    TEXT NOT NULL,
  "optInStatus" TEXT NOT NULL DEFAULT 'enabled'
);

CREATE TABLE "scan_runs" (
  "id"            SERIAL PRIMARY KEY,
  "accountId"     INTEGER NOT NULL REFERENCES "aws_accounts"("id") ON DELETE CASCADE,
  "status"        "ScanStatus" NOT NULL DEFAULT 'PENDING',
  "startedAt"     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "finishedAt"    TIMESTAMPTZ,
  "error"         TEXT,
  "resourcesSeen" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "scan_runs_accountId_startedAt_idx" ON "scan_runs"("accountId","startedAt");

CREATE TABLE "scan_regions" (
  "scanId"     INTEGER NOT NULL REFERENCES "scan_runs"("id") ON DELETE CASCADE,
  "regionCode" TEXT    NOT NULL REFERENCES "regions"("code") ON DELETE CASCADE,
  PRIMARY KEY ("scanId","regionCode")
);

CREATE TABLE "resources" (
  "id"          SERIAL PRIMARY KEY,
  "resourceId"  TEXT NOT NULL,
  "type"        "ResourceType" NOT NULL,
  "regionCode"  TEXT NOT NULL DEFAULT 'global',
  "accountId"   INTEGER NOT NULL REFERENCES "aws_accounts"("id") ON DELETE CASCADE,
  "scanId"      INTEGER REFERENCES "scan_runs"("id") ON DELETE SET NULL,
  "launchTime"  TIMESTAMPTZ,
  "monthlyCost" DECIMAL(12,4) NOT NULL DEFAULT 0,
  "firstSeenAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt"   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "dismissed"   BOOLEAN NOT NULL DEFAULT false,
  UNIQUE ("accountId","type","resourceId","regionCode")
);
CREATE INDEX "resources_accountId_type_idx" ON "resources"("accountId","type");

CREATE TABLE "ec2_details" (
  "resourceId" INTEGER PRIMARY KEY REFERENCES "resources"("id") ON DELETE CASCADE,
  "instanceType" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "cpuAvgPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "monitoringAvailable" BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE "ebs_details" (
  "resourceId" INTEGER PRIMARY KEY REFERENCES "resources"("id") ON DELETE CASCADE,
  "volumeType" TEXT NOT NULL,
  "sizeGb" INTEGER NOT NULL,
  "state" TEXT NOT NULL,
  "attachedTo" TEXT
);

CREATE TABLE "eip_details" (
  "resourceId" INTEGER PRIMARY KEY REFERENCES "resources"("id") ON DELETE CASCADE,
  "publicIp" TEXT NOT NULL,
  "associated" BOOLEAN NOT NULL
);

CREATE TABLE "s3_details" (
  "resourceId" INTEGER PRIMARY KEY REFERENCES "resources"("id") ON DELETE CASCADE,
  "storageClass" TEXT NOT NULL,
  "sizeBytes" DECIMAL(20,0) NOT NULL DEFAULT 0,
  "objectCount" DECIMAL(20,0) NOT NULL DEFAULT 0,
  "hasLifecycle" BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE "iam_details" (
  "resourceId" INTEGER PRIMARY KEY REFERENCES "resources"("id") ON DELETE CASCADE,
  "userName" TEXT NOT NULL,
  "accessKeyAgeDays" INTEGER NOT NULL DEFAULT 0,
  "keyCount" INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE "recommendations" (
  "id" SERIAL PRIMARY KEY,
  "issueCode" "IssueCode" NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'medium',
  "title" TEXT NOT NULL,
  "detail" TEXT NOT NULL,
  "estimatedMonthlySaving" DECIMAL(12,4) NOT NULL DEFAULT 0,
  "status" "RecStatus" NOT NULL DEFAULT 'OPEN',
  "resourceId" INTEGER NOT NULL REFERENCES "resources"("id") ON DELETE CASCADE,
  "accountId"  INTEGER NOT NULL REFERENCES "aws_accounts"("id") ON DELETE CASCADE,
  "createdAt"  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("resourceId","issueCode")
);
CREATE INDEX "recommendations_accountId_status_idx" ON "recommendations"("accountId","status");

CREATE TABLE "pricing_rules" (
  "id" SERIAL PRIMARY KEY,
  "type" "ResourceType" NOT NULL,
  "key" TEXT NOT NULL,
  "regionCode" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "unitPrice" DECIMAL(10,6) NOT NULL,
  "note" TEXT,
  UNIQUE ("type","key","regionCode")
);
