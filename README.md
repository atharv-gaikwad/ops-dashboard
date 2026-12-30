# Morning brief — service operations

A small full-stack dashboard for an operations lead reviewing 30 days of service usage. It prioritizes what needs investigation, then shows reliability, traffic and spend.

[Open the live dashboard](https://atharv-gaikwad.github.io/ops-dashboard/)

GitHub Pages serves a static demo. It loads the original JSON and runs the same metrics module in the browser. Running locally uses the Node REST API.

## Run locally

Prerequisite: Node.js 20 or newer (with npm). No install or build step is needed. The small fixed dataset fits in memory, so Node built-ins and browser SVG cover the entire workflow.

The original dataset is included. Run these commands from the project directory in Command Prompt.

```sh
npm start
```

Open the URL printed in the terminal. It defaults to http://localhost:3000 and automatically picks an available port if 3000 is busy. Stop with Ctrl+C.

```sh
npm test
```

In Windows PowerShell, use `npm.cmd start` and `npm.cmd test` if script execution is restricted. No execution-policy change is necessary.

## What the dashboard shows

- Three headline metrics: total requests, traffic-weighted error rate and recorded USD cost.
- A service selector, inclusive date-range filter, and case-insensitive service-name search. All metrics, the trend chart and breakdown use the same filters.
- An error-rate trend, a daily p95 chart for one selected service, exact daily numbers and a service table sorted by error rate. Click a service to drill down. The latency chart defaults to the most severe alert or the highest error rate. Its selector changes only latency readings. Chart gaps indicate incomplete coverage or missing readings.
- A watch alert when a service's weighted error rate rises by at least 0.5 percentage points over the last seven selected calendar days compared with the preceding seven. Both windows must have seven observed days; this is a demonstration threshold, not a service-level objective.
- Data coverage and explicit cleaning notes. The dashboard is a historical snapshot, not a live monitoring system.

## Data decisions

| Issue in the supplied JSON | Treatment |
| --- | --- |
| Exact duplicate for `payments-api`, Oct 12 | Remove one duplicate, using date/service/region as the daily record identity. |
| `Payments-API`, Oct 19 | Normalize service names to lowercase. This reveals two different payments records for the same date and region. The unusual record resembles web-gateway traffic, but the source does not prove its identity. Quarantine both conflicting records instead of guessing. |
| Missing web-gateway and payments-api coverage on Oct 19 after quarantine | Mark totals as partial (238 of 240 expected service-days), show per-service coverage, and leave the aggregate daily chart point blank. |
| Null `p95_ms` for media-resize on Oct 5 and auth-api on Oct 15 | Keep requests, errors and cost; exclude nulls from latency summaries. |
| Negative `cost_usd` for search, Oct 9 | Treat as unverified and exclude from recorded cost, while retaining other fields. It may be a legitimate credit; confirm with billing. |
| Out-of-order dates | Sort by date/service/region. |

The raw file is not changed. For a fixed dataset with one expected row per service per day, 241 source records become 238 trusted records. All source request and error counts were valid. Rows with an invalid identity or impossible traffic counts are rejected. Unknown values are not replaced with zero. The cost figure covers 237 valid records, not necessarily the net invoice total.

Requests and errors are summed after filtering. Costs are summed in integer cents. Error rate = sum(errors) / sum(requests) × 100. Median daily p95 is the median of available daily p95 measurements, not an overall request-level percentile. An accurate pooled p95 would require raw latency observations or histograms.

## Findings from the full dataset

- 44,133,921 included requests; 167,073 errors (0.38% weighted error rate).
- $16,616.27 recorded valid cost.
- Investigate `search`: error rate rose from 0.84% (Oct 17–23) to 2.70% (Oct 24–30), an increase of 1.85 percentage points. Median daily p95 went from 264 ms to 1,102 ms. Six services qualified for comparison. Payments and web-gateway lacked complete weeks. Rates and differences are rounded independently. Check recent deployments and logs; the supplied data cannot establish the root cause.

## API

- `GET /api/meta` — services, available dates, cleaning report.
- `GET /api/usage` — cleaned records, metrics, service summaries, daily summaries, coverage, compared services and alerts.
- Optional query parameters: `service`, `start`, `end`, `q`. Example: `http://localhost:3000/api/usage?service=search&start=2026-10-24&end=2026-10-30`.
- Invalid service names or invalid/out-of-range dates return HTTP 400.

## Structure

```text
ops-dashboard/
  data/service-usage.json  # original input
  data.js                 # load the JSON for Node
  metrics.js              # cleaning, summaries, alert logic
  server.js               # API and static files
  public/
    index.html
    style.css
    app.js
  test/data.test.js       # data handling + real HTTP integration tests
  .github/workflows/pages.yml  # test and publish the static demo
  package.json
  README.md
```

## Verification and next step

Seven tests passed on Windows with Node 25.2.1 and npm 11.6.2. They cover cleaning, weighted arithmetic, actual dataset totals, inclusive filters, incomplete weeks, alerts and HTTP responses. A separate startup check on port 3218 returned HTTP 200 for the page, CSS, JavaScript and both endpoints. Independent sums from the original download matched the full response, the final week for search and the API name filter.

Browser permission was denied. Desktop and mobile rendering, interactions and the console remain unverified. To check, open View service, change dates, apply a nonmatching search, reset and switch the latency selector. Check the console and repeat at a narrow width.

This is a historical snapshot with one region per service. It cannot establish root cause. With more time I would replace the fixed alert threshold with service-specific reliability targets and minimum traffic requirements.

AI assistance was used to review and revise the existing dashboard, add tests, check calculations and prepare this documentation.
