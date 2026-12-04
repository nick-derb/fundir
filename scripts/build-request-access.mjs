// Builds public/request-access/index.html — the /onboarding request-access page —
// from the Claude Design template (templates/request-access/RequestAccess.dc.html).
//
// Served at /onboarding via a rewrite in next.config.ts. Same hosting model as
// the landing page (scripts/build-landing.mjs): the dc-runtime (support.js) loads
// React and boots the <x-dc>. This page REUSES the landing's already-hosted
// runtime + design-system files (/landing/support.js, /landing/ds-base.js, the
// tokens/bundle it loads, and the mark image) — only field.js is page-specific.
//
// TO UPDATE after tweaking in Claude Design: re-pull the template into
// templates/request-access/ (not public/, which anyone can download) and field.js
// into public/request-access/, then run:  node scripts/build-request-access.mjs
//
// The pulled template stays pristine. This script only (1) rewrites its relative
// paths to absolute /landing//request-access URLs, (2) sets the title and search tags,
// (3) makes the required fields survive the render, so an incomplete form is
// stopped, (4) swaps the design's mailto: submit for a POST to
// /api/request-access, which emails the request server-side to the address in
// REQUEST_ACCESS_TO, confirming only once the server has it, and (5) drops the
// design's "admin email" setting, so no address is published.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { applySeo } from './lib/seo-head.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'templates', 'request-access', 'RequestAccess.dc.html');
const OUT = join(root, 'public', 'request-access', 'index.html');

/** The only address the page may show: the example in the work-email field. */
export const PLACEHOLDER_EMAIL = 'you@organization.org';

let html = readFileSync(SRC, 'utf8');

// 1. Resolve references. Reuse the landing's runtime + DS files; field.js is local.
html = html
  .replace('src="./support.js"', 'src="/landing/support.js"')
  .replace('src="./ds-base.js"', 'src="/landing/ds-base.js"')
  .replace('src="./field.js"', 'src="/request-access/field.js"')
  .replace(/src="\.\.\/\.\.\/assets\/fundir-mark\.png"/g, 'src="/landing/assets/fundir-mark.png"')
  .replace(/href="\.\.\/landing-page\/LandingPage\.dc\.html"/g, 'href="/"');

// 2. Title, language, description, canonical address and social card
//    (scripts/lib/seo-head.mjs).
html = applySeo(html, {
  path: '/onboarding',
  title: 'Request access · Fundir',
  description: 'Request access to the Fundir beta for your nonprofit development team. Fundir is onboarding a small number of teams and replies within 24 hours.',
});

// 3. Required fields. The design marks them with a bare `required`, which the
//    runtime hands to React as an empty string, and React drops it: the submit
//    handler's `[required]` check then found nothing, and an empty form showed
//    "Request received". `required="required"` survives the render.
let requiredCount = 0;
html = html.replace(/(<(?:input|select|textarea)\b[^>]*?\s)required(?=[\s/>])/g, (_, before) => {
  requiredCount += 1;
  return `${before}required="required"`;
});
if (!requiredCount) throw new Error('build-request-access: found no required fields in the design; update step 3.');

// 4. Server-side delivery: replace the design's mailto: submit (the recipient,
//    the message it composed, the redirect and the "Request received" state)
//    with a POST to the API route. The confirmation shows only once the server
//    has the request; otherwise the visitor is told to try again. Validation
//    above it is left intact.
const submit = /const to = this\.props\.adminEmail[\s\S]*?if \(done\) done\.style\.display = 'block';/;
if (!submit.test(html)) throw new Error('build-request-access: the design\'s mailto: submit has changed shape; update step 4.');
html = html.replace(submit, () => `const button = form.querySelector('[data-ra-submit]');
      const note = form.querySelector('[data-ra-note]');
      const busy = on => { if (button) { button.disabled = on; button.style.opacity = on ? '.6' : ''; button.style.cursor = on ? 'default' : ''; } };
      busy(true);
      fetch('/api/request-access', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) })
        .then(res => {
          if (!res.ok) throw new Error('request-access ' + res.status);
          const nameSlot = document.querySelector('[data-ra-name]');
          if (nameSlot && d.first) nameSlot.textContent = d.first.trim();
          form.style.display = 'none';
          if (done) done.style.display = 'block';
        })
        .catch(() => {
          busy(false);
          if (!note) return;
          note.setAttribute('role', 'alert');
          Object.assign(note.style, { fontFamily: "'Inter',-apple-system,BlinkMacSystemFont,sans-serif", fontSize: '13px', letterSpacing: '0', textTransform: 'none', color: '#B4453A' });
          note.textContent = 'Your request didn\\u2019t go through. Please try again.';
        });`);

// 5. The design's settings carried the recipient address as a default
//    ("adminEmail"). The page needs no settings, so the attribute goes.
html = html.replace(/(<script type="text\/x-dc" data-dc-script) data-props="[^"]*"/, '$1');

// Never publish an address: anything that looks like one, other than the
// field's example, stops the build.
const leaked = [...new Set(html.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? [])].filter(e => e !== PLACEHOLDER_EMAIL);
if (leaked.length || /mailto:|adminEmail/.test(html)) {
  throw new Error(`build-request-access: the page would publish an email address (${leaked.join(', ') || 'mailto/adminEmail'}); update steps 4 and 5.`);
}

writeFileSync(OUT, html);
console.log('Wrote', OUT, '—', html.length, 'bytes');
