import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { PUBLIC_PAGES, PRIVATE_PREFIXES, SITE } from '@/lib/site/routes';
import { applySeo } from '../scripts/lib/seo-head.mjs';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

/** The prefixes middleware.ts sends to sign-in, read from the file itself. */
const protectedPrefixes = () => {
  const m = read('middleware.ts').match(/const PROTECTED\s*=\s*\[([^\]]+)\]/);
  return [...(m?.[1] ?? '').matchAll(/'([^']+)'/g)].map(x => x[1]);
};

describe('robots.txt', () => {
  const env = process.env.VERCEL_ENV;
  afterEach(() => { if (env === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = env; });

  it('keeps crawlers out of every part of the app that middleware protects, and points at the sitemap', () => {
    process.env.VERCEL_ENV = 'production';
    const r = robots();
    const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    const disallow = ([] as string[]).concat(rule.disallow ?? []);
    expect(protectedPrefixes().length).toBeGreaterThan(10);
    for (const p of protectedPrefixes()) expect(disallow.some(d => p.startsWith(d) || d.startsWith(p)), p).toBe(true);
    expect(disallow).toEqual(expect.arrayContaining(['/api/', '/admin']));
    expect(disallow.some(d => d.startsWith('/preview'))).toBe(false);
    expect(r.sitemap).toBe('https://www.fundir.ai/sitemap.xml');
  });

  it('asks crawlers to stay off preview deployments entirely', () => {
    process.env.VERCEL_ENV = 'preview';
    expect(robots().rules).toEqual({ userAgent: '*', disallow: '/' });
  });
});

describe('sitemap.xml', () => {
  it('lists each public page once, at its canonical address, and none inside the app', () => {
    const urls = sitemap().map(e => e.url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls).toContain('https://www.fundir.ai/');
    expect(urls).toContain('https://www.fundir.ai/about');
    for (const u of urls) expect(u.startsWith(`${SITE.url}/`)).toBe(true);
    for (const p of PUBLIC_PAGES) expect(PRIVATE_PREFIXES.some(d => p.path.startsWith(d)), p.path).toBe(false);
  });

  it('only lists pages that exist', () => {
    const fileFor: Record<string, string> = {
      '/': 'public/landing-v2/index.html', '/onboarding': 'public/request-access/index.html',
      '/about': 'app/(site)/about/page.tsx', '/privacy': 'app/privacy/page.tsx', '/terms': 'app/terms/page.tsx',
    };
    for (const p of PUBLIC_PAGES) expect(existsSync(join(root, fileFor[p.path] ?? `missing${p.path}`)), p.path).toBe(true);
  });
});

describe('the static pages as built (scripts/build-landing.mjs, build-request-access.mjs)', () => {
  const landing = read('public/landing-v2/index.html');
  const access = read('public/request-access/index.html');
  const meta = (html: string, key: string) => html.match(new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)"`))?.[1];
  const canonical = (html: string) => html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];

  it('give the home page one headline, a description, a canonical address and a language', () => {
    const h1s = landing.match(/<h1[\s>][\s\S]*?<\/h1>/g) ?? [];
    expect(h1s).toHaveLength(1);
    expect((h1s[0] ?? '').replace(/<[^>]+>/g, '')).toBe('The intelligence layer beneath nonprofit funding.');
    expect(landing).toMatch(/<html lang="en">/);
    expect(landing.match(/<title>/g)?.length).toBe(1);
    expect(meta(landing, 'description')).toBe(SITE.description);
    expect(canonical(landing)).toBe('https://www.fundir.ai/');
  });

  it('give the home page a social card that exists, and Organization data that parses', () => {
    const image = meta(landing, 'og:image')!;
    expect(image).toBe(`${SITE.url}${SITE.image}`);
    expect(existsSync(join(root, 'public', SITE.image))).toBe(true);
    const ld = JSON.parse(landing.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
    const org = ld['@graph'].find((n: { '@type': string }) => n['@type'] === 'Organization');
    expect(org).toMatchObject({ name: 'Fundir', url: 'https://www.fundir.ai/' });
    expect(existsSync(join(root, 'public', new URL(org.logo).pathname))).toBe(true);
  });

  it('link the home page to the public pages', () => {
    for (const href of ['/about', '/privacy', '/terms', '/onboarding']) expect(landing).toContain(`href="${href}"`);
  });

  it('give the request-access page its own description and address', () => {
    expect(access).toMatch(/<html lang="en">/);
    expect(canonical(access)).toBe('https://www.fundir.ai/onboarding');
    expect(meta(access, 'description')).toMatch(/^Request access to the Fundir beta/);
  });

  it('publish no email address on the request-access page, and keep its design template off the web', () => {
    const addresses = [...new Set(access.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? [])];
    expect(addresses).toEqual(['you@organization.org']);
    expect(access).not.toMatch(/mailto:|adminEmail/);
    expect(access).toContain("fetch('/api/request-access'");
    expect(existsSync(join(root, 'public/request-access/RequestAccess.dc.html'))).toBe(false);
    expect(existsSync(join(root, 'templates/request-access/RequestAccess.dc.html'))).toBe(true);
  });

  it('serve the page at "/" that these tests read, with every file it loads in place', () => {
    expect(read('next.config.ts')).toContain("{ source: '/', destination: '/landing-v2/index.html' }");
    const files = [...landing.matchAll(/(?:src|href)="(\/[^"#]+\.(?:js|css|woff2|ico|png))"/g)].map(m => m[1]);
    expect(files.length).toBeGreaterThan(4);
    for (const f of files) expect(existsSync(join(root, 'public', f)) || existsSync(join(root, 'app', f)), f).toBe(true);
    expect(landing).not.toMatch(/https:\/\/(unpkg|fonts\.googleapis|cdn)/);
  });

  it('can be rebuilt without doubling anything', () => {
    const page = '<!DOCTYPE html>\n<html>\n<head>\n<meta name="viewport" content="width=device-width">\n</head><body></body></html>';
    const opts = { path: '/x', title: 'A "quoted" <title>', description: 'D & d' };
    const once = applySeo(page, opts);
    expect(applySeo(once, opts)).toBe(once);
    expect(once).toContain('<title>A &quot;quoted&quot; &lt;title&gt;</title>');
    expect(once).toContain('content="D &amp; d"');
  });
});

describe('the public pages stay separate from workspaces', () => {
  it('never import the app shell, brand records, prospect previews or any organization data', () => {
    for (const f of ['app/(site)/about/page.tsx', 'components/site/site-shell.tsx', 'app/robots.ts', 'app/sitemap.ts', 'lib/site/routes.ts']) {
      const src = read(f);
      expect(src, f).not.toMatch(/app-shell|@\/lib\/brand|@\/lib\/prospects|tenant|supabase|getAuthContext/);
    }
  });
});
