// /robots.txt. Search engines may crawl the public site, not the signed-in
// app, and are pointed at the sitemap. Preview deployments ask not to be
// crawled at all, so only the production site is ever indexed.

import type { MetadataRoute } from 'next';
import { PRIVATE_PREFIXES, SITE } from '@/lib/site/routes';

export default function robots(): MetadataRoute.Robots {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') {
    return { rules: { userAgent: '*', disallow: '/' } };
  }
  return {
    rules: { userAgent: '*', allow: '/', disallow: [...PRIVATE_PREFIXES] },
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
