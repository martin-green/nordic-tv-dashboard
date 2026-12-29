// Collects Google ads with this computer's Google Cloud login. The query is in public/collect/google.js.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA, NotConfigured, config, settings, writeJson, isMain } from './lib/util.mjs';
import { collect, summary } from '../public/collect/google.js';

const run_ = (file, args, opts) => new Promise((ok, no) => execFile(file, args, { timeout: 60000, windowsHide: true, ...opts }, (e, out) => (e ? no(e) : ok(out))));
async function accessToken(custom) {
  const win = process.platform === 'win32';
  // A Mac app does not get the Terminal's PATH, so the usual install folders are listed here.
  // They go first, because macOS has a stand-in for Python that only asks to install developer tools.
  const macDirs = ['/Library/Frameworks/Python.framework/Versions/Current/bin', path.join(os.homedir(), 'google-cloud-sdk', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/opt/homebrew/share/google-cloud-sdk/bin', '/usr/local/share/google-cloud-sdk/bin'];
  const known = win ? ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].map((k) => path.join(process.env[k] || '', 'Google', 'Cloud SDK', 'google-cloud-sdk', 'bin', 'gcloud.cmd')) : macDirs.map((d) => path.join(d, 'gcloud'));
  const tool = custom || known.find((f) => fs.existsSync(f)) || 'gcloud';
  try {
    const out = win ? await run_('cmd.exe', ['/d', '/s', '/c', `""${tool}" auth print-access-token"`], { windowsVerbatimArguments: true })
      : await run_(tool, ['auth', 'print-access-token'], { env: { ...process.env, PATH: [...macDirs, process.env.PATH].join(':') } });
    if (!out.trim()) throw new Error();
    return out.trim();
  } catch {
    // The original error could contain command output, so it is not passed on.
    throw new Error('Could not get a Google Cloud login. Install the Google Cloud CLI on this computer, run "gcloud auth login" and try again');
  }
}

export async function run(log = console.log) {
  const cfg = config(), g = settings('google');
  if (!g.project) throw new NotConfigured('There is no Google Cloud project yet. Press Connect next to Google ads');
  const data = await collect({ cfg, google: g, project: g.project, token: await accessToken(g.gcloud), log });
  writeJson(path.join(DATA, 'google-ads.json'), data);
  return summary(data, cfg);
}

if (isMain(import.meta)) run().then(console.log, (e) => { console.error(e.message); process.exitCode = 1; });
