// How much the 990 ingester may spend on Claude to settle ambiguous grantee
// names, read from its command line (scripts/ingest-990-local.ts).
//
//   (nothing)               $20, the long-standing default
//   --cost-cap-cents 500    $5
//   --cost-cap-cents 0      nothing: Claude is never called
//   --no-claude             nothing: Claude is never called
//
// With no budget, a name that could belong to more than one known grantee is
// not guessed at: it is recorded as its own recipient and flagged for review
// (lib/graph/identity.ts), so a $0 run really costs $0.

export const DEFAULT_CAP_CENTS = 2000;

export interface ClaudeBudget {
  /** The most this run may spend, in micro-cents (1 cent = 10,000). */
  capMicroCents: number;
  /** False when the run may not call Claude at all. */
  enabled: boolean;
}

export function claudeBudget(argv: readonly string[]): ClaudeBudget {
  if (argv.includes('--no-claude')) return { capMicroCents: 0, enabled: false };

  const inline = argv.find(a => a.startsWith('--cost-cap-cents='));
  const at = argv.indexOf('--cost-cap-cents');
  const raw = inline ? inline.slice('--cost-cap-cents='.length) : at > -1 ? argv[at + 1] : undefined;
  if (inline === undefined && at === -1) return { capMicroCents: DEFAULT_CAP_CENTS * 10_000, enabled: true };

  const cents = raw === undefined || raw === '' || raw.startsWith('--') ? NaN : Number(raw);
  if (!Number.isFinite(cents) || cents < 0) {
    throw new Error(`--cost-cap-cents needs a number of cents, 0 or more (got ${raw === undefined || raw === '' ? 'nothing' : `"${raw}"`})`);
  }
  return { capMicroCents: Math.round(cents * 10_000), enabled: cents > 0 };
}

/** Whether the run may pay for another adjudication, given what it has spent so far. */
export function canAdjudicate(budget: ClaudeBudget, spentMicroCents: number): boolean {
  return budget.enabled && spentMicroCents < budget.capMicroCents;
}
