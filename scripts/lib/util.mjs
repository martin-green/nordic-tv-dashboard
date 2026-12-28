import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Settings and data live next to the code, except in the installed app, where that folder is read-only.
export const HOME = process.env.TV_DASHBOARD_HOME || ROOT;
export const DATA = path.join(HOME, 'data');
export const UA = 'Mozilla/5.0 (compatible; tv-dashboard/1.0)';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT' && fallback !== undefined) return fallback; throw e; }
};

// Thrown when a source still needs a login or token, which is not a failure.
export class NotConfigured extends Error {}

export function saveGoogleProject(project) {
  const local = readJson(LOCAL, {});
  writeJson(LOCAL, { ...local, google: { ...local.google, project } });
}

// Keeps everything else in .env as it is. Only the owner can read the file.
export function saveMetaToken(token) {
  const file = path.join(HOME, '.env');
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').replace(/\s+$/, '').split(/\r?\n/); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const line = `META_ACCESS_TOKEN=${token}`, i = lines.findIndex((l) => /^\s*META_ACCESS_TOKEN\s*=/.test(l));
  if (i < 0) lines.push(line); else lines[i] = line;
  fs.writeFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600 });
}

// Write to a temp file first so a crash never leaves the dashboard with half a file.
export const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1));
  fs.renameSync(tmp, file);
};

// Choices that belong to this computer are kept in config/local.json, which is never shared.
const LOCAL = path.join(HOME, 'config', 'local.json');
export const settings = (name) => ({ ...readJson(path.join(HOME, 'config', `${name}.json`)), ...readJson(LOCAL, {})[name] });
export const config = () => settings('brands');
// Read again before every refresh, so a new token works without a restart.
export function loadEnv() {
  try { Object.assign(process.env, parseEnv(fs.readFileSync(path.join(HOME, '.env'), 'utf8'))); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
}

export async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

// Retries temporary failures only. A 403 or a lasting 429 is a refusal, so we stop there.
export async function request(url, opts = {}, { tries = 4, timeout = 30000, retry429 = true } = {}) {
  for (let i = 1; ; i++) {
    let res, err;
    try {
      res = await fetch(url, { ...opts, headers: { 'user-agent': UA, ...opts.headers }, signal: AbortSignal.timeout(timeout) });
    } catch (e) { err = e; }
    if (res?.ok) return res;
    const temporary = err || (retry429 && res.status === 429) || res.status >= 500;
    if (!temporary || i >= tries) {
      const where = new URL(url);
      const e = new Error(err ? `${where.host}: ${err.message}` : `${where.host}${where.pathname}: HTTP ${res.status}`);
      e.status = res?.status;
      e.body = res ? await res.text().catch(() => '') : '';
      throw e;
    }
    const wait = Number(res?.headers.get('retry-after')) * 1000 || 1500 * 2 ** (i - 1);
    await sleep(Math.min(wait, 60000));
  }
}

const robots = new Map();
export function robotsAllows(txt, pathname) {
  const rules = [];
  let agents = [], inRules = false;
  for (const raw of txt.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') { if (inRules) { agents = []; inRules = false; } agents.push(m[2].toLowerCase()); }
    else if (key === 'allow' || key === 'disallow') {
      inRules = true;
      if (agents.includes('*') && m[2]) rules.push({ allow: key === 'allow', pat: m[2] });
    }
  }
  const hit = rules.filter(({ pat }) => {
    const end = pat.endsWith('$');
    const re = (end ? pat.slice(0, -1) : pat).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    return new RegExp(`^${re}${end ? '$' : ''}`).test(pathname);
  }).sort((a, b) => b.pat.length - a.pat.length || b.allow - a.allow)[0];
  return !hit || hit.allow;
}

export async function getPage(url) {
  const u = new URL(url);
  if (!robots.has(u.origin)) {
    robots.set(u.origin, request(`${u.origin}/robots.txt`).then((r) => r.text(), (e) => { if (e.status === 404) return ''; throw e; }));
  }
  if (!robotsAllows(await robots.get(u.origin), u.pathname + u.search)) throw new Error(`robots.txt disallows ${url}`);
  return (await request(url)).text();
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', aring: 'å', auml: 'ä', ouml: 'ö', Aring: 'Å', Auml: 'Ä', Ouml: 'Ö' };
export const decode = (s) => s
  .replace(/&#x([\da-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&(\w+);/g, (m, n) => ENT[n] ?? m);
// Page text with tag boundaries kept as "|".
export const pageText = (html) => decode(html
  .replace(/<(script|style|svg|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<[^>]+>/g, '|')).replace(/\s+/g, ' ').replace(/(?: ?\| ?)+/g, '|');

export const brandOf = (text, brands) => brands.find((b) => new RegExp(`\\b${b.name}\\b`, 'i').test(text));
export const isMain = (meta) => process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(meta.url);
export const monthsAgo = (n, from = new Date()) => { const d = new Date(from); d.setUTCMonth(d.getUTCMonth() - n); return d; };
export const ymd = (d) => Number(d.toISOString().slice(0, 10).replaceAll('-', ''));
