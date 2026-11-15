// Inventory listing with type / region / search filters.
const express = require('express');
const prisma = require('../config/prisma');

const router = express.Router();

// GET /api/resources?accountId=&type=&region=&q=&limit=&offset=
router.get('/', async (req, res, next) => {
  try {
    const { accountId, type, region, q } = req.query;
    const limit = Math.min(Number(req.query.limit) || 200, 1000);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const where = {};
    if (accountId) where.accountId = Number(accountId);
    if (type) where.type = type;
    if (region) where.regionCode = region;
    if (q) where.resourceId = { contains: q, mode: 'insensitive' };

    const [rows, total] = await Promise.all([
      prisma.resource.findMany({
        where, take: limit, skip: offset,
        orderBy: [{ monthlyCost: 'desc' }, { type: 'asc' }],
        include: { ec2: true, ebs: true, eip: true, s3: true, iam: true, account: { select: { accountAlias: true } } },
      }),
      prisma.resource.count({ where }),
    ]);
    res.json({ total, limit, offset, resources: rows });
  } catch (err) { next(err); }
});

// GET /api/resources/regions?accountId= — distinct regions in inventory.
router.get('/regions', async (req, res, next) => {
  try {
    const rows = await prisma.resource.groupBy({
      by: ['regionCode'],
      _count: { _all: true },
      where: req.query.accountId ? { accountId: Number(req.query.accountId) } : {},
    });
    res.json({ regions: rows });
  } catch (err) { next(err); }
});

module.exports = router;
