import { createDashboard } from './metrics.js';
export { cleanData, summarize, isDate } from './metrics.js';
import { existsSync, readFileSync } from 'node:fs';

// The source is daily service/region totals, not individual requests.
const source = new URL('./data/service-usage.json', import.meta.url);
if (!existsSync(source)) throw new Error('Copy the supplied service-usage.json into data/ before running.');
export const raw = JSON.parse(readFileSync(source, 'utf8'));
export const { metadata, dashboard } = createDashboard(raw);
