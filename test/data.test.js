import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanData, summarize, dashboard, metadata, raw, isDate } from '../data.js';
import { makeServer } from '../server.js';
const row = (overrides={}) => ({ date:'2026-10-01', service:'auth', region:'us', requests:100, errors:2, p95_ms:100, cost_usd:10, ...overrides });

test('deduplicates identical rows, normalizes names and quarantines conflicts', () => {
  const a = row();
  const result = cleanData([a, {...a}, row({date:'2026-10-02',service:'AUTH'}), row({date:'2026-10-02',requests:300})]);
  assert.deepEqual(result.rows, [a]);
  assert.equal(result.quality.duplicates, 1);
  assert.equal(result.quality.normalizedNames, 1);
  assert.equal(result.quality.ambiguousRows, 2);
});
test('weighted rate, missing latency and negative cost handled without discarding traffic', () => {
  const {rows,quality} = cleanData([row({requests:10,errors:1,p95_ms:null,cost_usd:-5}),row({date:'2026-10-02',requests:990,errors:9,p95_ms:200,cost_usd:4.50})]);
  const s = summarize(rows);
  assert.equal(s.requests, 1000); assert.equal(s.errorRate, 1);
  assert.equal(s.cost,4.5); assert.equal(s.medianP95,200);
  assert.equal(quality.missingLatency,1); assert.equal(quality.invalidCost,1);
  assert.equal(summarize([]).errorRate,null);
  assert.equal(isDate('2026-02-30'),false);
});
test('real dataset: eight services, known defects, and deteriorating search', () => {
  assert.equal(raw.length,241); assert.equal(metadata.services.length,8);
  assert.equal(metadata.retainedRows,238);
  assert.equal(metadata.quality.duplicates,1); assert.equal(metadata.quality.ambiguousRows,2);
  assert.equal(metadata.quality.missingLatency,2); assert.equal(metadata.quality.invalidCost,1);
  const all = dashboard(); assert.deepEqual(all.coverage,{expected:240,observed:238});
  assert.equal(all.alerts[0].service,'search'); assert.ok(all.alerts[0].change >= 0.5);
  const filtered = dashboard({service:'search',start:'2026-10-24',end:'2026-10-30'});
  assert.equal(filtered.rows.length,7); assert.equal(filtered.alerts.length,0);
  assert.ok(filtered.rows.every(r=>r.service==='search'));
  assert.equal(dashboard({q:'NOT-A-SERVICE'}).summary.records,0);
});
test('HTTP API serves data, filters and rejects invalid dates/services', async t => {
  const server=makeServer(); await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(base)).status,200);
  const meta = await (await fetch(base + '/api/meta')).json();
  assert.equal(meta.services.length, 8);
  const matches = await (await fetch(base + '/api/usage?q=API')).json();
  assert.deepEqual(matches.byService.map(r => r.service).sort(), ['auth-api','payments-api']);
  assert.equal((await fetch(base + '/data/service-usage.json')).status, 404);
  assert.equal((await fetch(base + '/api/usage', {method:'POST'})).status, 405);
  const response=await fetch(`${base}/api/usage?service=search&start=2026-10-24&end=2026-10-30`);
  assert.equal(response.status,200); assert.equal((await response.json()).rows.length,7);
  assert.equal((await fetch(`${base}/api/usage?start=2026-02-30`)).status,400);
  assert.equal((await fetch(`${base}/api/usage?service=unknown`)).status,400);
  assert.equal((await fetch(`${base}/api/usage?start=2026-10-30&end=2026-10-01`)).status,400);
});

test('full totals and field-specific exclusions match the supplied file', () => {
  const {summary, daily} = dashboard();
  assert.equal(summary.requests, 44133921);
  assert.equal(summary.errors, 167073);
  assert.equal(summary.errorRate, 167073 / 44133921 * 100);
  assert.equal(summary.cost, 16616.27);
  assert.equal(summary.costRecords, 237);
  assert.equal(summary.latencyRecords, 236);
  assert.equal(daily[18].records, 6);
  const oneDay = (service, date) => dashboard({service, start:date, end:date}).summary;
  assert.equal(oneDay('search','2026-10-09').cost, null);
  assert.equal(oneDay('search','2026-10-09').requests, 273809);
  assert.equal(oneDay('auth-api','2026-10-15').medianP95, null);
  assert.equal(oneDay('web-gateway','2026-10-19').records, 0);
  assert.equal(oneDay('payments-api','2026-10-19').records, 0);
});

test('comparison uses the selected end and requires two full weeks', () => {
  const {alerts, compared} = dashboard({start:'2026-10-17'});
  assert.deepEqual(alerts.map(a => a.service), ['search']);
  assert.equal(compared.length, 6);
  assert.ok(!compared.includes('payments-api'));
  assert.equal(alerts[0].previousRate.toFixed(2), '0.84');
  assert.equal(alerts[0].recentRate.toFixed(2), '2.70');
  assert.equal(alerts[0].previousP95, 264);
  assert.equal(alerts[0].recentP95, 1102);
  assert.deepEqual(dashboard({start:'2026-10-18'}).compared, []);
  assert.deepEqual(dashboard({end:'2026-10-14'}).alerts, []);
});

test('invalid values and zero traffic do not produce fake rates or costs', () => {
  const {rows, quality} = cleanData([
    row({requests:0, errors:0, cost_usd:NaN, p95_ms:-1}),
    row({requests:-1}), row({errors:101}), row({errors:0.2})
  ]);
  assert.equal(quality.invalidRows, 3);
  const result = summarize(rows);
  assert.equal(result.errorRate, null);
  assert.equal(result.cost, null);
  assert.equal(result.medianP95, null);
});
