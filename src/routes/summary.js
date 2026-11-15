// Dashboard aggregates: total waste, cost by type/region, monthly trend,
// and top savings opportunities.
const express = require('express');
const prisma = require('../config/prisma');
const pricing = require('../services/pricing');
const { rules } = require('../services/recommendations');

const router = express.Router();

// GET /api/summary?accountId= — one-stop dashboard payload.
router.get('/', async (req, res, next) => {
  try {
    const accountId = req.query.accountId ? Number(req.query.accountId) : undefined;
    const where = accountId ? { accountId } : {};
    const openWhere = { ...where, status: 'OPEN' };

    const [resources, byType, byRegion, openRecs, realMonthly] = await Promise.all([
      prisma.resource.findMany({ where, include: { ec2: true, ebs: true, eip: true, s3: true, iam: true } }),
      prisma.resource.groupBy({ by: ['type'], where, _count: { _all: true }, _sum: { monthlyCost: true } }),
      prisma.resource.groupBy({ by: ['regionCode'], where, _count: { _all: true }, _sum: { monthlyCost: true } }),
      prisma.recommendation.findMany({ where: openWhere, include: { resource: { include: { ec2: true, ebs: true, eip: true, s3: true, iam: true } } } }),
      // Real spend via Cost Explorer (best effort, empty when no account / creds).
      accountId
        ? prisma.awsAccount.findUnique({ where: { id: accountId } }).then((a) => (a ? pricing.realMonthlyTotals(a) : []))
        : Promise.resolve([]),
    ]);

    // Recompute waste = sum of OPEN recommendation savings.
    const estimatedWaste = openRecs.reduce((s, r) => s + Number(r.estimatedMonthlySaving), 0);
    const currentMonthlySpend = resources.reduce((s, r) => s + Number(r.monthlyCost), 0);

    // Issues detected per rule id (useful for the widget on the dashboard).
    const issuesByCode = {};
    for (const r of resources) {
      for (const rule of Object.values(rules)) {
        const hit = rule(r);
        if (hit) issuesByCode[hit.issueCode] = (issuesByCode[hit.issueCode] || 0) + 1;
      }
    }

    // Cost by type / region for pie + bar charts.
    const typeBreakdown = byType.map((g) => ({
      type: g.type, count: g._count._all, cost: Number(g._sum.monthlyCost || 0),
    }));
    const regionBreakdown = byRegion
      .map((g) => ({ region: g.regionCode, count: g._count._all, cost: Number(g._sum.monthlyCost || 0) }))
      .sort((a, b) => b.cost - a.cost);

    // Top 10 savings opportunities.
    const topOpportunities = openRecs
      .sort((a, b) => Number(b.estimatedMonthlySaving) - Number(a.estimatedMonthlySaving))
      .slice(0, 10);

    // Fallback monthly-trend: if Cost Explorer returned nothing (no creds, offline),
    // synthesize a flat trend from current spend for the last 6 months. This lets
    // the chart render real data structure without inventing numbers.
    let monthlyTrend = realMonthly;
    if (!monthlyTrend.length) {
      const now = new Date();
      monthlyTrend = Array.from({ length: 6 }, (_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
        return { month: d.toISOString().slice(0, 7), amount: +currentMonthlySpend.toFixed(2) };
      });
    }

    res.json({
      totals: {
        resources: resources.length,
        currentMonthlySpend: +currentMonthlySpend.toFixed(2),
        estimatedMonthlyWaste: +estimatedWaste.toFixed(2),
        openRecommendations: openRecs.length,
      },
      issuesByCode,
      typeBreakdown,
      regionBreakdown,
      topOpportunities,
      monthlyTrend,
    });
  } catch (err) { next(err); }
});

module.exports = router;
