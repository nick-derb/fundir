import { describe, it, expect } from 'vitest';
import {
  analyzeHistory, trackRecordFit, funderTypeOf, roundWeights, sizeBandOf, DEFAULT_WEIGHTS, WEIGHT_KEYS,
  type HistoryRecord,
} from '@/lib/success-profile/analyze';

const rec = (funder: string, outcome: HistoryRecord['outcome'], requested: number | null, program: string | null = null, date: string | null = null): HistoryRecord =>
  ({ funder, outcome, requested, awarded: outcome === 'won' ? requested : null, program, date, source: 'instrumentl' });

// A history with clear patterns: family foundations and mid-size asks win; government and big asks lose;
// funders who said yes before say yes again.
const history: HistoryRecord[] = [
  rec('Polk Bros Foundation', 'won', 40_000, 'STEAM', '2023-03-01'),
  rec('Polk Bros Foundation', 'won', 45_000, 'STEAM', '2024-03-01'),
  rec('Polk Bros Foundation', 'won', 50_000, 'STEAM', '2025-03-01'),
  rec('Crown Family Philanthropies', 'won', 30_000, 'Literacy', '2023-05-01'),
  rec('Crown Family Philanthropies', 'won', 35_000, 'Literacy', '2024-05-01'),
  rec('Searle Funds at The Chicago Community Trust', 'lost', 60_000, 'STEAM', '2024-01-01'),
  rec('Department of Education', 'lost', 400_000, 'Literacy', '2023-09-01'),
  rec('City of Chicago Department of Family and Support Services', 'lost', 300_000, null, '2024-09-01'),
  rec('Illinois State Board of Education', 'lost', 350_000, null, '2025-09-01'),
  rec('BMO Harris Bank Foundation', 'lost', 25_000, null, '2024-02-01'),
  rec('Allstate Foundation', 'lost', 20_000, null, '2025-02-01'),
  rec('Field Foundation of Illinois', 'won', 45_000, 'STEAM', '2025-04-01'),
  rec('Joyce Foundation', 'lost', 150_000, null, '2025-06-01'),
  rec('McCormick Foundation', 'pending', 75_000, 'STEAM', null),
];

describe('funderTypeOf', () => {
  it('reads funder kinds from names, and prefers the graph type', () => {
    expect(funderTypeOf('Department of Education')).toBe('government');
    expect(funderTypeOf('City of Chicago Department of Family and Support Services')).toBe('government');
    expect(funderTypeOf('The Chicago Community Trust')).toBe('community_foundation');
    expect(funderTypeOf('United Way of Metro Chicago')).toBe('federated');
    expect(funderTypeOf('BMO Harris Bank Foundation')).toBe('corporate');
    expect(funderTypeOf('Polk Bros Foundation')).toBe('private_foundation');
    expect(funderTypeOf('Field Foundation of Illinois')).toBe('private_foundation');
    expect(funderTypeOf('Acme Widgets', 'corporation')).toBe('corporate');
  });
});

describe('analyzeHistory', () => {
  const p = analyzeHistory(history);

  it('counts decisions, not research or pending asks', () => {
    expect(p.decided).toBe(13);
    expect(p.wins).toBe(6);
    expect(p.pending).toBe(1);
    expect(p.baseRate).toBeCloseTo(7 / 16, 5);
  });

  it('finds where the organization wins', () => {
    const fam = p.byFunderType.find(c => c.key === 'private_foundation')!;
    const gov = p.byFunderType.find(c => c.key === 'government')!;
    expect(fam.lift).toBeGreaterThan(1.2);
    expect(gov.lift).toBeLessThan(0.8);
    const steam = p.byProgram.find(c => c.key === 'steam')!;
    expect(steam.wins).toBe(4);
    expect(p.relationship).not.toBeNull();
    expect(p.relationship!.repeat.rate).toBeGreaterThan(p.relationship!.first.rate);
    expect(p.sweetSpot!.min).toBeGreaterThanOrEqual(30_000);
    expect(p.sweetSpot!.max).toBeLessThanOrEqual(50_000);
  });

  it('says it in plain words', () => {
    const text = p.insights.join(' ');
    expect(text).toContain('6 of 13');
    expect(text).toMatch(/Private & family foundations are your strongest funder type/);
    expect(text).toMatch(/Government have been hardest|Government .* hardest/);
  });

  it('moves the blend toward track record and relationships, only as far as the evidence goes', () => {
    expect(WEIGHT_KEYS.reduce((s, k) => s + p.weights[k], 0)).toBe(100);
    expect(p.weights.historical).toBeGreaterThan(DEFAULT_WEIGHTS.historical);
    expect(p.weights.affinity).toBeGreaterThanOrEqual(DEFAULT_WEIGHTS.affinity);
    expect(p.weights.semantic).toBeLessThan(DEFAULT_WEIGHTS.semantic);
    // 13 decisions → confidence 13/43: the historical weight moves by a fraction of its 14-point ceiling.
    expect(p.weights.historical).toBeLessThan(DEFAULT_WEIGHTS.historical + 14);
    expect(p.weightBasis.length).toBeGreaterThan(0);
  });

  it('does not count a current funder\'s own award as a repeat ask', () => {
    // Funders listed as current because of the awards being analyzed: no repeat-ask effect can be read from that.
    const firstWins = [rec('A Foundation', 'won', 10_000), rec('B Foundation', 'won', 10_000), rec('C Foundation', 'won', 10_000),
      rec('D Foundation', 'lost', 10_000), rec('E Foundation', 'lost', 10_000), rec('F Foundation', 'lost', 10_000)];
    const current = ['A Foundation', 'B Foundation', 'C Foundation'].map(name => ({ name, relationship: 'current' as const }));
    expect(analyzeHistory(firstWins, [], current).relationship).toBeNull();
    // A past funder asked again is a repeat ask.
    const past = ['A Foundation', 'D Foundation'].map(name => ({ name, relationship: 'past' as const }));
    const q = analyzeHistory(firstWins, [], past);
    expect(q.relationship!.repeat.asks).toBe(2);
    expect(q.relationship!.repeat.wins).toBe(1);
  });

  it('leaves an organization with no history on the default blend', () => {
    const empty = analyzeHistory([]);
    expect(empty.weights).toEqual(DEFAULT_WEIGHTS);
    expect(empty.confidence).toBe(0);
    expect(empty.insights[0]).toMatch(/No decided grants/);
  });

  it('learns from Fundir matches taken to a decision', () => {
    const labeled = [
      ...Array.from({ length: 4 }, () => ({ won: true, scores: { semantic: 80, eligibility: 70, financial: 60, affinity: 70, strategic: 60, historical: 50 } })),
      ...Array.from({ length: 4 }, () => ({ won: false, scores: { semantic: 50, eligibility: 70, financial: 60, affinity: 30, strategic: 60, historical: 50 } })),
    ];
    const q = analyzeHistory(history, labeled);
    expect(q.factorLift!.semantic!).toBeGreaterThan(0);
    expect(q.factorLift!.affinity!).toBeGreaterThan(0);
    expect(q.factorLift!.eligibility!).toBe(0);
  });
});

describe('trackRecordFit', () => {
  const p = analyzeHistory(history);
  it('rates a mid-size family-foundation ask above a large government one', () => {
    const good = trackRecordFit(p, { funderType: 'private_foundation', ask: 45_000, program: 'STEAM' });
    const poor = trackRecordFit(p, { funderType: 'government', ask: 400_000, program: null });
    expect(good.score).toBeGreaterThan(p.baseRate);
    expect(poor.score).toBeLessThan(p.baseRate);
    expect(good.reasons.join(' ')).toMatch(/Private & family foundations: \d+ of \d+ won/);
  });
  it('is neutral without history', () => {
    const e = analyzeHistory([]);
    expect(trackRecordFit(e, { funderType: 'government', ask: 100_000, program: null }).score).toBeCloseTo(1 / 3, 5);
  });
  it('stays inside 0.05–0.95', () => {
    const wins = analyzeHistory(Array.from({ length: 40 }, (_, i) => rec(`Fund ${i}`, 'won', 40_000)));
    expect(trackRecordFit(wins, { funderType: 'private_foundation', ask: 40_000, program: null }).score).toBeLessThanOrEqual(0.95);
  });
});

describe('helpers', () => {
  it('rounds any blend to whole percentages summing to 100', () => {
    const w = roundWeights({ semantic: 30.4, eligibility: 19.3, financial: 17.1, affinity: 13.2, strategic: 12.5, historical: 9.9 });
    expect(Object.values(w).reduce((s, x) => s + x, 0)).toBe(100);
    expect(Object.values(w).every(Number.isInteger)).toBe(true);
  });
  it('bands ask sizes', () => {
    expect(sizeBandOf(9_999)!.key).toBe('lt10k');
    expect(sizeBandOf(25_000)!.key).toBe('25-50k');
    expect(sizeBandOf(null)).toBeNull();
  });
});
