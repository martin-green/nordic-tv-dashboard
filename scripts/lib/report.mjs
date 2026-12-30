// Builds one HTML file holding the page, its code and a copy of the data. It works offline.
import fs from 'node:fs';
import path from 'node:path';
import { embed, fillReport, reportData } from '../../public/report.js';
import { DATA, ROOT, readJson, settings } from './util.mjs';

const stored = (name, fallback = null) => readJson(path.join(DATA, `${name}.json`), fallback);
export const bundle = () => ({
  googleProject: settings('google').project, config: settings('brands'), assumptions: settings('assumptions'), status: stored('status', {}),
  google: stored('google-ads'), meta: stored('meta-ads'), reviews: stored('reviews'), awards: stored('awards'),
});

// Git can give files Windows line endings, so they are made the same first.
const read = (f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8').replaceAll('\r\n', '\n');
const swap = (s, from, to) => { if (s.split(from).length !== 2) throw new Error(`Page template: expected one "${from}"`); return s.replace(from, () => to); };

const SITE_NOTE = 'An independent overview. It is not affiliated with, or approved by, Samsung, LG, TCL, Hisense, Google or Meta. Every spend figure is an estimate.';
// Samsung's own fonts are left out, so that nobody takes the site for a page from Samsung.
const SITE_STYLE = ':root { --head: system-ui, -apple-system, "Segoe UI", sans-serif; --text: var(--head); }\n';

// Every file of the public site, by name.
export function siteFiles(all) {
  const google = settings('google');
  const setup = { config: all.config, google: { maxGB: google.maxGB, electronicsTopics: google.electronicsTopics } };
  const data = reportData(all, { note: SITE_NOTE });
  data.report.site = true;
  return {
    'index.html': fillReport(page({ site: true, style: SITE_STYLE }), data),
    'setup.html': swap(read('setup.html'), 'id="setup-config">{}<', `id="setup-config">${embed(setup)}<`),
    'style.css': read('style.css') + SITE_STYLE,
    ...Object.fromEntries(['setup.js', 'store.js', 'theme.js', ...['common', 'google', 'meta', 'classify'].map((f) => `collect/${f}.js`)].map((f) => [f, read(f)])),
  };
}

export const reportHtml = (all, options) => fillReport(page(), reportData(all, options));

// The page without data. The public site also carries an empty report, which visitors fill with the figures they see.
function page({ site = false, style = '' } = {}) {
  const code = ['store.js', 'model.js', 'report.js', 'app.js'].map((f) => read(f).replace(/^import .* from '\.\/\w+\.js';\n/gm, '').replace(/^export /gm, '')).join('\n'), theme = read('theme.js');
  if (/^(?:import|export) /m.test(code) || /<\/script/i.test(code + theme)) throw new Error('Report template: the page code cannot be placed in one file');
  let html = read('index.html').replace(site ? /<dialog id="(?!report-dialog")[\s\S]*?<\/dialog>\n/g : /<dialog[\s\S]*?<\/dialog>\n/g, '');
  if (!site) html = html.replace(/<a id="own-link".*?<\/a>/, '<a id="own-link" hidden></a>');
  html = swap(html, '<script src="/theme.js"></script>\n', '');
  html = swap(html, '<link rel="stylesheet" href="/style.css">', `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">\n<style>\n${read('style.css')}${style}</style>\n<script>\n${theme}</script>`);
  const empty = site ? `<script type="application/json" id="report-template">${embed(page({ style }))}</script>\n` : '';
  return swap(html, '<script type="module" src="/app.js"></script>', `<script type="application/json" id="report-data">null</script>\n${empty}<script type="module">\n${code}</script>`);
}
