// Renders public/og/fundir.png, the 1200×630 card shown when a Fundir page is
// shared (LinkedIn, Slack, email previews). It is the site's own mark and hero
// line on paper, set in the site's fonts; nothing is invented for the card.
//
//   node scripts/build-og-image.mjs
//
// Needs Playwright with Chromium (pre-installed in Claude Code cloud sessions;
// elsewhere: npx playwright install chromium). Run it again only when the mark
// or the hero line changes, and commit the PNG.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const b64 = p => readFileSync(join(root, p)).toString('base64');
const serif = b64('node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2');
const sans = b64('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2');
const mark = b64('public/fundir-mark.png');

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:'Instrument Serif';src:url(data:font/woff2;base64,${serif}) format('woff2')}
@font-face{font-family:'Inter';font-weight:100 900;src:url(data:font/woff2;base64,${sans}) format('woff2')}
html,body{margin:0}
body{width:1200px;height:630px;background:#F7F8F7;color:#101917;position:relative;overflow:hidden;font-family:Inter,sans-serif}
.mark{position:absolute;left:80px;top:72px;height:84px}
.site{position:absolute;right:80px;top:96px;font-size:26px;font-weight:500;color:#5E6D67;letter-spacing:-.01em}
.rule{position:absolute;left:80px;right:80px;bottom:300px;height:1px;background:#E2E6E4}
h1{position:absolute;left:80px;right:80px;bottom:76px;margin:0;font-family:'Instrument Serif',serif;font-weight:400;font-size:104px;line-height:1;letter-spacing:-.012em}
h1 span{display:block}
h1 span+span{text-align:right}
</style></head><body>
<img class="mark" src="data:image/png;base64,${mark}" alt="">
<div class="site">fundir.ai</div>
<div class="rule"></div>
<h1><span>The intelligence layer</span><span>beneath nonprofit funding.</span></h1>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const out = join(root, 'public', 'og', 'fundir.png');
writeFileSync(out, await page.screenshot({ type: 'png' }));
await browser.close();
console.log('Wrote', out);
