// Builds one HTML file holding the page, its code and a copy of the data. It works offline.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, ROOT, readJson, settings } from './util.mjs';

const stored = (name, fallback = null) => readJson(path.join(DATA, `${name}.json`), fallback);
export const bundle = () => ({
  googleProject: settings('google').project, config: settings('brands'), assumptions: settings('assumptions'), status: stored('status', {}),
  google: stored('google-ads'), meta: stored('meta-ads'), reviews: stored('reviews'), awards: stored('awards'),
});

const SECTIONS = ['ads', 'reviews', 'awards', 'method'];
const FILTERS = ['country', 'channel', 'area', 'outlet', 'brand'];
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Only what the page shows. Refresh messages and account matching rules stay out of shared files.
export function reportData(all, options = {}) {
  const { config, assumptions, status, google, meta, reviews, awards } = all;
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

// Git can give files Windows line endings, so they are made the same first.
const read = (f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8').replaceAll('\r\n', '\n');
const swap = (s, from, to) => { if (s.split(from).length !== 2) throw new Error(`Page template: expected one "${from}"`); return s.replace(from, () => to); };
// "<" is escaped so that no text in the data can end the script tag.
const embed = (v) => JSON.stringify(v).replaceAll('<', '\\u003c');

const SITE_NOTE = 'An independent overview. It is not affiliated with, or approved by, Samsung, LG, TCL, Hisense, Google or Meta. Every spend figure is an estimate.';
// Samsung's own fonts are left out, so that nobody takes the site for a page from Samsung.
const SITE_STYLE = ':root { --head: system-ui, -apple-system, "Segoe UI", sans-serif; --text: var(--head); }\n';

// Every file of the public site, by name.
export function siteFiles(all) {
  const google = settings('google');
  const setup = { config: all.config, google: { maxGB: google.maxGB, electronicsTopics: google.electronicsTopics } };
  return {
    'index.html': reportHtml(all, { note: SITE_NOTE }, { site: true }),
    'setup.html': swap(read('setup.html'), 'id="setup-config">{}<', `id="setup-config">${embed(setup)}<`),
    'style.css': read('style.css') + SITE_STYLE,
    ...Object.fromEntries(['setup.js', 'store.js', 'theme.js', ...['common', 'google', 'meta', 'classify'].map((f) => `collect/${f}.js`)].map((f) => [f, read(f)])),
  };
}

export function reportHtml(all, options, { site = false } = {}) {
  const data = reportData(all, options);
  if (site) data.report.site = true;
  const code = ['store.js', 'model.js', 'app.js'].map((f) => read(f).replace(/^import .* from '\.\/\w+\.js';\n/gm, '').replace(/^export /gm, '')).join('\n'), theme = read('theme.js');
  if (/^(?:import|export) /m.test(code) || /<\/script/i.test(code + theme)) throw new Error('Report template: the page code cannot be placed in one file');
  let html = read('index.html').replace(/<dialog[\s\S]*?<\/dialog>\n/g, '');
  if (!site) html = html.replace(/<a id="own-link".*?<\/a>/, '<a id="own-link" hidden></a>');
  html = swap(html, '<script src="/theme.js"></script>\n', '');
  html = swap(html, '<link rel="stylesheet" href="/style.css">', `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">\n<style>\n${read('style.css')}${site ? SITE_STYLE : ''}</style>\n<script>\n${theme}</script>`);
  return swap(html, '<script type="module" src="/app.js"></script>', `<script type="application/json" id="report-data">${embed(data)}</script>\n<script type="module">\n${code}</script>`);
}
