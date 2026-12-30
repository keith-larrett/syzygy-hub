// functions/lib: a copy of the app's lib files the Daily Brief needs, because a deploy only takes the
// functions folder. Made by `npm run release`; tests/daily-brief.test.js fails if the copy is behind.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** Map(file name -> text) of brief.js and everything it imports, directly or not. */
export function libFiles(root) {
  const out = new Map();
  const queue = ['brief.js'];
  while (queue.length) {
    const name = queue.pop();
    if (out.has(name)) continue;
    const text = readFileSync(join(root, 'app', 'js', 'lib', name), 'utf8');
    out.set(name, text);
    for (const m of text.matchAll(/^(?:import|export)\b[^;]*?from '([^']+)'/gm)) {
      if (!/^\.\/[\w-]+\.js$/.test(m[1])) throw new Error(`${name} imports ${m[1]}, which can't run on the server`);
      queue.push(m[1].slice(2));
    }
  }
  return out;
}

export function syncFunctionsLib(root) {
  const dir = join(root, 'functions', 'lib');
  const files = libFiles(root);
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (f.endsWith('.js') && !files.has(f)) rmSync(join(dir, f));
  for (const [f, text] of files) writeFileSync(join(dir, f), text);
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ type: 'module', description: 'Copied from app/js/lib by npm run release. Do not edit here.' }, null, 2)}\n`);
}
