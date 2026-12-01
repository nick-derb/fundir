// Pin an organization to a region and segment when its record says which.
// The pins drive nightly discovery (the segment's keyword profiles and
// exclusion rules) and the funder-affinity geography. Only fills empty pins —
// a pin set by hand (or CYC's deliberately unpinned record) is never touched.

import { createServerClient } from '@/lib/supabase';
import { getRegion, getSegment } from '@/lib/config/loader';
import { inChicagoMetro } from '@/lib/tenant/geo';
import { inferCause } from '@/lib/tenant/causes';
import { CYC_ORG_CODE } from '@/lib/tenant/profile';

type Db = ReturnType<typeof createServerClient>;

/** Region / segment slugs an organization's record reads as (pure). */
export function inferPins(input: { city?: string | null; state?: string | null; zip?: string | null; ntee?: string | null; text?: string | null }): { region: string | null; segment: string | null } {
  const region = inChicagoMetro(input.city, input.state, input.zip) ? 'chicago-metro' : null;
  const segment = inferCause({ ntee: input.ntee, text: input.text }).key === 'youth' ? 'youth-ost' : null;
  return { region, segment };
}

/** Fill an organization's empty region/segment pins from its record. Returns what was set. */
export async function autoPinOrg(db: Db, orgId: string): Promise<{ region: string | null; segment: string | null }> {
  const { data: org } = await db.from('organizations').select('org_code, name, city, state, ntee_code, region_id, segment_id, profile_data, locations').eq('id', orgId).maybeSingle();
  if (!org || org.org_code === CYC_ORG_CODE) return { region: null, segment: null };
  if (org.region_id && org.segment_id) return { region: null, segment: null };
  const prof = (org.profile_data ?? {}) as { mission_statement?: string; strategic_priorities?: string[] };
  const zip = ((Array.isArray(org.locations) ? org.locations : []) as Array<{ zip?: string }>).find(l => l.zip)?.zip ?? null;
  const want = inferPins({ city: org.city as string, state: org.state as string, zip, ntee: org.ntee_code as string | null, text: [org.name, prof.mission_statement, ...(prof.strategic_priorities ?? [])].filter(Boolean).join('. ') });
  const patch: Record<string, string> = {};
  if (!org.region_id && want.region) { const r = await getRegion(want.region).catch(() => null); if (r) patch.region_id = r.id; }
  if (!org.segment_id && want.segment) { const s = await getSegment(want.segment).catch(() => null); if (s) patch.segment_id = s.id; }
  if (!Object.keys(patch).length) return { region: null, segment: null };
  await db.from('organizations').update(patch).eq('id', orgId);
  return { region: patch.region_id ? want.region : null, segment: patch.segment_id ? want.segment : null };
}
