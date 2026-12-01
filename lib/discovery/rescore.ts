/**
 * Re-score an org's stored grant corpus against the current matcher
 * state — Phase 4 follow-up.
 *
 * runDiscovery (actions/discovery.ts) dedupes against grant_opportunities
 * and skips known hits, so adding a new factor (CRA boost) doesn't
 * retroactively change existing match_results. This function does the
 * retroactive work: iterates existing match_results for one org, pulls
 * the stored embedding + extracted_fields off grant_opportunities,
 * re-runs computeMatchScore with the live CRA snapshot, UPSERTs the
 * updated scores back into match_results.
 *
 * Cost: zero external API calls. Pure compute + DB writes.
 */

import { createServerClient } from '@/lib/supabase';
import {
  computeMatchScore, generateRecommendation, getEligibilityFlags,
  hardExclusionReason, type ProgramEmbeddingRef, type ExclusionRules,
} from '@/lib/matching';
import { screen990Against, neutralFinancialResult, type FinancialEligibilityResult } from '@/lib/990-screener';
import { getOrgConfig } from '@/lib/config/loader';
import { getOrgFinancialProfile } from '@/lib/org-financials';
import { generateEmbedding } from '@/lib/embeddings';
import { fetchOrgOutcomeCounts, buildHistoricalWinRates } from '@/lib/win-rate-bayes';
import { fetchFunderWinRateSummary, buildFoundationHistoricalRates } from '@/lib/funder-win-rates';
import { loadOrgCraSnapshot } from '@/lib/cra/repo';
import {
  loadFunderAffinitySnapshot, computeFunderAffinity,
} from '@/lib/factors/funder-affinity';
import type { OrgMatchProfile } from '@/lib/matching';
import { resolveOrgMatchProfile } from '@/lib/discovery/org-match-profile';
import { getTenantProfile } from '@/lib/tenant/resolve';
import { getSuccessProfile } from '@/lib/success-profile/load';
import { trackRecordFit } from '@/lib/success-profile/analyze';
import { applyLearnedWeights, getMatchConfig, recomputeComposites, blendComposite, type MatchWeights } from '@/lib/match-config';
import type { ExtractedFields } from '@/types';

/**
 * Build the per-program embedding refs. Replicates the helper in
 * actions/discovery.ts but doesn't share its cache — rescore is rare and
 * called from an admin endpoint, so cold-rebuilding is fine.
 */
async function buildProgramEmbeddings(profile: OrgMatchProfile): Promise<ProgramEmbeddingRef[]> {
  const baseContext = [
    `Organization: ${profile.name}, a ${profile.city}, ${profile.state}-based 501(c)(3) nonprofit.`,
    `Annual budget: $${(profile.annualBudget / 1_000_000).toFixed(1)}M across ${profile.sites} sites.`,
    `Serves: ${profile.targetPopulations.slice(0, 5).join(', ')}.`,
    `Focus: domestic, USA, ${profile.state}.`,
  ].join(' ');

  const programs = await Promise.all(profile.programs.map(async p => {
    const text = [
      `Program: ${p.name}`,
      `Focus areas: ${p.areas.join(', ')}.`,
      baseContext,
    ].join('\n');
    return { programName: p.name, embedding: await generateEmbedding(text), weight: 1.0 };
  }));

  const general: ProgramEmbeddingRef = {
    programName: 'General Operating',
    embedding:   await generateEmbedding(`Program: General Operating Support. Mission: ${profile.mission}\n${baseContext}`),
    weight:      0.85,
  };
  return [...programs, general];
}

/**
 * Parse a pgvector-text-format embedding ("[0.1,0.2,...]") into a
 * number[]. PostgREST returns the column as a text-coerced string for
 * the vector type; we re-hydrate here.
 */
function parseEmbedding(raw: unknown): number[] | null {
  if (Array.isArray(raw)) return raw as number[];
  if (typeof raw !== 'string') return null;
  try {
    const trimmed = raw.trim().replace(/^\[/, '').replace(/\]$/, '');
    return trimmed.split(',').map(Number);
  } catch { return null; }
}

export interface RescoreResult {
  org_id:           string;
  scanned:          number;
  rescored:         number;
  excluded:         number;
  /** Count of match_results rows removed because the underlying grant
   *  newly failed the hard-exclusion gate (e.g. after a segment
   *  exclusion-rules edit). */
  pruned:           number;
  cra_boosts:       number;
  composite_delta_avg: number | null;
  errors:           string[];
}

/**
 * Re-score every match_result row for one org against the current
 * matcher state (which now includes Phase 4's CRA snapshot).
 */
export async function rescoreOrgCorpus(orgIdInput: string, orgCode: string): Promise<RescoreResult> {
  const errors: string[] = [];
  const db = createServerClient();

  const orgConfig    = await getOrgConfig(orgCode);
  const baseProfile  = await resolveOrgMatchProfile(orgCode, orgIdInput, {
    state: orgConfig?.region?.geo_scope?.states?.[0] ?? '',
    label: orgConfig?.region?.name ?? '',
  });
  // Learned mode: the track-record factor comes from the organization's own wins and misses.
  const tenant  = await getTenantProfile(db, orgIdInput);
  const success = tenant.scoring === 'learned' ? await getSuccessProfile(orgIdInput).catch(() => null) : null;
  // The organization's own weights (its learned blend, unless set by hand in Settings), so each
  // match's stored score and the number its recommendation quotes are on the same weights.
  let orgWeights: MatchWeights | null = null;
  try {
    if (success) await applyLearnedWeights(orgIdInput, success.weights);
    orgWeights = (await getMatchConfig(orgIdInput)).weights;
  } catch (err) {
    errors.push(`load org weights: ${String(err)}`);
  }

  // Segment-scoped exclusion rules. Without this, rescore would use
  // the matcher's built-in DEFAULT_ lists, which don't carry tenant-
  // specific blocks (the DOS- / STATE- / USAID- prefixes added in the
  // youth-ost segment, for example). Falls through to defaults when the
  // org isn't pinned to a segment yet.
  const segment = orgConfig?.segment ?? null;
  const exclusionRules: ExclusionRules | undefined = segment ? {
    agencies:        segment.exclusion_rules.agencies,
    agency_prefixes: segment.exclusion_rules.agency_prefixes,
    keywords:        segment.exclusion_rules.keywords,
    segment_label:   segment.name,
  } : undefined;

  const [programEmbeddings, financialProfile, observedOutcomes, craSnapshot] = await Promise.all([
    buildProgramEmbeddings(baseProfile),
    getOrgFinancialProfile(orgCode),
    fetchOrgOutcomeCounts(orgIdInput),
    loadOrgCraSnapshot(orgIdInput),
  ]);

  // Phase 3D: peer set + region presence + bank-AA coverage. Loaded
  // sequentially after craSnapshot so we have the org's census tract
  // for the CRA-boost gate inside the affinity formula.
  const affinitySnapshot = await loadFunderAffinitySnapshot(
    orgIdInput,
    orgConfig?.region?.geo_scope?.states ?? [],
    craSnapshot?.census_tract ?? null,
    orgConfig?.segment?.funder_categories ?? [],
  );

  const observedRates = observedOutcomes ? buildHistoricalWinRates(observedOutcomes) : {};
  // Lever #2: real overall foundation win-rate from CYC's Instrumentl history,
  // replacing the 0.35 default on the shared 'FOUNDATION' historical key.
  const foundationRates = buildFoundationHistoricalRates(await fetchFunderWinRateSummary(orgIdInput));
  const orgProfile: OrgMatchProfile = {
    ...baseProfile,
    historicalWinRates: { ...baseProfile.historicalWinRates, ...observedRates, ...foundationRates },
  };

  // Pull every grant in the corpus + this org's existing match_results
  // (if any) in two round trips. We treat first-scoring and re-scoring
  // identically: UPSERT against match_results(grant_id, org_id) at the
  // end. That way orgs whose discovery never ran (the common case after
  // adding a new factor) still pick up the change.
  const [{ data: grants, error: grantsErr }, { data: existing }] = await Promise.all([
    db.from('grant_opportunities')
      .select('id, agency_code, agency_name, title, aln_codes, extracted_fields, embedding, funder_id'),
    db.from('match_results')
      .select('grant_id, composite_score, pipeline_stage')
      .eq('org_id', orgIdInput),
  ]);

  if (grantsErr) {
    return {
      org_id: orgIdInput, scanned: 0, rescored: 0, excluded: 0, pruned: 0,
      cra_boosts: 0, composite_delta_avg: null,
      errors: [`fetch grants: ${grantsErr.message}`],
    };
  }

  // Index prior composite_score + pipeline_stage by grant_id so the
  // UPSERT preserves stage transitions the user made manually.
  const priorByGrantId = new Map<string, { composite: number | null; stage: string | null }>();
  for (const row of (existing ?? [])) {
    priorByGrantId.set(
      row.grant_id as string,
      {
        composite: (row.composite_score as number) ?? null,
        stage:     (row.pipeline_stage as string) ?? null,
      },
    );
  }

  let scanned    = 0;
  let rescored   = 0;
  let excluded   = 0;
  let cra_boosts = 0;
  const deltas: number[] = [];
  // Track grants the gate newly excludes so we can DELETE stale
  // match_results that reference them (e.g. after segment rules tighten).
  const newlyExcludedGrantIds: string[] = [];

  for (const grant of (grants ?? [])) {
    scanned += 1;

    const embedding = parseEmbedding(grant.embedding);
    if (!embedding || embedding.length !== 1536) {
      errors.push(`grant ${grant.id}: missing or malformed embedding`);
      continue;
    }
    const extractedFields = (grant.extracted_fields ?? {}) as ExtractedFields;
    const reason = hardExclusionReason(
      grant.agency_code ?? '', grant.title ?? '', '',
      [extractedFields.geographic_scope ?? '', ...(extractedFields.geographic_states ?? [])].join(' '),
      exclusionRules,
    );
    if (reason) {
      excluded += 1;
      newlyExcludedGrantIds.push(grant.id as string);
      continue;
    }

    let financialResult: FinancialEligibilityResult;
    if (financialProfile) {
      financialResult = screen990Against(
        financialProfile.computed, financialProfile.org,
        extractedFields, grant.agency_code ?? '', grant.aln_codes ?? [],
        { history: financialProfile.history, profileData: financialProfile.profileData },
      );
    } else {
      financialResult = neutralFinancialResult();
    }

    // Phase 3D: compute affinity using the per-pass snapshot + the
    // grant's resolved funder. When funder_id is null (federal NOFOs,
    // region adapters), computeFunderAffinity returns the documented
    // neutral 0.35 fallback — same effect as not passing it, but with
    // the evidence blob populated for the UI.
    const funderAffinity = await computeFunderAffinity(
      (grant.funder_id as string | null) ?? null,
      affinitySnapshot,
    );
    const ask = Number(extractedFields.award_ceiling ?? extractedFields.award_floor) || null;
    const funderType = grant.funder_id ? 'private_foundation' as const : 'government' as const;
    const engine = computeMatchScore(
      embedding, programEmbeddings, extractedFields,
      grant.agency_code ?? '', grant.aln_codes ?? [],
      financialResult, orgProfile, craSnapshot,
      funderAffinity,
      success ? (program?: string) => trackRecordFit(success, { funderType, ask, program: program ?? null }) : undefined,
    );
    const breakdown = orgWeights ? { ...engine, composite: blendComposite(engine, orgWeights) } : engine;

    const baseRec = generateRecommendation(breakdown, extractedFields, orgProfile);
    const withProgram = breakdown.matchedProgram
      ? `Best program fit: ${breakdown.matchedProgram}. ${baseRec}`
      : baseRec;
    const why = breakdown.trackRecordReasons?.slice(0, 2) ?? [];
    const recommendation = why.length ? `${withProgram} Track record: ${why.join('; ')}.` : withProgram;
    const eligibilityFlags = getEligibilityFlags(extractedFields, orgProfile);

    if (breakdown.craEvidence?.lmi_match) cra_boosts += 1;
    const prior = priorByGrantId.get(grant.id as string);
    deltas.push(breakdown.composite - (prior?.composite ?? 0));

    const { error: upsertErr } = await db
      .from('match_results')
      .upsert(
        {
          grant_id:            grant.id,
          org_id:              orgIdInput,
          composite_score:     breakdown.composite,
          semantic_similarity: breakdown.semantic,
          eligibility_score:   breakdown.eligibility,
          financial_score:     breakdown.financial_990,
          historical_score:    breakdown.historical,
          strategic_score:     breakdown.strategic,
          // Stored so a weight change in Settings recomputes this row from its real affinity.
          funder_affinity_score: breakdown.funder_affinity ?? 35,
          eligibility_flags:   eligibilityFlags,
          financial_signals:   financialResult.signals,
          recommendation,
          // Preserve the user's manual pipeline_stage progression. New
          // matches default to 'discovered'.
          pipeline_stage:      prior?.stage ?? 'discovered',
        },
        { onConflict: 'grant_id,org_id' },
      );
    if (upsertErr) {
      errors.push(`upsert match for grant ${grant.id}: ${upsertErr.message}`);
    } else {
      rescored += 1;
    }
  }

  const composite_delta_avg = deltas.length
    ? Math.round((deltas.reduce((s, x) => s + x, 0) / deltas.length) * 100) / 100
    : null;

  // Prune stale match_results for grants that no longer pass the gate.
  // Scoped to (this org × these grant_ids) so we never touch another
  // tenant's rows.
  let pruned = 0;
  if (newlyExcludedGrantIds.length > 0) {
    const { error: pruneErr, count } = await db
      .from('match_results')
      .delete({ count: 'exact' })
      .eq('org_id', orgIdInput)
      .in('grant_id', newlyExcludedGrantIds);
    if (pruneErr) {
      errors.push(`prune stale match_results: ${pruneErr.message}`);
    } else {
      pruned = count ?? 0;
    }
  }

  // The scorer applies the engine's built-in weights; bring the composites onto the
  // organization's own weights (its learned blend, unless set by hand in Settings).
  try {
    const weights = orgWeights ?? (await getMatchConfig(orgIdInput)).weights;
    await recomputeComposites(orgIdInput, weights);
  } catch (err) {
    errors.push(`recompute under org weights: ${String(err)}`);
  }

  return {
    org_id: orgIdInput, scanned, rescored, excluded, pruned, cra_boosts,
    composite_delta_avg, errors,
  };
}
