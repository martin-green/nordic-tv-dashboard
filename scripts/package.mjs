// Makes the files to give to other people. Every package is built from a cleaned copy of the project:
// it has no token, no Google Cloud project and no refresh messages from this computer.
//   npm run zip:mac       a zip with a guide, for a Mac user
//   npm run zip:source    the source code, for a developer
//   npm run dist          an installer for the kind of computer this runs on
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, readJson, writeJson } from './lib/util.mjs';

const APP = ['package.json', 'package-lock.json', 'server.mjs', 'build', 'config', 'electron', 'public', 'scripts'];
const DATA_FILES = ['google-ads.json', 'meta-ads.json', 'reviews.json', 'awards.json'];
const DIST = path.join(ROOT, 'dist');

function copyClean(dir, files) {
  for (const f of files) fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true });
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  for (const f of DATA_FILES) if (fs.existsSync(path.join(ROOT, 'data', f))) fs.copyFileSync(path.join(ROOT, 'data', f), path.join(dir, 'data', f));
  fs.rmSync(path.join(dir, 'config', 'local.json'), { force: true });
  const google = path.join(dir, 'config', 'google.json');
  writeJson(google, { ...readJson(google), project: '', gcloud: '' });
}

function zip(tmp, name) {
  const out = path.join(DIST, `${name}.zip`);
  fs.rmSync(out, { force: true });
  if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-c', '-f', out, '-C', tmp, name]);
  else execFileSync('zip', ['-qr', out, name], { cwd: tmp });
  return out;
}

const KINDS = {
  mac(tmp) {
    const name = 'Nordic TV Overview Setup', dir = path.join(tmp, name);
    copyClean(dir, APP);
    fs.copyFileSync(path.join(ROOT, 'docs', 'mac-guide.html'), path.join(dir, 'START HERE.html'));
    return [zip(tmp, name)];
  },
  source(tmp) {
    const name = 'nordic-tv-dashboard-source', dir = path.join(tmp, name);
    copyClean(dir, [...APP, 'docs', 'test', 'README.md', '.gitignore']);
    // Written here rather than copied, in case someone has put a real token in the example file.
    fs.writeFileSync(path.join(dir, '.env.example'), '# Copy to .env and fill in, or press Connect in the dashboard. Never share .env.\nMETA_ACCESS_TOKEN=\nMETA_API_VERSION=v24.0\n');
    return [zip(tmp, name)];
  },
  installer(tmp) {
    const dir = path.join(tmp, 'app'), out = path.join(tmp, 'out');
    copyClean(dir, APP);
    const electron = readJson(path.join(ROOT, 'node_modules', 'electron', 'package.json')).version;
    execFileSync(process.execPath, [path.join(ROOT, 'node_modules', 'electron-builder', 'cli.js'), '--projectDir', dir, '--publish', 'never',
      `-c.directories.output=${out}`, `-c.electronVersion=${electron}`, '-c.npmRebuild=false'], { cwd: dir, stdio: 'inherit' });
    const made = fs.readdirSync(out).filter((f) => /\.(?:exe|dmg)$/.test(f)).map((f) => { fs.copyFileSync(path.join(out, f), path.join(DIST, f)); return path.join(DIST, f); });
    if (!made.length) throw new Error('The build finished without an installer');
    const [guide, source] = process.platform === 'win32' ? ['Windows guide.html', 'windows-guide.html'] : ['Mac guide.html', 'mac-dmg-guide.html'];
    fs.copyFileSync(path.join(ROOT, 'docs', source), path.join(DIST, guide));
    made.push(path.join(DIST, guide));
    return made;
  },
};

const make = KINDS[process.argv[2]];
if (!make) { console.error(`Choose one of: ${Object.keys(KINDS).join(', ')}`); process.exit(1); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-package-'));
try {
  fs.mkdirSync(DIST, { recursive: true });
  for (const f of make(tmp)) console.log(`${f} (${(fs.statSync(f).size / 1e6).toFixed(1)} MB)`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
