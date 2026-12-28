// Refreshes every source, or just the ones named: node scripts/refresh.mjs google reviews
import path from 'node:path';
import { DATA, NotConfigured, readJson, writeJson, loadEnv, isMain } from './lib/util.mjs';
import { run as google } from './google-ads.mjs';
import { run as meta } from './meta-ads.mjs';
import { run as reviews } from './reviews.mjs';
import { run as awards } from './awards.mjs';

const JOBS = { google, meta, reviews, awards };
export const SOURCES = Object.keys(JOBS);

export async function refresh(names = SOURCES, log = console.log, jobs = JOBS) {
  loadEnv();
  const file = path.join(DATA, 'status.json');
  // Different sites, so they can run side by side. One failing does not stop the others.
  const results = Object.fromEntries(await Promise.all(names.map(async (n) => {
    const at = new Date().toISOString();
    try {
      const message = await jobs[n]((m) => log(`[${n}] ${m}`));
      log(`[${n}] done: ${message}`);
      return [n, { state: 'ok', at, message }];
    } catch (e) {
      const state = e instanceof NotConfigured ? 'not-connected' : 'failed';
      log(`[${n}] ${state === 'failed' ? 'FAILED' : 'skipped'}: ${e.message}`);
      return [n, { state, at, message: e.message }];
    }
  })));
  writeJson(file, { ...readJson(file, {}), ...results });
  return results;
}

if (isMain(import.meta)) {
  const names = process.argv.slice(2), unknown = names.filter((n) => !JOBS[n]);
  if (unknown.length) { console.error(`Unknown source: ${unknown.join(', ')}. Choose from ${SOURCES.join(', ')}`); process.exit(1); }
  const results = await refresh(names.length ? names : SOURCES);
  if (Object.values(results).some((r) => r.state === 'failed')) process.exitCode = 1;
}
