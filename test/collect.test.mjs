import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { classify } from '../public/collect/classify.js';
import { NotConfigured, robotsAllows, config, pageText } from '../scripts/lib/util.mjs';
import { brandFor, build, split, explain as explainGoogle } from '../public/collect/google.js';
import { parseReview } from '../scripts/reviews.mjs';
import { pairs } from '../scripts/awards.mjs';
import { run as meta } from '../scripts/meta-ads.mjs';
import { collect, describe, explain } from '../public/collect/meta.js';

const models = Object.fromEntries(config().brands.map((b) => [b.id, b.models]));
const tv = (text, url, brand = 'samsung') => classify({ text, url, models: models[brand] }).tv;

test('recognises TV ads from real ad text and URLs', () => {
  assert.ok(tv('Samsung www.samsung.com/neo-qled Deal pa 55-115" Neo QLED TV - En TV som ingen annan'));
  assert.ok(tv('Hisense de.hisense.com/smart_tv/55 55 Zoll Smart TV von Hisense', '', 'hisense'));
  assert.ok(tv('Hisense de.hisense.com/rgb/miniled Starke Farben', '', 'hisense'));
  assert.ok(tv('hu.hisense.com/termekek/tv Okostevek', '', 'hisense'));
  assert.ok(tv('How the TSR AiPQ Chip Transforms the TCL X11L & C8L (TCL Europe)', '', 'tcl'));
  assert.ok(tv('', 'https://www.samsung.com/se/tvs/all-tvs/'));
  assert.ok(tv('Suuri televisio olohuoneeseen'));
});

test('leaves out phones, appliances, monitors and TV Plus', () => {
  assert.ok(!tv('Med dig i fokus (Samsung Nordics)', 'https://www.samsung.com/se/watches/galaxy-watch9/buy/'));
  assert.ok(!tv('Samsung Galaxy Z Fold8 Ultra - Elegant och slimmad design'));
  assert.ok(!tv('Odyssey OLED monitor for gaming', 'https://www.samsung.com/se/monitors/gaming/'));
  assert.ok(!tv('Wasmachines en drogers. Ontdek de energiezuinige wasmachines'));
  assert.ok(!tv('Samsung TV Plus gratis kanaler'));
  assert.ok(!tv('', ''));
});

const surf = (o) => Object.entries({ SEARCH: [0, 1000], YOUTUBE: [0, 1000], SHOPPING: [0, 1000], MAPS: [0, 1000], PLAY: [0, 1000], ...o })
  .map(([surface, [lo, hi]]) => ({ surface, times_shown_lower_bound: lo, times_shown_upper_bound: hi }));

test('Google: counts only surfaces with confirmed volume', () => {
  assert.deepEqual(split({ lo: 2000, hi: 3000, s: surf({ SEARCH: [2000, 3000] }) }, 'image'), { search: { lo: 2000, hi: 3000, open: false } });
  assert.deepEqual(split({ lo: 0, hi: 1000, s: surf() }, 'video'), { youtube: { lo: 0, hi: 1000, open: false } });
  assert.deepEqual(split({ lo: 5000, hi: 6000, s: null }, 'image'), { other: { lo: 5000, hi: 6000, open: false } });
  assert.deepEqual(split({ lo: null, hi: null }, 'text'), { search: null });
});

test('Google: keeps volume outside Search and YouTube, and handles ranges without a limit', () => {
  assert.deepEqual(split({ lo: 50000, hi: 60000, s: surf({ YOUTUBE: [10000, 15000] }) }, 'video').other, { lo: 31000, hi: 50000, open: false });
  assert.deepEqual(split({ lo: 10000000, hi: '9223372036854775807', s: surf({ YOUTUBE: [10000000, '9223372036854775807'] }) }, 'image'), { youtube: { lo: 10000000, hi: 10000000, open: true } });
});

test('Google: matches the brands\' accounts and not similar names', () => {
  const b = (name, funder, advertiserId) => brandFor({ name, funder, advertiserId }, config().brands)?.id;
  assert.equal(b('Samsung Electronics Nordic AB', 'MIGHTYHIVE LTD'), 'samsung');
  assert.equal(b('엘지전자 (주)'), 'lg');
  assert.equal(b('GIIR Germany GmbH'), 'lg');
  assert.equal(b('TCL实业控股股份有限公司'), 'tcl');
  assert.equal(b(' Hisense Gorenje Germany GmbH'), 'hisense');
  assert.equal(b('Löwenstark Online-Marketing GmbH', 'Hisense Gorenje Germany GmbH'), 'hisense');
  for (const n of ['LG Sonic', 'LG-CG Västerås Handelsbolag', 'LG디스플레이', 'Molway Däck & Fälg AB', 'Samsung Securities Co., Ltd.', 'CHEIL MEA FZ-LLC']) assert.equal(b(n), undefined, n);
  assert.equal(b('Samsung', 'PM Precision', 'AR12279191429158273025'), undefined);
});

test('Google: refusals say what to do', () => {
  assert.match(explainGoogle('Not found: Project tv-x', 'tv-x'), /not the name or the number/);
  assert.match(explainGoogle('Access Denied: Project p: User does not have bigquery.jobs.create permission in project p.', 'p'), /account that created it/);
  assert.match(explainGoogle('BigQuery API has not been used in project 1 before or it is disabled.', 'p'), /console\.cloud\.google\.com\/bigquery/);
  assert.equal(explainGoogle('Something else.', 'p'), 'BigQuery: Something else.');
});

test('Google: leaves out phone ads and scales ads that began before the window', () => {
  const phone = { id: 'C2', advertiserId: 'A1', name: 'Hisense', format: 'TEXT', topic: 'Internet & Telecom', regions: [] };
  const row = (f) => ({ id: 'C1', advertiserId: 'A1', name: 'Hisense', format: 'VIDEO', topic: 'Electronics', regions: [{ c: 'SE', f, l: '2026-01-10', lo: 1000, hi: 2000, s: null }] });
  const { ads } = build([phone, row('2025-12-22'), row('2026-01-01')], config(), ['Electronics'], 20260101, 20261231);
  assert.deepEqual(ads.map((x) => x.countries.SE.share), [0.5, 1]);
  assert.deepEqual([ads[0].area, ads[0].countries.SE.first, ads[0].format], ['electronics', 20251222, 'video']);
});

test('reads review scores and rejects broken ones', () => {
  const page = (v, best) => `"@type": "Product",\n"name": " Samsung S99H", "datePublished": "2026-07-28T07:jul:1", "reviewRating": { "@type": "Rating", "ratingValue": "${v}", "bestRating": "${best}" }`;
  assert.deepEqual(parseReview(page(5, 6)), { product: 'Samsung S99H', title: '', date: '2026-07-28', score: 5, max: 6 });
  assert.equal(parseReview(page(7, 6)), null);
  assert.equal(parseReview('<p>no rating</p>'), null);
});

test('pairs award titles with winners', () => {
  assert.deepEqual(pairs(pageText('<h2>EISA GAMING TV</h2><p>TCL 55C6K</p><h2>EISA SOUNDBAR</h2><p>X</p>'), /^EISA .*\bTV\b/), [{ award: 'EISA GAMING TV', product: 'TCL 55C6K' }]);
});

test('follows robots.txt, longest rule first', () => {
  const txt = 'User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nDisallow: /search?*\nDisallow: /c/\nAllow: /c/tv$';
  assert.ok(robotsAllows(txt, '/reviews'));
  assert.ok(!robotsAllows(txt, '/search?q=a'));
  assert.ok(!robotsAllows(txt, '/c/x'));
  assert.ok(robotsAllows(txt, '/c/tv'));
});

test('Meta: pages through results, keeps only brand TV ads, and never stores the token', async () => {
  const token = 'SECRET-TOKEN', asked = [];
  const ad = (id, page_name, title, extra) => ({ id, page_name, ad_creative_link_titles: [title], ad_creative_link_captions: ['samsung.com'], ad_delivery_start_time: '2026-11-01', ad_snapshot_url: `https://x/?access_token=${token}`, ...extra });
  const srv = http.createServer((req, res) => {
    const q = new URL(req.url, 'http://x').searchParams;
    asked.push([req.headers.authorization, req.url]);
    const own = q.get('search_page_ids') === '["p1"]' && q.get('ad_reached_countries') === '["SE"]';
    const body = q.get('search_terms') === 'Samsung TV' ? { data: [{ id: '1', page_id: 'p1', page_name: 'Samsung Sverige' }, { id: '3', page_id: 'p3', page_name: 'Elgiganten' }] }
      : !own ? { data: [] } : q.get('after') ? { data: [ad('2', 'Samsung Sverige', 'Galaxy S26 mobil')] } : {
        data: [ad('1', 'Samsung Sverige', 'Neo QLED TV', { age_country_gender_reach_breakdown: [{ country: 'SE', age_gender_breakdowns: [{ male: 100, female: 50 }, { unknown: 5 }] }, { country: 'DE', age_gender_breakdowns: [{ male: 9 }] }] })],
        paging: { cursors: { after: 'c1' }, next: 'https://x/?access_token=SECRET' },
      };
    res.end(JSON.stringify(body));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'meta-')), 'meta.json');
  try {
    await meta(() => {}, { base: `http://127.0.0.1:${srv.address().port}`, token, out });
  } finally { srv.close(); }
  const raw = fs.readFileSync(out, 'utf8'), { ads } = JSON.parse(raw);
  assert.deepEqual(ads.map((a) => a.id), ['1']);
  assert.equal(ads[0].countries.SE.reach, 155);
  assert.ok(!raw.includes(token));
  assert.ok(asked.every(([auth, url]) => auth === `Bearer ${token}` && !url.includes(token) && !url.includes('p3')));
});

test('Meta: says it is not connected when there is no token', async () => {
  await assert.rejects(meta(() => {}, { token: '' }), NotConfigured);
});

test('Meta: explains a refusal without revealing the token', () => {
  const msg = explain({ message: 'HTTP 400', body: '{"error":{"message":"No permission for 12|abc","code":10}}' }, '12|abc');
  assert.match(msg, /No permission/);
  assert.match(msg, /user token/);
  assert.ok(!msg.includes('12|abc'));
});

const answers = (fn) => async (url) => {
  const j = fn(new URL(url).searchParams);
  if (j.error) throw Object.assign(new Error('HTTP 500'), { status: 500, body: JSON.stringify(j) });
  return { json: async () => j };
};

test('Meta: reports progress after every answer, from nothing to all steps', async () => {
  const cfg = config(), seen = [];
  const get = answers((q) => (q.get('search_terms') !== 'Samsung TV' ? { data: [] } : { data: [{ id: q.get('after') || 'a', page_id: 'p', page_name: 'Samsung' }], paging: q.get('after') ? {} : { next: 'x', cursors: { after: 'c' } } }));
  await collect({ cfg, token: 't', get, progress: (p) => seen.push(p) });
  const total = cfg.brands.reduce((n, b) => n + b.metaSearch.length, 0) + cfg.brands.length * Object.keys(cfg.countries).length;
  assert.deepEqual([seen[0].done, seen[0].checked, seen.at(-1).done, seen.at(-1).total, seen.at(-1).checked], [0, 0, total, total, 2]);
  assert.ok(seen.every((p, i) => !i || p.done >= seen[i - 1].done));
  assert.equal(describe(seen[1]), "Finding Samsung's pages, step 1 of 32. 1 ads checked, 1 from the four brands");
});

test('Meta: asks for less when a page is too heavy, and gives up on other errors', async () => {
  const cfg = config(), limits = [];
  const heavy = answers((q) => {
    if (q.get('search_terms')) return { data: q.get('search_terms') === 'LG TV' ? [{ id: '1', page_id: 'p', page_name: 'LG Global' }] : [] };
    limits.push(Number(q.get('limit')));
    return limits.at(-1) > 100 ? { error: { code: 1, message: "Please reduce the amount of data you're asking for, then retry your request" } } : { data: [{ id: '1', page_name: 'LG Global', ad_creative_link_titles: ['LG OLED TV'] }] };
  });
  const { data } = await collect({ cfg, token: 't', get: heavy });
  assert.deepEqual([limits.slice(0, 3), data.ads.length], [[250, 125, 62], 1]);
  await assert.rejects(collect({ cfg, token: 't', get: answers(() => ({ error: { code: 190, message: 'Expired' } })) }), /Make a new one/);
});

test('Meta: leaves out other companies with similar page names', () => {
  const b = (name) => config().brands.filter((x) => new RegExp(x.metaPageName, 'iu').test(name)).map((x) => x.id).join();
  assert.deepEqual(['Samsung', 'LG Global', 'TCL Electronics', 'Hisense Sverige'].map(b), ['samsung', 'lg', 'tcl', 'hisense']);
  for (const n of ['LG Display Global', 'LG Samsung BOE CSOT HKC AUO Innolux LCD Screens of all sizes available', 'LG  WaTer Indonesia', 'LG Söderberg Fastigheter AB', 'TCL CSOT', 'Elgiganten']) assert.equal(b(n), '', n);
});
