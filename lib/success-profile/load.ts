// Gather an organization's grant history for lib/success-profile/analyze.ts:
//   - its Instrumentl export (cyc_grant_submissions: awarded / declined /
//     still submitted — research, planned and abandoned rows are not asks),
//   - its annual grant report (org_grant_report), skipping rows the export
//     already covers,
//   - Fundir matches it took to a decision (match_results awarded / rejected,
//     with the sub-scores they carried), and
//   - its recorded current and past funders (org_known_funders).
// Funder types come from the relationship graph where the name resolves.
//
// Cached in Next's data cache per organization for an hour and expired by the
// importers (revalidateSuccessProfile), so scoring never re-reads the history
// per grant. Outside a Next request (scripts) it is computed directly.

import { unstable_cache, revalidateTag } from 'next/cache';
import { createServerClient } from '@/lib/supabase';
import { normalizeOrgName } from '@/lib/network/normalize';
import {
  analyzeHistory, funderTypeOf, normFunder,
  type HistoryRecord, type LabeledMatch, type KnownFunderRow, type SuccessProfile, type FunderType,
} from '@/lib/success-profile/analyze';

type Db = ReturnType<typeof createServerClient>;

export const successProfileTag = (orgId: string) => `success-profile:${orgId}`;

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };

export async function loadHistory(db: Db, orgId: string): Promise<{ records: HistoryRecord[]; labeled: LabeledMatch[]; known: KnownFunderRow[] }> {
  const [subs, report, matches, known] = await Promise.all([
    db.from('cyc_grant_submissions').select('funder_name, project, outcome, stage, amount_requested, opportunity_amount, amount_awarded, fullproposal_deadline, loi_deadline, preproposal_deadline').eq('org_id', orgId).limit(5000),
    db.from('org_grant_report').select('fiscal_year, funder, normalized_funder, status, purpose, purpose_group, requested, awarded').eq('org_id', orgId).limit(5000),
    db.from('match_results').select('pipeline_stage, semantic_similarity, eligibility_score, financial_score, funder_affinity_score, strategic_score, historical_score, grant:grant_opportunities(agency_name, funder_id, extracted_fields)').eq('org_id', orgId).in('pipeline_stage', ['awarded', 'rejected']).limit(2000),
    db.from('org_known_funders').select('name, relationship').eq('org_id', orgId).limit(5000),
  ]);

  const records: HistoryRecord[] = [];
  for (const s of subs.data ?? []) {
    const outcome = s.outcome === 'awarded' ? 'won' : s.outcome === 'rejected' ? 'lost' : s.stage === 'submitted' ? 'pending' : null;
    if (!outcome || !s.funder_name) continue;   // research, planned and abandoned rows were never asks
    records.push({
      funder: s.funder_name as string, outcome,
      requested: num(s.amount_requested) ?? num(s.opportunity_amount), awarded: num(s.amount_awarded),
      program: (s.project as string | null) ?? null,
      date: (s.fullproposal_deadline ?? s.loi_deadline ?? s.preproposal_deadline ?? null) as string | null,
      source: 'instrumentl',
    });
  }
  // The grant report often restates what the export already holds; count each decision once.
  const seen = new Set(records.filter(r => r.outcome !== 'pending').map(r => `${normFunder(r.funder)}|${r.outcome}|${(r.date ?? '').slice(0, 4)}`));
  for (const g of report.data ?? []) {
    const status = String(g.status ?? '').toLowerCase();
    const outcome = status === 'awarded' ? 'won' : status === 'declined' ? 'lost' : status === 'pending' ? 'pending' : null;
    if (!outcome || !g.funder) continue;
    const year = Number(g.fiscal_year) || null;
    const key = (y: number | null) => `${normFunder(g.funder as string)}|${outcome}|${y ?? ''}`;
    if (year && (seen.has(key(year)) || seen.has(key(year - 1)) || seen.has(key(year + 1)))) continue;
    records.push({
      funder: g.funder as string, outcome,
      requested: num(g.requested), awarded: num(g.awarded),
      program: (g.purpose_group as string | null) ?? (g.purpose as string | null) ?? null,
      date: year ? `${year}-06-30` : null, source: 'grant_report',
    });
  }

  const labeled: LabeledMatch[] = [];
  for (const m of (matches.data ?? []) as unknown as Array<Record<string, unknown> & { grant: { agency_name: string | null; funder_id: string | null; extracted_fields: { award_ceiling?: number; award_floor?: number } | null } | null }>) {
    const won = m.pipeline_stage === 'awarded';
    labeled.push({ won, scores: {
      semantic: Number(m.semantic_similarity) || 0, eligibility: Number(m.eligibility_score) || 0, financial: Number(m.financial_score) || 0,
      affinity: Number(m.funder_affinity_score) || 0, strategic: Number(m.strategic_score) || 0, historical: Number(m.historical_score) || 0,
    } });
    const f = m.grant?.extracted_fields ?? null;
    records.push({
      funder: m.grant?.agency_name ?? 'Federal agency', funderType: m.grant?.funder_id ? null : 'government',
      outcome: won ? 'won' : 'lost', requested: num(f?.award_ceiling) ?? num(f?.award_floor), awarded: null, program: null, date: null, source: 'pipeline',
    });
  }

  // Funder types from the graph where the name resolves to exactly one node.
  const names = [...new Set(records.filter(r => !r.funderType).map(r => normalizeOrgName(r.funder)).filter(Boolean))];
  const typeOf = new Map<string, string | null>();
  for (let i = 0; i < names.length; i += 300) {
    const { data } = await db.from('network_organizations').select('normalized_name, organization_type').in('normalized_name', names.slice(i, i + 300));
    const counts = new Map<string, number>();
    for (const o of data ?? []) counts.set(o.normalized_name as string, (counts.get(o.normalized_name as string) ?? 0) + 1);
    for (const o of data ?? []) if (counts.get(o.normalized_name as string) === 1) typeOf.set(o.normalized_name as string, (o.organization_type as string | null) ?? null);
  }
  for (const r of records) if (!r.funderType) r.funderType = funderTypeOf(r.funder, typeOf.get(normalizeOrgName(r.funder)) ?? null) as FunderType;

  return {
    records, labeled,
    known: (known.data ?? []).map(k => ({ name: k.name as string, relationship: (k.relationship === 'current' ? 'current' : 'past') as 'current' | 'past' })),
  };
}

async function computeSuccessProfile(orgId: string): Promise<SuccessProfile> {
  const { records, labeled, known } = await loadHistory(createServerClient(), orgId);
  return analyzeHistory(records, labeled, known);
}

/** The organization's success profile (cached; see revalidateSuccessProfile). */
export async function getSuccessProfile(orgId: string): Promise<SuccessProfile> {
  try {
    return await unstable_cache(() => computeSuccessProfile(orgId), ['success-profile-v2', orgId], { tags: [successProfileTag(orgId)], revalidate: 3600 })();
  } catch {
    // No Next cache (a script) or a cache failure: compute directly.
    return computeSuccessProfile(orgId);
  }
}

/** Call after anything that changes an organization's grant history (imports, pipeline outcomes). */
export function revalidateSuccessProfile(orgId: string): void {
  try { revalidateTag(successProfileTag(orgId), { expire: 0 }); } catch { /* outside a request: nothing cached to expire */ }
}
