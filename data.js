import { existsSync, readFileSync } from 'node:fs';

// The source is daily service/region totals, not individual requests.
const source = new URL('./data/service-usage.json', import.meta.url);
if (!existsSync(source)) throw new Error('Copy the supplied service-usage.json into data/ before running.');
export const raw = JSON.parse(readFileSync(source, 'utf8'));
const dayMs = 86400000;
export function isDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export const shiftDate = (date, days) => new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
const validNumber = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const identity = r => JSON.stringify([r.date, r.service, r.region]);

export function cleanData(input) {
  const groups = new Map();
  const quality = { duplicates: 0, ambiguousRows: 0, ambiguousGroups: 0, normalizedNames: 0,
    invalidRows: 0, missingLatency: 0, invalidCost: 0 };
  const issues = [];
  for (const r of input) {
    if (!r || !isDate(r.date) || typeof r.service !== 'string' || !r.service.trim() ||
        typeof r.region !== 'string' || !r.region.trim() || !Number.isSafeInteger(r.requests) ||
        r.requests < 0 || !Number.isSafeInteger(r.errors) || r.errors < 0 || r.errors > r.requests) {
      quality.invalidRows++; continue;
    }
    const service = r.service.trim().toLowerCase();
    if (service !== r.service) quality.normalizedNames++;
    const row = { date: r.date, service, region: r.region.trim(), requests: r.requests, errors: r.errors,
      p95_ms: r.p95_ms, cost_usd: r.cost_usd };
    const key = identity(row);
    const group = groups.get(key) || [];
    if (group.some(previous => JSON.stringify(previous) === JSON.stringify(row))) {
      quality.duplicates++; continue;
    }
    group.push(row);
    groups.set(key, group);
  }
  const rows = [];
  for (const group of groups.values()) {
    if (group.length > 1) {
      quality.ambiguousGroups++;
      quality.ambiguousRows += group.length;
      issues.push(`${group[0].date}: conflicting ${group[0].service} rows excluded (all ${group.length}).`);
      continue;
    }
    const row = group[0];
    if (!validNumber(row.p95_ms)) { row.p95_ms = null; quality.missingLatency++; }
    if (!validNumber(row.cost_usd)) { row.cost_usd = null; quality.invalidCost++; }
    rows.push(row);
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service) || a.region.localeCompare(b.region));
  return { rows, quality, issues };
}

export function summarize(rows) {
  let requests = 0, errors = 0, costCents = 0, costRecords = 0;
  const latencies = [];
  for (const r of rows) {
    requests += r.requests; errors += r.errors;
    if (r.cost_usd !== null) { costCents += Math.round(r.cost_usd * 100); costRecords++; }
    if (r.p95_ms !== null) latencies.push(r.p95_ms);
  }
  latencies.sort((a, b) => a - b);
  const middle = Math.floor(latencies.length / 2);
  const medianP95 = latencies.length === 0 ? null : latencies.length % 2 ? latencies[middle] : (latencies[middle-1] + latencies[middle])/2;
  return { requests, errors, errorRate: requests ? errors / requests * 100 : null,
    cost: costRecords ? costCents / 100 : null, costRecords, medianP95, latencyRecords: latencies.length,
    records: rows.length, days: new Set(rows.map(r => r.date)).size };
}

export const cleaned = cleanData(raw);
export const metadata = {
  services: [...new Set(cleaned.rows.map(r => r.service))].sort(),
  start: cleaned.rows[0].date, end: cleaned.rows.at(-1).date,
  sourceRows: raw.length, retainedRows: cleaned.rows.length,
  quality: cleaned.quality, issues: cleaned.issues
};

function compareWeeks(rows, end) {
  const recentStart = shiftDate(end, -6), earlierStart = shiftDate(end, -13);
  const services = [...new Set(rows.map(r => r.service))];
  const alerts = [];
  const compared = [];
  for (const service of services) {
    const serviceRows = rows.filter(r => r.service === service);
    const previous = summarize(serviceRows.filter(r => r.date >= earlierStart && r.date < recentStart));
    const recent = summarize(serviceRows.filter(r => r.date >= recentStart && r.date <= end));
    // Don't compare incomplete weeks or zero denominators.
    if (previous.days !== 7 || recent.days !== 7 || previous.errorRate === null || recent.errorRate === null) continue;
    compared.push(service);
    const change = recent.errorRate - previous.errorRate;
    if (change >= 0.5) alerts.push({ service, previousRate: previous.errorRate, recentRate: recent.errorRate,
      change, previousP95: previous.medianP95, recentP95: recent.medianP95 });
  }
  alerts.sort((a,b) => b.change - a.change);
  return { alerts, compared };
}

export function dashboard({ service = '', start = metadata.start, end = metadata.end, q = '' } = {}) {
  const services = metadata.services.filter(s => (!service || s === service) && s.includes(q.trim().toLowerCase()));
  const rows = cleaned.rows.filter(r => services.includes(r.service) && r.date >= start && r.date <= end);
  const byService = services.map(service => ({ service, ...summarize(rows.filter(r => r.service === service)) }))
    .sort((a,b) => (b.errorRate ?? -1) - (a.errorRate ?? -1));
  const daily = [];
  for (let date = start; date <= end; date = shiftDate(date, 1)) {
    const summary = summarize(rows.filter(r => r.date === date));
    daily.push({ date, ...summary, expected: services.length });
  }
  const expected = services.length * (Math.round((Date.parse(end) - Date.parse(start))/dayMs) + 1);
  return { filters: { service, start, end, q }, summary: summarize(rows), byService, daily, rows,
    coverage: { expected, observed: rows.length }, ...compareWeeks(rows, end) };
}
