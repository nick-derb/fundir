// Per-org AI matching configuration — the score weights and the minimum-score
// floor that Settings edits.
//
// Two things make a saved change show up across the whole app immediately:
//   1. WEIGHTS  — every match_results row stores all six sub-scores, so a new
//      weighting recomputes each composite_score exactly (one SQL statement via
//      the recompute_match_composites function). No re-embedding, no re-extract.
//   2. MIN SCORE — a non-destructive display floor. Rows stay in the database;
//      list surfaces filter with `.gte('composite_score', minScore)`, so raising
//      or lowering the floor reveals/hides grants instantly and reversibly.

import { createServerClient } from '@/lib/supabase';

export interface MatchWeights {
  semantic:    number;
  eligibility: number;
  financial:   number;
  affinity:    number;
  strategic:   number;
  historical:  number;
}

export interface MatchConfig {
  minScore: number;
  weights:  MatchWeights;
  /** True when the weights are Fundir's learned blend (from the org's grant history), not hand-set in Settings. */
  learned?: boolean;
}

/** updated_by marker for weights Fundir derived; anything else was saved by a person. */
export const LEARNED_BY = 'fundir:learned';

/** The engine's live weights (lib/matching.ts) — an org that never edits keeps
 *  exactly today's behavior. */
export const DEFAULT_MATCH_CONFIG: MatchConfig = {
  minScore: 32,
  weights: { semantic: 32, eligibility: 20, financial: 18, affinity: 12, strategic: 12, historical: 6 },
};

/** Display metadata for the Settings editor — order matters. */
export const WEIGHT_FIELDS: Array<{ key: keyof MatchWeights; label: string; desc: string }> = [
  { key: 'semantic',    label: 'Semantic weight',    desc: 'Embedding similarity' },
  { key: 'eligibility', label: 'Eligibility weight', desc: 'Org-type and geographic fit' },
  { key: 'financial',   label: 'Financial weight',   desc: '990 health signals' },
  { key: 'affinity',    label: 'Funder affinity',    desc: 'Track record with this funder' },
  { key: 'strategic',   label: 'Strategic weight',   desc: 'Mission keyword alignment' },
  { key: 'historical',  label: 'Historical weight',  desc: 'Award track record' },
];

export const WEIGHT_KEYS = WEIGHT_FIELDS.map(f => f.key);

/**
 * A match's composite under an organization's own weights — the same arithmetic
 * as recompute_match_composites, so the score stored with a match, the number in
 * its recommendation and a later Settings recompute all agree. Takes the 0–100
 * sub-scores computeMatchScore returns.
 */
export function blendComposite(
  s: { semantic: number; eligibility: number; financial_990: number; funder_affinity?: number; strategic: number; historical: number },
  w: MatchWeights,
): number {
  if (!s.semantic && !s.eligibility && !s.financial_990 && !s.strategic && !s.historical) return 0;   // hard-zeroed by the matcher
  const c = (s.semantic * w.semantic + s.eligibility * w.eligibility + s.financial_990 * w.financial
    + (s.funder_affinity ?? 35) * w.affinity + s.strategic * w.strategic + s.historical * w.historical) / 100;
  return Math.min(100, Math.max(0, c));
}

export function weightSum(w: MatchWeights): number {
  return WEIGHT_KEYS.reduce((t, k) => t + (Number(w[k]) || 0), 0);
}

/** Returns an error message, or null when the config is valid to save. */
export function validateMatchConfig(cfg: MatchConfig): string | null {
  const { minScore, weights } = cfg;
  if (!Number.isFinite(minScore) || minScore < 0 || minScore > 100) {
    return 'Minimum score must be between 0 and 100.';
  }
  for (const k of WEIGHT_KEYS) {
    const v = Number(weights?.[k]);
    if (!Number.isFinite(v) || v < 0 || v > 100) return `${k} weight must be between 0 and 100.`;
  }
  // Allow a hair of float slop, but the UI enforces whole numbers summing to 100.
  const sum = weightSum(weights);
  if (Math.abs(sum - 100) > 0.01) return `Weights must sum to 100% (currently ${sum}%).`;
  return null;
}

export async function getMatchConfig(orgId: string): Promise<MatchConfig> {
  if (!orgId) return DEFAULT_MATCH_CONFIG;
  const db = createServerClient();
  const { data } = await db
    .from('org_match_config')
    .select('min_score, w_semantic, w_eligibility, w_financial, w_affinity, w_strategic, w_historical, updated_by')
    .eq('org_id', orgId)
    .maybeSingle();
  if (!data) return DEFAULT_MATCH_CONFIG;
  return {
    learned: String(data.updated_by ?? '').startsWith(LEARNED_BY),
    minScore: Number(data.min_score),
    weights: {
      semantic:    Number(data.w_semantic),
      eligibility: Number(data.w_eligibility),
      financial:   Number(data.w_financial),
      affinity:    Number(data.w_affinity),
      strategic:   Number(data.w_strategic),
      historical:  Number(data.w_historical),
    },
  };
}

/** Persist the config and re-score the org's stored matches under the new
 *  weights. Returns how many match rows were recomputed. */
export async function saveMatchConfig(
  orgId: string,
  cfg: MatchConfig,
  updatedBy?: string,
): Promise<{ rescored: number }> {
  const err = validateMatchConfig(cfg);
  if (err) throw new Error(err);

  const db = createServerClient();
  const { weights: w } = cfg;
  const { error } = await db.from('org_match_config').upsert({
    org_id:        orgId,
    min_score:     Math.round(cfg.minScore),
    w_semantic:    w.semantic,
    w_eligibility: w.eligibility,
    w_financial:   w.financial,
    w_affinity:    w.affinity,
    w_strategic:   w.strategic,
    w_historical:  w.historical,
    updated_at:    new Date().toISOString(),
    updated_by:    updatedBy ?? null,
  }, { onConflict: 'org_id' });
  if (error) throw new Error(`Could not save matching config: ${error.message}`);

  const rescored = await recomputeComposites(orgId, w);
  return { rescored };
}

/**
 * Store the learned blend as the organization's weights — unless a person has
 * saved weights in Settings, which always win. Returns true when written.
 * The caller recomputes composites afterwards.
 */
export async function applyLearnedWeights(orgId: string, weights: MatchWeights): Promise<boolean> {
  if (validateMatchConfig({ minScore: DEFAULT_MATCH_CONFIG.minScore, weights })) return false;
  const db = createServerClient();
  const { data: row } = await db.from('org_match_config').select('min_score, updated_by').eq('org_id', orgId).maybeSingle();
  if (row && !String(row.updated_by ?? '').startsWith(LEARNED_BY)) return false;   // hand-set: leave it
  const { error } = await db.from('org_match_config').upsert({
    org_id:        orgId,
    min_score:     row ? Number(row.min_score) : DEFAULT_MATCH_CONFIG.minScore,
    w_semantic:    weights.semantic,
    w_eligibility: weights.eligibility,
    w_financial:   weights.financial,
    w_affinity:    weights.affinity,
    w_strategic:   weights.strategic,
    w_historical:  weights.historical,
    updated_at:    new Date().toISOString(),
    updated_by:    LEARNED_BY,
  }, { onConflict: 'org_id' });
  return !error;
}

/** Recompute composite_score for every match in the org from its stored
 *  sub-scores under `weights`. Exact and lossless — one SQL statement. */
export async function recomputeComposites(orgId: string, weights: MatchWeights): Promise<number> {
  const db = createServerClient();
  const { data, error } = await db.rpc('recompute_match_composites', {
    p_org_id: orgId,
    w_sem:    weights.semantic,
    w_elig:   weights.eligibility,
    w_fin:    weights.financial,
    w_aff:    weights.affinity,
    w_strat:  weights.strategic,
    w_hist:   weights.historical,
  });
  if (error) throw new Error(`Re-score failed: ${error.message}`);
  return Number(data) || 0;
}
