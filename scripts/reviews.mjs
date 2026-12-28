// Editorial TV tests with a published score.
import path from 'node:path';
import { DATA, config, writeJson, getPage, pool, brandOf, decode, isMain, monthsAgo } from './lib/util.mjs';

const MONTHS = 18, LIST_PAGES = 10;
const NOT_TV = /projector|projektor|soundbar|beamer|streaming|headphone|laser-?tv|monitor|rayneo/i;
const upTo = (n, url) => Array.from({ length: n }, (_, i) => url(i + 1));
export const SOURCES = [
  { id: 'ljudochbild', name: 'Ljud & Bild', region: 'Nordic', pages: upTo(LIST_PAGES, (n) => `https://www.ljudochbild.se/kategori/tv/${n > 1 ? `page/${n}/` : ''}`),
    links: /href="(https:\/\/www\.ljudochbild\.se\/test\/tv\/[^"#?]+)"/g },
  { id: 'techradar', name: 'TechRadar', region: 'International', pages: upTo(LIST_PAGES, (n) => `https://www.techradar.com/televisions/reviews${n > 1 ? `/page/${n}` : ''}`),
    links: /href="(https:\/\/www\.techradar\.com\/televisions\/(?:[\w-]+\/)?[\w-]*review[\w-]*)"/g },
  { id: 'whathifi', name: 'What Hi-Fi?', region: 'International', pages: upTo(LIST_PAGES, (n) => `https://www.whathifi.com/tv-home-cinema/televisions/reviews${n > 1 ? `/page/${n}` : ''}`),
    links: /href="(https:\/\/www\.whathifi\.com\/(?:tv-home-cinema\/televisions|reviews)\/[\w-]*(?:review|oled|led|qe|tcl|hisense|lg|samsung)[\w-]*)"/g },
];

// Reads the schema.org review block. Regex instead of JSON.parse because one of
// the sites publishes blocks that are not valid JSON.
export function parseReview(html) {
  const pick = (re) => { const m = html.match(re); return m ? decode(m[1].replace(/\\\//g, '/').replace(/\\"/g, '"')).trim() : ''; };
  const rating = html.match(/"reviewRating"\s*:\s*\{[^}]*?\}/)?.[0];
  if (!rating) return null;
  const num = (k) => { const m = rating.match(new RegExp(`"${k}"\\s*:\\s*"?([\\d.]+)`)); return m ? Number(m[1]) : NaN; };
  const score = num('ratingValue'), max = num('bestRating');
  if (!(score >= 0) || !(max > 0) || score > max) return null;
  return {
    product: pick(/"@type"\s*:\s*"Product"\s*,\s*"name"\s*:\s*"((?:[^"\\]|\\.)*)"/),
    title: pick(/<meta property="og:title" content="([^"]*)"/),
    date: pick(/"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2})/), score, max,
  };
}

export async function run(log = console.log) {
  const { brands } = config();
  const SINCE = monthsAgo(MONTHS).toISOString().slice(0, 10);
  const problems = [];
  const results = await Promise.all(SOURCES.map(async (s) => {
    const urls = new Set();
    await pool(s.pages, 2, async (p) => {
      try { for (const m of (await getPage(p)).matchAll(s.links)) if (!NOT_TV.test(m[1])) urls.add(m[1]); }
      catch (e) { problems.push(`${s.name}: ${e.message}`); }
    });
    const wanted = [...urls].filter((u) => brandOf(u.replace(/[-/]/g, ' '), brands) || s.id === 'whathifi');
    const rows = await pool(wanted, 4, async (url) => {
      try {
        const r = parseReview(await getPage(url));
        if (!r) return null;
        const product = r.product || r.title, brand = brandOf(product, brands) || brandOf(url.split('/').pop().replace(/-/g, ' '), brands);
        if (!brand || NOT_TV.test(product) || r.date < SINCE) return null;
        return { source: s.name, region: s.region, brand: brand.id, product, date: r.date, score: r.score, max: r.max, url };
      } catch (e) { problems.push(`${s.name}: ${e.message}`); return null; }
    });
    const ok = rows.filter(Boolean);
    log(`${s.name}: ${ok.length} scored tests from ${wanted.length} pages`);
    if (!ok.length) problems.push(`${s.name}: no scored tests found, the page layout may have changed`);
    return ok;
  }));
  const reviews = results.flat().sort((a, b) => b.date.localeCompare(a.date));
  if (!reviews.length) throw new Error('No reviews found; keeping the previous data');
  writeJson(path.join(DATA, 'reviews.json'), { fetchedAt: new Date().toISOString(), since: SINCE, problems, reviews });
  return `${reviews.length} tests${problems.length ? `, ${problems.length} problems: ${problems.slice(0, 3).join('; ')}` : ''}`;
}

if (isMain(import.meta)) run().then(console.log, (e) => { console.error(e.message); process.exitCode = 1; });
