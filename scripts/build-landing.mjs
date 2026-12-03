// Builds public/landing/index.html — the fundir.ai homepage — from the Claude
// Design landing template + its runtime/modules, all under public/landing/.
//
// SOURCE OF TRUTH: the "Fundir Design System" project on claude.ai/design,
// template templates/landing-page/LandingPage.dc.html. The self-contained
// export exceeds the Design API's 256 KiB per-file read cap, so instead we host
// the raw source files (dc template + support.js runtime + ds-base.js + the
// canvas modules + DS token CSS + _ds_bundle.js + assets/fundir-mark.png). The
// runtime (support.js) loads React from unpkg and boots the <x-dc> on load.
//
// TO UPDATE after tweaking in Claude Design: re-pull these files into
// public/landing/ (ask Claude to pull them via the Design MCP — the dc template,
// the modules, and any changed tokens/bundle), then run:
//     node scripts/build-landing.mjs
// and commit + push. The pulled dc template stays pristine; this script only
// (1) rewrites its "./" paths to "/landing/…" so they resolve when served at "/",
// (2) sets the title, language and search tags (scripts/lib/seo-head.mjs),
// (3) joins the hero's two display lines into one <h1>, (4) adds a footer row of
// links to the public pages, and (5) wires the CTAs to real auth routes.
// tests/site-seo.test.ts checks the built page keeps all of this.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { applySeo, siteJsonLd, SITE } from './lib/seo-head.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'public', 'landing', 'LandingPage.dc.html');
const OUT = join(root, 'public', 'landing', 'index.html');

let html = readFileSync(SRC, 'utf8');

// 1. Resolve relative references against /landing/ (the page is served at "/"
//    via a rewrite, so bare "./x" would otherwise resolve against "/").
html = html.replace(/src="\.\//g, 'src="/landing/');
html = html.replace(/href="\.\//g, 'href="/landing/');
html = html.replace(/assets\/fundir-mark\.png/g, '/landing/assets/fundir-mark.png');

// 2. Title, language, description, canonical address, social card, and the
//    Organization + WebSite records (the template ships with none of these).
html = applySeo(html, { path: '/', title: SITE.title, description: SITE.description, jsonLd: siteJsonLd() });

// 2a. One <h1>. The hero sets its headline as two separately placed display
//     lines; wrap them in a single heading so the page's title reads as one
//     sentence. Each line keeps its own styles (and data-fd-lineb, which the
//     template's responsive rules target), so the layout is unchanged.
const HERO_LINES = /<h1 (style="[^"]*")>([^<]+)<\/h1>\s*<h1 data-fd-lineb="" style="([^"]*)">([^<]+)<\/h1>/;
if (HERO_LINES.test(html)) {
  html = html.replace(HERO_LINES, (_, styleA, a, styleB, b) =>
    `<h1 style="margin:0;font-weight:400"><span ${styleA.replace('style="', 'style="display:block;')}>${a}</span> <span data-fd-lineb="" style="display:block;${styleB}">${b}</span></h1>`);
} else if ((html.match(/<h1[\s>]/g) ?? []).length !== 1) {
  console.warn('! The hero headline changed shape; check the page still has exactly one <h1>.');
}

// 2c. A row of plain links to the public pages above the copyright line, so
//     search engines (and people) can reach them from the home page.
const COPYRIGHT = /(<p style="text-align:center;[^"]*?)margin:36px 0 0;([^"]*">© \d{4} Fundir<\/p>)/;
const LINK = 'color:rgba(247,248,247,.72);text-decoration:none';
const SITE_LINKS = `<nav aria-label="About Fundir" style="display:flex;justify-content:center;gap:24px;flex-wrap:wrap;margin:36px 0 0;padding:0 40px;font-family:Inter,ui-sans-serif,system-ui,sans-serif;font-size:13.5px;position:relative;z-index:3">
<a href="/about" style="${LINK}">About</a>
<a href="/privacy" style="${LINK}">Privacy</a>
<a href="/terms" style="${LINK}">Terms</a>
</nav>
`;
if (COPYRIGHT.test(html) && !html.includes('aria-label="About Fundir"')) {
  html = html.replace(COPYRIGHT, (_, a, b) => `${SITE_LINKS}${a}margin:14px 0 0;${b}`);
} else if (!html.includes('aria-label="About Fundir"')) {
  console.warn('! Footer copyright line not found; the links to /about, /privacy and /terms were not added.');
}

// 2b. Google Search Console site-verification tag (proves domain ownership for
//     Google OAuth branding verification). Injected here so it survives re-pulls
//     of the design template.
const GSC_META = '<meta name="google-site-verification" content="-SIIxl204u88xB92Zmu8jc2Mwnbjpkq-tODsBnonOPE">';
if (!html.includes('google-site-verification')) {
  html = html.replace(/<head>/i, `<head>\n${GSC_META}`);
}

// 3. CTA wiring. Capture-phase delegation on the document so it wins over the
//    design's own handlers and survives React re-renders. Exact (trimmed,
//    lowercased) text match avoids catching the same words in body copy.
const CTA_SCRIPT = `
<script>
/* Injected by scripts/build-landing.mjs — wires the design's CTAs to real routes. */
(function () {
  var MAP = { 'sign in': '/login', 'request access': '/onboarding' };
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('a,button,[role="button"]') : null;
    if (!el) return;
    var href = MAP[(el.textContent || '').trim().toLowerCase()];
    if (href) { e.preventDefault(); e.stopPropagation(); window.location.assign(href); }
  }, true);
  var mark = function () {
    var els = document.querySelectorAll('a,button,[role="button"]');
    for (var i = 0; i < els.length; i++) {
      if (MAP[(els[i].textContent || '').trim().toLowerCase()]) els[i].style.cursor = 'pointer';
    }
  };
  var n = 0, iv = setInterval(function () { mark(); if (++n > 40) clearInterval(iv); }, 200);
})();
</script>`;

html = html.includes('</body>') ? html.replace('</body>', CTA_SCRIPT + '\n</body>') : html + CTA_SCRIPT;

writeFileSync(OUT, html);
console.log('Wrote', OUT, '—', html.length, 'bytes');
