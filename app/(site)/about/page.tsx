// /about: what Fundir is, what it is built from, who it is for, and how to
// reach it. A public page in the (site) group: no sign-in, no app shell, and
// nothing from any organization's workspace. Every claim here is one the
// landing page or the privacy policy already makes.

import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteShell, SiteH2, SiteP, JsonLd, SITE_COLORS as C } from '@/components/site/site-shell';
import { SITE, absoluteUrl } from '@/lib/site/routes';

const TITLE = 'About Fundir';
const DESCRIPTION = 'Fundir is grant research software for nonprofit development teams, built on IRS 990 filings, foundation boards and each organization’s own program evidence.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: absoluteUrl('/about') },
  openGraph: {
    type: 'website', siteName: SITE.name, title: TITLE, description: DESCRIPTION, url: absoluteUrl('/about'), locale: 'en_US',
    images: [{ url: absoluteUrl(SITE.image), width: SITE.imageWidth, height: SITE.imageHeight, alt: SITE.imageAlt }],
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: [absoluteUrl(SITE.image)] },
};

const a = { color: C.accent, textDecoration: 'underline', textUnderlineOffset: 2 } as const;
const item = { margin: '0 0 10px', fontSize: 16, lineHeight: 1.7, color: C.body } as const;

export default function AboutPage() {
  const contact = process.env.FUNDIR_CONTACT_EMAIL?.trim();
  return (
    <SiteShell current="/about">
      <JsonLd data={{
        '@context': 'https://schema.org',
        '@type': 'AboutPage',
        url: absoluteUrl('/about'),
        name: TITLE,
        description: DESCRIPTION,
        inLanguage: 'en',
        mainEntity: { '@type': 'Organization', '@id': `${SITE.url}/#organization`, name: SITE.name, url: absoluteUrl('/'), logo: absoluteUrl(SITE.logo), description: SITE.description },
      }} />

      <article>
        <h1 style={{ fontFamily: 'var(--font-display)', fontWeight: 400, fontSize: 'clamp(2.4rem,6vw,3.4rem)', lineHeight: 1.05, letterSpacing: '-0.02em', margin: '0 0 20px' }}>
          About Fundir
        </h1>
        <p style={{ margin: '0 0 8px', fontSize: 19, lineHeight: 1.6, color: C.ink, maxWidth: 640 }}>
          Fundir is grant research software for nonprofit development teams. It brings public funding records,
          board networks and an organization&rsquo;s own program evidence into one workspace the whole team can search.
        </p>

        <SiteH2>What Fundir does</SiteH2>
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          <li style={item}>
            <strong style={{ color: C.ink }}>Prospecting.</strong>{' '}Fundir reads foundations&rsquo; IRS filings for what each one gave,
            to whom, and whether it has room to give more, using payout, median grant and grantee turnover.
          </li>
          <li style={item}>
            <strong style={{ color: C.ink }}>Your own evidence.</strong>{' '}Reports, evaluations and workbooks are indexed, so a
            funder&rsquo;s requirements can be checked against what the organization can already show, with the passage each answer comes from.
          </li>
          <li style={item}>
            <strong style={{ color: C.ink }}>Relationships.</strong>{' '}Officers and directors named in public filings are matched
            against the organization&rsquo;s board, past and present, to find people who can make an introduction. Each path shows the filing behind it.
          </li>
        </ul>

        <SiteH2>Where the data comes from</SiteH2>
        <SiteP>Fundir is built on the public record, and each record keeps a link to the filing or document it came from.</SiteP>
        <ul style={{ margin: 0, paddingLeft: 22, listStyle: 'disc' }}>
          <li style={item}>IRS Form 990 and 990-PF filings, from the IRS&rsquo;s <a href="https://www.irs.gov/charities-non-profits/form-990-series-downloads" style={a}>public e-file data</a></li>
          <li style={item}>The IRS <a href="https://www.irs.gov/charities-non-profits/exempt-organizations-business-master-file-extract-eo-bmf" style={a}>Business Master File</a> of exempt organizations</li>
          <li style={item}>Federal grant opportunities from <a href="https://www.grants.gov" style={a}>Grants.gov</a>, and Illinois opportunities published under the state&rsquo;s Grant Accountability and Transparency Act</li>
          <li style={item}>Community Reinvestment Act assessment areas, for finding bank funders, and state charity registries</li>
          <li style={item}>Documents your team adds, which stay in your organization&rsquo;s workspace</li>
        </ul>

        <SiteH2>Who it is for</SiteH2>
        <SiteP>
          Development directors, grant writers and the executive staff they work with. Fundir is in beta, tested with the
          development office at <a href="https://chicagoyouthcenters.org" style={a}>Chicago Youth Centers</a> in Chicago.
        </SiteP>

        <SiteH2>During the beta</SiteH2>
        <SiteP>
          Access is free while Fundir is in beta. Organizations join by request, and each new workspace starts from the
          organization&rsquo;s own public filings. Fundir does not sell personal information or use it for advertising;
          the <Link href="/privacy" style={a}>privacy policy</Link> has the details.
        </SiteP>

        <SiteH2>Get in touch</SiteH2>
        <SiteP>
          To try Fundir with your organization, <a href="/onboarding" style={a}>request access</a>.
          {contact ? <> Or email <a href={`mailto:${contact}`} style={a}>{contact}</a>.</> : null}
        </SiteP>
      </article>
    </SiteShell>
  );
}
