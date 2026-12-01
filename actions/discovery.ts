'use server';

import { createServerClient } from '@/lib/supabase';
import { searchGrants, SearchParams } from '@/lib/grants-gov';
import { extractGrantFields } from '@/lib/extraction';
import { generateEmbedding, buildGrantText } from '@/lib/embeddings';
import {
  computeMatchScore, generateRecommendation, getEligibilityFlags,
  hardExclusionReason, MIN_STORE_SCORE, OrgMatchProfile, ProgramEmbeddingRef, type TrackRecordFn,
} from '@/lib/matching';
import { screen990Against, neutralFinancialResult, FinancialEligibilityResult } from '@/lib/990-screener';
import { ComputedFinancials, OrgProfile } from '@/lib/propublica';
import { resolveOrgMatchProfile } from '@/lib/discovery/org-match-profile';
import { getTenantProfile } from '@/lib/tenant/resolve';
import { getSuccessProfile } from '@/lib/success-profile/load';
import { trackRecordFit, type FunderType, type SuccessProfile } from '@/lib/success-profile/analyze';
import { getAuthContext } from '@/lib/auth-context';
import { fetchOrgOutcomeCounts, buildHistoricalWinRates } from '@/lib/win-rate-bayes';
import { fetchFunderWinRateSummary, buildFoundationHistoricalRates } from '@/lib/funder-win-rates';
import { getOrgFinancialProfile } from '@/lib/org-financials';
import { getMatchConfig, recomputeComposites, applyLearnedWeights, blendComposite, type MatchWeights } from '@/lib/match-config';
import { getOrgConfig } from '@/lib/config/loader';
import { loadOrgCraSnapshot } from '@/lib/cra/repo';
import {
  loadFunderAffinitySnapshot, computeFunderAffinity,
} from '@/lib/factors/funder-affinity';
import type { ExclusionRules } from '@/lib/matching';
import type { Segment } from '@/lib/config/types';
import { ExtractedFields } from '@/types';
import crypto from 'crypto';

type FinancialCache = {
  computed: ComputedFinancials;
  org: OrgProfile;
  history?: Array<{ tax_prd_yr: number; totrevenue: number; totfuncexpns: number; compnsatncurrofcr: number }>;
  profileData?: Record<string, number>;
};

// Per-org caches keyed by orgCode (reset on cold start)
const programEmbeddingsCache = new Map<string, ProgramEmbeddingRef[]>();
const financialProfileCache  = new Map<string, FinancialCache>();

// Match profiles live in lib/discovery/org-match-profile.ts: CYC and the YMCA
// keep their hand-built fixtures; every other organization is matched on its
// own record (profile, programs from its grant history, cause, ask range).

/**
 * Grants another organization discovered first are shared (grant_opportunities
 * is one corpus) but new to this one. Every organization gets any such grant
 * scored for it — except CYC, whose feed predates the shared corpus and was
 * curated by hand: CYC only gets grants that entered the corpus after it
 * became shared, so grants CYC already evaluated (and pruned) never come back,
 * whichever way CYC's matches are scored.
 */
const SHARED_CORPUS_SINCE = '2026-12-02T00:00:00Z';

/** The kind of funder behind a corpus grant, for the track-record fit. */
const grantFunderType = (funderId: string | null | undefined): FunderType => (funderId ? 'private_foundation' : 'government');

/** A track-record function for one grant, from the organization's success profile. */
function trackRecordFor(success: SuccessProfile | null, fields: ExtractedFields, funderId: string | null | undefined): TrackRecordFn | undefined {
  if (!success) return undefined;
  const ask = Number(fields.award_ceiling ?? fields.award_floor) || null;
  const funderType = grantFunderType(funderId);
  return (program?: string) => trackRecordFit(success, { funderType, ask, program: program ?? null });
}

/** "Best program fit: … Track record: …" — the recommendation line stored with a match. */
function recommendationFor(breakdown: ReturnType<typeof computeMatchScore>, fields: ExtractedFields, profile: OrgMatchProfile): string {
  const baseRec = generateRecommendation(breakdown, fields, profile);
  const rec = breakdown.matchedProgram ? `Best program fit: ${breakdown.matchedProgram}. ${baseRec}` : baseRec;
  const why = breakdown.trackRecordReasons?.slice(0, 2) ?? [];
  return why.length ? `${rec} Track record: ${why.join('; ')}.` : rec;
}

/**
 * Per-program embeddings — one focused vector per org program plus a
 * "general operating" fallback. Replaces the single muddled org-wide
 * embedding so a grant for a specific program area matches that program
 * cleanly instead of getting diluted by the rest of the org's mission.
 *
 * For CYC this yields 5 embeddings:
 *   - Early Learning / Head Start
 *   - Afterschool Programs
 *   - Summer Day Camps
 *   - Teen Programming
 *   - General Operating (slightly down-weighted so program-specific wins)
 *
 * Cost: ~5 × $0.000026 per cold start = negligible. Cached in-process.
 */
async function getOrgProgramEmbeddings(orgCode: string, profile: OrgMatchProfile): Promise<ProgramEmbeddingRef[]> {
  // Keyed on the profile's content too, so an organization that edits its profile gets fresh embeddings.
  const cacheKey = `${orgCode}|${crypto.createHash('sha1').update(JSON.stringify([profile.mission, profile.programs, profile.targetPopulations, profile.city, profile.state, profile.annualBudget, profile.sites])).digest('hex')}`;
  const cached = programEmbeddingsCache.get(cacheKey);
  if (cached) return cached;

  // Stable context block so each program embedding gets the same
  // org-level grounding (location, scale, populations) — only the
  // program-specific lines differ.
  const baseContext = [
    `Organization: ${profile.name}, a ${profile.city}, ${profile.state}-based 501(c)(3) nonprofit.`,
    `Annual budget: $${(profile.annualBudget / 1_000_000).toFixed(1)}M across ${profile.sites} sites.`,
    `Serves: ${profile.targetPopulations.slice(0, 5).join(', ')}.`,
    `Focus: domestic, USA, ${profile.state}.`,
  ].join(' ');

  const programs = await Promise.all(profile.programs.map(async (p) => {
    // Program-specific text: lead with the program name and areas so the
    // embedding's strongest signals are program-aligned. baseContext is at
    // the bottom so cosine isn't washed out by repeated org-level boilerplate.
    const text = [
      `Program: ${p.name}`,
      `Focus areas: ${p.areas.join(', ')}.`,
      `What we do in this program: deliver ${p.areas.slice(0, 3).join(', ')} services to ${profile.targetPopulations.slice(0, 3).join(', ')}.`,
      baseContext,
    ].join('\n');
    return {
      programName: p.name,
      embedding:   await generateEmbedding(text),
      weight:      1.0,
    };
  }));

  // General operating embedding — captures mission-level / unrestricted
  // grants that don't map to one specific program. Down-weighted so a
  // tied cosine on a specific program wins.
  const generalText = [
    `Program area: General Operating Support`,
    `Mission: ${profile.mission}`,
    `This embedding represents grants that fund the organization's general operations, unrestricted use, or mission-level work that spans all programs.`,
    baseContext,
  ].join('\n');

  const general: ProgramEmbeddingRef = {
    programName: 'General Operating',
    embedding:   await generateEmbedding(generalText),
    weight:      0.85,
  };

  const all: ProgramEmbeddingRef[] = [...programs, general];
  programEmbeddingsCache.set(cacheKey, all);
  return all;
}

async function getFinancialProfile(orgCode: string): Promise<FinancialCache | null> {
  const cached = financialProfileCache.get(orgCode);
  if (cached) return cached;

  // The fixture-vs-DB dispatch lives in lib/org-financials.ts — single
  // place that knows about hand-audited per-org fixtures. This function
  // adapts the shape into the local FinancialCache record (which also
  // carries profile_data, unused by the financial-verdict surface).
  const fin = await getOrgFinancialProfile(orgCode);
  if (!fin) return null;

  const profile: FinancialCache = {
    computed:    fin.computed,
    org:         fin.org,
    history:     fin.history,
    profileData: fin.profileData,
  };
  financialProfileCache.set(orgCode, profile);
  return profile;
}

/** pgvector text ("[0.1,0.2,…]") → number[]; null when missing or malformed. */
function parseStoredEmbedding(raw: unknown): number[] | null {
  if (Array.isArray(raw)) return raw.length === 1536 ? (raw as number[]) : null;
  if (typeof raw !== 'string') return null;
  const v = raw.trim().replace(/^\[/, '').replace(/\]$/, '').split(',').map(Number);
  return v.length === 1536 && v.every(Number.isFinite) ? v : null;
}

function computeContentHash(sourceId: string, title: string): string {
  return crypto.createHash('sha256').update(`${sourceId}:${title}`).digest('hex');
}

// ── Search-profile resolution ───────────────────────────────────────────────
// Phase 1C: the keyword list used to live as a code constant tied to one
// segment. It now comes from segments.peer_rules.keyword_profiles. The
// helper below pulls them in the right shape for runDiscovery; the small
// hardcoded fallback exists only for callers that haven't pinned an org to
// a segment yet (the Phase 1 transition window).
function profilesFromSegment(segment: Segment | null): Array<{ name: string; params: SearchParams }> {
  const fromConfig = segment?.peer_rules?.keyword_profiles ?? [];
  if (fromConfig.length > 0) {
    return fromConfig.map(p => ({ name: p.name, params: { keyword: p.keyword, rows: p.rows } }));
  }
  // Conservative fallback (segment not yet configured): one generic
  // nonprofit search so the pipeline doesn't no-op silently.
  return [{ name: 'Generic Nonprofit', params: { keyword: 'nonprofit grant', rows: 25 } }];
}

/** Grants.gov searches from an organization's own programs and populations, for orgs not pinned to a segment. */
function profilesFromProgramsOf(profile: OrgMatchProfile): Array<{ name: string; params: SearchParams }> {
  const out = profile.programs.slice(0, 5).map(p => ({ name: p.name, params: { keyword: `${p.areas.slice(0, 3).join(' ')} nonprofit`, rows: 20 } }));
  if (profile.targetPopulations.length) out.push({ name: 'Populations served', params: { keyword: `${profile.targetPopulations.slice(0, 3).join(' ')} nonprofit grant`, rows: 20 } });
  return out.length ? out : [{ name: 'Generic Nonprofit', params: { keyword: 'nonprofit grant', rows: 25 } }];
}

// Build an ExclusionRules object from a segment row for the hard gate.
// The matching layer's defaults still cover the conservative case.
function exclusionRulesFromSegment(segment: Segment | null): ExclusionRules | undefined {
  if (!segment) return undefined;
  const r = segment.exclusion_rules ?? {};
  return {
    agencies:        r.agencies,
    agency_prefixes: r.agency_prefixes,
    keywords:        r.keywords,
    segment_label:   segment.name,
  };
}

export async function runDiscovery(params: SearchParams, orgId?: string, orgCode?: string): Promise<{
  discovered: number;
  newGrants: number;
  highMatches: number;
  mediumMatches: number;
  excluded: number;
  belowThreshold: number;
  errors: string[];
}> {
  const supabase      = createServerClient();
  const errors: string[] = [];
  let discovered        = 0;
  let newGrants         = 0;
  let highMatches       = 0;
  let mediumMatches     = 0;
  let excluded          = 0;   // hard-excluded (international/defense)
  let belowThreshold    = 0;   // passed gates but scored too low to store

  if (!orgCode) {
    // Fail fast instead of silently defaulting to one tenant; the caller
    // is responsible for passing the org explicitly (UI does this via
    // auth context; cron does it per-org in its loop).
    return {
      discovered: 0, newGrants: 0, highMatches: 0, mediumMatches: 0,
      excluded: 0, belowThreshold: 0,
      errors: ['runDiscovery: orgCode is required'],
    };
  }
  const resolvedOrgCode = orgCode;

  // Phase 1C: resolve the org's segment so keyword profiles and exclusion
  // rules come from config rather than code constants. The match profile
  // defaults pick up the region's primary state when the org has no
  // dedicated fixture.
  const orgConfig = await getOrgConfig(resolvedOrgCode);
  const segment   = orgConfig?.segment ?? null;
  const region    = orgConfig?.region  ?? null;
  const baseOrgProfile = await resolveOrgMatchProfile(resolvedOrgCode, orgId, {
    state: region?.geo_scope?.states?.[0] ?? '',
    label: region?.name ?? '',
  });
  // Learned mode (every organization but CYC, unless CYC opts in): the track-record
  // factor, ask range and weight blend come from the organization's own wins and misses.
  const tenant = orgId ? await getTenantProfile(supabase, orgId) : null;
  const success = tenant?.scoring === 'learned' && orgId ? await getSuccessProfile(orgId).catch(() => null) : null;
  // The organization's own weights (its learned blend, unless set by hand in Settings), so each
  // stored match's score and the number its recommendation quotes are on the same weights.
  let orgWeights: MatchWeights | null = null;
  if (orgId) {
    try {
      if (success) await applyLearnedWeights(orgId, success.weights);
      orgWeights = (await getMatchConfig(orgId)).weights;
    } catch { /* the engine's built-in weights; the recompute after the run still applies the org's */ }
  }
  const onOrgWeights = <T extends ReturnType<typeof computeMatchScore>>(b: T): T => (orgWeights ? { ...b, composite: blendComposite(b, orgWeights) } : b);
  // An organization without a segment searches on its own programs (CYC keeps its existing behavior).
  const allProfiles = !segment?.peer_rules?.keyword_profiles?.length && tenant && tenant.preset !== 'cyc'
    ? profilesFromProgramsOf(baseOrgProfile)
    : profilesFromSegment(segment);
  const exclusionRules = exclusionRulesFromSegment(segment);

  try {
    // Use a single custom search when caller supplied a keyword/category;
    // otherwise pull the on-demand subset (first 4) from the segment's
    // keyword profiles. The cron path supplies its own iteration.
    const searches = (params.keyword || params.fundingCategories)
      ? [{ name: 'Custom', params }]
      : allProfiles.slice(0, 4);

    const [programEmbeddings, financialProfile, observedOutcomes, craSnapshot] = await Promise.all([
      getOrgProgramEmbeddings(resolvedOrgCode, baseOrgProfile),
      getFinancialProfile(resolvedOrgCode),
      orgId ? fetchOrgOutcomeCounts(orgId) : Promise.resolve(null),
      // Phase 4: org's primary tract + LMI status + bank funders whose
      // CRA AA covers it. Loaded once per run, passed by reference to
      // every grant's score call. Returns null when the org has no
      // census_tract resolved yet — the matcher treats absent snapshot
      // identically to lmi_status='unknown', so the absence is safe.
      orgId ? loadOrgCraSnapshot(orgId) : Promise.resolve(null),
    ]);

    // Phase 3D: funder-affinity snapshot. Loaded sequentially after the
    // batch above so the CRA snapshot's census_tract can feed the bank-
    // AA gate in the affinity formula. Skipped when there's no orgId
    // (the runDiscovery contract returns early on missing orgCode before
    // we ever get here, so this is a safety check rather than a path).
    const affinitySnapshot = orgId
      ? await loadFunderAffinitySnapshot(
          orgId,
          orgConfig?.region?.geo_scope?.states ?? [],
          craSnapshot?.census_tract ?? null,
          orgConfig?.segment?.funder_categories ?? [],
        )
      : null;

    // Merge Bayesian win rates from real submission history on top of the
    // baseline hand-coded historicalWinRates so the historical component
    // reflects what the org has actually won and lost, not what we
    // assumed. Observed rates take precedence by being spread last.
    const observedRates = observedOutcomes
      ? buildHistoricalWinRates(observedOutcomes)
      : {};
    // Lever #2: CYC's real overall foundation win-rate replaces the 0.35
    // default on the shared 'FOUNDATION' historical key.
    const foundationRates = orgId
      ? buildFoundationHistoricalRates(await fetchFunderWinRateSummary(orgId))
      : {};
    const orgProfile = {
      ...baseOrgProfile,
      historicalWinRates: { ...baseOrgProfile.historicalWinRates, ...observedRates, ...foundationRates },
    };

    for (const search of searches) {
      let hits;
      try {
        const searchResult = await searchGrants(search.params);
        hits = searchResult.data?.oppHits || [];
        discovered += hits.length;
      } catch (err) {
        errors.push(`Search "${search.name}" failed: ${String(err)}`);
        continue;
      }

      if (!hits.length) continue;

      // Cap per-search to control API costs: 8 grants per search profile
      for (const hit of hits.slice(0, 8)) {
        try {
          // ── 1. Hard exclusion gate (free — no API calls) ──────────────────
          const exclusionReason = hardExclusionReason(
            hit.agencyCode || '',
            hit.title || '',
            '',
            hit.alnlist?.join(' ') || '',
            exclusionRules,
          );
          if (exclusionReason) {
            excluded++;
            continue;
          }

          // ── 2. Duplicate check ────────────────────────────────────────────
          const contentHash = computeContentHash(hit.id, hit.title);
          const { data: existing } = await supabase
            .from('grant_opportunities')
            .select('id, ingested_at')
            .eq('source_id', hit.id)
            .single();
          if (existing) {
            // Already in the shared corpus. Score it for this organization if it never was (see SHARED_CORPUS_SINCE).
            const newToOrg = !!orgId && ((!!tenant && tenant.preset !== 'cyc') || String(existing.ingested_at ?? '') >= SHARED_CORPUS_SINCE);
            const { data: mine } = newToOrg
              ? await supabase.from('match_results').select('id').eq('org_id', orgId!).eq('grant_id', existing.id).maybeSingle()
              : { data: { id: 'not-needed' } };
            // Only now read the stored extraction and embedding (large) — for a grant that will be scored.
            const { data: stored } = !mine
              ? await supabase.from('grant_opportunities').select('agency_code, aln_codes, extracted_fields, embedding, funder_id').eq('id', existing.id).single()
              : { data: null };
            if (stored) {
              const emb = parseStoredEmbedding(stored.embedding);
              if (emb) {
                const fields = (stored.extracted_fields ?? {}) as ExtractedFields;
                const fin = financialProfile
                  ? screen990Against(financialProfile.computed, financialProfile.org, fields, stored.agency_code ?? '', stored.aln_codes ?? [], { history: financialProfile.history, profileData: financialProfile.profileData })
                  : neutralFinancialResult();
                const aff = affinitySnapshot ? await computeFunderAffinity((stored.funder_id as string | null) ?? null, affinitySnapshot) : null;
                const bd = computeMatchScore(emb, programEmbeddings, fields, stored.agency_code ?? '', stored.aln_codes ?? [], fin, orgProfile, craSnapshot, aff,
                  trackRecordFor(success, fields, stored.funder_id as string | null));
                if (bd.composite >= MIN_STORE_SCORE) {
                  const sc = onOrgWeights(bd);
                  await supabase.from('match_results').upsert({
                    grant_id: existing.id, org_id: orgId, composite_score: sc.composite, semantic_similarity: bd.semantic,
                    eligibility_score: bd.eligibility, financial_score: fin.score, historical_score: bd.historical, strategic_score: bd.strategic,
                    funder_affinity_score: bd.funder_affinity ?? 35, pipeline_stage: 'discovered',
                    eligibility_flags: getEligibilityFlags(fields, orgProfile), financial_signals: fin.signals,
                    recommendation: recommendationFor(sc, fields, orgProfile),
                  }, { onConflict: 'grant_id,org_id' });
                  if (sc.composite >= 70) highMatches++; else if (sc.composite >= 40) mediumMatches++;
                } else belowThreshold++;
              }
            }
            continue;
          }

          // ── 3. Claude extraction ──────────────────────────────────────────
          const fullText = [
            hit.title,
            hit.agencyName,
            hit.alnlist?.join(', '),
          ].filter(Boolean).join('\n');

          const extractedFields = await extractGrantFields(
            hit.title,
            hit.agencyName,
            hit.agencyCode,
            hit.alnlist || [],
            fullText,
          );

          // ── 4. Post-extraction exclusion (now we have geographic_scope) ────
          const postExclusionReason = hardExclusionReason(
            hit.agencyCode || '',
            hit.title || '',
            '',
            [
              extractedFields.geographic_scope || '',
              ...(extractedFields.geographic_states || []),
            ].join(' '),
            exclusionRules,
          );
          if (postExclusionReason) {
            excluded++;
            continue;
          }

          // International scope check after extraction
          if (extractedFields.geographic_scope === 'international' ||
              extractedFields.geographic_scope === 'foreign') {
            excluded++;
            continue;
          }

          // ── 5. Embed using richer text (title + extraction) ────────────────
          const grantText = buildGrantText(
            hit.title,
            hit.agencyName,
            '', // synopsis still empty from Grants.gov; extraction fields compensate
            extractedFields as Record<string, unknown>,
          );
          const embedding = await generateEmbedding(grantText);

          // ── 6. 990 screening ───────────────────────────────────────────────
          let financialResult: FinancialEligibilityResult;
          if (financialProfile) {
            financialResult = screen990Against(
              financialProfile.computed,
              financialProfile.org,
              extractedFields,
              hit.agencyCode,
              hit.alnlist || [],
              { history: financialProfile.history, profileData: financialProfile.profileData },
            );
          } else {
            financialResult = neutralFinancialResult();
          }

          // ── 7. Composite score ─────────────────────────────────────────────
          // Per-program scoring: cosine is computed against each program
          // embedding and the max wins, with the winning program name
          // surfaced on scoreBreakdown.matchedProgram.
          // Phase 3D: federal NOFOs from Grants.gov don't resolve to a
          // funder row (we haven't created funders for federal agencies),
          // so funder_id stays null and computeFunderAffinity returns the
          // documented neutral 0.35 fallback. The evidence blob still
          // populates so the UI surfaces a consistent shape.
          const funderAffinity = affinitySnapshot
            ? await computeFunderAffinity(null, affinitySnapshot)
            : null;
          const scoreBreakdown = computeMatchScore(
            embedding, programEmbeddings, extractedFields,
            hit.agencyCode, hit.alnlist || [], financialResult, orgProfile,
            craSnapshot,
            funderAffinity,
            trackRecordFor(success, extractedFields, null),
          );

          // ── 8. Minimum score gate — skip low-signal grants ─────────────────
          if (scoreBreakdown.composite < MIN_STORE_SCORE) {
            belowThreshold++;
            continue;
          }

          // ── 9. Insert grant ────────────────────────────────────────────────
          const closeDate = hit.closeDate ? parseGrantDate(hit.closeDate) : null;
          const openDate  = hit.openDate  ? parseGrantDate(hit.openDate)  : null;

          const { data: insertedGrant, error: grantError } = await supabase
            .from('grant_opportunities')
            .insert({
              source:              'grants.gov',
              source_id:           hit.id,
              opportunity_number:  hit.number,
              title:               hit.title,
              agency_code:         hit.agencyCode,
              agency_name:         hit.agencyName,
              open_date:           openDate,
              close_date:          closeDate,
              status:              hit.oppStatus || 'posted',
              aln_codes:           hit.alnlist || [],
              synopsis:            '',
              full_text:           fullText.slice(0, 20000),
              extracted_fields:    extractedFields,
              extraction_confidence: extractedFields.confidence_score || 0,
              embedding:           `[${embedding.join(',')}]`,
              content_hash:        contentHash,
            })
            .select()
            .single();

          if (grantError) {
            errors.push(`DB insert failed for ${hit.id}: ${grantError.message}`);
            continue;
          }

          newGrants++;

          // ── 10. Upsert match result ────────────────────────────────────────
          // Prefix the recommendation with the matched program so the user
          // sees which of their programs this grant is for — the most
          // valuable signal in the per-program scoring rebuild.
          const scored = onOrgWeights(scoreBreakdown);
          const recommendation = recommendationFor(scored, extractedFields, orgProfile);
          const eligibilityFlags = getEligibilityFlags(extractedFields, orgProfile);

          await supabase.from('match_results').upsert({
            grant_id:            insertedGrant.id,
            org_id:              orgId ?? null,
            composite_score:     scored.composite,
            semantic_similarity: scoreBreakdown.semantic,
            eligibility_score:   scoreBreakdown.eligibility,
            financial_score:     financialResult.score,
            historical_score:    scoreBreakdown.historical,
            strategic_score:     scoreBreakdown.strategic,
            // Persisted so a Settings weight change can recompute this row's
            // composite exactly (lib/match-config.ts recomputeComposites).
            funder_affinity_score: scoreBreakdown.funder_affinity ?? 35,
            pipeline_stage:      'discovered',
            eligibility_flags:   eligibilityFlags,
            financial_signals:   financialResult.signals,
            recommendation,
          });

          if (scored.composite >= 70) highMatches++;
          else if (scored.composite >= 40) mediumMatches++;

        } catch (err) {
          errors.push(`Error processing ${hit.id}: ${String(err)}`);
        }
      }
    }

    // The scorer applies the engine's built-in weights; re-score the org under
    // its configured weights so newly discovered grants rank consistently with
    // everything else (no-op when the org has never edited Settings).
    if (orgId) {
      try {
        // Learned mode: the blend from the organization's own history becomes its
        // weights, unless someone set weights by hand in Settings (those always win).
        const weights = orgWeights ?? (await getMatchConfig(orgId)).weights;
        await recomputeComposites(orgId, weights);
      } catch (e) {
        errors.push(`Re-score after discovery failed: ${String(e)}`);
      }
    }

    // Log pipeline run
    await supabase.from('pipeline_runs').insert({
      run_id:           `run-${Date.now()}`,
      org_id:            orgId ?? null,
      started_at:       new Date().toISOString(),
      completed_at:     new Date().toISOString(),
      grants_discovered: discovered,
      grants_new:        newGrants,
      high_matches:      highMatches,
      medium_matches:    mediumMatches,
      duration_seconds:  0,
      errors,
    });

  } catch (err) {
    errors.push(`Discovery failed: ${String(err)}`);
  }

  return { discovered, newGrants, highMatches, mediumMatches, excluded, belowThreshold, errors };
}

export async function updatePipelineStage(matchId: string, stage: string): Promise<void> {
  const supabase = createServerClient();
  await supabase.from('match_results').update({ pipeline_stage: stage }).eq('id', matchId);
}

function parseGrantDate(dateStr: string): string | null {
  try {
    const [month, day, year] = dateStr.split('/');
    if (!month || !day || !year) return null;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  } catch {
    return null;
  }
}

// ── Re-score existing grants (cleans up historical bad matches) ──────────────
// Run once to purge Ukraine-relief-style noise from the DB.
export async function rescoreAndPruneExistingMatches(): Promise<{
  pruned: number;
  errors: string[];
}> {
  const supabase = createServerClient();
  const errors: string[] = [];
  let pruned = 0;

  const { data: matches } = await supabase
    .from('match_results')
    .select('id, grant_id, composite_score, grant:grant_opportunities(title, agency_code, full_text, extracted_fields)')
    .order('composite_score', { ascending: true })
    .limit(200);

  if (!matches?.length) return { pruned: 0, errors: [] };

  for (const match of matches) {
    const grant = match.grant as {
      title?: string;
      agency_code?: string;
      full_text?: string;
      extracted_fields?: Record<string, unknown>;
    } | null;
    if (!grant) continue;

    const exclusionReason = hardExclusionReason(
      grant.agency_code || '',
      grant.title || '',
      '',
      grant.full_text || '',
    );

    if (exclusionReason) {
      // Delete match result + grant opportunity for hard-excluded grants
      await supabase.from('match_results').delete().eq('id', match.id);
      await supabase.from('grant_opportunities').delete().eq('id', match.grant_id);
      pruned++;
    }
  }

  return { pruned, errors };
}

// ── Re-extract financial_requirements on existing grants ─────────────────────
// Grants discovered before the financial_requirements schema landed lack the
// payment-structure / cost-share / audit-trigger data the reverse-990 verdict
// needs. This action re-runs Claude extraction on grants in the org's pipeline
// that are missing it. Processes in small batches so a single click stays
// within serverless time limits — re-click to continue.

const REEXTRACT_BATCH_SIZE = 12;

interface GrantRowForReExtract {
  id:               string;
  title:            string;
  agency_name:      string;
  agency_code:      string;
  aln_codes:        string[] | null;
  full_text:        string | null;
  extracted_fields: Record<string, unknown> | null;
}

export async function reExtractFinancialRequirements(): Promise<{
  totalRemaining: number;   // grants still missing financial_requirements BEFORE this batch
  scanned:        number;   // attempted this batch
  updated:        number;   // successfully updated this batch
  errors:         string[];
}> {
  const ctx = await getAuthContext();
  if (!ctx) {
    return { totalRemaining: 0, scanned: 0, updated: 0, errors: ['Not authenticated.'] };
  }

  const supabase = createServerClient();
  const { data: matches, error: matchErr } = await supabase
    .from('match_results')
    .select('grant:grant_opportunities(id, title, agency_name, agency_code, aln_codes, full_text, extracted_fields)')
    .eq('org_id', ctx.orgId);

  if (matchErr) {
    return { totalRemaining: 0, scanned: 0, updated: 0, errors: [matchErr.message] };
  }

  const grants: GrantRowForReExtract[] = (matches ?? [])
    .map(m => m.grant as unknown as GrantRowForReExtract | null)
    .filter((g): g is GrantRowForReExtract => g != null);

  const needsExtraction = grants.filter(g => {
    const ef = g.extracted_fields;
    return !ef || !ef.financial_requirements;
  });

  const totalRemaining = needsExtraction.length;
  const errors: string[] = [];
  let updated = 0;
  let scanned = 0;

  for (const g of needsExtraction.slice(0, REEXTRACT_BATCH_SIZE)) {
    scanned++;
    try {
      const newFields = await extractGrantFields(
        g.title,
        g.agency_name,
        g.agency_code,
        g.aln_codes ?? [],
        g.full_text ?? '',
      ) as ExtractedFields;

      // If Claude returned only a confidence_score, treat as failed extraction
      if (Object.keys(newFields).filter(k => k !== 'confidence_score').length === 0) {
        errors.push(`${g.id}: empty extraction`);
        continue;
      }

      // Merge: keep any existing keys not in the new extraction; new wins on conflict
      const merged = { ...(g.extracted_fields ?? {}), ...newFields };

      const { error } = await supabase
        .from('grant_opportunities')
        .update({ extracted_fields: merged })
        .eq('id', g.id);

      if (error) errors.push(`${g.id}: ${error.message}`);
      else updated++;
    } catch (err) {
      errors.push(`${g.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { totalRemaining, scanned, updated, errors };
}
