import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      allowedOrigins: ['*'],
    },
    // How long a fully prefetched page may be reused (the sidebar loads a page
    // when the pointer rests on its link). 30 seconds is the minimum Next
    // allows and keeps such a page close to live; the default is 5 minutes.
    staleTimes: {
      static: 30,
    },
  },
  // The home page is static HTML in public/landing-v2 (no build step; see
  // docs/landing-v2.md). The request-access page is a Claude Design export
  // (public/request-access, built by scripts/build-request-access.mjs).
  // beforeFiles wins over the app router. The previous home page is still in
  // public/landing: point "/" back at '/landing/index.html' to restore it. Its
  // support.js, ds-base.js and assets are also used by request-access and
  // onboarding, so keep that folder.
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/', destination: '/landing-v2/index.html' },
        { source: '/onboarding', destination: '/request-access/index.html' },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
