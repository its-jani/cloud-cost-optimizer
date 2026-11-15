// AWS client factory. Credentials come from cross-account STS AssumeRole
// (non-custodial: we hold only temporary session credentials).
const { STSClient, AssumeRoleCommand, GetCallerIdentityCommand } = require('@aws-sdk/client-sts');
const { EC2Client, DescribeRegionsCommand } = require('@aws-sdk/client-ec2');
const { S3Client, ListBucketsCommand, GetBucketLocationCommand, GetBucketStatCommand, GetBucketLifecycleConfigurationCommand, HeadBucketCommand } = require('@aws-sdk/client-s3');
const { CloudWatchClient, GetMetricStatisticsCommand } = require('@aws-sdk/client-cloudwatch');
const { CostExplorerClient, GetCostAndUsageCommand } = require('@aws-sdk/client-cost-explorer');
const { IAMClient, ListUsersCommand, ListAccessKeysCommand, GetAccessKeyLastUsedCommand } = require('@aws-sdk/client-iam');

// Sessions are cached per account until ~5 min before expiry.
const sessionCache = new Map();

async function assumeRole({ roleArn, externalId, sessionName = 'cloud-cost-optimizer' }) {
  const sts = new STSClient({});
  const res = await sts.send(new AssumeRoleCommand({
    RoleArn: roleArn,
    ExternalId: externalId,
    RoleSessionName: sessionName,
    DurationSeconds: 3600,
  }));
  return res.Credentials; // { AccessKeyId, SecretAccessKey, SessionToken, Expiration }
}

async function getSessionCredentials(account) {
  const cached = sessionCache.get(account.id);
  if (cached && cached.Expiration.getTime() - Date.now() > 5 * 60_000) return cached;
  const creds = await assumeRole({ roleArn: account.roleArn, externalId: account.externalId });
  creds.Expiration = new Date(creds.Expiration);
  sessionCache.set(account.id, creds);
  return creds;
}

function clientOptions(creds, region) {
  return {
    region,
    credentials: {
      accessKeyId: creds.AccessKeyId,
      secretAccessKey: creds.SecretAccessKey,
      sessionToken: creds.SessionToken,
    },
  };
}

// Verify role assumptions before persisting an account. Returns identity info.
async function verifyTrust(roleArn, externalId) {
  const creds = await assumeRole({ roleArn, externalId, sessionName: 'trust-verification' });
  const sts = new STSClient(clientOptions(creds));
  const identity = await sts.send(new GetCallerIdentityCommand({}));
  return { accountId: identity.Account, arn: identity.Arn };
}

// Enabled, non-admin-region (not opt-in / not byob) regions for an account.
async function listActiveRegions(account) {
  const creds = await getSessionCredentials(account);
  const ec2 = new EC2Client(clientOptions(creds, 'us-east-1'));
  const res = await ec2.send(new DescribeRegionsCommand({}));
  return (res.Regions || [])
    .filter((r) => r.OptInStatus === 'enabled' && !r.RegionName.startsWith('us-gov') && !r.RegionName.includes('cn-'))
    .map((r) => r.RegionName);
}

// One stop shop: build a typed client for a region under an account's session.
const clients = {
  ec2: (creds, region) => new EC2Client(clientOptions(creds, region)),
  s3: (creds, region) => new S3Client({ ...clientOptions(creds, region), forcePathStyle: false }),
  cloudwatch: (creds, region) => new CloudWatchClient(clientOptions(creds, region)),
  costExplorer: (creds) => new CostExplorerClient(clientOptions(creds, 'us-east-1')), // CE is us-east-1 only
  iam: (creds) => new IAMClient(clientOptions(creds, 'us-east-1')), // IAM is global
  EC2Commands: require('@aws-sdk/client-ec2'),
  S3Commands: { ListBucketsCommand, GetBucketLocationCommand, GetBucketStatCommand, GetBucketLifecycleConfigurationCommand, HeadBucketCommand },
  CWCommands: { GetMetricStatisticsCommand },
  CECommands: { GetCostAndUsageCommand },
  IAMCommands: { ListUsersCommand, ListAccessKeysCommand, GetAccessKeyLastUsedCommand },
};

module.exports = { getSessionCredentials, verifyTrust, listActiveRegions, clients };
