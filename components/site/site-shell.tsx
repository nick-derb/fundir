import Link from 'next/link';
import type { ReactNode } from 'react';

// The frame for Fundir's public pages under app/(site): the same paper,
// ink and green as the landing page and the legal pages (components/legal-shell),
// with Instrument Serif for the page title and Inter for everything else.
// Inline styles and an explicit light palette, so a page renders the same
// whatever theme the app has saved, and nothing here depends on the signed-in
// app shell or on any organization's workspace.

export const SITE_COLORS = {
  paper: '#F7F8F7',
  ink: '#101917',
  body: '#33403A',
  mute: '#5E6D67',
  faint: '#8B968F',
  rule: '#E2E6E4',
  accent: '#0C6B5A',
} as const;

const C = SITE_COLORS;
const navLink = { color: C.mute, textDecoration: 'none', fontSize: 14 } as const;

export function SiteShell({ current, children }: { current?: string; children: ReactNode }) {
  const here = (path: string) => (current === path ? { 'aria-current': 'page' as const } : {});
  return (
    <div style={{ minHeight: '100vh', background: C.paper, color: C.ink, fontFamily: 'var(--font-sans)' }}>
      <div style={{ maxWidth: 760, margin: '0 auto', padding: '0 24px' }}>
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', padding: '28px 0' }}>
          <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, color: C.ink, textDecoration: 'none' }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static mark; next/image adds nothing here */}
            <img src="/fundir-mark.png" alt="" width={28} height={25} style={{ display: 'block' }} />
            <span style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.01em' }}>Fundir</span>
          </Link>
          <nav aria-label="Site" style={{ display: 'flex', alignItems: 'center', gap: 22, flexWrap: 'wrap' }}>
            <Link href="/about" style={{ ...navLink, ...(current === '/about' ? { color: C.ink, fontWeight: 500 } : {}) }} {...here('/about')}>About</Link>
            <Link href="/login" style={navLink}>Sign in</Link>
            <a href="/onboarding" style={{ fontSize: 14, fontWeight: 500, color: '#fff', background: C.accent, padding: '8px 16px', borderRadius: 999, textDecoration: 'none' }}>Request access</a>
          </nav>
        </header>

        <main style={{ borderTop: `1px solid ${C.rule}`, paddingTop: 48 }}>{children}</main>

        <footer style={{ marginTop: 56, paddingTop: 22, paddingBottom: 56, borderTop: `1px solid ${C.rule}`, display: 'flex', gap: 22, flexWrap: 'wrap', fontSize: 13.5 }}>
          <Link href="/" style={{ color: C.mute, textDecoration: 'none' }}>Home</Link>
          <Link href="/about" style={{ color: C.mute, textDecoration: 'none' }}>About</Link>
          <Link href="/privacy" style={{ color: C.mute, textDecoration: 'none' }}>Privacy Policy</Link>
          <Link href="/terms" style={{ color: C.mute, textDecoration: 'none' }}>Terms of Service</Link>
          <span style={{ marginLeft: 'auto', color: C.faint }}>© {new Date().getFullYear()} Fundir</span>
        </footer>
      </div>
    </div>
  );
}

/** A section heading inside a public page. */
export const SiteH2 = ({ children }: { children: ReactNode }) => (
  <h2 style={{ fontSize: 19, fontWeight: 600, letterSpacing: '-0.01em', color: C.ink, margin: '44px 0 12px' }}>{children}</h2>
);

/** Body copy inside a public page. */
export const SiteP = ({ children }: { children: ReactNode }) => (
  <p style={{ margin: '0 0 14px', fontSize: 16, lineHeight: 1.7, color: C.body }}>{children}</p>
);

/** Structured data for a page, as one JSON-LD element ("<" escaped so no value can end the element). */
export const JsonLd = ({ data }: { data: object }) => (
  <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />
);
