// The public face of fundir.ai, for search engines: which pages are meant to
// be found (app/sitemap.ts) and which paths are the signed-in app, kept out of
// crawls (app/robots.ts). Nothing here changes what any page does or who can
// open it; access is still middleware.ts and each page's own checks.

import site from './site.json';

export const SITE = site;

export const absoluteUrl = (path: string) => new URL(path, SITE.url).toString();

export interface PublicPage {
  path: string;
  /** When the page's content last changed (YYYY-MM-DD). Update it with the page, so the sitemap stays honest. */
  updated: string;
  changeFrequency: 'weekly' | 'monthly' | 'yearly';
  priority: number;
}

/** Every page meant to be found in search. A new public page is added here. */
export const PUBLIC_PAGES: readonly PublicPage[] = [
  { path: '/', updated: '2026-12-03', changeFrequency: 'monthly', priority: 1 },
  { path: '/about', updated: '2026-12-03', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/onboarding', updated: '2026-12-03', changeFrequency: 'yearly', priority: 0.6 },
  { path: '/privacy', updated: '2026-08-31', changeFrequency: 'yearly', priority: 0.2 },
  { path: '/terms', updated: '2026-08-31', changeFrequency: 'yearly', priority: 0.2 },
];

/**
 * The signed-in app and its plumbing. Crawlers that follow a link here only
 * reach a sign-in redirect, so they are asked not to. This list must cover
 * every prefix middleware.ts protects (tests/site-seo.test.ts checks).
 *
 * These are prefixes: "/org" also covers "/organizations", so no public page
 * may start with one (also checked by the test).
 *
 * Prospect previews (/preview/…) are deliberately not listed: robots.txt is
 * public, and those pages already tell search engines not to index them.
 */
export const PRIVATE_PREFIXES: readonly string[] = [
  '/api/', '/auth/', '/admin', '/access-denied', '/reset-password', '/lab',
  '/dashboard', '/discover', '/pipeline', '/settings', '/grant/', '/financials', '/calendar', '/reports',
  '/org', '/foundations', '/welcome', '/prospecting', '/cultivation', '/connections', '/applications',
  '/data', '/peers', '/feedback',
];
