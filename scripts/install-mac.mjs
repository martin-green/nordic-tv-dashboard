// Builds the app on this Mac and puts it in Applications: npm run install:mac
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, readJson } from './lib/util.mjs';

const stop = (m) => { console.error(`\n${m}\n`); process.exit(1); };
if (process.platform !== 'darwin') stop('This command only works on a Mac.');
const name = `${readJson(path.join(ROOT, 'package.json')).productName}.app`, out = path.join(ROOT, 'dist', 'app');
const builder = path.join(ROOT, 'node_modules', 'electron-builder', 'cli.js');
if (!fs.existsSync(builder)) stop('Something is missing. Run "npm install" first, wait until it is done, then run this again.');
const run = (cmd, args) => execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });

try {
  console.log('\nBuilding the app. This can take a few minutes.\n');
  fs.rmSync(out, { recursive: true, force: true });
  run(process.execPath, [builder, '--mac', 'dir', '--publish', 'never', `-c.directories.output=${out}`, '-c.mac.identity=null']);
  const built = fs.readdirSync(out).map((d) => path.join(out, d, name)).find((f) => fs.existsSync(f));
  if (!built) throw new Error('The build finished but the app was not found');
  // Macs with an Apple chip only open signed apps. "-" signs it for this Mac, without a developer account.
  run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', built]);
  let folder = '/Applications';
  try { fs.accessSync(folder, fs.constants.W_OK); } catch { folder = path.join(os.homedir(), 'Applications'); fs.mkdirSync(folder, { recursive: true }); }
  const target = path.join(folder, name);
  fs.rmSync(target, { recursive: true, force: true });
  run('/usr/bin/ditto', [built, target]);
  run('/usr/bin/open', [target]);
  console.log(`\nFinished. The app is in ${folder} and is opening now. You can close this window.\n`);
} catch (e) { stop(`The app could not be installed: ${e.message}`); }
