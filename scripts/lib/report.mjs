// Builds one HTML file holding the page, its code and a copy of the data. It works offline.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './util.mjs';

const SECTIONS = ['ads', 'reviews', 'awards', 'method'];
const FILTERS = ['country', 'channel', 'area', 'outlet', 'brand'];
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Only what the page shows. Refresh messages and account matching rules stay out of shared files.
export function reportData(bundle, options = {}) {
  const { config, assumptions, status, google, meta, reviews, awards } = bundle;
  const picked = SECTIONS.filter((s) => options.sections?.includes(s)), has = (s) => !picked.length || picked.includes(s);
  const edited = Object.fromEntries(['search', 'youtube', 'other', 'meta'].filter((k) => options.assumptions?.[k]).map((k) => [k, options.assumptions[k]]));
  const ads = has('ads') || has('method');
  return {
    report: {
      title: text(options.title, 120), note: text(options.note, 2000), createdAt: new Date().toISOString(), sections: picked.length ? picked : SECTIONS,
      state: Object.fromEntries(FILTERS.filter((k) => typeof options.state?.[k] === 'string').map((k) => [k, options.state[k]])),
    },
    config: { countries: config.countries, windowMonths: config.windowMonths, brands: config.brands.map(({ id, name, adsNote }) => ({ id, name, adsNote })) },
    assumptions: { ...assumptions, ...edited },
    status: Object.fromEntries(Object.entries(status).map(([k, s]) => [k, { state: s.state }])),
    google: ads ? google : null, meta: ads ? meta : null, reviews: has('reviews') ? reviews : null, awards: has('awards') ? awards : null,
  };
}

export function reportHtml(bundle, options) {
  // Git can give files Windows line endings, so they are made the same first.
  const read = (f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8').replaceAll('\r\n', '\n');
  const data = reportData(bundle, options);
  const swap = (s, from, to) => { if (s.split(from).length !== 2) throw new Error(`Report template: expected one "${from}"`); return s.replace(from, () => to); };
  const code = `${read('model.js').replace(/^export /gm, '')}\n${read('app.js').replace(/^import .* from '\.\/model\.js';\r?\n/, '')}`;
  if (/^(?:import|export) /m.test(code) || /<\/script/i.test(code)) throw new Error('Report template: the page code cannot be placed in one file');
  // "<" is escaped so that no text in the data can end the script tag.
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  let html = read('index.html').replace(/<dialog[\s\S]*?<\/dialog>\n/g, '');
  html = swap(html, '<link rel="stylesheet" href="/style.css">', `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">\n<style>\n${read('style.css')}</style>`);
  return swap(html, '<script type="module" src="/app.js"></script>', `<script type="application/json" id="report-data">${json}</script>\n<script type="module">\n${code}</script>`);
}
