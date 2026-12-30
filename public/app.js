const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat('en-US');
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const fmt = n => n === null ? '—' : number.format(n);
const pct = n => n === null ? '—' : `${n.toFixed(2)}%`;
const usd = n => n === null ? '—' : money.format(n);
const latency = n => n === null ? '—' : `${fmt(n)} ms`;
let localDashboard;
let meta, requestId = 0;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}
async function getJSON(url) {
  const response = await fetch(url);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Unable to load data.');
  return data;
}
function selectService(service, drillDown = false) {
  $('service').value = service;
  $('q').value = '';
  if (drillDown) $('service').focus();
  load();
}

const shortDate = date => new Date(date).toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', timeZone: 'UTC'
});
function renderAttention(data) {
  const box = $('attention');
  box.replaceChildren();
  box.classList.toggle('neutral', !data.alerts.length);
  if (!data.alerts.length) {
    let message = 'No error rate increased by 0.5 percentage points or more.';
    if (!data.summary.records) message = 'No data matches these filters.';
    else if (!data.compared.length) message = 'A comparison needs two complete weeks of traffic. Try a wider date range.';
    box.append(node('span', message));
    return;
  }
  const dates = data.daily.slice(-14).map(d => shortDate(d.date));
  for (const a of data.alerts) {
    const row = node('div', undefined, 'alert-row');
    const copy = node('div');
    copy.append(node('strong', `Investigate ${a.service} · Error rate up ${a.change.toFixed(2)} percentage points`));
    const rates = `${pct(a.previousRate)} (${dates[0]}–${dates[6]}) → ${pct(a.recentRate)} (${dates[7]}–${dates[13]})`;
    copy.append(node('p', `${rates} · Median daily p95 ${latency(a.previousP95)} → ${latency(a.recentP95)}`));
    row.append(copy);
    if (data.byService.length > 1) {
      const button = node('button', 'View service →');
      button.addEventListener('click', () => selectService(a.service, true));
      row.append(button);
    } else copy.append(node('p', 'Check recent deployments and error logs for this service.'));
    box.append(row);
  }
}

function renderChart(box, points, unit, color) {
  box.replaceChildren();
  const valid = points.filter(p => p.value !== null);
  if (!valid.length) {
    box.append(node('p', 'No complete daily data to plot.', 'empty'));
    return;
  }
  const svgNode = (tag, attrs, text) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const w = box.clientWidth, h = 196, left = 56, right = w - 12;
  const svg = svgNode('svg', {viewBox: `0 0 ${w} ${h}`, role:'img',
    'aria-label': 'Trend in ' + unit + '. Exact values in daily numbers.'});
  const peak = Math.max(...valid.map(p => p.value));
  const step = unit === '%' ? Math.max(0.05, Math.ceil(peak * 5) / 20) : Math.max(10, Math.ceil(peak / 40) * 10);
  const x = i => points.length === 1 ? (left + right)/2 : left + i * (right-left)/(points.length-1);
  const y = v => 164 - 38 * v / step;
  const format = unit === '%' ? pct : latency;
  for (let i = 0; i <= 4; i++) {
    const line = y(i * step);
    svg.append(svgNode('line',{x1:left,x2:right,y1:line,y2:line,stroke:'#e4e9ef'}),
      svgNode('text',{x:left-7,y:line+4,'text-anchor':'end'}, format(i * step)));
  }
  const ticks = Math.min(points.length - 1, Math.max(1, Math.floor((right-left)/85)));
  for (let i = 0; i <= ticks; i++) {
    const index = Math.round(i * (points.length-1) / (ticks || 1));
    const anchor = !ticks ? 'middle' : i === ticks ? 'end' : i === 0 ? 'start' : 'middle';
    svg.append(svgNode('text',{x:x(index),y:h-6,'text-anchor':anchor},shortDate(points[index].date)));
  }
  let path = '';
  points.forEach(({value, date}, i) => {
    if (value === null) return;
    path += (i && points[i-1].value !== null ? 'L' : 'M') + x(i) + ',' + y(value);
    const dot = svgNode('circle',{cx:x(i),cy:y(value),r:3,fill:color});
    dot.append(svgNode('title',{},shortDate(date) + ' · ' + format(value)));
    svg.append(dot);
  });
  svg.append(svgNode('path',{d:path,fill:'none',stroke:color,'stroke-width':2.4,'stroke-linejoin':'round'}));
  box.append(svg);
}

function drawTrends(data) {
  const service = $('latency-service').value;
  const readings = new Map(data.rows.filter(r => r.service === service).map(r => [r.date, r.p95_ms]));
  const rates = data.daily.map(d => ({date:d.date, value:d.records === d.expected ? d.errorRate : null}));
  const times = data.daily.map(d => ({date:d.date, value:readings.get(d.date) ?? null}));
  renderChart($('chart'), rates, '%', '#007d73');
  renderChart($('latency-chart'), times, 'ms', '#6554cf');
  $('latency-heading').textContent = service ? service + ' p95' : 'p95';
  const body = $('daily-table');
  body.replaceChildren();
  if (!data.byService.length) return;
  data.daily.forEach((d, i) => {
    const tr = node('tr');
    const values = [d.date, d.records ? fmt(d.requests) : '—', d.records ? fmt(d.errors) : '—',
      pct(d.errorRate), latency(times[i].value), d.records + ' / ' + d.expected];
    for (const value of values) tr.append(node('td', value));
    body.append(tr);
  });
}

function render(data) {
  const s = data.summary;
  $('requests').textContent = s.records ? fmt(s.requests) : '—';
  $('requests-note').textContent = `${s.records} included daily records`;
  $('rate').textContent = pct(s.errorRate);
  $('errors-note').textContent = s.records ? `${fmt(s.errors)} failed requests` : 'No traffic records';
  $('cost').textContent = usd(s.cost);
  $('cost-note').textContent = `${s.costRecords} of ${s.records} records with valid cost`;
  $('coverage').textContent = `${data.coverage.observed} / ${data.coverage.expected} service-days`;
  renderAttention(data);
  const picker = $('latency-service');
  picker.replaceChildren(...data.byService.map(r => new Option(r.service, r.service)));
  picker.disabled = !data.byService.length;
  if (data.alerts.length) picker.value = data.alerts[0].service;
  $('chart-note').textContent = data.filters.service || 'Selected services · weighted by traffic';
  $('results').hidden = false;
  picker.onchange = () => drawTrends(data);
  window.onresize = () => { if (!$('results').hidden) drawTrends(data); };
  drawTrends(data);
  const serviceBody = $('service-table'); serviceBody.replaceChildren();
  const alertServices = new Set(data.alerts.map(a => a.service));
  for (const r of data.byService) {
    const tr = node('tr');
    const name = node('td');
    const button = node('button', r.service, 'service-link');
    button.type = 'button';
    button.addEventListener('click', () => selectService(r.service, true));
    name.append(button);
    tr.append(name);
    const values = [r.records ? fmt(r.requests) : '—', r.records ? fmt(r.errors) : '—', pct(r.errorRate), latency(r.medianP95), usd(r.cost), `${r.days} / ${data.daily.length}`];
    values.forEach((v,i) => tr.append(node('td', v, i===2 && alertServices.has(r.service) ? 'hot' : undefined)));
    serviceBody.append(tr);
  }
  if (!data.byService.length) {
    const row = node('tr');
    const td = node('td', 'No matching services.', 'empty');
    td.colSpan = 7;
    row.append(td);
    serviceBody.append(row);
  }
  $('daily-details').hidden = !data.byService.length;
  const skipped = data.byService.filter(r => !data.compared.includes(r.service));
  const notes = [];
  if (data.coverage.observed < data.coverage.expected) notes.push('Partial totals · Gaps mark incomplete days.');
  if (data.daily.length >= 14 && skipped.length) notes.push('Weekly comparison unavailable for ' + skipped.map(r => r.service).join(', ') + '.');
  $('status').textContent = notes.join(' ');
}
function renderQuality() {
  const q = meta.quality;
  $('quality-summary').textContent = `${meta.retainedRows} of ${meta.sourceRows} source rows retained`;
  const box = $('quality-details'); const ul = node('ul');
  const notes = [
    `${q.duplicates} exact duplicate removed; input sorted by date and service.`,
    `${q.normalizedNames} service name normalized. ${q.ambiguousRows} conflicting rows quarantined rather than guessing their identities.`,
    ...meta.issues,
    `${q.missingLatency} missing latency values excluded from latency summaries only; never treated as zero.`,
    `${q.invalidCost} invalid cost value excluded from cost totals only; a negative value may be a credit, so verify with billing.`,
    `${q.invalidRows} other invalid rows removed. Coverage assumes one daily row per service in this dataset.`
  ];
  notes.forEach(t => ul.append(node('li',t))); box.append(ul);
  box.append(node('p','Error rate = total errors ÷ total requests, not the mean of daily percentages. Median daily p95 describes the typical reported daily p95; it is not a combined request-level percentile. Alerts require two complete seven-day windows and an increase of at least 0.5 percentage points (a demo threshold, not an SLO).'));
}
async function load() {
  const id = ++requestId;
  $('status').textContent = 'Loading…'; $('results').hidden = true;
  try {
    const params = new URLSearchParams(new FormData($('filters')));
    const data = localDashboard
      ? localDashboard(Object.fromEntries(params))
      : await getJSON(`/api/usage?${params}`);
    if (id === requestId) render(data);
  } catch (error) { if (id === requestId) $('status').textContent = error.message; }
}
function reset() { $('service').value=''; $('start').value=meta.start; $('end').value=meta.end; $('q').value=''; }
async function init() {
  try {
    // GitHub Pages serves static files. The Node version uses the REST API.
    if (location.hostname.endsWith('.github.io')) {
      const { createDashboard } = await import('./metrics.js');
      const source = createDashboard(await getJSON('./service-usage.json'));
      meta = source.metadata;
      localDashboard = source.dashboard;
    } else {
      meta = await getJSON('/api/meta');
    }
    $('dataset-range').textContent = `${shortDate(meta.start)} – ${shortDate(meta.end)}, ${meta.end.slice(0,4)}`;
    for (const service of meta.services) $('service').append(new Option(service, service));
    for (const id of ['start','end']) { $(id).min=meta.start; $(id).max=meta.end; }
    reset(); renderQuality();
    $('filters').addEventListener('submit', e=>{e.preventDefault();load();});
    $('service').addEventListener('change', load);
    $('reset').addEventListener('click',()=>{reset();load();});
    await load();
  } catch (error) { $('status').textContent = `Could not load dashboard: ${error.message}`; }
}
init();
