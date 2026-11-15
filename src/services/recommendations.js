// Recommendation Engine — pure functions over Resources.
// Each rule returns an array of { issueCode, severity, title, detail, saving }.
// The rules are intentionally independent so tests / additions stay trivial.
const pricing = require('./pricing');

const IDLE_CPU_THRESHOLD = 5;     // %
const OVERSIZED_CPU_HI   = 20;    // %
const STALE_KEY_DAYS     = 90;
const LARGE_BUCKET_GB      = 500; // tiering candidate threshold

// Downsize suggestion: assume moving to the next-smaller size in the family
// saves ~50% of on-demand compute cost.
const DOWNSIZE_FACTOR = 0.5;

const rules = {
  IDLE_EC2: (r) => {
    if (r.type !== 'EC2_INSTANCE' || !r.ec2) return null;
    if (r.ec2.state !== 'running') return null;
    if (!r.ec2.monitoringAvailable) return null;
    if (Number(r.ec2.cpuAvgPercent) >= IDLE_CPU_THRESHOLD) return null;
    return {
      issueCode: 'IDLE_EC2',
      severity: 'high',
      title: `Idle EC2 ${r.resourceId} in ${r.regionCode}`,
      detail: `7-day average CPU is ${r.ec2.cpuAvgPercent}%. Stop or terminate unless a maintenance window requires it.`,
      saving: Number(r.monthlyCost),
    };
  },

  OVERSIZED_EC2: (r) => {
    if (r.type !== 'EC2_INSTANCE' || !r.ec2) return null;
    if (r.ec2.state !== 'running') return null;
    if (!r.ec2.monitoringAvailable) return null;
    const cpu = Number(r.ec2.cpuAvgPercent);
    if (cpu < IDLE_CPU_THRESHOLD || cpu >= OVERSIZED_CPU_HI) return null;
    return {
      issueCode: 'OVERSIZED_EC2',
      severity: 'medium',
      title: `Downsize EC2 ${r.resourceId} (${r.ec2.instanceType})`,
      detail: `7-day average CPU is ${cpu}%. Resizing within family typically recovers ~${DOWNSIZE_FACTOR * 100}% of compute spend.`,
      saving: +(Number(r.monthlyCost) * DOWNSIZE_FACTOR).toFixed(4),
    };
  },

  UNATTACHED_EBS: (r) => {
    if (r.type !== 'EBS_VOLUME' || !r.ebs) return null;
    if (r.ebs.state !== 'available') return null;
    return {
      issueCode: 'UNATTACHED_EBS',
      severity: 'high',
      title: `Unattached EBS ${r.resourceId} (${r.ebs.sizeGb}GB ${r.ebs.volumeType})`,
      detail: `Volume is in "available" state — you're paying ${r.ebs.sizeGb}GB × ${r.ebs.volumeType} rate every month. Snapshot then delete.`,
      saving: Number(r.monthlyCost),
    };
  },

  UNUSED_EIP: (r) => {
    if (r.type !== 'EIP' || !r.eip) return null;
    if (r.eip.associated) return null;
    return {
      issueCode: 'UNUSED_EIP',
      severity: 'medium',
      title: `Release unassociated EIP ${r.eip.publicIp}`,
      detail: `Elastic IPs cost $0.005/hour when not attached to a running instance. Release ${r.resourceId} if you don't need to retain the address.`,
      saving: Number(r.monthlyCost),
    };
  },

  STALE_ACCESS_KEY: (r) => {
    if (r.type !== 'IAM_USER' || !r.iam) return null;
    if (r.iam.accessKeyAgeDays < STALE_KEY_DAYS) return null;
    return {
      issueCode: 'STALE_ACCESS_KEY',
      severity: 'medium',
      title: `Rotate access key for ${r.iam.userName}`,
      detail: `Oldest access key is ${r.iam.accessKeyAgeDays} days old (policy threshold: ${STALE_KEY_DAYS}). Rotate or deactivate.`,
      saving: 0, // security-only recommendation
    };
  },

  S3_NO_LIFECYCLE: (r) => {
    if (r.type !== 'S3_BUCKET' || !r.s3) return null;
    const gb = Number(r.s3.sizeBytes) / 1024 ** 3;
    if (gb < LARGE_BUCKET_GB) return null;
    if (r.s3.hasLifecycle) return null;
    if (r.s3.storageClass !== 'STANDARD') return null;
    // Assume 60% of the data would tier down to STANDARD_IA / Glacier at ~50% discount.
    const tierSaving = +(Number(r.monthlyCost) * 0.6 * 0.5).toFixed(4);
    return {
      issueCode: 'S3_NO_LIFECYCLE',
      severity: 'low',
      title: `Add lifecycle policy to s3://${r.resourceId}`,
      detail: `Standard-class bucket is ${gb.toFixed(0)}GB with no lifecycle rules. Tiering cold data typically recovers ~30% of storage cost.`,
      saving: tierSaving,
    };
  },
};

// Evaluate every rule against a resource, return the array of matching recs.
function evaluateResource(resource) {
  const out = [];
  for (const rule of Object.values(rules)) {
    const rec = rule(resource);
    if (rec) out.push(rec);
  }
  return out;
}

// Batch evaluation for a set of resources (per account). Returns
// [{ resourceId, ...rec }] — persistence handled by the router.
function evaluateAll(resources) {
  const out = [];
  for (const r of resources) {
    for (const rec of evaluateResource(r)) out.push({ resourceId: r.id, ...rec });
  }
  return out;
}

module.exports = { evaluateResource, evaluateAll, rules, DOWNSIZE_FACTOR, STALE_KEY_DAYS, IDLE_CPU_THRESHOLD, OVERSIZED_CPU_HI, LARGE_BUCKET_GB };

// Re-export pricing so tests can inject different rate tables if needed.
module.exports.pricing = pricing;
