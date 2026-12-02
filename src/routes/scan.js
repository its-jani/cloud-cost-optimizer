// Scan trigger + status. Starts scans asynchronously (202 Accepted), rebuilds
// OPEN recommendations upon completion, and exposes a status polling endpoint.
const express = require('express');
const prisma = require('../config/prisma');
const { runScan } = require('../services/scanner');
const { evaluateAll } = require('../services/recommendations');

const router = express.Router();

async function rebuildRecommendations(accountId) {
  const resources = await prisma.resource.findMany({
    where: { accountId },
    include: { ec2: true, ebs: true, eip: true, s3: true, iam: true },
  });
  const found = evaluateAll(resources);

  // Reset OPEN recommendations (keep APPLIED / DISMISSED history), then upsert.
  await prisma.recommendation.deleteMany({
    where: { accountId, status: 'OPEN', resourceId: { notIn: found.map((f) => f.resourceId) } },
  });
  for (const r of found) {
    await prisma.recommendation.upsert({
      where: { resourceId_issueCode: { resourceId: r.resourceId, issueCode: r.issueCode } },
      update: { severity: r.severity, title: r.title, detail: r.detail, estimatedMonthlySaving: r.saving, status: 'OPEN' },
      create: {
        resourceId: r.resourceId, accountId,
        issueCode: r.issueCode, severity: r.severity,
        title: r.title, detail: r.detail, estimatedMonthlySaving: r.saving,
      },
    });
  }
  return found.length;
}

async function startScan(rawAccountId, res, next) {
  try {
    const accountId = Number(rawAccountId);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      return res.status(400).json({ error: 'valid accountId is required' });
    }

    const account = await prisma.awsAccount.findUnique({ where: { id: accountId } });
    if (!account) {
      return res.status(404).json({ error: 'account not found' });
    }

    const scan = await prisma.scanRun.create({
      data: { accountId, status: 'RUNNING' },
    });

    // Execute scan asynchronously in the background without blocking the 202 response.
    Promise.resolve()
      .then(() => runScan(accountId, scan.id, {
        onBeforeComplete: () => rebuildRecommendations(accountId),
      }))
      .catch(async (err) => {
        console.error(`[scan] background scan ${scan.id} failed:`, err);
        if (!err?._scanMarkedFailed) {
          await prisma.scanRun.update({
            where: { id: scan.id },
            data: {
              status: 'FAILED',
              finishedAt: new Date(),
              error: String(err?.message || err),
            },
          }).catch((updateErr) => {
            console.error(`[scan] failed to mark scan ${scan.id} as FAILED:`, updateErr);
          });
        }
      });

    return res.status(202).json({ scanRunId: scan.id, status: scan.status });
  } catch (err) {
    return next(err);
  }
}

// POST /api/scan — start a scan asynchronously (accountId in body).
router.post('/', (req, res, next) => startScan(req.body?.accountId, res, next));

// POST /api/scan/:accountId — start a scan asynchronously (accountId in path).
router.post('/:accountId', (req, res, next) => startScan(req.params.accountId, res, next));

// GET /api/scan/:id/status — poll status of a ScanRun.
router.get('/:id/status', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'valid scanRunId is required' });
    }

    const scan = await prisma.scanRun.findUnique({
      where: { id },
      include: { regions: true },
    });
    if (!scan) {
      return res.status(404).json({ error: 'scan run not found' });
    }

    return res.json({
      scanRunId: scan.id,
      id: scan.id,
      accountId: scan.accountId,
      status: scan.status,
      startedAt: scan.startedAt,
      finishedAt: scan.finishedAt,
      error: scan.error,
      resourcesSeen: scan.resourcesSeen,
      actualMonthlySpend: scan.actualMonthlySpend,
      regions: scan.regions,
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/scan/:accountId/runs — recent scans.
router.get('/:accountId/runs', async (req, res, next) => {
  try {
    const runs = await prisma.scanRun.findMany({
      where: { accountId: Number(req.params.accountId) },
      orderBy: { startedAt: 'desc' },
      take: 20,
      include: { regions: true },
    });
    res.json({ runs });
  } catch (err) { next(err); }
});

module.exports = router;
module.exports.rebuildRecommendations = rebuildRecommendations;
