// Scanner: enumerate cross-account, cross-region AWS resources and persist them.
// Kept deliberately thin — each fetcher returns plain JS objects; the persistence
// layer upserts them into the 3NF Resource + detail tables.
const prisma = require('../config/prisma');
const { clients, getSessionCredentials, listActiveRegions } = require('../config/aws');
const { EC2Commands, S3Commands, CWCommands, IAMCommands } = clients;
const pricing = require('./pricing');
const { fetchTotalSpend } = require('./costExplorer');

const HOURS_PER_MONTH = 730;

// -------- EC2 --------
async function fetchEc2(creds, region) {
  const ec2 = clients.ec2(creds, region);
  const out = [];
  let token;
  do {
    const res = await ec2.send(new EC2Commands.DescribeInstancesCommand({ NextToken: token }));
    for (const r of res.Reservations || [])
      for (const i of r.Instances || [])
        if (i.State && i.State.Name !== 'terminated')
          out.push({
            resourceId: i.InstanceId,
            type: 'EC2_INSTANCE',
            regionCode: region,
            launchTime: i.LaunchTime,
            ec2: {
              instanceType: i.InstanceType || 'unknown',
              state: i.State.Name,
              cpuAvgPercent: 0, // filled in below via CloudWatch
              monitoringAvailable: !!i.Monitoring?.State && i.Monitoring.State !== 'disabled',
            },
          });
    token = res.NextToken;
  } while (token);
  return out;
}

// CloudWatch CPU average, 7-day window, 1-hour period.
// Returns null when the metric has no datapoints (e.g. basic monitoring off).
async function fetchCpuAverage(creds, region, instanceId) {
  try {
    const cw = clients.cloudwatch(creds, region);
    const end = new Date();
    const start = new Date(end.getTime() - 7 * 24 * 3600 * 1000);
    const res = await cw.send(new CWCommands.GetMetricStatisticsCommand({
      Namespace: 'AWS/EC2', MetricName: 'CPUUtilization',
      Period: 3600, StartTime: start, EndTime: end,
      Statistics: ['Average'],
      Dimensions: [{ Name: 'InstanceId', Value: instanceId }],
    }));
    const pts = res.Datapoints || [];
    if (!pts.length) return null;
    const avg = pts.reduce((s, p) => s + p.Average, 0) / pts.length;
    return +avg.toFixed(2);
  } catch { return null; }
}

// -------- EBS --------
async function fetchEbs(creds, region) {
  const ec2 = clients.ec2(creds, region);
  const out = [];
  let token;
  do {
    const res = await ec2.send(new EC2Commands.DescribeVolumesCommand({ NextToken: token }));
    for (const v of res.Volumes || [])
      out.push({
        resourceId: v.VolumeId,
        type: 'EBS_VOLUME',
        regionCode: region,
        launchTime: v.CreateTime,
        ebs: {
          volumeType: v.VolumeType,
          sizeGb: v.Size,
          state: v.State, // 'available' | 'in-use'
          attachedTo: v.Attachments?.[0]?.InstanceId || null,
        },
      });
    token = res.NextToken;
  } while (token);
  return out;
}

// -------- Elastic IPs --------
async function fetchEips(creds, region) {
  const ec2 = clients.ec2(creds, region);
  const res = await ec2.send(new EC2Commands.DescribeAddressesCommand({}));
  return (res.Addresses || []).map((a) => ({
    resourceId: a.AllocationId,
    type: 'EIP',
    regionCode: region,
    launchTime: null,
    eip: { publicIp: a.PublicIp, associated: !!a.AssociationId || !!a.InstanceId },
  }));
}

// -------- S3 (global list, then per-bucket region/stat lookup) --------
async function fetchS3(creds) {
  // ListBuckets is a global call; use default region.
  const s3 = clients.s3(creds, 'us-east-1');
  const { Buckets = [] } = await s3.send(new S3Commands.ListBucketsCommand({}));
  const out = [];
  for (const b of Buckets) {
    let region = 'us-east-1';
    let sizeBytes = 0, storageClass = 'STANDARD', hasLifecycle = false;
    try {
      const loc = await s3.send(new S3Commands.GetBucketLocationCommand({ Bucket: b.Name }));
      region = loc.LocationConstraint || 'us-east-1';
      // Rebuild a client scoped to the bucket region for Stat/Lifecycle calls.
      const regional = clients.s3(creds, region);
      const stat = await regional.send(new S3Commands.GetBucketStatCommand({ Bucket: b.Name }));
      sizeBytes = Number(stat.Bytes || 0);
      storageClass = stat.StorageType || 'STANDARD';
      try {
        const life = await regional.send(new S3Commands.GetBucketLifecycleConfigurationCommand({ Bucket: b.Name }));
        hasLifecycle = !!(life.Rules && life.Rules.length);
      } catch { /* no lifecycle rule → NoSuchLifecycleConfiguration */ }
    } catch { /* access-denied or unsupported region → keep defaults */ }
    out.push({
      resourceId: b.Name,
      type: 'S3_BUCKET',
      regionCode: region,
      launchTime: b.CreationDate,
      s3: { storageClass, sizeBytes, objectCount: 0, hasLifecycle },
    });
  }
  return out;
}

// -------- IAM (global) --------
async function fetchIam(creds) {
  const iam = clients.iam(creds);
  const { Users = [] } = await iam.send(new IAMCommands.ListUsersCommand({}));
  const out = [];
  for (const u of Users) {
    let keyCount = 0, oldestDays = 0;
    try {
      const keys = await iam.send(new IAMCommands.ListAccessKeysCommand({ UserName: u.UserName }));
      keyCount = (keys.AccessKeyMetadata || []).length;
      for (const k of keys.AccessKeyMetadata || []) {
        const ageDays = Math.floor((Date.now() - new Date(k.CreateDate).getTime()) / 86400000);
        if (ageDays > oldestDays) oldestDays = ageDays;
      }
    } catch { /* ignore per-user errors */ }
    out.push({
      resourceId: u.UserName,
      type: 'IAM_USER',
      regionCode: null,
      launchTime: u.CreateDate,
      iam: { userName: u.UserName, accessKeyAgeDays: oldestDays, keyCount },
    });
  }
  return out;
}

// -------- Persistence --------
async function upsertResource({ accountId, scanId, row }) {
  // Consult PricingRule overrides; fall back to hard-coded rate table.
  const monthlyCost = await pricing.estimateWithOverrides(row, row.regionCode || 'us-east-1');
  const data = {
    resourceId: row.resourceId,
    type: row.type,
    regionCode: row.regionCode || 'global',
    accountId,
    scanId,
    launchTime: row.launchTime || null,
    monthlyCost,
  };
  const detailKey = { EC2_INSTANCE: 'ec2', EBS_VOLUME: 'ebs', EIP: 'eip', S3_BUCKET: 's3', IAM_USER: 'iam' }[row.type];
  const connect = { create: { data: row[detailKey] } };

  return prisma.resource.upsert({
    where: { accountId_type_resourceId_regionCode: {
      accountId, type: row.type, resourceId: row.resourceId,
      regionCode: row.regionCode || 'global',
    } },
    update: { ...data, [detailKey]: connect },
    create: { ...data, [detailKey]: connect },
  });
}

// -------- Orchestrator --------
async function runScan(accountId, scanRunId = null, { onBeforeComplete } = {}) {
  const account = await prisma.awsAccount.findUnique({ where: { id: accountId } });
  let scanId = scanRunId;

  if (!account) {
    const err = new Error('account not found');
    if (scanId) {
      await prisma.scanRun.update({
        where: { id: scanId },
        data: { status: 'FAILED', finishedAt: new Date(), error: err.message },
      });
      err._scanMarkedFailed = true;
    }
    throw err;
  }

  if (!scanId) {
    const scan = await prisma.scanRun.create({ data: { accountId, status: 'RUNNING' } });
    scanId = scan.id;
  }

  try {
    const creds = await getSessionCredentials(account);
    const regions = account.regionFilter?.length ? account.regionFilter : await listActiveRegions(account);
    await prisma.region.createMany({
      data: regions.map((code) => ({ code, locality: code })),
      skipDuplicates: true,
    });
    await prisma.scanRegion.createMany({
      data: regions.map((code) => ({ scanId, regionCode: code })),
      skipDuplicates: true,
    });

    const rows = [];
    // EC2 + EBS + EIP per region
    for (const region of regions) {
      const [ec2, ebs, eips] = await Promise.all([
        fetchEc2(creds, region), fetchEbs(creds, region), fetchEips(creds, region),
      ]);
      // Attach CloudWatch CPU average for running instances
      for (const r of ec2) {
        if (r.ec2.state === 'running') {
          const cpu = await fetchCpuAverage(creds, region, r.resourceId);
          if (cpu !== null) r.ec2.cpuAvgPercent = cpu;
        }
      }
      rows.push(...ec2, ...ebs, ...eips);
    }
    // S3 + IAM are global
    const [s3, iam] = await Promise.all([fetchS3(creds), fetchIam(creds)]);
    rows.push(...s3, ...iam);

    for (const row of rows) await upsertResource({ accountId, scanId, row });

    // Fetch actual billed spend from Cost Explorer.  This runs after all
    // resource upserts so a CE failure never aborts the resource scan.
    // Returns null if CE is disabled, the role lacks ce:GetCostAndUsage,
    // or any other error occurs — the scan still completes successfully.
    const actualMonthlySpend = await fetchTotalSpend(account);

    if (typeof onBeforeComplete === 'function') {
      await onBeforeComplete();
    }

    const finished = await prisma.scanRun.update({
      where: { id: scanId },
      data: {
        status: 'COMPLETED',
        finishedAt: new Date(),
        resourcesSeen: rows.length,
        // Prisma accepts null to leave the column NULL; undefined would be
        // omitted from the SET clause which has the same effect, but being
        // explicit keeps the intent clear.
        actualMonthlySpend: actualMonthlySpend !== null ? actualMonthlySpend : null,
      },
    });
    return finished;
  } catch (err) {
    await prisma.scanRun.update({
      where: { id: scanId },
      data: { status: 'FAILED', finishedAt: new Date(), error: String(err?.message || err) },
    });
    if (err && typeof err === 'object') err._scanMarkedFailed = true;
    throw err;
  }
}

module.exports = {
  runScan, fetchEc2, fetchEbs, fetchEips, fetchS3, fetchIam, fetchCpuAverage, upsertResource,
  HOURS_PER_MONTH,
};
