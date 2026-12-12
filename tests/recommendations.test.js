const test = require('node:test');
const assert = require('node:assert/strict');

const {
  evaluateResource,
  evaluateAll,
  severityForSaving,
} = require('../src/services/recommendations');

const DAY_MS = 24 * 60 * 60 * 1000;

function idleEc2(monthlyCost) {
  return {
    resourceId: 'i-test',
    type: 'EC2_INSTANCE',
    regionCode: 'us-east-1',
    monthlyCost,
    ec2: {
      instanceType: 'm5.large',
      state: 'running',
      cpuAvgPercent: 1,
      monitoringAvailable: true,
    },
  };
}

function snapshot({ ageDays, monthlyCost = 20, useLaunchTime = false }) {
  const startedAt = new Date(Date.now() - ageDays * DAY_MS);
  const resource = {
    resourceId: 'snap-test',
    type: 'EBS_SNAPSHOT',
    regionCode: 'us-east-1',
    monthlyCost,
    launchTime: startedAt,
    ebsSnapshot: { sizeGb: 100 },
  };
  if (useLaunchTime) {
    delete resource.ebsSnapshot.startTime;
  } else {
    resource.ebsSnapshot.startTime = startedAt;
  }
  return resource;
}

test('severityForSaving maps dollar thresholds to CRITICAL/HIGH/MEDIUM/LOW', () => {
  assert.equal(severityForSaving(200), 'CRITICAL');
  assert.equal(severityForSaving(500), 'CRITICAL');
  assert.equal(severityForSaving(199.99), 'HIGH');
  assert.equal(severityForSaving(50), 'HIGH');
  assert.equal(severityForSaving(49.99), 'MEDIUM');
  assert.equal(severityForSaving(15), 'MEDIUM');
  assert.equal(severityForSaving(14.99), 'LOW');
  assert.equal(severityForSaving(0), 'LOW');
});

test('evaluateResource derives severity dynamically from each rule saving', () => {
  assert.equal(evaluateResource(idleEc2(250))[0].severity, 'CRITICAL');
  assert.equal(evaluateResource(idleEc2(75))[0].severity, 'HIGH');
  assert.equal(evaluateResource(idleEc2(25))[0].severity, 'MEDIUM');
  assert.equal(evaluateResource(idleEc2(10))[0].severity, 'LOW');
});

test('IDLE_EC2 flags running instances averaging under 5% CPU', () => {
  const [rec] = evaluateResource(idleEc2(120));
  assert.equal(rec.issueCode, 'IDLE_EC2');
  assert.equal(rec.saving, 120);
  assert.equal(rec.severity, 'HIGH');
});

test('IDLE_EC2 requires running state, monitoring, and sub-5% CPU', () => {
  const busy = idleEc2(120);
  busy.ec2.cpuAvgPercent = 5;
  assert.equal(evaluateResource(busy).some((r) => r.issueCode === 'IDLE_EC2'), false);

  const unmonitored = idleEc2(120);
  unmonitored.ec2.monitoringAvailable = false;
  assert.equal(evaluateResource(unmonitored).length, 0);

  const stopped = idleEc2(120);
  stopped.ec2.state = 'stopped';
  assert.equal(evaluateResource(stopped).length, 0);
});

test('UNATTACHED_EBS flags available volumes and prices the monthly cost', () => {
  const [rec] = evaluateResource({
    resourceId: 'vol-test',
    type: 'EBS_VOLUME',
    regionCode: 'us-east-1',
    monthlyCost: 10,
    ebs: { state: 'available', sizeGb: 100, volumeType: 'gp3' },
  });
  assert.equal(rec.issueCode, 'UNATTACHED_EBS');
  assert.equal(rec.saving, 10);
  assert.equal(rec.severity, 'LOW');
});

test('UNATTACHED_EBS ignores volumes that are attached', () => {
  const resource = {
    resourceId: 'vol-attached',
    type: 'EBS_VOLUME',
    regionCode: 'us-east-1',
    monthlyCost: 10,
    ebs: { state: 'in-use', sizeGb: 100, volumeType: 'gp3' },
  };
  assert.equal(evaluateResource(resource).length, 0);
});

test('UNUSED_EIP flags unassociated addresses', () => {
  const [rec] = evaluateResource({
    resourceId: 'eipalloc-test',
    type: 'EIP',
    regionCode: 'us-east-1',
    monthlyCost: 3.6,
    eip: { publicIp: '203.0.113.10', associated: false },
  });
  assert.equal(rec.issueCode, 'UNUSED_EIP');
  assert.equal(rec.saving, 3.6);
  assert.equal(rec.severity, 'LOW');
});

test('UNUSED_EIP ignores associated addresses', () => {
  const resource = {
    resourceId: 'eipalloc-attached',
    type: 'EIP',
    regionCode: 'us-east-1',
    monthlyCost: 3.6,
    eip: { publicIp: '203.0.113.10', associated: true },
  };
  assert.equal(evaluateResource(resource).length, 0);
});

test('OLD_EBS_SNAPSHOTS flags snapshots older than 90 days', () => {
  const [rec] = evaluateResource(snapshot({ ageDays: 120, monthlyCost: 60 }));
  assert.equal(rec.issueCode, 'OLD_EBS_SNAPSHOTS');
  assert.equal(rec.saving, 60);
  assert.equal(rec.severity, 'HIGH');
});

test('OLD_EBS_SNAPSHOTS accepts launchTime when startTime is absent', () => {
  const [rec] = evaluateResource(snapshot({ ageDays: 120, useLaunchTime: true }));
  assert.equal(rec.issueCode, 'OLD_EBS_SNAPSHOTS');
});

test('OLD_EBS_SNAPSHOTS ignores snapshots at or below the 90-day threshold', () => {
  assert.equal(evaluateResource(snapshot({ ageDays: 90 })).length, 0);
  assert.equal(evaluateResource(snapshot({ ageDays: 30 })).length, 0);
});

test('STOPPED_EC2_WITH_EBS flags stopped instances with EBS charges', () => {
  const resource = {
    resourceId: 'i-stopped',
    type: 'EC2_INSTANCE',
    regionCode: 'us-east-1',
    monthlyCost: 0,
    ec2: {
      instanceType: 'm5.large',
      state: 'stopped',
      cpuAvgPercent: 0,
      monitoringAvailable: true,
      ebsMonthlyCost: 42,
    },
  };
  const rec = evaluateResource(resource).find((r) => r.issueCode === 'STOPPED_EC2_WITH_EBS');
  assert.ok(rec);
  assert.equal(rec.saving, 42);
  assert.equal(rec.severity, 'MEDIUM');
});

test('STOPPED_EC2_WITH_EBS prices attached volumes when no cost is given', () => {
  const resource = {
    resourceId: 'i-stopped-volumes',
    type: 'EC2_INSTANCE',
    regionCode: 'us-east-1',
    monthlyCost: 0,
    ec2: {
      instanceType: 'm5.large',
      state: 'stopped',
      cpuAvgPercent: 0,
      monitoringAvailable: true,
      attachedVolumes: [{ volumeType: 'gp3', sizeGb: 100 }],
    },
  };
  const rec = evaluateResource(resource).find((r) => r.issueCode === 'STOPPED_EC2_WITH_EBS');
  assert.ok(rec);
  assert.equal(rec.saving, 8);
  assert.equal(rec.severity, 'LOW');
});

test('STOPPED_EC2_WITH_EBS ignores running instances and zero EBS spend', () => {
  const running = idleEc2(100);
  running.ec2.ebsMonthlyCost = 50;
  assert.equal(evaluateResource(running).some((r) => r.issueCode === 'STOPPED_EC2_WITH_EBS'), false);

  const stoppedNoEbs = {
    resourceId: 'i-stopped-empty',
    type: 'EC2_INSTANCE',
    regionCode: 'us-east-1',
    monthlyCost: 0,
    ec2: { state: 'stopped', attachedVolumes: [] },
  };
  assert.equal(evaluateResource(stoppedNoEbs).length, 0);
});

test('evaluateAll tags each recommendation with the resource id', () => {
  const out = evaluateAll([{ ...idleEc2(300), id: 7 }]);
  assert.equal(out.length, 1);
  assert.equal(out[0].resourceId, 7);
  assert.equal(out[0].severity, 'CRITICAL');
});
