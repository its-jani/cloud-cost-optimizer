// Seed demo data so the app has something to display without real AWS creds.
// Run with: node prisma/seed.js
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const { evaluateAll } = require('../src/services/recommendations');
const pricing = require('../src/services/pricing');

const REGIONS = ['us-east-1', 'us-west-2', 'eu-west-1', 'ap-south-1'];

const now = Date.now();
const daysAgo = (n) => new Date(now - n * 86400000);

// Curated dataset covering every recommendation rule.
const RESOURCES = [
  // Idle / oversized EC2
  { resourceId: 'i-0a1b2c3d4e5f60001', type: 'EC2_INSTANCE', regionCode: 'us-east-1', launchTime: daysAgo(120),
    ec2: { instanceType: 'm5.4xlarge', state: 'running', cpuAvgPercent: 2.1, monitoringAvailable: true } },
  { resourceId: 'i-0a1b2c3d4e5f60002', type: 'EC2_INSTANCE', regionCode: 'us-east-1', launchTime: daysAgo(45),
    ec2: { instanceType: 'c5.2xlarge', state: 'running', cpuAvgPercent: 12.4, monitoringAvailable: true } },
  { resourceId: 'i-0a1b2c3d4e5f60003', type: 'EC2_INSTANCE', regionCode: 'eu-west-1', launchTime: daysAgo(80),
    ec2: { instanceType: 'm6i.2xlarge', state: 'running', cpuAvgPercent: 3.8, monitoringAvailable: true } },
  { resourceId: 'i-0a1b2c3d4e5f60004', type: 'EC2_INSTANCE', regionCode: 'ap-south-1', launchTime: daysAgo(30),
    ec2: { instanceType: 't3.xlarge', state: 'running', cpuAvgPercent: 42.0, monitoringAvailable: true } },
  { resourceId: 'i-0a1b2c3d4e5f60005', type: 'EC2_INSTANCE', regionCode: 'us-west-2', launchTime: daysAgo(10),
    ec2: { instanceType: 'm5.xlarge', state: 'stopped', cpuAvgPercent: 0, monitoringAvailable: true } },

  // Unattached EBS
  { resourceId: 'vol-0aaa111122223333', type: 'EBS_VOLUME', regionCode: 'us-east-1', launchTime: daysAgo(200),
    ebs: { volumeType: 'gp3', sizeGb: 500, state: 'available', attachedTo: null } },
  { resourceId: 'vol-0bbb222233334444', type: 'EBS_VOLUME', regionCode: 'eu-west-1', launchTime: daysAgo(90),
    ebs: { volumeType: 'io1', sizeGb: 1024, state: 'available', attachedTo: null } },
  { resourceId: 'vol-0ccc333344445555', type: 'EBS_VOLUME', regionCode: 'us-east-1', launchTime: daysAgo(60),
    ebs: { volumeType: 'gp3', sizeGb: 100, state: 'in-use', attachedTo: 'i-0a1b2c3d4e5f60001' } },

  // Elastic IPs
  { resourceId: 'eipalloc-0d1e2f3a4b5c', type: 'EIP', regionCode: 'us-west-2',
    eip: { publicIp: '52.10.20.30', associated: false } },
  { resourceId: 'eipalloc-0e2f3a4b5c6d', type: 'EIP', regionCode: 'us-east-1',
    eip: { publicIp: '54.20.30.40', associated: true } },
  { resourceId: 'eipalloc-0f3a4b5c6d7e', type: 'EIP', regionCode: 'eu-west-1',
    eip: { publicIp: '34.10.20.30', associated: false } },

  // S3 buckets
  { resourceId: 'acme-prod-logs-archive', type: 'S3_BUCKET', regionCode: 'us-east-1', launchTime: daysAgo(400),
    s3: { storageClass: 'STANDARD', sizeBytes: 12 * 1024 ** 4, objectCount: 4200000, hasLifecycle: false } },
  { resourceId: 'acme-staging-data',       type: 'S3_BUCKET', regionCode: 'us-west-2', launchTime: daysAgo(200),
    s3: { storageClass: 'STANDARD', sizeBytes: 1.2 * 1024 ** 4, objectCount: 120000, hasLifecycle: true } },
  { resourceId: 'acme-public-assets',      type: 'S3_BUCKET', regionCode: 'eu-west-1', launchTime: daysAgo(500),
    s3: { storageClass: 'STANDARD_IA', sizeBytes: 3 * 1024 ** 4, objectCount: 320000, hasLifecycle: true } },

  // IAM users
  { resourceId: 'ci-bot', type: 'IAM_USER', regionCode: 'global', launchTime: daysAgo(30),
    iam: { userName: 'ci-bot', accessKeyAgeDays: 25, keyCount: 1 } },
  { resourceId: 'legacy-deploy', type: 'IAM_USER', regionCode: 'global', launchTime: daysAgo(800),
    iam: { userName: 'legacy-deploy', accessKeyAgeDays: 340, keyCount: 2 } },
  { resourceId: 'analyst.jane', type: 'IAM_USER', regionCode: 'global', launchTime: daysAgo(600),
    iam: { userName: 'analyst.jane', accessKeyAgeDays: 120, keyCount: 1 } },
];

async function main() {
  console.log('Clearing demo data…');
  await prisma.recommendation.deleteMany({});
  await prisma.ec2Detail.deleteMany({});
  await prisma.ebsDetail.deleteMany({});
  await prisma.eipDetail.deleteMany({});
  await prisma.s3Detail.deleteMany({});
  await prisma.iamDetail.deleteMany({});
  await prisma.resource.deleteMany({});
  await prisma.scanRegion.deleteMany({});
  await prisma.scanRun.deleteMany({});
  await prisma.awsAccount.deleteMany({});
  await prisma.region.deleteMany({});

  console.log('Creating regions…');
  await prisma.region.createMany({ data: REGIONS.map((code) => ({ code, locality: code })) });

  console.log('Creating account + scan…');
  const account = await prisma.awsAccount.create({
    data: {
      accountAlias: 'demo-acme',
      accountId: '123456789012',
      roleArn: 'arn:aws:iam::123456789012:role/CloudCostOptimizerRead',
      externalId: 'demo-external-id',
      regionFilter: [],
    },
  });
  const scan = await prisma.scanRun.create({
    data: { accountId: account.id, status: 'COMPLETED', finishedAt: new Date(), resourcesSeen: RESOURCES.length,
      regions: { create: REGIONS.map((code) => ({ regionCode: code })) } },
  });

  console.log('Creating resources…');
  const created = [];
  for (const row of RESOURCES) {
    const monthlyCost = pricing.estimate(row);
    const detailKey = { EC2_INSTANCE: 'ec2', EBS_VOLUME: 'ebs', EIP: 'eip', S3_BUCKET: 's3', IAM_USER: 'iam' }[row.type];
    const r = await prisma.resource.create({
      data: {
        resourceId: row.resourceId,
        type: row.type,
        regionCode: row.regionCode || 'global',
        accountId: account.id,
        scanId: scan.id,
        launchTime: row.launchTime || null,
        monthlyCost,
        [detailKey]: { create: { data: row[detailKey] } },
      },
      include: { ec2: true, ebs: true, eip: true, s3: true, iam: true },
    });
    created.push(r);
  }

  console.log('Evaluating recommendations…');
  const found = evaluateAll(created);
  for (const r of found) {
    await prisma.recommendation.create({
      data: {
        resourceId: r.resourceId, accountId: account.id,
        issueCode: r.issueCode, severity: r.severity,
        title: r.title, detail: r.detail,
        estimatedMonthlySaving: r.saving,
      },
    });
  }

  // A few pricing-rule overrides to demonstrate the DB-backed pricing path.
  await prisma.pricingRule.createMany({
    data: [
      { type: 'EC2_INSTANCE', key: 't3.small', regionCode: '*', unit: 'hour', unitPrice: 0.0208, note: 'us-east-1 on-demand (demo override)' },
      { type: 'EBS_VOLUME',   key: 'gp3',      regionCode: '*', unit: 'gb-month', unitPrice: 0.08 },
      { type: 'EIP',          key: 'unassociated', regionCode: '*', unit: 'month', unitPrice: 3.6 },
    ],
    skipDuplicates: true,
  });

  const totalSpend = created.reduce((s, r) => s + Number(r.monthlyCost), 0);
  const totalSaving = found.reduce((s, r) => s + Number(r.saving), 0);
  console.log(`Seeded ${created.length} resources, ${found.length} recommendations.`);
  console.log(`Total monthly spend: $${totalSpend.toFixed(2)}  |  Est. waste: $${totalSaving.toFixed(2)}`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
