// Uploads the collected data for the installers and the public site to use: npm run data:upload
// It goes to a release called "data" on GitHub. Anyone who can see the repository can download it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA, ROOT } from './lib/util.mjs';

const gh = (...args) => execFileSync('gh', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const NEEDED = ['google-ads.json', 'reviews.json', 'awards.json'];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-data-'));
try {
  const missing = NEEDED.filter((f) => !fs.existsSync(path.join(DATA, f)));
  if (missing.length) throw new Error(`Missing ${missing.join(', ')}. Refresh the data first`);
  const files = [...NEEDED, 'meta-ads.json'].filter((f) => fs.existsSync(path.join(DATA, f)));
  // Run inside the folder, because some versions of tar read "C:" as the name of another computer.
  for (const f of files) fs.copyFileSync(path.join(DATA, f), path.join(tmp, f));
  execFileSync('tar', ['-czf', 'data.tgz', ...files], { cwd: tmp });
  const file = path.join(tmp, 'data.tgz');
  let exists = true;
  try { gh('release', 'view', 'data'); } catch { exists = false; }
  if (exists) gh('release', 'upload', 'data', file, '--clobber');
  else gh('release', 'create', 'data', file, '--prerelease', '--latest=false', '--title', 'Data for the installers and the site', '--notes', 'Used by the release and site builds. Replaced by "npm run data:upload".');
  console.log(`Uploaded ${files.join(', ')} (${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);
} catch (e) { console.error(e.stderr || e.message); process.exitCode = 1; } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
