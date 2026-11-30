// Cost Explorer service.
//
// Fetches real AWS billed spend for the past 30 days using the assumed-role
// credentials from src/config/aws.js.
//
// GroupBy dimensions:  SERVICE × REGION  — matches the IAM policy grant
// (ce:GetCostAndUsage) provisioned in infra/terraform/target-account-role.
//
// Graceful fallback contract
// --------------------------
// Every exported function catches ALL CE errors (AccessDeniedException,
// OptInRequired, SubscriptionRequiredException, network failures, …) and
// returns a typed null-result object instead of throwing.  Callers must
// never assume the CE call succeeded — they should check `.ok` or test for
// a null `totalSpend`.
//
// Error codes that trigger the fallback (not exhaustive):
//   AccessDeniedException           – role lacks ce:GetCostAndUsage
//   OptInRequired                   – account has not opted in to Cost Explorer
//   SubscriptionRequiredException   – feature not enabled on this payer account
//   ValidationException             – date range or parameter mistake
//   Any network / credential error

'use strict';

const { clients, getSessionCredentials } = require('../config/aws');
const { CECommands } = clients;

// The CE API only accepts dates in YYYY-MM-DD format.
function fmtDate(d) {
  return d.toISOString().slice(0, 10);
}

// Build the [start, end) window covering the last `days` calendar days.
// End is today (exclusive per CE convention); start is `days` days ago.
function rollingWindow(days = 30) {
  const end = new Date();
  end.setUTCHours(0, 0, 0, 0); // normalise to midnight UTC
  const start = new Date(end.getTime() - days * 24 * 3600 * 1000);
  return { start: fmtDate(start), end: fmtDate(end) };
}

// ----------------------------------------------------------------------------
// Core CE call
// ----------------------------------------------------------------------------

/**
 * Fetch monthly cost breakdown grouped by SERVICE and REGION for the
 * rolling 30-day window.
 *
 * @param {object} account  - AwsAccount row (needs .roleArn / .externalId)
 * @returns {Promise<{
 *   ok: boolean,
 *   totalSpend: number|null,
 *   byServiceRegion: Array<{service: string, region: string, amount: number}>,
 *   timePeriod: {start: string, end: string},
 *   raw: object|null,
 *   error: string|null
 * }>}
 */
async function getCostAndUsage(account) {
  const timePeriod = rollingWindow(30);

  try {
    const creds = await getSessionCredentials(account);
    const ce = clients.costExplorer(creds);

    const res = await ce.send(
      new CECommands.GetCostAndUsageCommand({
        TimePeriod: { Start: timePeriod.start, End: timePeriod.end },
        Granularity: 'MONTHLY',
        Metrics: ['UnblendedCost'],
        GroupBy: [
          { Type: 'DIMENSION', Key: 'SERVICE' },
          { Type: 'DIMENSION', Key: 'REGION'  },
        ],
      }),
    );

    // Flatten ResultsByTime → rows, summing across time buckets so the
    // caller gets a single 30-day total (CE may return 2 partial months).
    const byServiceRegion = new Map(); // key: "SERVICE||REGION"
    let totalSpend = 0;

    for (const result of res.ResultsByTime || []) {
      for (const group of result.Groups || []) {
        const [service, region] = group.Keys;         // matches GroupBy order
        const amount = Number(group.Metrics.UnblendedCost?.Amount || 0);
        if (amount === 0) continue;                    // omit zero rows

        const key = `${service}||${region}`;
        byServiceRegion.set(key, (byServiceRegion.get(key) ?? 0) + amount);
        totalSpend += amount;
      }
    }

    const rows = [...byServiceRegion.entries()].map(([key, amount]) => {
      const [service, region] = key.split('||');
      return { service, region, amount: +amount.toFixed(4) };
    });

    return {
      ok: true,
      totalSpend: +totalSpend.toFixed(2),
      byServiceRegion: rows,
      timePeriod,
      raw: res,
      error: null,
    };
  } catch (err) {
    // Classify the error so callers can distinguish "not enabled" from
    // "unexpected failure" in logs, while still treating both as a soft miss.
    const code = err?.name ?? err?.Code ?? 'UnknownError';
    const knownOptOut = [
      'AccessDeniedException',
      'OptInRequired',
      'SubscriptionRequiredException',
    ].includes(code);

    return {
      ok: false,
      totalSpend: null,
      byServiceRegion: [],
      timePeriod,
      raw: null,
      error: knownOptOut
        ? `Cost Explorer not available on this account (${code}). Actual spend will not be recorded.`
        : `Cost Explorer error (${code}): ${err?.message ?? String(err)}`,
    };
  }
}

/**
 * Convenience wrapper — returns only the scalar total (USD, 2 dp) or null
 * when CE is unavailable.  Used by scanner.js to populate ScanRun.actualMonthlySpend.
 *
 * @param {object} account
 * @returns {Promise<number|null>}
 */
async function fetchTotalSpend(account) {
  const result = await getCostAndUsage(account);
  if (!result.ok) {
    // Surface the reason at info level so operators can distinguish
    // "account not opted in" from "IAM missing" without crashing a scan.
    console.info(`[costExplorer] fetchTotalSpend skipped: ${result.error}`);
  }
  return result.totalSpend; // null on any failure
}

module.exports = { getCostAndUsage, fetchTotalSpend, rollingWindow };
