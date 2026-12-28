// TV awards from EISA, Ljud & Bild, What Hi-Fi? and T3, plus hand-added entries in config/awards.json.
import path from 'node:path';
import { DATA, config, settings, readJson, writeJson, getPage, pageText, pool, brandOf, isMain } from './lib/util.mjs';

// EISA prints older titles in capitals.
const tidy = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(Eisa|Tv|Oled|Led|Rgb|Lcd|8k)\b/g, (w) => w.toUpperCase()) : s);
const uniq = (list) => [...new Set(list)];

// Pages where an award title is followed by the winning product: "|Title|Product|".
export function pairs(text, title) {
  const cells = text.split('|').map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (let i = 0; i < cells.length - 1; i++) if (title.test(cells[i])) out.push({ award: cells[i], product: cells[i + 1] });
  return out;
}

async function eisa(brands) {
  const base = 'https://www.eisa-awards.org';
  const html = await getPage(`${base}/awards/`);
  const items = [...html.matchAll(/"url":"([^"]+)","name":"([^"]+)"/g)]
    .map((m) => ({ url: m[1].replace(/\\\//g, '/'), product: m[2] }))
    .filter((i) => i.url.startsWith(`${base}/awards/`) && brandOf(i.product, brands));
  const current = (await pool(items, 4, async ({ url, product }) => {
    const m = pageText(await getPage(url)).match(/\|(EISA [^|]*?\bTV\b[^|]*?) (\d{4}-\d{4})\|/);
    return m && { award: m[1], year: m[2], product, url };
  })).filter(Boolean);
  const hist = await getPage(`${base}/history/home-theatre-vision/`);
  const years = uniq([...hist.matchAll(/href="([^"]+\/home-theatre-vision-(\d{4}-\d{4})\/)"/g)].map((m) => m[1]))
    .filter((u) => u.startsWith(`${base}/history/`)).sort().slice(-1);
  const past = (await pool(years, 2, async (url) => pairs(pageText(await getPage(url)), /^EISA .*\bTV\b/)
    .map((p) => ({ ...p, year: url.match(/(\d{4}-\d{4})/)[1], url })))).flat();
  return [...current, ...past].map((a) => ({ ...a, body: 'EISA', region: 'Europe' }));
}

async function ljudochbild() {
  const base = 'https://www.ljudochbild.se';
  const index = await getPage(`${base}/arets-basta/`);
  const urls = uniq([...index.matchAll(/href="([^"]*\/arets-basta\/tv-apparater-\d{4}-\d{4}\/)"/g)].map((m) => m[1]));
  return (await pool(urls, 2, async (url) => {
    const text = pageText(await getPage(url));
    const winners = text.slice(Math.max(0, text.indexOf('Vinnare av Årets bästa')));
    return pairs(winners, /^Årets bästa .*TV\b(?!-app)/).map((p) => ({ ...p, year: url.match(/(\d{4}-\d{4})/)[1], url, body: 'Ljud & Bild', region: 'Nordic' }));
  })).flat();
}

const whathifi = async (pages) => (await pool(pages, 2, async ({ year, url }) =>
  [...pageText(await getPage(url)).matchAll(/\|(Best [^|:]{3,40}): ([^|]{4,60})\|/g)]
    .map((m) => ({ award: `${m[1]} TV`, product: m[2], year, url, body: 'What Hi-Fi?', region: 'International' })))).flat();

const t3 = async (pages) => (await pool(pages, 2, async ({ year, url }) => {
  const heads = [...(await getPage(url)).matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/g)].map((m) => pageText(m[1]).replace(/\|/g, ''));
  return pairs(heads.join('|'), /^Best .*\bTV$/).map((p) => ({ ...p, year, url, body: 'T3', region: 'International' }));
})).flat();

export async function run(log = console.log) {
  const { brands } = config(), cfg = settings('awards');
  const file = path.join(DATA, 'awards.json');
  const previous = readJson(file, { awards: [] }).awards;
  const problems = [];
  const jobs = { EISA: () => eisa(brands), 'Ljud & Bild': () => ljudochbild(), 'What Hi-Fi?': () => whathifi(cfg.whathifi), T3: () => t3(cfg.t3) };
  const all = (await Promise.all(Object.entries(jobs).map(async ([name, job]) => {
    try {
      const rows = await job();
      if (!rows.length) throw new Error('no TV awards found, the page layout may have changed');
      log(`${name}: ${rows.length} TV awards`);
      return rows;
    } catch (e) {
      problems.push(`${name}: ${e.message}`);
      return previous.filter((a) => a.body === name);
    }
  }))).flat();
  const awards = [...all, ...cfg.manual]
    .map((a) => ({ ...a, award: tidy(a.award), brand: brandOf(a.product, brands)?.id }))
    .filter((a) => a.brand)
    .sort((a, b) => b.year.localeCompare(a.year) || a.body.localeCompare(b.body) || a.award.localeCompare(b.award));
  if (!awards.length) throw new Error(`No awards found; keeping the previous data. ${problems.join('; ')}`);
  writeJson(file, { fetchedAt: new Date().toISOString(), problems, awards });
  return `${awards.length} awards for the four brands${problems.length ? `, problems: ${problems.join('; ')}` : ''}`;
}

if (isMain(import.meta)) run().then(console.log, (e) => { console.error(e.message); process.exitCode = 1; });
