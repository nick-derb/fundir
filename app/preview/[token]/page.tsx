// A prospect's preview: the workspace Fundir would open for an organization
// that hasn't signed up, at an unguessable link that expires (lib/prospects).
// No sign-in; read-only; never indexed.

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { DashboardView } from '@/components/dashboard/dashboard-view';
import { PreviewFrame } from '@/components/preview/preview-frame';
import { prospectByToken } from '@/lib/prospects';
import { previewDashboard } from '@/lib/prospects/preview-data';
import { brandIconSrc } from '@/lib/brand/icon';
import { openingCookieName } from '@/lib/brand/opening';
import { cookies } from 'next/headers';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ token: string }>; searchParams: Promise<{ view?: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const p = await prospectByToken((await params).token);
  return {
    title: p ? `Fundir · ${p.shortName}` : 'Fundir',
    robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
    referrer: 'no-referrer',
  };
}

export default async function PreviewPage({ params, searchParams }: Params) {
  const { token } = await params;
  const p = await prospectByToken(token);
  if (!p) notFound();
  const view = (await searchParams).view === 'sample' ? 'sample' : 'day-one';
  const { data, brief } = previewDashboard(p, view);
  if (data.hero) data.hero.played = (await cookies()).get(openingCookieName(p.slug))?.value === '1';

  // Where "Start your free beta" goes, from the deployment's settings (not the record), so links never carry an address.
  const contact = process.env.FUNDIR_CONTACT_EMAIL?.trim();
  const contactHref = contact ? `mailto:${contact}?subject=${encodeURIComponent(`Fundir beta for ${p.orgName}`)}` : null;

  return (
    <PreviewFrame orgName={p.orgName} shortName={p.shortName} view={view} replayable={p.brand.hero?.scene === 'assemble' && !!p.brand.hero.dock} base={`/preview/${token}`} contactHref={contactHref} expires={p.expiresAt} facts={p.facts}>
      <AppShell orgName={p.orgName} userName="Your team" userRole="admin" currentOrgCode={`preview-${p.slug}`} orgLogoUrl={brandIconSrc(p.brand)}>
        <DashboardView data={data} brief={brief} trackSeen={false} />
      </AppShell>
    </PreviewFrame>
  );
}
