// The tenant profile: everything Fundir's engine needs to know about one
// organization to tailor its work to them — what to call them, where they
// work, what they work on, how big they are, what size of grant they ask for.
//
// CYC keeps the hand-built profile the engine was written around (CYC_TENANT),
// so nothing CYC sees moves. Every other organization's profile is derived from
// its own records (lib/tenant/resolve.ts loads them; buildTenantProfile below
// is the pure derivation, covered by tests/tenant-profile.test.ts).

import { orgShortName, orgPossessive } from '@/lib/org-label';
import { CHICAGO_GEO, geoFor, type TenantGeo } from '@/lib/tenant/geo';
import { YOUTH_CAUSE, inferCause, CAUSE_DEFAULT_NTEE, type CauseProfile } from '@/lib/tenant/causes';

export interface AskRange {
  /** Typical grant sizes this organization pursues: full credit inside [min, max]… */
  min: number;
  max: number;
  /** …half credit inside [softMin, min) and (max, softMax]. */
  softMin: number;
  softMax: number;
  /** Where the range came from, for the "why" text. */
  basis: 'cyc' | 'history' | 'budget' | 'default';
}

export interface TenantProfile {
  orgId: string | null;
  orgCode: string | null;
  /** Nine digits, or null. */
  ein: string | null;
  name: string;
  /** "CYC", "BGCC", "Heartland": what colleagues call the organization. */
  short: string;
  possessive: string;
  /** 'cyc': CYC's hand-built profile. 'derived': built from the organization's own records. */
  preset: 'cyc' | 'derived';
  /** Matches the organization's own name in an employer field ("that's us"). */
  ownNamePattern: RegExp;
  geo: TenantGeo;
  cause: CauseProfile;
  /** The organization's NTEE code (or its cause's representative code). */
  ntee: string;
  /** Annual revenue in dollars, for peer size matching. 0 when unknown. */
  revenue: number;
  askRange: AskRange;
  dataHub: { folder: string; workbook: string };
  /** Who makes a warm, direct reach-out on the organization's behalf ("Tina or Elle" at CYC). */
  outreachBy: string;
  /**
   * How grant matches are scored. 'learned': the track-record factor, ask
   * range and weight blend come from the organization's own wins and misses
   * (lib/success-profile). 'classic': the engine's original scoring, which
   * CYC keeps unless it opts in (profile_data.scoring_mode = 'learned').
   */
  scoring: 'classic' | 'learned';
}

export const CYC_ORG_CODE = 'CYC2026';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** CYC's profile. Every value here is the one the engine used before tenants existed. */
export const CYC_TENANT: TenantProfile = {
  orgId: null,
  orgCode: CYC_ORG_CODE,
  ein: '362344429',
  name: 'Chicago Youth Centers',
  short: 'CYC',
  possessive: "CYC's",
  preset: 'cyc',
  ownNamePattern: /chicago youth centers/i,
  geo: CHICAGO_GEO,
  cause: YOUTH_CAUSE,
  ntee: 'O20',
  revenue: 13_400_000,
  askRange: { min: 10_000, max: 500_000, softMin: 5_000, softMax: 1_000_000, basis: 'cyc' },
  dataHub: { folder: 'CYC Data Hub', workbook: 'CYC Data Collection.xlsx' },
  outreachBy: 'Tina or Elle',
  scoring: 'classic',
};

export interface TenantInput {
  orgId: string | null;
  orgCode: string | null;
  name: string | null;
  ein?: string | null;
  city?: string | null;
  state?: string | null;
  ntee?: string | null;
  regionSlug?: string | null;
  segmentSlug?: string | null;
  /** Annual revenue or budget, dollars. */
  revenue?: number | null;
  /** Mission statement, priorities and service area, for inferring the cause when there's no NTEE code. */
  missionText?: string | null;
  zips?: string[];
  /** Typical awarded grant sizes, when the organization's history shows them (lib/success-profile). */
  awardedAmounts?: number[];
  /** CYC only: opt in to learned scoring. */
  scoringMode?: 'classic' | 'learned' | null;
}

const normEin = (e: string | null | undefined) => { const d = String(e ?? '').replace(/\D/g, ''); return d ? d.padStart(9, '0') : null; };

const quantile = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * q; const lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
const roundTo = (n: number, step: number) => Math.max(step, Math.round(n / step) * step);

/**
 * The grant sizes an organization pursues. History wins when there are enough
 * awards to read a range from (the middle 80% of what it has actually been
 * awarded); otherwise the budget sets a sensible band; otherwise CYC-era
 * defaults ($10k–$500k), which suit most mid-sized nonprofits.
 */
export function askRangeFor(revenue: number | null | undefined, awarded: number[] = []): AskRange {
  const wins = awarded.filter(a => Number.isFinite(a) && a > 0);
  if (wins.length >= 5) {
    const min = roundTo(quantile(wins, 0.1), 1_000), max = roundTo(quantile(wins, 0.9), 5_000);
    if (max > min) return { min, max, softMin: roundTo(min / 2, 500), softMax: max * 2, basis: 'history' };
  }
  const r = Number(revenue) || 0;
  if (r > 0) {
    // A typical foundation ask is ~0.1%–5% of budget, floored at $5k.
    const min = roundTo(Math.max(5_000, r * 0.001), 1_000), max = roundTo(Math.max(min * 4, r * 0.05), 5_000);
    return { min, max, softMin: roundTo(min / 2, 500), softMax: max * 2, basis: 'budget' };
  }
  return { min: 10_000, max: 500_000, softMin: 5_000, softMax: 1_000_000, basis: 'default' };
}

/** Build an organization's profile from its records. CYC gets its hand-built profile. */
export function buildTenantProfile(input: TenantInput): TenantProfile {
  if (input.orgCode === CYC_ORG_CODE) return { ...CYC_TENANT, orgId: input.orgId, scoring: input.scoringMode === 'learned' ? 'learned' : 'classic' };
  const name = (input.name ?? '').trim() || 'Your organization';
  const short = orgShortName(name);
  const cause = inferCause({ segmentSlug: input.segmentSlug, ntee: input.ntee, text: [input.missionText, name].filter(Boolean).join(' ') });
  const geo = geoFor({ regionSlug: input.regionSlug, city: input.city, state: input.state, zips: input.zips });
  const revenue = Number(input.revenue) || 0;
  return {
    orgId: input.orgId,
    orgCode: input.orgCode,
    ein: normEin(input.ein),
    name,
    short,
    possessive: orgPossessive(short),
    preset: 'derived',
    ownNamePattern: new RegExp(esc(name).replace(/\\?&|\band\b/gi, '(?:&|and)'), 'i'),
    geo,
    cause,
    ntee: (input.ntee ?? '').trim().toUpperCase() || CAUSE_DEFAULT_NTEE[cause.key],
    revenue,
    askRange: askRangeFor(revenue, input.awardedAmounts),
    dataHub: { folder: `${short} Data Hub`, workbook: `${short} Data Collection.xlsx` },
    outreachBy: 'your development team',
    scoring: 'learned',
  };
}
