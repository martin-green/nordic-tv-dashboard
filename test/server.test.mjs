import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

// A separate folder, so the tests never touch the real data or settings.
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-'));
process.env.TV_DASHBOARD_HOME = HOME;
fs.cpSync(new URL('../config', import.meta.url), path.join(HOME, 'config'), { recursive: true });
fs.rmSync(path.join(HOME, 'config', 'local.json'), { force: true });
fs.mkdirSync(path.join(HOME, 'data'));
const SECRET = 'SECRET-LOCAL-MESSAGE', EVIL = '</script><script>alert(1)</script>';
fs.writeFileSync(path.join(HOME, 'data', 'status.json'), JSON.stringify({ google: { state: 'failed', message: SECRET } }));
fs.writeFileSync(path.join(HOME, 'data', 'reviews.json'), JSON.stringify({ fetchedAt: '2026-12-01T00:00:00Z', since: '2025-06-01', reviews: [{ brand: 'lg', product: EVIL, source: 'X', region: 'Nordic', date: '2026-01-01', score: 5, max: 6, url: 'https://example.com' }] }));
const { createServer } = await import('../server.mjs');
const { refresh } = await import('../scripts/refresh.mjs');

let release; const calls = [];
const run = (sources, log) => { calls.push(sources); log('working'); return new Promise((r) => { release = () => r({ [sources[0]]: { state: 'ok', message: 'fine' } }); }); };
const server = createServer({ run });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
test.after(() => { server.close(); fs.rmSync(HOME, { recursive: true, force: true }); });
const host = `127.0.0.1:${server.address().port}`;
const ask = (method, url, body, headers = {}) => new Promise((ok, no) => {
  const req = http.request(`http://${host}${url}`, { method, headers: { origin: `http://${host}`, ...headers } }, async (res) => { let s = ''; for await (const c of res) s += c; ok({ status: res.statusCode, text: s }); });
  req.on('error', no); req.end(body && JSON.stringify(body));
});

test('refresh starts only when asked, one at a time', async () => {
  await ask('GET', '/'); await ask('GET', '/api/data');
  assert.equal(calls.length, 0);
  assert.equal((await ask('POST', '/api/refresh', { sources: ['reviews'] })).status, 202);
  assert.equal((await ask('POST', '/api/refresh', {})).status, 409);
  assert.deepEqual([JSON.parse((await ask('GET', '/api/refresh')).text).running, calls], [true, [['reviews']]]);
  release(); await new Promise((r) => setTimeout(r, 20));
  const done = JSON.parse((await ask('GET', '/api/refresh')).text);
  assert.deepEqual([done.running, done.results.reviews.message], [false, 'fine']);
  assert.equal((await ask('POST', '/api/refresh', { sources: ['rm'] })).status, 400);
});

test('other websites cannot use the server', async () => {
  assert.equal((await ask('POST', '/api/refresh', {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await ask('GET', '/api/data', null, { host: 'evil.example' })).status, 403);
  assert.equal((await ask('GET', '/../.env')).status, 404);
  assert.equal(calls.length, 1);
});

test('a report is one safe file without private details', async () => {
  const { status, text } = await ask('POST', '/api/report', { title: EVIL, note: 'Hello', sections: ['reviews'], state: { country: 'SE', evil: 1 } });
  assert.equal(status, 200);
  for (const bad of [SECRET, 'excludeIds', '<script>alert', 'src="/', 'href="/', '<dialog', 'META_ACCESS_TOKEN']) assert.ok(!text.includes(bad), bad);
  const data = JSON.parse(text.match(/id="report-data">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual([data.report.title, data.report.state, data.report.sections, data.google, data.reviews.reviews.length], [EVIL, { country: 'SE' }, ['reviews'], null, 1]);
});

test('the public site has no private details and says what it is', async () => {
  const { bundle, siteFiles } = await import('../scripts/lib/report.mjs');
  const files = siteFiles({ ...bundle(), googleProject: 'my-private-project' }), html = files['index.html'];
  for (const [name, text] of Object.entries(files)) for (const bad of [SECRET, 'my-private-project', 'META_ACCESS_TOKEN']) assert.ok(!text.includes(bad), `${name}: ${bad}`);
  for (const bad of ['excludeIds', '<script>alert', 'src="/', 'href="/', '<dialog id="google', '<dialog id="meta']) assert.ok(!html.includes(bad), bad);
  const { report } = JSON.parse(html.match(/id="report-data">([\s\S]*?)<\/script>/)[1]);
  assert.ok(report.site && report.note.includes('not affiliated'));
  // The setup page handles keys, so it may only talk to Google and Meta, and every file it loads must be there.
  const setup = files['setup.html'];
  assert.match(setup, /connect-src https:\/\/bigquery\.googleapis\.com https:\/\/graph\.facebook\.com;/);
  assert.equal(JSON.parse(setup.match(/id="setup-config">([\s\S]*?)<\/script>/)[1]).config.brands.length, 4);
  for (const [, f] of setup.matchAll(/(?:src|href)="([\w/]+\.(?:js|css|html))"/g)) assert.ok(files[f], f);
  for (const [name, text] of Object.entries(files)) if (name.endsWith('.js')) for (const [, f] of text.matchAll(/^import .* from '\.\/([\w/]+\.js)';/gm)) assert.ok(files[name.includes('/') ? `collect/${f}` : f], `${name}: ${f}`);
  assert.ok(!(await ask('POST', '/api/report', { site: true })).text.includes('"site":true'));
});

test('a visitor to the public site can save a report with their own figures', async () => {
  const { bundle, siteFiles } = await import('../scripts/lib/report.mjs');
  const { fillReport, reportData } = await import('../public/report.js');
  const html = siteFiles(bundle())['index.html'], read = (s, id) => JSON.parse(s.split(`id="${id}">`)[1].split('</script>')[0]);
  const seen = { ...read(html, 'report-data'), google: { ads: [{ id: EVIL }] }, own: { google: { ads: [] } } };
  const report = fillReport(read(html, 'report-template'), reportData(seen, { title: 'Mine' })), data = read(report, 'report-data');
  assert.deepEqual([data.report.title, data.report.site, data.google.ads[0].id, data.own], ['Mine', undefined, EVIL, undefined]);
  for (const bad of ['<script>alert', '<dialog', 'id="report-template"', 'setup.html', 'src="/', 'href="/']) assert.ok(!report.includes(bad), bad);
});

test('the Google project can be set, and is asked for when missing', async () => {
  const file = path.join(HOME, 'config', 'local.json'), shared = path.join(HOME, 'config', 'google.json'), before = fs.readFileSync(shared, 'utf8');
  assert.equal((await ask('POST', '/api/google-project', { project: '../x' })).status, 400);
  assert.equal((await ask('POST', '/api/google-project', { project: 'my-project-1' })).status, 200);
  assert.equal(JSON.parse((await ask('GET', '/api/data')).text).googleProject, 'my-project-1');
  assert.equal(fs.readFileSync(shared, 'utf8'), before);
  fs.rmSync(file);
  assert.equal((await refresh(['google'], () => {})).google.state, 'not-connected');
  assert.ok(!(await ask('POST', '/api/report', {})).text.includes('googleProject":'));
});

test('saving a Meta token keeps the other settings and is picked up by the next refresh', async () => {
  const file = path.join(HOME, '.env'), token = 'TESTTOKEN'.repeat(4);
  fs.writeFileSync(file, '# note\nMETA_ACCESS_TOKEN=old\nMETA_API_VERSION=v24.0\n');
  assert.equal((await ask('POST', '/api/meta-token', { token: 'bad\nINJECTED=1' })).status, 400);
  const saved = await ask('POST', '/api/meta-token', { token });
  assert.ok(saved.status === 200 && !saved.text.includes(token));
  assert.equal(fs.readFileSync(file, 'utf8'), `# note\nMETA_ACCESS_TOKEN=${token}\nMETA_API_VERSION=v24.0\n`);
  let seen;
  await refresh(['meta'], () => {}, { meta: async () => { seen = process.env.META_ACCESS_TOKEN; return 'ok'; } });
  assert.equal(seen, token);
  assert.equal(JSON.parse(fs.readFileSync(path.join(HOME, 'data', 'status.json'))).google.state, 'not-connected');
});
