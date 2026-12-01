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
  // Homepage is the Claude Design landing, served as a self-contained static
  // export (public/landing/index.html, built by scripts/build-landing.mjs).
  // beforeFiles wins over the app router, so "/" renders the design directly.
  // Homepage + the request-access page are the Claude Design pages, served as
  // self-contained static exports (public/landing, public/request-access, built
  // by scripts/build-*.mjs). beforeFiles wins over the app router.
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/', destination: '/landing/index.html' },
        { source: '/onboarding', destination: '/request-access/index.html' },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
