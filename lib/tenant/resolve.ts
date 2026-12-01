// Load an organization's tenant profile (lib/tenant/profile.ts) from its
// records: the organizations row, its region and segment pins, its own grant
// awards (for the ask range), and its node in the relationship graph.
//
// Cached per process for five minutes — the network engine asks for the
// profile from many functions in one run, and a profile changes only when the
// organization edits its record or imports history.

import { createServerClient } from '@/lib/supabase';
import { getRegion, getSegment } from '@/lib/config/loader';
import { buildTenantProfile, CYC_ORG_CODE, type TenantProfile } from '@/lib/tenant/profile';
import { normalizeOrgName } from '@/lib/network/normalize';

type Db = ReturnType<typeof createServerClient>;

export interface ResolvedTenant extends TenantProfile {
  /** The organization's own node in the relationship graph ("us"), or null when it has none yet. */
  ownNodeId: string | null;
}

const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; p: Promise<ResolvedTenant> }>();

/** Drop cached profiles (after a profile edit or a history import). */
export function clearTenantCache(orgId?: string): void {
  if (orgId) cache.delete(orgId); else cache.clear();
}

/** The organization's tenant profile. Never throws for a missing org: returns a neutral derived profile. */
export function getTenantProfile(db: Db, orgId: string): Promise<ResolvedTenant> {
  const hit = cache.get(orgId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.p;
  const p = loadTenant(db, orgId).catch(e => { cache.delete(orgId); throw e; });
  cache.set(orgId, { at: Date.now(), p });
  return p;
}

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };

async function loadTenant(db: Db, orgId: string): Promise<ResolvedTenant> {
  const { data: org } = await db.from('organizations')
    .select('id, org_code, name, ein, city, state, ntee_code, region_id, segment_id, financial_data, profile_data, locations')
    .eq('id', orgId).maybeSingle();

  if (!org) {
    return { ...buildTenantProfile({ orgId, orgCode: null, name: null }), ownNodeId: null };
  }
  const ownNodeP = ownNode(db, org.ein as string | null, org.name as string | null).catch(() => null);

  // CYC's profile is hand-built; nothing below changes it (its scoring mode is an explicit opt-in).
  if (org.org_code === CYC_ORG_CODE) {
    const mode = ((org.profile_data ?? {}) as { scoring_mode?: string }).scoring_mode;
    return { ...buildTenantProfile({ orgId, orgCode: org.org_code as string, name: org.name as string, scoringMode: mode === 'learned' ? 'learned' : 'classic' }), ownNodeId: await ownNodeP };
  }

  const fin = (org.financial_data ?? {}) as { computed?: { totalRevenue?: number } };
  const prof = (org.profile_data ?? {}) as { current_annual_revenue?: number; current_annual_budget?: number; mission_statement?: string; strategic_priorities?: string[]; geographic_service_area?: string };
  const locations = (Array.isArray(org.locations) ? org.locations : []) as Array<{ zip?: string; postal_code?: string; city?: string }>;

  const [region, segment, awards] = await Promise.all([
    org.region_id ? getRegion(org.region_id as string).catch(() => null) : Promise.resolve(null),
    org.segment_id ? getSegment(org.segment_id as string).catch(() => null) : Promise.resolve(null),
    awardedAmounts(db, orgId),
  ]);

  const profile = buildTenantProfile({
    orgId,
    orgCode: org.org_code as string,
    name: org.name as string,
    ein: org.ein as string | null,
    city: (org.city as string | null) ?? locations.find(l => l.city)?.city ?? null,
    state: org.state as string | null,
    ntee: org.ntee_code as string | null,
    regionSlug: region?.slug ?? null,
    segmentSlug: segment?.slug ?? null,
    revenue: num(fin.computed?.totalRevenue) || num(prof.current_annual_revenue) || num(prof.current_annual_budget),
    missionText: [prof.mission_statement, ...(prof.strategic_priorities ?? []), prof.geographic_service_area].filter(Boolean).join('. '),
    zips: locations.map(l => l.zip ?? l.postal_code ?? '').filter(Boolean),
    awardedAmounts: awards,
  });
  return { ...profile, ownNodeId: await ownNodeP };
}

/**
 * The organization's own node in the relationship graph: by EIN, else a
 * unique exact normalized name (the same rule as known-funders' ownOrgNodeId).
 */
async function ownNode(db: Db, ein: string | null, name: string | null): Promise<string | null> {
  const digits = String(ein ?? '').replace(/\D/g, '');
  if (digits) {
    const { data } = await db.from('network_organizations').select('id').eq('ein', digits.padStart(9, '0')).limit(1).maybeSingle();
    if (data?.id) return data.id as string;
  }
  if (!name) return null;
  const { data: hits } = await db.from('network_organizations').select('id').eq('normalized_name', normalizeOrgName(name)).limit(2);
  return hits && hits.length === 1 ? (hits[0].id as string) : null;
}

/** Award amounts from the organization's own history (Instrumentl export + grant report). */
async function awardedAmounts(db: Db, orgId: string): Promise<number[]> {
  const [subs, report] = await Promise.all([
    db.from('cyc_grant_submissions').select('amount_awarded').eq('org_id', orgId).eq('outcome', 'awarded').limit(2000),
    db.from('org_grant_report').select('awarded').eq('org_id', orgId).gt('awarded', 0).limit(2000),
  ]);
  return [
    ...(subs.data ?? []).map(r => num(r.amount_awarded)),
    ...(report.data ?? []).map(r => num(r.awarded)),
  ].filter(n => n > 0);
}
