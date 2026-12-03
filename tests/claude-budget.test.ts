import { describe, it, expect, vi, beforeEach } from 'vitest';
import { claudeBudget, canAdjudicate, DEFAULT_CAP_CENTS } from '@/lib/ingest/claude-budget';

// The identity layer, with the database and Claude replaced: two known
// recipients that a grant's name could equally be.
const adjudicateBatch = vi.fn();
const upsertRecipient = vi.fn(async (r: { name: string; metadata: Record<string, unknown> }) => ({ id: 'new-1', ein: null, ntee_code: null, organization_id: null, created_at: '', ...r }));
vi.mock('@/lib/graph/claude-adjudicator', () => ({ adjudicateBatch: (...a: unknown[]) => adjudicateBatch(...a) }));
vi.mock('@/lib/graph/repo', () => ({
  findRecipientByEin: vi.fn(async () => null),
  findRecipientCandidates: vi.fn(async () => [
    { id: 'a', ein: null, name: 'Youth Center Chicago', ntee_code: null, organization_id: null, metadata: {}, created_at: '' },
    { id: 'b', ein: null, name: 'Youth Center West', ntee_code: null, organization_id: null, metadata: {}, created_at: '' },
  ]),
  upsertRecipient: (r: { name: string; metadata: Record<string, unknown> }) => upsertRecipient(r),
}));

describe('the Claude budget for 990 ingestion', () => {
  it('reads $0 as $0, not as the default', () => {
    expect(claudeBudget(['--cost-cap-cents', '0'])).toEqual({ capMicroCents: 0, enabled: false });
    expect(claudeBudget(['--cost-cap-cents=0'])).toEqual({ capMicroCents: 0, enabled: false });
    expect(claudeBudget(['--no-claude', '--cost-cap-cents', '500'])).toEqual({ capMicroCents: 0, enabled: false });
  });

  it('keeps the default and honours a stated cap', () => {
    expect(claudeBudget([])).toEqual({ capMicroCents: DEFAULT_CAP_CENTS * 10_000, enabled: true });
    expect(claudeBudget(['--cost-cap-cents', '500'])).toEqual({ capMicroCents: 5_000_000, enabled: true });
  });

  it('refuses a cap it cannot read rather than guessing', () => {
    expect(() => claudeBudget(['--cost-cap-cents'])).toThrow(/number of cents/);
    expect(() => claudeBudget(['--cost-cap-cents', '--commit'])).toThrow(/number of cents/);
    expect(() => claudeBudget(['--cost-cap-cents', 'five'])).toThrow(/"five"/);
    expect(() => claudeBudget(['--cost-cap-cents', '-1'])).toThrow(/number of cents/);
  });

  it('stops paying once the cap is spent', () => {
    const b = claudeBudget(['--cost-cap-cents', '1']);
    expect(canAdjudicate(b, 0)).toBe(true);
    expect(canAdjudicate(b, 10_000)).toBe(false);
    expect(canAdjudicate(claudeBudget(['--no-claude']), 0)).toBe(false);
  });
});

describe('resolving an ambiguous grantee name', () => {
  beforeEach(() => { adjudicateBatch.mockReset(); upsertRecipient.mockClear(); });

  it('never calls Claude when adjudication is off, and flags the name for review', async () => {
    const { resolveRecipient } = await import('@/lib/graph/identity');
    const r = await resolveRecipient({ name: 'Youth Center Chicago West' }, { adjudicate: false });
    expect(adjudicateBatch).not.toHaveBeenCalled();
    expect(r.source).toBe('inserted');
    expect(r.review).toEqual({ reason: 'ambiguous', candidate_ids: ['a', 'b'] });
    expect(upsertRecipient.mock.calls[0][0].metadata).toMatchObject({ review: { reason: 'ambiguous', candidate_ids: ['a', 'b'] } });
  });

  it('still asks Claude by default, as before', async () => {
    adjudicateBatch.mockResolvedValue([{ chosen: { id: 'a', name: 'Youth Center Chicago' }, confidence: 0.9, audit_id: 'x', cost_micro_cents: 1200, reasoning: 'r' }]);
    const { resolveRecipient } = await import('@/lib/graph/identity');
    const r = await resolveRecipient({ name: 'Youth Center Chicago West' });
    expect(adjudicateBatch).toHaveBeenCalledTimes(1);
    expect(r.source).toBe('claude');
    expect(r.review).toBeUndefined();
  });
});
