// CSV + executive reporting exports. CSV output is streamed in id-ordered
// pages so large inventories never sit fully in memory.
const express = require('express');
const prisma = require('../config/prisma');

const router = express.Router();

const PAGE_SIZE = 500;
const CSV_HEADERS = [
  'ResourceId', 'Type', 'Region', 'MonthlyCost',
  'PotentialSavings', 'RuleCode', 'Severity', 'Status',
];

const SEVERITY_RANK = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };

// RFC 4180: quote fields containing comma, quote, CR or LF; double inner quotes.
function csvField(value) {
  const text = value == null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvRow(values) {
  return `${values.map(csvField).join(',')}\r\n`;
}

function parseAccountId(value) {
  if (value == null || value === '') return null;
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function* paginate(delegate, args) {
  let cursor = null;
  while (true) {
    const rows = await delegate.findMany({
      ...args,
      take: PAGE_SIZE,
      ...(cursor === null ? {} : { cursor: { id: cursor }, skip: 1 }),
      orderBy: { id: 'asc' },
    });
    if (!rows.length) return;
    yield rows;
    if (rows.length < PAGE_SIZE) return;
    cursor = rows[rows.length - 1].id;
  }
}

async function writeCsv(res, filename, headers, pages, toRow) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.write(csvRow(headers));
  for await (const page of pages) {
    for (const row of page) res.write(csvRow(toRow(row)));
  }
  res.end();
}

function highestSeverity(severities) {
  return severities.reduce((best, value) => {
    const current = String(value || '').toUpperCase();
    return (SEVERITY_RANK[current] || 0) > (SEVERITY_RANK[best] || 0) ? current : best;
  }, '');
}

function recommendationRow(rec) {
  return [
    rec.resource?.resourceId,
    rec.resource?.type,
    rec.resource?.regionCode,
    rec.resource?.monthlyCost,
    rec.estimatedMonthlySaving,
    rec.issueCode,
    rec.severity,
    rec.status,
  ];
}

function inventoryRow(resource) {
  const recs = resource.recs || [];
  const potentialSavings = recs.reduce(
    (sum, rec) => sum + Number(rec.estimatedMonthlySaving || 0),
    0,
  );
  return [
    resource.resourceId,
    resource.type,
    resource.regionCode,
    resource.monthlyCost,
    +potentialSavings.toFixed(4),
    recs.map((rec) => rec.issueCode).join('|'),
    highestSeverity(recs.map((rec) => rec.severity)),
    recs.length ? 'OPEN' : 'NONE',
  ];
}

function handleStreamError(res, next, err) {
  if (res.headersSent) return res.destroy(err);
  return next(err);
}

// GET /api/export/recommendations.csv?accountId=&status=&severity=
router.get('/recommendations.csv', async (req, res, next) => {
  try {
    const where = {};
    const accountId = parseAccountId(req.query.accountId);
    if (accountId) where.accountId = accountId;
    if (req.query.status) where.status = req.query.status;
    if (req.query.severity) where.severity = req.query.severity;

    const pages = paginate(prisma.recommendation, {
      where,
      include: {
        resource: { select: { resourceId: true, type: true, regionCode: true, monthlyCost: true } },
      },
    });
    await writeCsv(res, 'recommendations.csv', CSV_HEADERS, pages, recommendationRow);
  } catch (err) {
    handleStreamError(res, next, err);
  }
});

// GET /api/export/inventory.csv?accountId=
router.get('/inventory.csv', async (req, res, next) => {
  try {
    const where = {};
    const accountId = parseAccountId(req.query.accountId);
    if (accountId) where.accountId = accountId;

    const pages = paginate(prisma.resource, {
      where,
      include: {
        recs: {
          where: { status: 'OPEN' },
          select: { issueCode: true, severity: true, estimatedMonthlySaving: true },
        },
      },
    });
    await writeCsv(res, 'inventory.csv', CSV_HEADERS, pages, inventoryRow);
  } catch (err) {
    handleStreamError(res, next, err);
  }
});

// GET /api/export/executive-summary?accountId=
router.get('/executive-summary', async (req, res, next) => {
  try {
    const accountId = parseAccountId(req.query.accountId);
    const where = accountId ? { accountId } : {};
    const openWhere = { ...where, status: 'OPEN' };

    const [resources, openRecs, byRegion] = await Promise.all([
      prisma.resource.findMany({
        where,
        select: { id: true, monthlyCost: true, regionCode: true },
      }),
      prisma.recommendation.findMany({
        where: openWhere,
        orderBy: { estimatedMonthlySaving: 'desc' },
        include: {
          resource: { select: { resourceId: true, type: true, regionCode: true, monthlyCost: true } },
          account: { select: { accountAlias: true } },
        },
      }),
      prisma.resource.groupBy({
        by: ['regionCode'],
        where,
        _count: { _all: true },
        _sum: { monthlyCost: true },
      }),
    ]);

    const totalMonthlySpend = resources.reduce((sum, r) => sum + Number(r.monthlyCost || 0), 0);
    const estimatedMonthlyWaste = openRecs.reduce(
      (sum, rec) => sum + Number(rec.estimatedMonthlySaving || 0),
      0,
    );

    const savingByRegion = new Map();
    for (const rec of openRecs) {
      const region = rec.resource?.regionCode || 'global';
      savingByRegion.set(region, (savingByRegion.get(region) || 0) + Number(rec.estimatedMonthlySaving || 0));
    }

    const regionalSpend = byRegion
      .map((group) => {
        const monthlySpend = Number(group._sum.monthlyCost || 0);
        const monthlySaving = savingByRegion.get(group.regionCode) || 0;
        return {
          region: group.regionCode,
          resourceCount: group._count._all,
          monthlySpend: +monthlySpend.toFixed(2),
          estimatedMonthlySaving: +monthlySaving.toFixed(2),
          savingsPercent: monthlySpend > 0 ? +((monthlySaving / monthlySpend) * 100).toFixed(2) : 0,
        };
      })
      .sort((a, b) => b.monthlySpend - a.monthlySpend);

    const topOpportunities = openRecs.slice(0, 5).map((rec) => {
      const monthlySaving = Number(rec.estimatedMonthlySaving || 0);
      return {
        recommendationId: rec.id,
        title: rec.title,
        ruleCode: rec.issueCode,
        severity: rec.severity,
        resourceId: rec.resource?.resourceId,
        type: rec.resource?.type,
        region: rec.resource?.regionCode,
        account: rec.account?.accountAlias,
        monthlySaving: +monthlySaving.toFixed(2),
        annualSaving: +(monthlySaving * 12).toFixed(2),
      };
    });

    res.json({
      generatedAt: new Date().toISOString(),
      scope: { accountId: accountId || null },
      kpis: {
        resourceCount: resources.length,
        totalMonthlySpend: +totalMonthlySpend.toFixed(2),
        estimatedMonthlyWaste: +estimatedMonthlyWaste.toFixed(2),
        projectedAnnualSavings: +(estimatedMonthlyWaste * 12).toFixed(2),
        savingsOpportunityPercent: totalMonthlySpend > 0
          ? +((estimatedMonthlyWaste / totalMonthlySpend) * 100).toFixed(2)
          : 0,
        openRecommendations: openRecs.length,
      },
      topOpportunities,
      regionalSpend,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports.csvField = csvField;
