// Non-custodial cross-account onboarding via STS AssumeRole + External ID.
const express = require('express');
const prisma = require('../config/prisma');
const { verifyTrust } = require('../config/aws');

const router = express.Router();

// POST /api/auth/connect — verifies role trust then persists the account.
router.post('/connect', async (req, res, next) => {
  try {
    const { accountAlias, roleArn, externalId, regionFilter } = req.body || {};
    if (!roleArn || !externalId || !accountAlias)
      return res.status(400).json({ error: 'accountAlias, roleArn and externalId are required' });

    const identity = await verifyTrust(roleArn, externalId);

    const account = await prisma.awsAccount.upsert({
      where: { accountAlias },
      update: { roleArn, externalId, accountId: identity.accountId, regionFilter: regionFilter || [] },
      create: {
        accountAlias, roleArn, externalId,
        accountId: identity.accountId,
        regionFilter: regionFilter || [],
      },
    });
    res.json({ account, identity });
  } catch (err) { next(err); }
});

// GET /api/auth/accounts — list connected accounts (redacted).
router.get('/accounts', async (_req, res, next) => {
  try {
    const rows = await prisma.awsAccount.findMany({
      select: { id: true, accountAlias: true, accountId: true, roleArn: true, regionFilter: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ accounts: rows });
  } catch (err) { next(err); }
});

// DELETE /api/auth/accounts/:id
router.delete('/accounts/:id', async (req, res, next) => {
  try {
    await prisma.awsAccount.delete({ where: { id: Number(req.params.id) } });
    res.status(204).end();
  } catch (err) { next(err); }
});

module.exports = router;
