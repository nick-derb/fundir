// The profile grant matching scores opportunities against, per organization.
//
// CYC and the YMCA keep their hand-built match profiles (FIXTURE_PROFILES),
// unchanged. Every other organization is matched on its own record: the
// mission, priorities, budget, sites and accreditations it entered on its
// profile, the programs its grant history names, its cause's populations and
// program areas, and the grant sizes it actually wins (lib/tenant). Before
// this, any organization without a fixture was matched against a generic
// "community-serving nonprofit, $1M budget" placeholder.

import { createServerClient } from '@/lib/supabase';
import type { OrgMatchProfile } from '@/lib/matching';
import { CYC_PROFILE } from '@/lib/cyc-profile';
import { YMCA_MATCH_PROFILE } from '@/lib/ymca-live-data';
import { getTenantProfile } from '@/lib/tenant/resolve';
import type { TenantProfile } from '@/lib/tenant/profile';

type Db = ReturnType<typeof createServerClient>;

/** Hand-built profiles. The only place business logic knows a profile by org code. */
export const FIXTURE_PROFILES: Record<string, OrgMatchProfile> = {
  CYC2026: CYC_PROFILE as unknown as OrgMatchProfile,
  YOM2026: YMCA_MATCH_PROFILE,
};

/** The placeholder used only when an organization has no record at all. */
export function genericProfile(state: string, stateLabel: string): OrgMatchProfile {
  return {
    name:              'Nonprofit Organization',
    mission:           'Community-serving nonprofit organization providing social services and programs.',
    city:              stateLabel,
    state,
    annualBudget:      1_000_000,
    sites:             1,
    gataRegistered:    false,
    orgGrantMin:       10_000,
    orgGrantMax:       500_000,
    targetPopulations: ['community', 'low-income', 'underserved'],
    programs:          [{ name: 'Community Services', areas: ['community', 'social services', 'nonprofit'] }],
    historicalWinRates: {},
  };
}

/** Program areas and populations a cause works in, the vocabulary grant extraction uses. */
const CAUSE_AREAS: Record<string, { areas: string[]; populations: string[]; programs: Array<{ name: string; areas: string[] }> }> = {
  youth: { areas: ['youth development', 'afterschool', 'mentoring', 'education', 'summer learning', 'workforce development'], populations: ['youth', 'children', 'teens', 'low-income families', 'underserved communities'],
    programs: [{ name: 'Youth Development', areas: ['youth development', 'afterschool', 'mentoring', 'social-emotional learning'] }, { name: 'Education & Enrichment', areas: ['education', 'academic enrichment', 'STEM', 'summer learning'] }] },
  education: { areas: ['education', 'literacy', 'tutoring', 'college readiness', 'STEM', 'teacher development'], populations: ['students', 'children', 'youth', 'families', 'low-income'],
    programs: [{ name: 'Education', areas: ['education', 'literacy', 'tutoring', 'academic enrichment'] }, { name: 'College & Career Readiness', areas: ['college readiness', 'career readiness', 'STEM'] }] },
  human_services: { areas: ['social services', 'family support', 'basic needs', 'case management', 'economic security', 'housing'], populations: ['families', 'low-income', 'seniors', 'people with disabilities', 'underserved communities'],
    programs: [{ name: 'Family Support', areas: ['family support', 'case management', 'social services'] }, { name: 'Basic Needs', areas: ['basic needs', 'emergency assistance', 'economic security'] }] },
  health: { areas: ['health', 'mental health', 'behavioral health', 'prevention', 'primary care', 'wellness'], populations: ['patients', 'uninsured', 'low-income', 'families', 'underserved communities'],
    programs: [{ name: 'Health Services', areas: ['health', 'primary care', 'prevention'] }, { name: 'Behavioral Health', areas: ['mental health', 'behavioral health', 'substance use'] }] },
  arts: { areas: ['arts', 'arts education', 'music', 'theater', 'culture', 'creative youth development'], populations: ['artists', 'audiences', 'youth', 'communities'],
    programs: [{ name: 'Arts Programs', areas: ['arts', 'performance', 'culture'] }, { name: 'Arts Education', areas: ['arts education', 'creative youth development'] }] },
  community: { areas: ['community development', 'economic development', 'neighborhood revitalization', 'small business', 'civic engagement'], populations: ['residents', 'neighborhoods', 'low-income', 'small businesses'],
    programs: [{ name: 'Community Development', areas: ['community development', 'neighborhood revitalization'] }, { name: 'Economic Opportunity', areas: ['economic development', 'small business', 'workforce development'] }] },
  environment: { areas: ['environment', 'conservation', 'climate', 'sustainability', 'parks', 'environmental education'], populations: ['communities', 'residents', 'youth'],
    programs: [{ name: 'Conservation', areas: ['conservation', 'environment', 'parks'] }, { name: 'Climate & Sustainability', areas: ['climate', 'sustainability', 'environmental education'] }] },
  housing: { areas: ['housing', 'affordable housing', 'homelessness', 'shelter', 'supportive housing'], populations: ['people experiencing homelessness', 'low-income families', 'tenants', 'veterans'],
    programs: [{ name: 'Housing', areas: ['affordable housing', 'supportive housing'] }, { name: 'Homelessness Services', areas: ['homelessness', 'shelter', 'case management'] }] },
  workforce: { areas: ['workforce development', 'job training', 'employment', 'career readiness', 'apprenticeship'], populations: ['job seekers', 'young adults', 'adults', 'returning citizens', 'low-income'],
    programs: [{ name: 'Workforce Development', areas: ['workforce development', 'job training', 'employment'] }, { name: 'Career Readiness', areas: ['career readiness', 'apprenticeship'] }] },
  food: { areas: ['food security', 'hunger relief', 'nutrition', 'food access', 'urban agriculture'], populations: ['families', 'low-income', 'seniors', 'children'],
    programs: [{ name: 'Food Access', areas: ['food security', 'hunger relief', 'food access'] }, { name: 'Nutrition', areas: ['nutrition', 'urban agriculture'] }] },
  general: { areas: ['community', 'social services', 'capacity building'], populations: ['community', 'low-income', 'underserved'],
    programs: [{ name: 'Community Services', areas: ['community', 'social services', 'nonprofit'] }] },
};

/** Population words an organization's own mission may add to its cause's list. */
const POPULATION_WORDS: Array<[RegExp, string]> = [
  [/low.?income/i, 'low-income'], [/\bseniors?\b|older adults/i, 'seniors'], [/veteran/i, 'veterans'], [/immigrant|refugee/i, 'immigrants and refugees'],
  [/homeless|unhoused/i, 'people experiencing homelessness'], [/disabilit/i, 'people with disabilities'], [/\bteens?\b|adolescen/i, 'teens'],
  [/\bwomen\b|\bgirls\b/i, 'women and girls'], [/\bfamilies\b/i, 'families'], [/students/i, 'students'], [/early childhood|infants?|toddlers?/i, 'young children'],
];

export interface MatchProfileInput {
  tenant: Pick<TenantProfile, 'name' | 'cause' | 'askRange' | 'revenue' | 'geo'>;
  city?: string | null;
  state?: string | null;
  profile?: {
    mission_statement?: string; strategic_priorities?: string[]; accreditations?: string[];
    current_annual_budget?: number; num_program_sites?: number; geographic_service_area?: string;
    awarded_grants?: Array<{ program?: string }>; grant_history?: Array<{ program?: string }>;
  } | null;
  /** Programs the organization's grant history names, most-asked first. */
  historyPrograms?: string[];
}

const uniq = (xs: string[]) => [...new Set(xs.map(x => x.trim()).filter(Boolean))];
const IGNORED_PROGRAMS = /^(genops|general( operating)?( support)?|gos|unrestricted|restricted|unassigned|capital|prospects?|other|misc)$/i;

/** Build an organization's match profile from its record. Pure; covered by tests/match-profile.test.ts. */
export function buildMatchProfile(input: MatchProfileInput): OrgMatchProfile {
  const { tenant } = input;
  const cause = CAUSE_AREAS[tenant.cause.key] ?? CAUSE_AREAS.general;
  const p = input.profile ?? {};
  const mission = (p.mission_statement ?? '').trim();

  // Programs: what the organization's history and profile name, else its cause's defaults.
  const named = uniq([
    ...(input.historyPrograms ?? []),
    ...(p.awarded_grants ?? []).map(g => g.program ?? ''),
    ...(p.grant_history ?? []).map(g => g.program ?? ''),
    ...(p.strategic_priorities ?? []),
  ]).filter(n => !IGNORED_PROGRAMS.test(n) && n.length <= 60).slice(0, 6);
  const areasFor = (name: string) => {
    const words = name.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 3);
    const related = cause.areas.filter(a => words.some(w => a.toLowerCase().includes(w.slice(0, 5))));
    return uniq([name.toLowerCase(), ...related, ...cause.areas.slice(0, 2)]).slice(0, 6);
  };
  const programs = named.length ? named.map(name => ({ name, areas: areasFor(name) })) : cause.programs;

  const populations = uniq([...cause.populations, ...POPULATION_WORDS.filter(([re]) => re.test(mission)).map(([, label]) => label)]).slice(0, 8);
  const budget = Number(p.current_annual_budget) || tenant.revenue || 1_000_000;
  const city = (input.city ?? '').trim() || tenant.geo.city || (input.state ?? '');
  const state = (input.state ?? '').trim().toUpperCase() || tenant.geo.state;
  return {
    name: tenant.name,
    mission: mission || `${tenant.name} is a ${tenant.cause.label.toLowerCase()} nonprofit${city ? ` based in ${city}` : ''}${p.geographic_service_area ? `, serving ${p.geographic_service_area}` : ''}.`,
    city,
    state,
    annualBudget: budget,
    sites: Number(p.num_program_sites) || 1,
    gataRegistered: (p.accreditations ?? []).some(a => /gata/i.test(a)),
    orgGrantMin: tenant.askRange.min,
    orgGrantMax: tenant.askRange.max,
    targetPopulations: populations,
    programs,
    historicalWinRates: {},
  };
}

const cache = new Map<string, { at: number; p: Promise<OrgMatchProfile> }>();
const TTL_MS = 5 * 60_000;

/**
 * The match profile for an organization: its fixture when it has one (CYC,
 * the YMCA), else built from its record. `fallback` is used only when the
 * organization cannot be found.
 */
export function resolveOrgMatchProfile(orgCode: string, orgId: string | null | undefined, fallback: { state: string; label: string } = { state: '', label: '' }): Promise<OrgMatchProfile> {
  const fixture = FIXTURE_PROFILES[orgCode];
  if (fixture) return Promise.resolve(fixture);
  const key = orgId ?? `code:${orgCode}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.p;
  const p = build(createServerClient(), orgCode, orgId ?? null, fallback).catch(e => { cache.delete(key); throw e; });
  cache.set(key, { at: Date.now(), p });
  return p;
}

async function build(db: Db, orgCode: string, orgId: string | null, fallback: { state: string; label: string }): Promise<OrgMatchProfile> {
  const q = db.from('organizations').select('id, name, city, state, profile_data');
  const { data: org } = orgId ? await q.eq('id', orgId).maybeSingle() : await q.eq('org_code', orgCode).maybeSingle();
  if (!org) return genericProfile(fallback.state, fallback.label);
  const id = org.id as string;
  const [tenant, { data: projects }] = await Promise.all([
    getTenantProfile(db, id),
    db.from('cyc_grant_submissions').select('project').eq('org_id', id).limit(5000),
  ]);
  const counts = new Map<string, number>();
  for (const r of projects ?? []) { const k = String(r.project ?? '').trim(); if (k) counts.set(k, (counts.get(k) ?? 0) + 1); }
  return buildMatchProfile({
    tenant, city: org.city as string | null, state: org.state as string | null,
    profile: (org.profile_data ?? null) as MatchProfileInput['profile'],
    historyPrograms: [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k),
  });
}

export function clearMatchProfileCache(orgId?: string): void {
  if (orgId) cache.delete(orgId); else cache.clear();
}
