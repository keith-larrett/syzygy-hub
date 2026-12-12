// Render the PWA icons from the logo mark. Needs Playwright (dev only): npx playwright or a global install.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // CommonJS require also finds a global install

const root = new URL('..', import.meta.url).pathname;
const svg = readFileSync(join(root, 'app/img/logo-mark.svg'), 'utf8');
const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
const out = join(root, 'app/icons');

const targets = [
  { file: 'icon-192.png', size: 192, pad: 0.1 },
  { file: 'icon-512.png', size: 512, pad: 0.1 },
  { file: 'icon-maskable-512.png', size: 512, pad: 0.22 },
  { file: 'apple-touch-icon.png', size: 180, pad: 0.12 },
  { file: 'favicon-32.png', size: 32, pad: 0.02, transparent: true },
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const t of targets) {
  const inner = Math.round(t.size * (1 - 2 * t.pad));
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(`<html><body style="margin:0;width:${t.size}px;height:${t.size}px;display:grid;place-items:center;background:${t.transparent ? 'transparent' : '#F8F5F0'}"><img src="${dataUrl}" style="width:${inner}px;height:${inner}px"></body></html>`);
  await page.waitForTimeout(100);
  writeFileSync(join(out, t.file), await page.screenshot({ omitBackground: !!t.transparent }));
  console.log('wrote', t.file);
}
await browser.close();
