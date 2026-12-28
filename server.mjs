import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { DATA, ROOT, readJson, settings, saveMetaToken, saveGoogleProject, isMain } from './scripts/lib/util.mjs';
import { reportHtml } from './scripts/lib/report.mjs';
import { refresh, SOURCES } from './scripts/refresh.mjs';

const FILES = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/model.js': ['model.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
const stored = (name, fallback = null) => readJson(path.join(DATA, `${name}.json`), fallback);

const bundle = () => ({
  googleProject: settings('google').project, config: settings('brands'), assumptions: settings('assumptions'), status: stored('status', {}),
  google: stored('google-ads'), meta: stored('meta-ads'), reviews: stored('reviews'), awards: stored('awards'),
});

// One refresh at a time, and only when someone asks for it.
const job = { running: false, sources: [], log: [], results: null };
function start(sources, run) {
  Object.assign(job, { running: true, sources, log: [], results: null });
  const log = (m) => { job.log = [...job.log, m].slice(-50); console.log(m); };
  run(sources, log).then((r) => { job.results = r; }, (e) => { job.results = Object.fromEntries(sources.map((s) => [s, { state: 'failed', message: e.message }])); })
    .finally(() => { job.running = false; });
}

async function body(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 200000) throw Object.assign(new Error('Too large'), { code: 413 }); }
  try { return JSON.parse(s || '{}') || {}; } catch { throw Object.assign(new Error('Not valid JSON'), { code: 400 }); }
}

export const createServer = ({ run = refresh } = {}) => http.createServer(async (req, res) => {
  const send = (code, type, content) => res.writeHead(code, {
    'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
  }).end(content);
  const json = (code, v) => send(code, 'application/json', JSON.stringify(v));
  try {
    // Other web pages open in the same browser must not be able to read this or start a refresh.
    const { host, origin } = req.headers;
    if (!/^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(host || '')) return send(403, 'text/plain', 'Not allowed');
    const { pathname } = new URL(req.url, 'http://localhost');
    if (req.method === 'POST') {
      if (origin !== `http://${host}`) return send(403, 'text/plain', 'Not allowed');
      if (pathname === '/api/refresh') {
        const { sources = SOURCES } = await body(req);
        if (!Array.isArray(sources) || !sources.length || sources.some((s) => !SOURCES.includes(s))) return send(400, 'text/plain', 'Unknown source');
        if (job.running) return send(409, 'text/plain', 'A refresh is already running');
        start([...new Set(sources)], run);
        return json(202, job);
      }
      if (pathname === '/api/meta-token') {
        const token = String((await body(req)).token || '').trim();
        if (!/^[\w|.-]{20,1000}$/.test(token)) return send(400, 'text/plain', 'That does not look like a Meta token');
        saveMetaToken(token);
        return json(200, { saved: true });
      }
      if (pathname === '/api/google-project') {
        const project = String((await body(req)).project || '').trim();
        if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)) return send(400, 'text/plain', 'That does not look like a project ID. It has 6 to 30 small letters, numbers and hyphens');
        saveGoogleProject(project);
        return json(200, { saved: true });
      }
      if (pathname === '/api/report') return send(200, 'text/html', reportHtml(bundle(), await body(req)));
      return send(404, 'text/plain', 'Not found');
    }
    if (req.method !== 'GET') return send(405, 'text/plain', 'Method not allowed');
    if (pathname === '/api/data') return json(200, bundle());
    if (pathname === '/api/refresh') return json(200, job);
    const f = FILES[pathname];
    if (!f) return send(404, 'text/plain', 'Not found');
    return send(200, f[1], fs.readFileSync(path.join(ROOT, 'public', f[0])));
  } catch (e) {
    if (e.code === 400 || e.code === 413) return send(e.code, 'text/plain', e.message);
    console.error(e); return send(500, 'text/plain', `Something went wrong: ${e.message}`);
  }
});

if (isMain(import.meta)) {
  const port = Number(process.env.PORT) || 4173, server = createServer();
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Set PORT to another number.` : e.message); process.exit(1); });
  // This computer only.
  server.listen(port, '127.0.0.1', () => console.log(`Dashboard: http://localhost:${port}`));
}
