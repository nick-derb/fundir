// The search and sharing tags for Fundir's static pages (the landing page at
// "/" and the request-access page at "/onboarding"), which Next.js serves as
// plain HTML, so app metadata never reaches them. The build scripts inject
// these into the design templates, so a re-pull from Claude Design keeps them.
//
// Site-wide facts (address, name, description, images) live in
// lib/site/site.json, shared with app/robots.ts, app/sitemap.ts and the
// public pages under app/(site).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SITE = JSON.parse(readFileSync(join(root, 'lib', 'site', 'site.json'), 'utf8'));

const attr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** JSON for a <script> element: "<" is escaped so no value can close the element. */
const scriptJson = v => JSON.stringify(v).replace(/</g, '\\u003c');

export const absolute = path => new URL(path, SITE.url).toString();

/** The Organization and WebSite records, for the home page. */
export function siteJsonLd() {
  const org = `${SITE.url}/#organization`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', '@id': org, name: SITE.name, url: absolute('/'), logo: absolute(SITE.logo), description: SITE.description },
      { '@type': 'WebSite', '@id': `${SITE.url}/#website`, name: SITE.name, url: absolute('/'), inLanguage: 'en', publisher: { '@id': org } },
    ],
  };
}

/**
 * Description, canonical address, social card and (optionally) JSON-LD for one page.
 * @param {{ path: string, title: string, description: string, jsonLd?: object }} page
 */
export function seoHead({ path, title, description, jsonLd }) {
  const url = absolute(path);
  const lines = [
    '<!-- Search and sharing tags: injected by scripts/lib/seo-head.mjs -->',
    `<meta name="description" content="${attr(description)}">`,
    `<link rel="canonical" href="${attr(url)}">`,
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${attr(SITE.name)}">`,
    `<meta property="og:title" content="${attr(title)}">`,
    `<meta property="og:description" content="${attr(description)}">`,
    `<meta property="og:url" content="${attr(url)}">`,
    `<meta property="og:image" content="${attr(absolute(SITE.image))}">`,
    `<meta property="og:image:width" content="${SITE.imageWidth}">`,
    `<meta property="og:image:height" content="${SITE.imageHeight}">`,
    `<meta property="og:image:alt" content="${attr(SITE.imageAlt)}">`,
    '<meta property="og:locale" content="en_US">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${attr(title)}">`,
    `<meta name="twitter:description" content="${attr(description)}">`,
    `<meta name="twitter:image" content="${attr(absolute(SITE.image))}">`,
  ];
  if (jsonLd) lines.push(`<script type="application/ld+json">${scriptJson(jsonLd)}</script>`);
  return lines.join('\n');
}

/**
 * Puts the page's <title>, language and search tags in place. Idempotent: a
 * page that already has the block is left as it is.
 * @param {string} html
 * @param {{ path: string, title: string, description: string, jsonLd?: object }} page
 */
export function applySeo(html, { path, title, description, jsonLd }) {
  let out = html;
  if (/<html(?![^>]*\blang=)/i.test(out)) out = out.replace(/<html/i, '<html lang="en"');
  out = /<title>[\s\S]*?<\/title>/i.test(out)
    ? out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${attr(title)}</title>`)
    : out.replace(/<head>/i, `<head>\n<title>${attr(title)}</title>`);
  if (!out.includes('injected by scripts/lib/seo-head.mjs')) {
    const block = seoHead({ path, title, description, jsonLd });
    const viewport = out.match(/<meta name="viewport"[^>]*>/i);
    out = viewport ? out.replace(viewport[0], `${viewport[0]}\n${block}`) : out.replace(/<\/title>/i, `</title>\n${block}`);
  }
  return out;
}
