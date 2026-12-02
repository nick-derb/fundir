// Prospect previews: a read-only look at the workspace Fundir would build for
// an organization that hasn't signed up, opened from an unguessable link that
// expires. Each prospect is one record: its brand (logo included, as a data
// URI), the facts its hero cites (with sources), and where its beta setup
// would start. When the organization says yes, its workspace is created from
// the same record, so what it saw in the preview is what it gets.
//
// Records live in the prospect_previews table, which only the server reads
// (row-level security on, no policies). They are kept out of the repository
// on purpose: a pitch, and the link that opens it, are not public. For local
// work, JSON records in lib/prospects/records/ (gitignored) are read too,
// outside production.

import fs from 'node:fs';
import path from 'node:path';
import { createServerClient } from '@/lib/supabase';
import { parseBrand, type TenantBrand } from '@/lib/brand/types';
import { parseSteps, type SetupStep } from '@/lib/setup-steps';

export interface Prospect {
  slug: string;
  orgName: string;
  shortName: string;
  ein: string | null;
  city: string | null;
  state: string | null;
  expiresAt: string | null;
  brand: TenantBrand;
  facts: Array<{ text: string; source: string }>;
  setup: SetupStep[];
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

export function parseProspect(raw: unknown): Prospect | null {
  const r = raw as Record<string, unknown> | null;
  const brand = parseBrand(r?.brand);
  if (!r || typeof r.slug !== 'string' || typeof r.orgName !== 'string' || !brand) return null;
  return {
    slug: r.slug, orgName: r.orgName,
    shortName: str(r.shortName) ?? r.orgName,
    ein: str(r.ein), city: str(r.city), state: str(r.state), expiresAt: str(r.expiresAt),
    brand,
    facts: Array.isArray(r.facts)
      ? (r.facts as Array<Record<string, unknown>>).filter(f => typeof f.text === 'string' && typeof f.source === 'string' && /^https:\/\//.test(f.source as string)).map(f => ({ text: f.text as string, source: f.source as string }))
      : [],
    setup: parseSteps(r.setup),
  };
}

const expired = (p: Prospect, now: Date) => !!p.expiresAt && new Date(`${p.expiresAt}T23:59:59Z`) < now;

/** Pick the prospect a link opens from a set of { token, record } rows (pure; the loaders below feed it). */
export function prospectFrom(token: string, rows: Array<{ token: string; record: unknown }>, now = new Date()): Prospect | null {
  if (!token || token.length < 16) return null;
  const row = rows.find(r => r.token === token);
  const p = row ? parseProspect(row.record) : null;
  return p && !expired(p, now) ? p : null;
}

function localRows(): Array<{ token: string; record: unknown }> {
  if (process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production') return [];
  try {
    const dir = path.join(process.cwd(), 'lib', 'prospects', 'records');
    return fs.readdirSync(dir).filter(f => f.endsWith('.json')).flatMap(f => {
      const rec = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Record<string, unknown>;
      return typeof rec.token === 'string' ? [{ token: rec.token, record: rec }] : [];
    });
  } catch { return []; }
}

/** The prospect a preview link opens, or null when the link is unknown or expired. */
export async function prospectByToken(token: string): Promise<Prospect | null> {
  if (!token || token.length < 16 || token.length > 128) return null;
  try {
    const { data } = await createServerClient().from('prospect_previews').select('token, record').eq('token', token).maybeSingle();
    if (data) return prospectFrom(token, [{ token: data.token as string, record: data.record }]);
  } catch { /* no table yet, or the database is unreachable */ }
  return prospectFrom(token, localRows());
}
