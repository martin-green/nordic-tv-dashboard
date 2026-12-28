// Google ads from Google's public BigQuery dataset, the official export of the Ads Transparency Center.
// It has no ad text or landing page, so ads are matched on advertiser name and cover all products.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA, NotConfigured, config, settings, writeJson, isMain, monthsAgo, ymd, sleep } from './lib/util.mjs';

const TABLE = 'bigquery-public-data.google_ads_transparency_center.creative_stats';
const API = 'https://bigquery.googleapis.com/bigquery/v2/projects';
const LINK = 'https://adstransparency.google.com/advertiser';
const FORMAT = { TEXT: 'text', IMAGE: 'image', VIDEO: 'video' };
// Where an ad most likely ran when Google gives no split between surfaces.
const LIKELY = { text: 'search', video: 'youtube' };
const CHANNEL = { SEARCH: 'search', YOUTUBE: 'youtube' };
const NO_LIMIT = 1e15; // Google writes the largest possible integer when a range has no upper end.

const dashed = (d) => `${String(d).slice(0, 4)}-${String(d).slice(4, 6)}-${String(d).slice(6)}`;
const number = (s) => (s ? Number(s.replaceAll('-', '')) : null);
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5 + 1;

export function brandFor({ name, funder, advertiserId }, brands) {
  return brands.find(({ googleAdvertisers: g }) => {
    const yes = new RegExp(g.match, 'iu'), no = g.exclude && new RegExp(g.exclude, 'iu');
    return !g.excludeIds?.includes(advertiserId) && [name, funder].some((s) => s && yes.test(s.trim()) && !no?.test(s));
  });
}

// Google lists every surface as "0 to 1,000", including ones the ad never ran on, so a surface
// counts only when its lower bound is above zero. Volume outside Search and YouTube becomes "other".
export function split(region, format) {
  const likely = LIKELY[format] || 'other';
  if (region.hi === null || region.hi === undefined) return { [likely]: null };
  const out = {}, add = (ch, lo, hi, open) => {
    const o = out[ch] ||= { lo: 0, hi: 0, open: false };
    o.lo += lo; o.hi += open ? lo : hi; o.open ||= open;
  };
  const all = (region.s || []).map((s) => ({ ch: CHANNEL[s.surface] || 'other', lo: Number(s.times_shown_lower_bound || 0), hi: Number(s.times_shown_upper_bound || 0) }));
  const lo = Number(region.lo || 0), hi = Number(region.hi), open = hi > NO_LIMIT;
  const used = all.filter((s) => s.lo > 0);
  if (!used.length) { add(likely, lo, hi, open); return out; }
  for (const s of used) add(s.ch, s.lo, s.hi, s.hi > NO_LIMIT);
  const rest = lo - all.reduce((n, s) => n + s.hi, 0);
  if (!open && rest > 0) add('other', rest, hi - used.reduce((n, s) => n + s.lo, 0), false);
  return out;
}

export function build(rows, cfg, topics, from, to) {
  const start = dashed(from), ads = [];
  for (const r of rows) {
    const brand = brandFor(r, cfg.brands);
    if (!brand) continue;
    const format = FORMAT[r.format] || 'other', countries = {};
    for (const g of r.regions) {
      countries[g.c] = {
        first: number(g.f), last: number(g.l), availableFrom: number(g.av),
        // Volume is published for the ad's whole life. This is the part of its run inside the window.
        share: g.f < start ? Number((days(start, g.l) / days(g.f, g.l)).toFixed(4)) : 1,
        surfaces: split(g, format),
      };
    }
    ads.push({
      id: r.id, brand: brand.id, advertiser: r.name.trim(), format, topic: r.topic || '', area: topics.includes(r.topic) ? 'electronics' : 'rest', countries,
      link: `${LINK}/${r.advertiserId}/creative/${r.id}?region=${Object.keys(countries)[0]}`,
    });
  }
  return { from, to, ads };
}

const run_ = (file, args, opts) => new Promise((ok, no) => execFile(file, args, { timeout: 60000, windowsHide: true, ...opts }, (e, out) => (e ? no(e) : ok(out))));
async function accessToken(custom) {
  const win = process.platform === 'win32';
  // A Mac app does not get the Terminal's PATH, so the usual install folders are listed here.
  // They go first, because macOS has a stand-in for Python that only asks to install developer tools.
  const macDirs = ['/Library/Frameworks/Python.framework/Versions/Current/bin', path.join(os.homedir(), 'google-cloud-sdk', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/opt/homebrew/share/google-cloud-sdk/bin', '/usr/local/share/google-cloud-sdk/bin'];
  const known = win ? ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].map((k) => path.join(process.env[k] || '', 'Google', 'Cloud SDK', 'google-cloud-sdk', 'bin', 'gcloud.cmd')) : macDirs.map((d) => path.join(d, 'gcloud'));
  const tool = custom || known.find((f) => fs.existsSync(f)) || 'gcloud';
  try {
    const out = win ? await run_('cmd.exe', ['/d', '/s', '/c', `""${tool}" auth print-access-token"`], { windowsVerbatimArguments: true })
      : await run_(tool, ['auth', 'print-access-token'], { env: { ...process.env, PATH: [...macDirs, process.env.PATH].join(':') } });
    if (!out.trim()) throw new Error();
    return out.trim();
  } catch {
    // The original error could contain command output, so it is not passed on.
    throw new Error('Could not get a Google Cloud login. Install the Google Cloud CLI on this computer, run "gcloud auth login" and try again');
  }
}

// Google's own reason, plus what to do about the common ones.
export function explain(message = '', project = '') {
  const hint = /not found: project|invalid project|unknown project/i.test(message) ? `Check the project ID "${project}". It is the ID, not the name or the number`
    : /jobs\.create|access denied|permission/i.test(message) ? `Your Google login cannot use the project "${project}". Log in with the account that created it, or create your own project`
    : /has not been used|is disabled|accessNotConfigured/i.test(message) ? 'Open https://console.cloud.google.com/bigquery once with this project chosen, wait a few minutes and try again'
    : /quota/i.test(message) ? 'The free amount for this month may be used up' : '';
  return `BigQuery: ${message.replace(/\.+$/, '')}.${hint ? ` ${hint}.` : ''}`;
}

const literal = (s) => ({ parameterType: { type: 'STRING' }, parameterValue: { value: s } });
async function query(project, token, body) {
  const call = async (url, post) => {
    let res;
    for (let i = 1; !res; i++) {
      try {
        res = await fetch(url, {
          method: post ? 'POST' : 'GET', signal: AbortSignal.timeout(120000),
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: post && JSON.stringify(post),
        });
      } catch (e) {
        if (i >= 3) throw new Error(`Could not reach BigQuery: ${e.cause?.code || e.message}`);
        await sleep(2000 * i);
      }
    }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(explain(j.error?.message || `HTTP ${res.status}`, project));
    return j;
  };
  const url = `${API}/${project}/queries`;
  // The request id stops a repeated call from running the query twice.
  let r = await call(url, { useLegacySql: false, location: 'US', timeoutMs: 60000, requestId: randomUUID(), ...body });
  if (body.dryRun) return r;
  const { jobId } = r.jobReference, rows = [];
  for (const until = Date.now() + 10 * 60000; ;) {
    if (r.jobComplete) for (const x of r.rows || []) rows.push(x.f.map((c) => c.v));
    if (r.jobComplete && !r.pageToken) break;
    if (Date.now() > until) throw new Error('BigQuery took more than 10 minutes');
    if (!r.jobComplete) await sleep(1000);
    r = await call(`${url}/${jobId}?location=US&timeoutMs=60000${r.pageToken ? `&pageToken=${encodeURIComponent(r.pageToken)}` : ''}`);
  }
  if (rows.length !== Number(r.totalRows)) throw new Error(`BigQuery returned ${rows.length} of ${r.totalRows} rows`);
  return rows;
}

export async function run(log = console.log) {
  const cfg = config(), g = settings('google');
  if (!g.project) throw new NotConfigured('There is no Google Cloud project yet. Press Connect next to Google ads');
  const now = new Date(), from = ymd(monthsAgo(cfg.windowMonths, now)), to = ymd(now);
  const wanted = "r.region_code IN UNNEST(SPLIT(@countries)) AND r.last_shown >= @start";
  const body = {
    parameterMode: 'NAMED',
    queryParameters: [
      { name: 'match', ...literal(cfg.brands.map((b) => `(?:${b.googleAdvertisers.match})`).join('|')) },
      { name: 'countries', ...literal(Object.keys(cfg.countries).join(',')) }, { name: 'start', ...literal(dashed(from)) },
    ],
    query: `SELECT creative_id, advertiser_id, advertiser_disclosed_name, ad_funded_by, ad_format_type, topic,
      TO_JSON_STRING(ARRAY(SELECT AS STRUCT r.region_code c, r.first_shown f, r.last_shown l, r.times_shown_lower_bound lo, r.times_shown_upper_bound hi,
        r.times_shown_availability_date av, r.surface_serving_stats.surface_serving_stats s FROM UNNEST(region_stats) r WHERE ${wanted}))
      FROM \`${TABLE}\`
      WHERE (REGEXP_CONTAINS(LOWER(TRIM(IFNULL(advertiser_disclosed_name, ''))), @match) OR REGEXP_CONTAINS(LOWER(TRIM(IFNULL(ad_funded_by, ''))), @match))
        AND EXISTS(SELECT 1 FROM UNNEST(region_stats) r WHERE ${wanted})`,
  };
  const token = await accessToken(g.gcloud);
  const gb = Number((await query(g.project, token, { ...body, dryRun: true })).totalBytesProcessed) / 1e9;
  log(`the query reads ${gb.toFixed(0)} GB of the 1,000 GB free each month`);
  if (gb > g.maxGB) throw new Error(`The query would read ${gb.toFixed(0)} GB, over the ${g.maxGB} GB limit in config/google.json`);
  // BigQuery refuses to run, and to charge for, anything above this limit.
  const raw = await query(g.project, token, { ...body, maximumBytesBilled: String(g.maxGB * 1e9) });
  const rows = raw.map(([id, advertiserId, name, funder, format, topic, regions]) => ({ id, advertiserId, name: name || '', funder, format, topic, regions: JSON.parse(regions) }));
  const data = build(rows, cfg, g.electronicsTopics, from, to);
  const missing = cfg.brands.filter((b) => !data.ads.some((a) => a.brand === b.id));
  if (missing.length) throw new Error(`No ads found for ${missing.map((b) => b.name).join(', ')}; keeping the previous data`);
  writeJson(path.join(DATA, 'google-ads.json'), { fetchedAt: now.toISOString(), ...data });
  return `${data.ads.length} ads: ${cfg.brands.map((b) => `${b.name} ${data.ads.filter((a) => a.brand === b.id).length}`).join(', ')}`;
}

if (isMain(import.meta)) run().then(console.log, (e) => { console.error(e.message); process.exitCode = 1; });
