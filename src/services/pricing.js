// Pricing service.
//   1. Tries Cost Explorer real billed amounts (per-resource).
//   2. Falls back to on-demand list prices cached in the `pricing_rules` table.
//   3. Falls back further to a small hard-coded rate map so the app is useful offline.
//
// All amounts are USD / month. CPU/metric data lives in Ec2Detail, not here.
//
// Cost Explorer integration
// -------------------------
// getCostAndUsage / fetchTotalSpend are implemented in ./costExplorer.js and
// re-exported here so callers (routes, scanner) can reach them through a single
// import.  See costExplorer.js for the graceful-fallback contract.
const prisma = require('../config/prisma');
const { clients, getSessionCredentials } = require('../config/aws');
const { CECommands } = clients;
const { getCostAndUsage, fetchTotalSpend } = require('./costExplorer');

// Approximate on-demand list prices (USD). Kept intentionally small — the DB
// PricingRule table is the source of truth; these are cold-start fallbacks.
const FALLBACK = {
  EC2: {
    default: 0.05,
    't3.micro': 0.0104, 't3.small': 0.0208, 't3.medium': 0.0416, 't3.large': 0.0832,
    't3.xlarge': 0.1664, 't3.2xlarge': 0.3328,
    'm5.large': 0.096, 'm5.xlarge': 0.192, 'm5.2xlarge': 0.384, 'm5.4xlarge': 0.768,
    'm6i.large': 0.096, 'm6i.xlarge': 0.192, 'm6i.2xlarge': 0.384,
    'c5.large': 0.085, 'c5.xlarge': 0.17, 'c5.2xlarge': 0.34, 'c5.4xlarge': 0.68,
    'r5.large': 0.126, 'r5.xlarge': 0.252, 'r5.2xlarge': 0.504,
    'i3.large': 0.156, 'i3.xlarge': 0.312,
    'p3.2xlarge': 3.06, 'g4dn.xlarge': 0.526,
  },
  EBS: { standard: 0.08, gp2: 0.10, gp3: 0.08, io1: 0.125, io2: 0.125, st1: 0.045, sc1: 0.025 },
  EIP: { unassociated: 3.6, associated: 0 }, // $0.005/hr * 730 while unassociated (AWS changed pricing 2024 — public IPv4 is billed regardless; we approximate waste as the fully-unattached case)
  S3: {
    'STANDARD': 0.023, 'INTELLIGENT_TIERING': 0.02, 'STANDARD_IA': 0.0125,
    'ONEZONE_IA': 0.01, 'GLACIER': 0.004, 'GLACIER_IR': 0.004, 'DEEP_ARCHIVE': 0.00099,
    'OUTPOSTS': 0.023,
  },
  GB_PER_MONTH_HOURS: 730,
};

async function lookupPricing(type, key, region) {
  const row = await prisma.pricingRule.findFirst({
    where: { type, key, regionCode: { in: [region, '*'] } },
    orderBy: { regionCode: region === '*' ? 'asc' : 'desc' },
  });
  if (row) return Number(row.unitPrice);
  return null;
}

function ec2Hourly(instanceType) {
  return FALLBACK.EC2[instanceType] ?? FALLBACK.EC2.default;
}

// Estimate monthly cost for an EC2 instance assuming 730 hours (on-demand).
function estimateEc2({ instanceType }) {
  return +(ec2Hourly(instanceType) * FALLBACK.GB_PER_MONTH_HOURS).toFixed(4);
}

// Estimate monthly cost for an EBS volume.
function estimateEbs({ volumeType, sizeGb }) {
  const rate = FALLBACK.EBS[volumeType] ?? FALLBACK.EBS.gp3;
  return +(rate * sizeGb).toFixed(4);
}

// Estimate monthly cost for an EIP. Unassociated EIPs are billed;
// attached ones are effectively free under the current public-IPv4 model,
// so we attribute $0 waste for associated addresses.
function estimateEip({ associated }) {
  return associated ? 0 : FALLBACK.EIP.unassociated;
}

// Estimate monthly cost for an S3 bucket given its byte size + storage class.
function estimateS3({ storageClass, sizeBytes }) {
  const gb = Number(sizeBytes) / 1024 ** 3;
  const rate = FALLBACK.S3[storageClass] ?? FALLBACK.S3.STANDARD;
  return +(gb * rate).toFixed(4);
}

// IAM users do not carry a direct monthly cost; waste is expressed via
// recommendations (deactivate stale keys) rather than dollars.
function estimateIam() { return 0; }

// Per-resource estimator dispatcher — used by the scanner (synchronous, fallback table).
function estimate({ type, ec2, ebs, eip, s3, iam }) {
  switch (type) {
    case 'EC2_INSTANCE': return estimateEc2(ec2);
    case 'EBS_VOLUME':   return estimateEbs(ebs);
    case 'EIP':          return estimateEip(eip);
    case 'S3_BUCKET':    return estimateS3(s3);
    case 'IAM_USER':     return estimateIam(iam);
    default: return 0;
  }
}

// Async variant: consults the pricing_rules table first (admin-editable overrides),
// then falls back to the sync estimator. Returns a number.
async function estimateWithOverrides(row, region) {
  let key = null, unit = 'hour', fallback = estimate(row);
  if (row.type === 'EC2_INSTANCE') key = row.ec2.instanceType;
  else if (row.type === 'EBS_VOLUME') { key = row.ebs.volumeType; unit = 'gb-month'; }
  else if (row.type === 'EIP') { key = row.eip.associated ? 'associated' : 'unassociated'; unit = 'month'; }
  else if (row.type === 'S3_BUCKET') { key = row.s3.storageClass; unit = 'gb-month'; }
  else return fallback;
  const rate = await lookupPricing(row.type, key, region);
  if (rate === null) return fallback;
  if (unit === 'hour') return +(rate * FALLBACK.GB_PER_MONTH_HOURS).toFixed(4);
  if (unit === 'gb-month') {
    const qty = row.type === 'EBS_VOLUME' ? row.ebs.sizeGb : Number(row.s3.sizeBytes) / 1024 ** 3;
    return +(rate * qty).toFixed(4);
  }
  return +rate.toFixed(4);
}

// Cost Explorer: last N months, unblended costs by resource (EC2 only for simplicity).
// Returns array of { month: 'YYYY-MM', amount: number } — used to build the
// real-spending chart on the dashboard.
async function realMonthlyTotals(account, months = 6) {
  try {
    const creds = await getSessionCredentials(account);
    const ce = clients.costExplorer(creds);
    const end = new Date();
    const start = new Date(end); start.setMonth(start.getMonth() - (months - 1)); start.setDate(1);
    const nextMonth = new Date(end.getFullYear(), end.getMonth() + 1, 1);
    const fmt = (d) => d.toISOString().slice(0, 10);
    const res = await ce.send(new CECommands.GetCostAndUsageCommand({
      TimePeriod: { Start: fmt(start), End: fmt(nextMonth) },
      Granularity: 'MONTHLY',
      Metrics: ['UnblendedCost'],
      GroupBy: [{ Type: 'DIMENSION', Key: 'SERVICE' }],
    }));
    const byMonth = new Map();
    for (const r of res.ResultsByTime || []) {
      const month = r.TimePeriod.Start.slice(0, 7);
      let sum = 0;
      for (const r2 of r.Groups || []) sum += Number(r2.Metrics.UnblendedCost.Amount || 0);
      byMonth.set(month, +sum.toFixed(2));
    }
    return [...byMonth.entries()].map(([month, amount]) => ({ month, amount }));
  } catch {
    return [];
  }
}

module.exports = {
  estimate, estimateWithOverrides,
  estimateEc2, estimateEbs, estimateEip, estimateS3, estimateIam,
  ec2Hourly, lookupPricing, realMonthlyTotals, FALLBACK,
  // Cost Explorer facade — implemented in ./costExplorer.js
  getCostAndUsage, fetchTotalSpend,
};
