// Prepare a release: set the version everywhere and refresh the service worker's precache list.
//   npm run release            -> bumps the patch number (0.1.0 -> 0.1.1)
//   npm run release -- 0.2.0   -> sets an explicit version
// Then upload the app/ folder to /public_html/apps/hub with FileZilla.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { syncFunctionsLib } from './functions-lib.mjs';

const root = new URL('..', import.meta.url).pathname;
const app = join(root, 'app');
const versionFile = join(app, 'js', 'version.js');

const current = readFileSync(versionFile, 'utf8').match(/APP_VERSION = '([^']+)'/)[1];
let next = process.argv[2];
if (!next) {
  const [a, b, c] = current.split('.').map(Number);
  next = `${a}.${b}.${c + 1}`;
}
if (!/^\d+\.\d+\.\d+$/.test(next)) throw new Error(`Bad version: ${next}`);

writeFileSync(versionFile, readFileSync(versionFile, 'utf8').replace(/APP_VERSION = '[^']+'/, `APP_VERSION = '${next}'`));

const indexFile = join(app, 'index.html');
writeFileSync(indexFile, readFileSync(indexFile, 'utf8').replace(/\?v=[\d.]+/g, `?v=${next}`));

const pkgFile = join(root, 'package.json');
writeFileSync(pkgFile, readFileSync(pkgFile, 'utf8').replace(/"version": "[^"]+"/, `"version": "${next}"`));

// The Daily Brief runs on the server with the hub's own rules: copy brief.js and what it imports there.
syncFunctionsLib(root);

// Precache everything the app needs offline.
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.') || name === 'sw.js' || name.endsWith('.md') || name === 'LICENSE') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push('./' + relative(app, p).split(sep).join('/'));
  }
})(app);
files.sort();
files.unshift('./');

const swFile = join(app, 'sw.js');
let sw = readFileSync(swFile, 'utf8');
sw = sw.replace(/const VERSION = '[^']+';/, `const VERSION = '${next}';`);
sw = sw.replace(/const PRECACHE = \[[\s\S]*?\];/, `const PRECACHE = ${JSON.stringify(files, null, 2)};`);
writeFileSync(swFile, sw);

console.log(`Version ${current} -> ${next}. ${files.length} files precached.`);
console.log('functions/lib refreshed. If it changed (git status), it also needs: firebase deploy --only functions');
console.log('Next: commit, then upload app/ to /public_html/apps/hub with FileZilla.');
