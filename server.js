import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { dashboard, metadata, isDate } from './data.js';

const files = { '/': ['index.html','text/html'], '/style.css': ['style.css','text/css'], '/app.js': ['app.js','text/javascript'] };
const send = (res, status, type, body) => {
  res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
};
const json = (res, status, data) => send(res, status, 'application/json', JSON.stringify(data));
export function makeServer() {
  return createServer(async (req,res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method !== 'GET') return json(res, 405, { error: 'Only GET is supported.' });
      if (url.pathname === '/api/meta') return json(res, 200, metadata);
      if (url.pathname === '/api/usage') {
        const service = url.searchParams.get('service') || '';
        const start = url.searchParams.get('start') ?? metadata.start;
        const end = url.searchParams.get('end') ?? metadata.end;
        const q = url.searchParams.get('q') || '';
        if (service && !metadata.services.includes(service)) return json(res, 400, { error: 'Unknown service.' });
        if (!isDate(start) || !isDate(end) || start > end || start < metadata.start || end > metadata.end) {
          return json(res, 400, { error: `Choose a valid date range within ${metadata.start} to ${metadata.end}.` });
        }
        return json(res, 200, dashboard({ service, start, end, q }));
      }
      if (Object.hasOwn(files, url.pathname)) {
        const [file, type] = files[url.pathname];
        return send(res, 200, type, await readFile(new URL(`./public/${file}`, import.meta.url)));
      }
      return json(res, 404, { error: 'Not found.' });
    } catch (error) {
      console.error(error);
      return json(res, 500, { error: 'Unable to load data.' });
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = makeServer();
  server.once('error', error => {
    if (error.code !== 'EADDRINUSE' || process.env.PORT) throw error;
    console.log('Port 3000 is busy. Using an available port instead.');
    server.listen(0, '127.0.0.1');
  });
  server.once('listening', () => console.log(`Dashboard: http://localhost:${server.address().port}`));
  server.listen(process.env.PORT || 3000, '127.0.0.1');
}
