// Scan trigger + status. Runs synchronously and (after success) rebuilds
// OPEN recommendations for the account.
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

// POST /api/scan/:accountId — start (and await) a scan.
router.post('/:accountId', async (req, res, next) => {
  try {
    const accountId = Number(req.params.accountId);
    const scan = await runScan(accountId);
    const recCount = await rebuildRecommendations(accountId);
    res.json({ scan, recommendationsEvaluated: recCount });
  } catch (err) { next(err); }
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
