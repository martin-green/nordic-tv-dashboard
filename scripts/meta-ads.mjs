// Collects Meta ads. Needs META_ACCESS_TOKEN in .env. The calls to Meta are in public/collect/meta.js.
import path from 'node:path';
import { DATA, NotConfigured, config, loadEnv, writeJson, request, isMain } from './lib/util.mjs';
import { collect, describe } from '../public/collect/meta.js';

export async function run(log = console.log, { base, token = process.env.META_ACCESS_TOKEN, out = path.join(DATA, 'meta-ads.json') } = {}) {
  if (!token) throw new NotConfigured('There is no Meta token yet. Press Connect next to Meta ads');
  // One line per search, so that the log stays readable.
  let last = -1;
  const progress = (p) => { if (p.done !== last) { last = p.done; log(`${Math.floor(p.done / p.total * 100)}% done. ${describe(p)}`); } };
  const { data, summary } = await collect({ cfg: config(), token, version: process.env.META_API_VERSION || undefined, base, get: request, progress });
  writeJson(out, data);
  return summary;
}

if (isMain(import.meta)) {
  loadEnv();
  run().then(console.log, (e) => { console.error(e.message); process.exitCode = e instanceof NotConfigured ? 2 : 1; });
}
