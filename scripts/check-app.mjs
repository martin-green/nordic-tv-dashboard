// Starts a built app in an empty folder and checks that it answers with data and can make a report:
//   node scripts/check-app.mjs <path to the app's program file>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL_ = 'http://127.0.0.1:41733', exe = process.argv[2];
if (!exe || !fs.existsSync(exe)) { console.error(`App not found: ${exe}`); process.exit(1); }
if (await fetch(URL_).then(() => true, () => false)) { console.error('The app is already running. Close it first.'); process.exit(1); }

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-smoke-'));
const app = spawn(exe, [`--user-data-dir=${path.join(home, 'browser')}`], { env: { ...process.env, TV_DASHBOARD_HOME: home }, stdio: 'inherit' });
let ended = null;
app.on('exit', (code) => { ended = `The app stopped by itself with code ${code}`; });
app.on('error', (e) => { ended = e.message; });

try {
  let data;
  for (const until = Date.now() + 60000; !data;) {
    if (ended) throw new Error(ended);
    if (Date.now() > until) throw new Error('The app did not answer within a minute');
    data = await fetch(`${URL_}/api/data`).then((r) => r.json(), () => null);
    if (!data) await new Promise((r) => setTimeout(r, 500));
  }
  for (const k of ['google', 'reviews', 'awards']) if (!data[k]) throw new Error(`The app has no ${k} data`);
  if (data.googleProject) throw new Error('The app contains a Google Cloud project ID');
  const report = await fetch(`${URL_}/api/report`, { method: 'POST', headers: { origin: URL_ }, body: '{}' });
  const html = await report.text();
  if (!report.ok || !html.includes('id="report-data"')) throw new Error('The app could not make a report');
  // Give the window time to load, so a crash while drawing is noticed too.
  await new Promise((r) => setTimeout(r, 4000));
  if (ended) throw new Error(ended);
  console.log(`The app works: ${data.google.ads.length} Google ads, ${data.reviews.reviews.length} tests, ${data.awards.awards.length} awards, report ${(html.length / 1e6).toFixed(1)} MB`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
app.kill();
await new Promise((r) => setTimeout(r, 1500));
try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* a temporary folder, cleared by the system later */ }
process.exit();
