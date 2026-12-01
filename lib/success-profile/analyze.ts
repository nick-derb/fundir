// The success profile: what an organization's own grant history says about
// where it wins. Every decided ask (won or lost) from its Instrumentl export,
// its annual grant report and its Fundir pipeline is read for patterns —
// which kinds of funders say yes, at what ask size, for which programs, and
// how much a prior relationship matters — and turned into three things:
//
//   1. a track-record fit for any new opportunity (a calibrated win
//      likelihood, used as the match score's "historical" factor),
//   2. a learned blend of the six match-score weights, moved away from the
//      defaults only as far as the evidence supports, and
//   3. plain-language findings the organization can read and check.
//
// Grant histories are small (dozens of decisions, not thousands), so every
// rate is Bayesian-smoothed toward the organization's own base rate, and
// every learned adjustment is scaled by how many decisions back it. A new
// organization with no history gets the default weights and a neutral fit.
//
// Pure: no I/O. lib/success-profile/load.ts gathers the records.

export type FunderType = 'government' | 'community_foundation' | 'corporate' | 'private_foundation' | 'federated' | 'other';

export const FUNDER_TYPE_LABEL: Record<FunderType, string> = {
  government: 'Government', community_foundation: 'Community foundations', corporate: 'Corporations & corporate foundations',
  private_foundation: 'Private & family foundations', federated: 'United Way & federated funds', other: 'Other funders',
};

export interface HistoryRecord {
  funder: string;
  /** From the relationship graph when the funder resolves there; otherwise read from the name. */
  funderType?: FunderType | null;
  outcome: 'won' | 'lost' | 'pending';
  requested: number | null;
  awarded: number | null;
  /** Program / project / purpose group the ask was for. */
  program: string | null;
  /** ISO date (deadline or decision) for ordering repeat asks; null when unknown. */
  date: string | null;
  source: 'instrumentl' | 'grant_report' | 'pipeline';
}

export interface MatchScores { semantic: number; eligibility: number; financial: number; affinity: number; strategic: number; historical: number }
export type WeightKey = keyof MatchScores;
export const WEIGHT_KEYS: WeightKey[] = ['semantic', 'eligibility', 'financial', 'affinity', 'strategic', 'historical'];

/** A Fundir match the organization took to a decision, with the sub-scores it carried. */
export interface LabeledMatch { won: boolean; scores: MatchScores }

export interface KnownFunderRow { name: string; relationship: 'current' | 'past' }

export interface RateCell { key: string; label: string; asks: number; wins: number; rate: number; lift: number }

export interface SuccessProfile {
  version: 'success:v1';
  decided: number;
  wins: number;
  losses: number;
  pending: number;
  /** Smoothed overall win rate. */
  baseRate: number;
  /** 0–1: how much the learned parts lean on this history (decided / (decided + 30)). */
  confidence: number;
  byFunderType: RateCell[];
  bySize: RateCell[];
  byProgram: RateCell[];
  relationship: { repeat: RateCell; first: RateCell } | null;
  /** The middle half of what the organization has actually been awarded. */
  sweetSpot: { min: number; max: number } | null;
  awardedAmounts: number[];
  topFunders: Array<{ name: string; wins: number; asks: number }>;
  /** How well each match sub-score separated won from lost Fundir matches (standardized), when there are enough. */
  factorLift: Partial<Record<WeightKey, number>> | null;
  /** The learned blend (whole percentages summing to 100). */
  weights: MatchScores;
  /** Why each weight moved, in plain language. */
  weightBasis: string[];
  insights: string[];
}

export const DEFAULT_WEIGHTS: MatchScores = { semantic: 32, eligibility: 20, financial: 18, affinity: 12, strategic: 12, historical: 6 };

// ── Funder types ────────────────────────────────────────────────────────────
const CORPORATE_CUES = /\b(bank|bancorp|inc|incorporated|corp|corporation|company|co\.?|llc|l\.?l\.?p|airlines?|financial|insurance|energy|gas|electric|motors|stores|markets?|brands|holdings|partners|group|capital|securities|technolog(y|ies)|pharma|healthcare systems?)\b/i;
const FOUNDATION_CUES = /foundation|\bfund\b|\btrust\b|charitable|philanthrop|endowment|giving/i;

/** What kind of funder a name reads as. The graph's type, when known, is better: pass it as `graphType`. */
export function funderTypeOf(name: string, graphType?: string | null): FunderType {
  const g = (graphType ?? '').toLowerCase();
  if (g.includes('community_foundation')) return 'community_foundation';
  if (g.includes('government') || g === 'agency') return 'government';
  if (g === 'corporate' || g === 'corporation' || g === 'corporate_foundation' || g === 'bank') return 'corporate';
  const n = name.toLowerCase();
  if (/united way|federat|community chest|combined campaign/.test(n)) return 'federated';
  if (/community (foundation|trust)/.test(n)) return 'community_foundation';
  if (/national endowment|department of|dept\.? of|\bcity of\b|\bcounty\b|\bstate of\b|board of education|public schools|\bfederal\b|\bu\.?s\.? |administration for|office of|government|commission|\bhhs\b|\busda\b|\bcdbg\b|bureau/.test(n)) return 'government';
  if (FOUNDATION_CUES.test(n)) return CORPORATE_CUES.test(n.replace(FOUNDATION_CUES, '')) ? 'corporate' : 'private_foundation';
  if (CORPORATE_CUES.test(n)) return 'corporate';
  return g === 'foundation' ? 'private_foundation' : 'other';
}

// ── Size bands ──────────────────────────────────────────────────────────────
export const SIZE_BANDS: Array<{ key: string; label: string; min: number; max: number }> = [
  { key: 'lt10k', label: 'Under $10k', min: 0, max: 10_000 },
  { key: '10-25k', label: '$10k–$25k', min: 10_000, max: 25_000 },
  { key: '25-50k', label: '$25k–$50k', min: 25_000, max: 50_000 },
  { key: '50-100k', label: '$50k–$100k', min: 50_000, max: 100_000 },
  { key: '100-250k', label: '$100k–$250k', min: 100_000, max: 250_000 },
  { key: '250k+', label: '$250k and up', min: 250_000, max: Infinity },
];
/** "asks under $10k" / "asks of $10k–$25k". */
export const asksPhrase = (label: string) => (/^under/i.test(label) ? `asks ${label[0].toLowerCase()}${label.slice(1)}` : `asks of ${label}`);

export const sizeBandOf = (amount: number | null | undefined) => {
  const a = Number(amount);
  return Number.isFinite(a) && a > 0 ? SIZE_BANDS.find(b => a >= b.min && a < b.max) ?? null : null;
};

// ── Helpers ─────────────────────────────────────────────────────────────────
export const normFunder = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/\b(the|inc|incorporated|foundation|fund|trust|charitable|corporation|corp|company|co|llc)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const PRIOR_STRENGTH = 4;   // a cell's rate is pulled toward the base rate as if it had 4 extra asks at that rate
const smooth = (wins: number, asks: number, base: number) => (wins + PRIOR_STRENGTH * base) / (asks + PRIOR_STRENGTH);
const quantile = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * q; const lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
const pct = (x: number) => `${Math.round(x * 100)}%`;
const money = (n: number) => (n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M` : n >= 1_000 ? `$${Math.round(n / 1_000)}k` : `$${Math.round(n)}`);
const logit = (p: number) => Math.log(p / (1 - p));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

function cells<T>(decided: HistoryRecord[], keyOf: (r: HistoryRecord) => T | null, labelOf: (k: T) => string, base: number, idOf: (k: T) => string = String): RateCell[] {
  const m = new Map<string, { label: string; asks: number; wins: number }>();
  for (const r of decided) {
    const k = keyOf(r); if (k === null || k === undefined) continue;
    const id = idOf(k);
    const c = m.get(id) ?? { label: labelOf(k), asks: 0, wins: 0 };
    c.asks++; if (r.outcome === 'won') c.wins++;
    m.set(id, c);
  }
  return [...m.entries()]
    .map(([key, c]) => { const rate = smooth(c.wins, c.asks, base); return { key, label: c.label, asks: c.asks, wins: c.wins, rate, lift: rate / base }; })
    .sort((a, b) => b.asks - a.asks || b.rate - a.rate);
}

/** Largest-remainder rounding to whole percentages that sum to exactly 100, each at least `floor`. */
export function roundWeights(raw: MatchScores, floor = 2): MatchScores {
  const clamped = Object.fromEntries(WEIGHT_KEYS.map(k => [k, Math.max(floor, raw[k])])) as unknown as MatchScores;
  const sum = WEIGHT_KEYS.reduce((s, k) => s + clamped[k], 0);
  const scaled = WEIGHT_KEYS.map(k => ({ k, v: (clamped[k] / sum) * 100 }));
  const out = Object.fromEntries(scaled.map(x => [x.k, Math.floor(x.v)])) as unknown as MatchScores;
  let left = 100 - WEIGHT_KEYS.reduce((s, k) => s + out[k], 0);
  for (const x of [...scaled].sort((a, b) => (b.v % 1) - (a.v % 1))) { if (left <= 0) break; out[x.k]++; left--; }
  return out;
}

// ── The analysis ────────────────────────────────────────────────────────────
export function analyzeHistory(records: HistoryRecord[], labeled: LabeledMatch[] = [], known: KnownFunderRow[] = []): SuccessProfile {
  const decided = records.filter(r => r.outcome !== 'pending');
  const wins = decided.filter(r => r.outcome === 'won').length;
  const losses = decided.length - wins;
  const baseRate = (1 + wins) / (3 + decided.length);            // Beta(1, 2): mean 1/3 before any history
  const confidence = decided.length / (decided.length + 30);

  const typed = decided.map(r => ({ ...r, funderType: r.funderType ?? funderTypeOf(r.funder) }));
  const byFunderType = cells<FunderType>(typed, r => r.funderType ?? null, t => FUNDER_TYPE_LABEL[t], baseRate);
  const askOf = (r: HistoryRecord) => r.requested ?? (r.outcome === 'won' ? r.awarded : null);
  const bySize = cells(decided, r => sizeBandOf(askOf(r)), b => b.label, baseRate, b => b.key)
    .sort((a, b) => SIZE_BANDS.findIndex(x => x.key === a.key) - SIZE_BANDS.findIndex(x => x.key === b.key));
  const byProgram = cells(decided, r => (r.program ?? '').trim() || null, p => p, baseRate, p => p.toLowerCase());

  // Repeat vs first ask: did the funder already say yes before this ask (or is it a recorded past funder)?
  // Current funders are left out: an organization usually lists a funder as current because of the very
  // award being counted here, so counting it as "already said yes" would credit the win to itself.
  const knownSet = new Set(known.filter(k => k.relationship === 'past').map(k => normFunder(k.name)).filter(Boolean));
  const ordered = [...decided].map((r, i) => ({ r, i })).sort((a, b) => (a.r.date ?? '9999').localeCompare(b.r.date ?? '9999') || a.i - b.i);
  const wonBefore = new Set<string>();
  const rep = { asks: 0, wins: 0 }, first = { asks: 0, wins: 0 };
  for (const { r } of ordered) {
    const k = normFunder(r.funder);
    const isRepeat = !!k && (wonBefore.has(k) || knownSet.has(k));
    const bucket = isRepeat ? rep : first;
    bucket.asks++; if (r.outcome === 'won') { bucket.wins++; if (k) wonBefore.add(k); }
  }
  const cell = (key: string, label: string, c: { asks: number; wins: number }): RateCell => { const rate = smooth(c.wins, c.asks, baseRate); return { key, label, asks: c.asks, wins: c.wins, rate, lift: rate / baseRate }; };
  const relationship = rep.asks >= 2 && first.asks >= 2 ? { repeat: cell('repeat', 'Funders who have said yes before', rep), first: cell('first', 'First asks', first) } : null;

  const awardedAmounts = decided.filter(r => r.outcome === 'won').map(r => Number(r.awarded ?? r.requested)).filter(a => Number.isFinite(a) && a > 0);
  const sweetSpot = awardedAmounts.length >= 3 ? { min: Math.round(quantile(awardedAmounts, 0.25)), max: Math.round(quantile(awardedAmounts, 0.75)) } : null;

  const funderMap = new Map<string, { name: string; wins: number; asks: number }>();
  for (const r of decided) { const k = normFunder(r.funder); if (!k) continue; const f = funderMap.get(k) ?? { name: r.funder, wins: 0, asks: 0 }; f.asks++; if (r.outcome === 'won') f.wins++; funderMap.set(k, f); }
  const topFunders = [...funderMap.values()].filter(f => f.wins > 0).sort((a, b) => b.wins - a.wins || a.asks - b.asks).slice(0, 8);

  // Fundir matches taken to a decision: which sub-scores told wins from losses?
  let factorLift: SuccessProfile['factorLift'] = null;
  const lw = labeled.filter(l => l.won), ll = labeled.filter(l => !l.won);
  if (lw.length >= 2 && ll.length >= 2 && labeled.length >= 6) {
    factorLift = {};
    for (const k of WEIGHT_KEYS) {
      const mw = lw.reduce((s, l) => s + l.scores[k], 0) / lw.length, ml = ll.reduce((s, l) => s + l.scores[k], 0) / ll.length;
      const all = labeled.map(l => l.scores[k]); const mean = all.reduce((s, x) => s + x, 0) / all.length;
      const sd = Math.sqrt(all.reduce((s, x) => s + (x - mean) ** 2, 0) / all.length);
      factorLift[k] = Math.max(-1, Math.min(1, (mw - ml) / (sd + 5)));
    }
  }

  // ── The learned blend ──
  const raw: MatchScores = { ...DEFAULT_WEIGHTS };
  const weightBasis: string[] = [];
  if (decided.length) {
    const add = 14 * confidence;
    raw.historical += add;
    weightBasis.push(`Track record +${add.toFixed(1)} pts: ${decided.length} decided ask${decided.length === 1 ? '' : 's'} make your own history a meaningful signal.`);
  }
  if (relationship && relationship.repeat.rate > relationship.first.rate) {
    const r = relationship.repeat.rate / relationship.first.rate;
    const add = Math.min(8, 4 * (r - 1)) * confidence;
    if (add >= 0.5) { raw.affinity += add; weightBasis.push(`Funder affinity +${add.toFixed(1)} pts: funders who said yes before award ${pct(relationship.repeat.rate)} of the time vs ${pct(relationship.first.rate)} for first asks.`); }
  }
  const sized = bySize.filter(c => c.asks >= 3);
  if (sized.length >= 2) {
    const spread = Math.max(...sized.map(c => c.rate)) - Math.min(...sized.map(c => c.rate));
    const add = Math.min(6, 20 * spread) * confidence;
    if (add >= 0.5) { raw.strategic += add; weightBasis.push(`Strategic fit +${add.toFixed(1)} pts: your win rate moves with ask size (${sized.map(c => `${c.label} ${pct(c.rate)}`).join(', ')}), and strategic fit includes award size.`); }
  }
  if (factorLift) {
    const lc = labeled.length / (labeled.length + 20);
    for (const k of WEIGHT_KEYS) {
      const f = factorLift[k] ?? 0;
      const before = raw[k];
      raw[k] = raw[k] * (1 + 0.5 * f * lc);
      if (Math.abs(raw[k] - before) >= 0.5) weightBasis.push(`${k[0].toUpperCase()}${k.slice(1)} ${raw[k] > before ? '+' : ''}${(raw[k] - before).toFixed(1)} pts: in ${labeled.length} Fundir matches you took to a decision, it ${f > 0 ? 'scored higher on wins' : 'scored higher on losses'}.`);
    }
  }
  // What the track-record signals added comes out of the generic signals (semantic, eligibility, financial) in proportion.
  const added = WEIGHT_KEYS.reduce((s, k) => s + raw[k], 0) - 100;
  if (added > 0) {
    const pool = raw.semantic + raw.eligibility + raw.financial;
    for (const k of ['semantic', 'eligibility', 'financial'] as const) raw[k] -= added * (raw[k] / pool);
  }
  const weights = roundWeights(raw);

  // ── Findings, in words ──
  const insights: string[] = [];
  if (decided.length) insights.push(`You've won ${wins} of ${decided.length} decided ask${decided.length === 1 ? '' : 's'} (${pct(wins / decided.length)})${records.length > decided.length ? `; ${records.length - decided.length} more are still awaiting a decision` : ''}.`);
  const strongType = byFunderType.filter(c => c.asks >= 3).sort((a, b) => b.rate - a.rate)[0];
  const weakType = byFunderType.filter(c => c.asks >= 3).sort((a, b) => a.rate - b.rate)[0];
  if (strongType && strongType.lift >= 1.15) insights.push(`${strongType.label} are your strongest funder type: ${strongType.wins} of ${strongType.asks} asks won.`);
  if (weakType && weakType !== strongType && weakType.lift <= 0.85) insights.push(`${weakType.label} have been hardest: ${weakType.wins} of ${weakType.asks} asks won.`);
  const bestSize = sized.sort((a, b) => b.rate - a.rate)[0];
  if (bestSize && bestSize.lift >= 1.15) { const a = asksPhrase(bestSize.label); insights.push(`${a[0].toUpperCase()}${a.slice(1)} win most often (${bestSize.wins} of ${bestSize.asks}).`); }
  if (sweetSpot) insights.push(`Half of your awards fall between ${money(sweetSpot.min)} and ${money(sweetSpot.max)}.`);
  if (relationship && relationship.repeat.rate > relationship.first.rate * 1.2) insights.push(`Funders who have said yes before come back ${pct(relationship.repeat.rate)} of the time, against ${pct(relationship.first.rate)} for first asks.`);
  const bestProgram = byProgram.filter(c => c.asks >= 3).sort((a, b) => b.rate - a.rate)[0];
  if (bestProgram && bestProgram.lift >= 1.15) insights.push(`${bestProgram.label} is your most successful program to fund (${bestProgram.wins} of ${bestProgram.asks}).`);
  if (!decided.length) insights.push('No decided grants on record yet. Import your Instrumentl export or grant report in the Data Hub and Fundir will learn where you win.');

  return {
    version: 'success:v1', decided: decided.length, wins, losses, pending: records.length - decided.length,
    baseRate, confidence, byFunderType, bySize, byProgram, relationship, sweetSpot, awardedAmounts, topFunders,
    factorLift, weights, weightBasis, insights,
  };
}

// ── Track-record fit for one opportunity ────────────────────────────────────
export interface FitInput { funderType: FunderType | null; ask: number | null; program: string | null }

/**
 * How likely this organization is to win an opportunity like this one, from
 * its own history: its base rate, adjusted by how it does with this kind of
 * funder, at this ask size, for this program. Each adjustment counts only as
 * far as the cell's own asks support it (a cell with 2 asks barely moves the
 * estimate; one with 15 moves it most of the way). Returns 0.05–0.95.
 */
export function trackRecordFit(p: SuccessProfile, g: FitInput): { score: number; reasons: string[] } {
  let x = logit(Math.min(0.95, Math.max(0.05, p.baseRate)));
  const reasons: string[] = [];
  const apply = (c: RateCell | undefined, what: string) => {
    if (!c || c.asks === 0) return;
    const w = c.asks / (c.asks + 6);
    x += w * Math.log(Math.max(0.2, Math.min(5, c.lift)));
    if (c.asks >= 2) reasons.push(`${what}: ${c.wins} of ${c.asks} won`);
  };
  if (g.funderType) apply(p.byFunderType.find(c => c.key === g.funderType), FUNDER_TYPE_LABEL[g.funderType]);
  const band = sizeBandOf(g.ask);
  if (band) { const a = asksPhrase(band.label); apply(p.bySize.find(c => c.key === band.key), `${a[0].toUpperCase()}${a.slice(1)}`); }
  if (g.program) apply(p.byProgram.find(c => c.key === g.program!.toLowerCase()), g.program);
  return { score: Math.min(0.95, Math.max(0.05, sigmoid(x))), reasons };
}
