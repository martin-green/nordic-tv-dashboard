// Builds the public site from the collected data: npm run site
// It is one page without refresh or login. GitHub runs the same script in .github/workflows/site.yml.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib/util.mjs';
import { bundle, siteHtml } from './lib/report.mjs';

const all = bundle(), missing = ['google', 'reviews', 'awards'].filter((k) => !all[k]);
if (missing.length) { console.error(`There is no data for: ${missing.join(', ')}. Refresh the data first`); process.exit(1); }
const file = path.join(ROOT, 'dist', 'site', 'index.html');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, siteHtml(all));
console.log(`${file} (${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);
