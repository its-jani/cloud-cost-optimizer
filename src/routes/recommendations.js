// Recommendations listing + status transitions.
const express = require('express');
const prisma = require('../config/prisma');

const router = express.Router();

const STATUSES = ['OPEN', 'APPLIED', 'DISMISSED'];

// GET /api/recommendations?accountId=&status=&severity=&sort=saving|severity
router.get('/', async (req, res, next) => {
  try {
    const where = {};
    if (req.query.accountId) where.accountId = Number(req.query.accountId);
    if (req.query.status) where.status = req.query.status;
    if (req.query.severity) where.severity = req.query.severity;

    const orderBy = req.query.sort === 'severity'
      ? [{ severity: 'asc' }, { estimatedMonthlySaving: 'desc' }]
      : [{ estimatedMonthlySaving: 'desc' }, { createdAt: 'desc' }];

    const recs = await prisma.recommendation.findMany({
      where, orderBy,
      include: {
        resource: {
          select: { id: true, resourceId: true, type: true, regionCode: true, monthlyCost: true, ec2: true, ebs: true, eip: true, s3: true, iam: true },
        },
        account: { select: { accountAlias: true } },
      },
    });
    res.json({ recommendations: recs });
  } catch (err) { next(err); }
});

// PATCH /api/recommendations/:id  body: { status: OPEN|APPLIED|DISMISSED }
router.patch('/:id', async (req, res, next) => {
  try {
    const { status } = req.body || {};
    if (!STATUSES.includes(status)) return res.status(400).json({ error: `status must be one of ${STATUSES.join(', ')}` });
    const rec = await prisma.recommendation.update({
      where: { id: Number(req.params.id) },
      data: { status },
    });
    res.json({ rec });
  } catch (err) { next(err); }
});

// POST /api/recommendations/:id/dismiss — convenience shortcut.
router.post('/:id/dismiss', async (req, res, next) => {
  try {
    const rec = await prisma.recommendation.update({ where: { id: Number(req.params.id) }, data: { status: 'DISMISSED' } });
    res.json({ rec });
  } catch (err) { next(err); }
});

module.exports = router;
