// Builds the public site from the collected data: npm run site
// GitHub runs the same script in .github/workflows/site.yml.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib/util.mjs';
import { bundle, siteFiles } from './lib/report.mjs';

const all = bundle(), missing = ['google', 'reviews', 'awards'].filter((k) => !all[k]);
if (missing.length) { console.error(`There is no data for: ${missing.join(', ')}. Refresh the data first`); process.exit(1); }
const dir = path.join(ROOT, 'dist', 'site'), files = siteFiles(all);
fs.rmSync(dir, { recursive: true, force: true });
for (const [name, text] of Object.entries(files)) {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
}
console.log(`${dir}: ${Object.keys(files).length} files, ${(Object.values(files).reduce((n, t) => n + Buffer.byteLength(t), 0) / 1e6).toFixed(1)} MB`);
