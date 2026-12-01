// Network refresh orchestration.
//
// The insight this feature runs on: LinkedIn exposes nobody's connection list,
// but it doesn't need to. A board member's career history names the rooms they
// were in — and the people working in those rooms today are exactly who they
// can still call. So the pipeline is:
//
//   board member (URL added by CYC) ──enrich──▶ career history
//   career history ──per employer──▶ current-employee search (capped)
//   employees w/ fundraising / philanthropy / exec titles ──▶ scored warm leads
//
// Runs are ON DEMAND, in bounded steps (the app's "click to continue" batch
// pattern), with every API call counted into network_refresh_runs. Quarterly is
// the intended cadence — board turnover is slow, and each employer scan is
// remembered for 180 days so a re-run never re-spends credits on it.

import { getTenantProfile } from '@/lib/tenant/resolve';
import { CHICAGO_GEO } from '@/lib/tenant/geo';
import { createServerClient } from '@/lib/supabase';
import {
  enrichProfile, searchEmployees, resolveCompany, isLinkedInConfigured,
  CallBudget, type EmployeeHit, type CompanyMatch,
} from '@/lib/network/linkedin';
import { normalizeOrgName } from '@/lib/network/normalize';

/**
 * Employer name → LinkedIn company, memoized in network_organizations.metadata
 * (linkedin_company_id / linkedin_company_url / domain). A miss is memoized too
 * so an unresolvable name never re-spends credits.
 */
export async function resolveCompanyMemo(db: ReturnType<typeof createServerClient>, name: string, budget: CallBudget, home?: RegExp): Promise<CompanyMatch | null> {
  const key = normalizeOrgName(name);
  const { data: org } = await db.from('network_organizations').select('id, name, metadata').eq('normalized_name', key).limit(1).maybeSingle();
  const meta = (org?.metadata ?? {}) as Record<string, unknown>;
  if (meta.linkedin_company_id === null) return null;                     // memoized miss
  if (typeof meta.linkedin_company_id === 'string' && meta.linkedin_company_id) {
    return { companyId: meta.linkedin_company_id, name: org?.name ?? name, linkedinUrl: (meta.linkedin_company_url as string) ?? null, domain: (meta.domain as string) ?? null, hqCity: null, employeeCount: null };
  }
  const match = await resolveCompany(name, budget, home);
  if (org) {
    await db.from('network_organizations').update({
      metadata: { ...meta, linkedin_company_id: match?.companyId ?? null, linkedin_company_url: match?.linkedinUrl ?? null, domain: match?.domain ?? meta.domain ?? null, linkedin_resolved_at: new Date().toISOString() },
      ...(match?.domain && !org.name ? {} : {}),
    }).eq('id', org.id);
  }
  return match;
}
import { resolveEmployers } from '@/lib/network/bridge';
import { deriveRelationships } from '@/lib/network/edges';
import { OWN_KINDS, ENRICH_CREDITS as CANDIDATE_ENRICH_CREDITS, DISCOVER_CALLS, applyProfile, linkedinSource, verifyCandidates, discoverByEmployer, candidateCounts } from '@/lib/network/candidates';

const ENRICH_PER_STEP    = 6;    // profile enrichments per click (~2 credits each)
const VERIFY_PER_STEP    = 8;    // candidate URLs checked per click (~2 credits each; a pass = an enriched person)
const DISCOVER_PER_STEP  = 2;    // provider name+employer searches per click (~14 calls each)
const SCANS_PER_STEP     = 2;    // employer searches per click (search polling is slow)
const CALLS_PER_STEP     = 40;   // hard budget for one step, guide §3.4
const LEADS_PER_COMPANY  = 8;    // keep only the strongest paths per employer
const ENRICH_STALE_DAYS  = 75;   // quarterly cadence with margin
const SCAN_STALE_DAYS    = 180;  // an employer scanned this half-year is settled

// Titles that make a second-order person worth a development team's time.
const TITLE_STRONG = /develop|philanthrop|foundation|grant|giving|advancement|donor|major gift|fundrais|community (affairs|relations|impact|investment)|corporate (social|citizenship|responsibility)|csr/i;
const TITLE_EXEC   = /chief|ceo|president|executive director|managing (director|partner)|principal|partner|founder|vp|vice president|head of/i;
const GENERIC_ORG  = /^(self[- ]?employed|freelance|independent|retired|consultant|various)$/i;

export interface NetworkPerson {
  id: string; kind: string; name: string; linkedin_url: string | null;
  headline: string | null; current_title: string | null; current_org: string | null;
  location: string | null; summary: string | null; note: string | null;
  status: string; enriched_at: string | null;
  employments: { org_name: string; title: string | null; started: string | null; ended: string | null; is_current: boolean }[];
}

export interface NetworkLead {
  id: string; score: number; via_org: string; reason: string;
  person: { id: string; name: string; linkedin_url: string | null; headline: string | null; current_title: string | null; current_org: string | null; location: string | null; status: string };
  viaPerson: { id: string; name: string } | null;
}

export interface NetworkState {
  configured: boolean;
  people: NetworkPerson[];       // board + staff
  leads: NetworkLead[];          // active (not dismissed), score desc
  pipeline: NetworkLead[];       // leads whose person.status === 'added'
  lastRun: { started_at: string; api_calls: number; profiles_enriched: number; companies_scanned: number; leads_found: number; status: string } | null;
  totals: { boardMapped: number; boardTotal: number; employers: number; leads: number };
}

export async function getNetworkState(orgId: string): Promise<NetworkState> {
  const db = createServerClient();
  const [peopleRes, leadsRes, runRes] = await Promise.all([
    db.from('network_people')
      .select('id, kind, name, linkedin_url, headline, current_title, current_org, location, summary, note, status, enriched_at, network_employments(org_name, title, started, ended, is_current)')
      .eq('org_id', orgId).in('kind', [...OWN_KINDS])
      .order('created_at'),
    db.from('network_leads')
      .select('id, score, via_org, reason, person:network_people!network_leads_person_id_fkey(id, name, linkedin_url, headline, current_title, current_org, location, status), via:network_people!network_leads_via_person_id_fkey(id, name)')
      .eq('org_id', orgId).order('score', { ascending: false }).limit(400),
    db.from('network_refresh_runs')
      .select('started_at, api_calls, profiles_enriched, companies_scanned, leads_found, status')
      .eq('org_id', orgId).order('started_at', { ascending: false }).limit(1).maybeSingle(),
  ]);

  const people: NetworkPerson[] = (peopleRes.data ?? []).map(p => ({
    id: p.id as string, kind: p.kind as string, name: p.name as string,
    linkedin_url: p.linkedin_url as string | null, headline: p.headline as string | null,
    current_title: p.current_title as string | null, current_org: p.current_org as string | null,
    location: p.location as string | null, summary: p.summary as string | null,
    note: p.note as string | null, status: p.status as string, enriched_at: p.enriched_at as string | null,
    employments: ((p.network_employments ?? []) as NetworkPerson['employments'])
      .sort((a, b) => Number(b.is_current) - Number(a.is_current)),
  }));

  const allLeads: NetworkLead[] = (leadsRes.data ?? []).flatMap(l => {
    const person = l.person as unknown as NetworkLead['person'] | null;
    if (!person) return [];
    const via = l.via as unknown as { id: string; name: string } | null;
    return [{
      id: l.id as string, score: Number(l.score) || 0,
      via_org: l.via_org as string, reason: l.reason as string,
      person, viaPerson: via ? { id: via.id, name: via.name } : null,
    }];
  });

  const board = people.filter(p => p.kind === 'board');
  const employers = new Set(people.flatMap(p => p.employments.map(e => e.org_name.toLowerCase())));

  return {
    configured: isLinkedInConfigured(),
    people,
    leads: allLeads.filter(l => l.person.status !== 'dismissed' && l.person.status !== 'added'),
    pipeline: allLeads.filter(l => l.person.status === 'added'),
    lastRun: runRes.data ?? null,
    totals: {
      boardMapped: board.filter(p => p.enriched_at).length,
      boardTotal: board.length,
      employers: employers.size,
      leads: allLeads.filter(l => l.person.status !== 'dismissed').length,
    },
  };
}

// ── Scoring ─────────────────────────────────────────────────────────────────

function scoreHit(hit: EmployeeHit, viaCount: number, local: RegExp = CHICAGO_GEO.locationTerms): { score: number; tier: string | null } {
  const t = `${hit.title ?? ''} ${hit.headline ?? ''}`;
  let score = 0; let tier: string | null = null;
  if (TITLE_STRONG.test(t)) { score += 45; tier = 'fundraising / philanthropy'; }
  if (TITLE_EXEC.test(t))   { score += 25; tier = tier ?? 'senior leadership'; }
  if (!tier) return { score: 0, tier: null };  // irrelevant title → not a lead
  if (local.test(hit.location ?? '')) score += 15;
  score += Math.min(15, (viaCount - 1) * 10);  // multiple board members share this org
  return { score: Math.min(100, score), tier };
}

const normCo = (s: string) => s.toLowerCase().replace(/[.,]|\b(inc|llc|llp|ltd|co|corp|company)\b/g, '').replace(/\s+/g, ' ').trim();

// ── One bounded refresh step ────────────────────────────────────────────────

export interface RefreshStepResult {
  enriched: string[];
  scanned: { company: string; leads: number }[];
  leadsFound: number;
  apiCalls: number;
  /** Candidate URLs that the live profile corroborated this step (also counted in `enriched`). */
  verified: string[];
  /** People whose URL was found this step by name + employer search (verified next step). */
  discovered: string[];
  pendingCandidates: number;
  pendingEnrich: number;
  pendingScans: number;
  relationshipsFound: number;
  done: boolean;
  errors: string[];
}

export type RefreshCategory = 'candidates' | 'people' | 'employers';

// ── Pre-flight: what a full refresh would do and cost, before a single call ──
export interface RefreshEstimate {
  configured: boolean;
  plan: { name: string; monthlyUsd: number; credits: number };
  categories: Array<{ key: RefreshCategory; label: string; pending: number; callsEach: number; creditsEach: number; calls: number; credits: number; note: string }>;
  totalCalls: number; totalCredits: number; steps: number;
  creditShare: number;                 // share of the monthly allowance this run would use
  marginalUsd: number;                 // 0 while inside the plan; overage otherwise
  claudeUsd: number;                   // refresh steps make no model calls
  lastRun: { started_at: string; api_calls: number; status: string } | null;
  lastSnapshot: string | null;
  peopleWithoutUrl: number;
}
const PLAN = { name: 'Fresh LinkedIn Profile Data — Pro', monthlyUsd: 45, credits: 4500 };
const ENRICH_CREDITS = 2, SCAN_CALLS = 11;

export async function estimateRefresh(orgId: string): Promise<RefreshEstimate> {
  const db = createServerClient();
  const staleCut = Date.now() - ENRICH_STALE_DAYS * 86400000;
  const [{ data: own }, { companiesPending }, cand, { data: run }, { data: snap }] = await Promise.all([
    db.from('network_people').select('id, linkedin_url, enriched_at').eq('org_id', orgId).in('kind', [...OWN_KINDS]),
    pendingCompanies(orgId),
    candidateCounts(db, orgId),
    db.from('network_refresh_runs').select('started_at, api_calls, status').eq('org_id', orgId).order('started_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('network_refresh_runs').select('notes').eq('org_id', orgId).ilike('notes', '%snapshot%').order('started_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const withUrl = (own ?? []).filter(p => p.linkedin_url);
  const pendingEnrich = withUrl.filter(p => !p.enriched_at || new Date(p.enriched_at as string).getTime() < staleCut).length;
  const candCredits = cand.pendingPeople * CANDIDATE_ENRICH_CREDITS + cand.discoverablePeople * DISCOVER_CALLS;
  const cats: RefreshEstimate['categories'] = [
    { key: 'candidates', label: 'Find + verify LinkedIn URLs', pending: cand.pendingPeople + cand.discoverablePeople, callsEach: 1, creditsEach: CANDIDATE_ENRICH_CREDITS, calls: cand.pendingPeople + cand.discoverablePeople * DISCOVER_CALLS, credits: candCredits, note: `${cand.pendingPeople} people have a candidate URL from web search to verify (one profile read each); ${cand.discoverablePeople} more have an employer to search by name (~${DISCOVER_CALLS} calls each). A verified URL is also a read profile.` },
    { key: 'people', label: 'CYC profiles', pending: pendingEnrich, callsEach: 1, creditsEach: ENRICH_CREDITS, calls: pendingEnrich, credits: pendingEnrich * ENRICH_CREDITS, note: `${withUrl.length} people have a LinkedIn URL; ${pendingEnrich} unread or older than ${ENRICH_STALE_DAYS} days` },
    { key: 'employers', label: 'Employer scans', pending: companiesPending.length, callsEach: SCAN_CALLS, creditsEach: SCAN_CALLS, calls: companiesPending.length * SCAN_CALLS, credits: companiesPending.length * SCAN_CALLS, note: `${companiesPending.length} employers from career histories not scanned in ${SCAN_STALE_DAYS} days` },
  ];
  const totalCalls = cats.reduce((n, c) => n + c.calls, 0), totalCredits = cats.reduce((n, c) => n + c.credits, 0);
  const steps = Math.max(Math.ceil(pendingEnrich / ENRICH_PER_STEP), Math.ceil(companiesPending.length / SCANS_PER_STEP), Math.ceil(cand.pendingPeople / VERIFY_PER_STEP) + Math.ceil(cand.discoverablePeople / DISCOVER_PER_STEP));
  return {
    configured: isLinkedInConfigured(), plan: PLAN, categories: cats, totalCalls, totalCredits, steps,
    creditShare: totalCredits / PLAN.credits, marginalUsd: Math.max(0, totalCredits - PLAN.credits) * (PLAN.monthlyUsd / PLAN.credits), claudeUsd: 0,
    lastRun: run ?? null, lastSnapshot: (snap?.notes as string | null)?.match(/snapshot: ([^;]+)/)?.[1] ?? null,
    peopleWithoutUrl: (own ?? []).length - withUrl.length,
  };
}

export async function runRefreshStep(orgId: string, opts: { categories?: RefreshCategory[] } = {}): Promise<RefreshStepResult> {
  if (!isLinkedInConfigured()) throw new Error('RAPIDAPI_KEY is not configured');
  const db = createServerClient();
  const budget = new CallBudget(CALLS_PER_STEP);
  const errors: string[] = [];
  const now = Date.now();
  const cats = new Set<RefreshCategory>(opts.categories?.length ? opts.categories : ['candidates', 'people', 'employers']);

  const { data: runRow } = await db.from('network_refresh_runs')
    .insert({ org_id: orgId, categories: [...cats] }).select('id').single();
  const runId = runRow?.id as string | undefined;

  // ── 0. Candidate URLs: verify web-search candidates (one read each = a
  //      verified, enriched person), then search by name + employer for the
  //      people who still have nothing. ───────────────────────────────────────
  const verified: string[] = [];
  const discovered: string[] = [];
  if (cats.has('candidates')) {
    try {
      const v = await verifyCandidates(db, orgId, budget, VERIFY_PER_STEP);
      verified.push(...v.verified, ...v.probable);
      errors.push(...v.errors);
      if (v.rejected) errors.push(`${v.rejected} candidate URL${v.rejected === 1 ? '' : 's'} rejected (profile did not corroborate the person)`);
      // Only search once the web-search candidates are drained, so credits go to the cheap check first.
      if (!v.verified.length && !v.probable.length && !v.rejected && !v.errors.length) {
        const home = (await getTenantProfile(db, orgId)).geo.locationTerms;
        const d = await discoverByEmployer(db, orgId, budget, DISCOVER_PER_STEP, (d2, n, b) => resolveCompanyMemo(d2, n, b, home));
        discovered.push(...d.found);
        errors.push(...d.errors);
        if (d.none || d.ambiguous || d.unresolvable) errors.push(`name search: ${d.none} not found, ${d.ambiguous} ambiguous, ${d.unresolvable} employer not on LinkedIn`);
      }
    } catch (e) {
      errors.push(`candidates: ${e instanceof Error ? e.message : 'failed'}`);
    }
  }

  // ── 1. Enrich CYC people whose profile is missing or stale ───────────────
  const { data: own } = await db.from('network_people')
    .select('id, name, linkedin_url, enriched_at')
    .eq('org_id', orgId).in('kind', [...OWN_KINDS])
    .not('linkedin_url', 'is', null);

  const staleCut = now - ENRICH_STALE_DAYS * 86400000;
  const pendingEnrichAll = cats.has('people') ? (own ?? []).filter(p =>
    !p.enriched_at || new Date(p.enriched_at as string).getTime() < staleCut) : [];
  const toEnrich = pendingEnrichAll.slice(0, ENRICH_PER_STEP);

  const enriched: string[] = [...verified];   // a verified candidate is a read profile too
  const sourceId = toEnrich.length ? await linkedinSource(db) : null;
  for (const p of toEnrich) {
    try {
      const prof = await enrichProfile(p.linkedin_url as string, budget);
      await applyProfile(db, p.id as string, prof, sourceId!, { verification: 'verified' });
      enriched.push(p.name as string);
    } catch (e) {
      errors.push(`${p.name}: ${e instanceof Error ? e.message : 'enrich failed'}`);
      if (/budget exhausted/i.test(String(e))) break;
    }
  }

  // ── 2. Scan employers from board career histories for warm second-order paths
  const scanned: { company: string; leads: number }[] = [];
  let leadsFound = 0;

  // Only spend search credits after the enrich queue is drained — profiles
  // first, paths second, one bounded step at a time.
  if (cats.has('employers') && pendingEnrichAll.length <= toEnrich.length) {
    const { companiesPending } = await pendingCompanies(orgId);
    for (const c of companiesPending.slice(0, SCANS_PER_STEP)) {
      try {
        // Resolve the employer to its LinkedIn company id once; memoize on the
        // org node so a re-run never spends the ~3 resolution calls again.
        const match = await resolveCompanyMemo(db, c.display, budget, (await getTenantProfile(db, orgId)).geo.locationTerms);
        if (!match) {
          await db.from('network_org_scans').upsert(
            { org_id: orgId, company: c.display, scanned_at: new Date().toISOString(), results: 0 },
            { onConflict: 'org_id,company' });
          errors.push(`${c.display}: no matching LinkedIn company found`);
          continue;
        }
        const hits = await searchEmployees(match, { budget, maxResults: LEADS_PER_COMPANY * 2 });
        const kept = await storeLeads(orgId, c, hits);
        leadsFound += kept;
        scanned.push({ company: c.display, leads: kept });
        await db.from('network_org_scans').upsert(
          { org_id: orgId, company: c.display, scanned_at: new Date().toISOString(), results: kept },
          { onConflict: 'org_id,company' });
      } catch (e) {
        errors.push(`${c.display}: ${e instanceof Error ? e.message : 'scan failed'}`);
        if (/budget exhausted/i.test(String(e))) break;
      }
    }
  }

  const after = cats.has('employers') ? await pendingCompanies(orgId) : { companiesPending: [] as { display: string; viaPersonIds: string[] }[] };
  const pendingEnrich = Math.max(0, pendingEnrichAll.length - (enriched.length - verified.length));
  const pendingScans = after.companiesPending.length;
  const candAfter = cats.has('candidates') ? await candidateCounts(db, orgId) : { pendingPeople: 0, discoverablePeople: 0 };
  const pendingCandidates = candAfter.pendingPeople + candAfter.discoverablePeople;

  // ── 3. Fold new facts into the graph: resolve employers → re-derive edges ─
  let relationshipsFound = 0;
  if (enriched.length || scanned.length) {
    try {
      await resolveEmployers(db, orgId);
      const d = await deriveRelationships(orgId);
      relationshipsFound = d.written;
      // New facts change scores — every lead is re-scored with the one rubric.
      const { rescoreLeads } = await import('@/lib/network/opportunity');
      await rescoreLeads(db, orgId);
    } catch (e) {
      errors.push(`graph derivation: ${e instanceof Error ? e.message : 'failed'}`);
    }
  }

  if (runId) {
    await db.from('network_refresh_runs').update({
      completed_at: new Date().toISOString(),
      api_calls: budget.used,
      // Enrich is a known 2 credits/call; scan calls are counted 1:1 until the plan's
      // per-endpoint pricing is confirmed against the RapidAPI dashboard.
      rapidapi_credits: enriched.length * 2 + Math.max(0, budget.used - enriched.length),
      categories: [...(verified.length || discovered.length ? ['candidates'] : []), 'people', ...(scanned.length ? ['employers'] : [])],
      profiles_enriched: enriched.length,
      companies_scanned: scanned.length,
      urls_found: discovered.length,
      leads_found: leadsFound,
      relationships_found: relationshipsFound,
      status: errors.length && !enriched.length && !scanned.length && !discovered.length ? 'error' : 'done',
      notes: errors.slice(0, 5).join(' | ') || null,
    }).eq('id', runId);
  }

  return {
    enriched, scanned, leadsFound, apiCalls: budget.used,
    verified, discovered, pendingCandidates,
    pendingEnrich, pendingScans, relationshipsFound,
    done: pendingEnrich === 0 && pendingScans === 0 && pendingCandidates === 0,
    errors,
  };
}

/** Employers named in board/staff career histories that haven't been scanned
 *  within SCAN_STALE_DAYS. Prioritized by how many CYC people share them. */
async function pendingCompanies(orgId: string): Promise<{
  companiesPending: { display: string; viaPersonIds: string[] }[];
}> {
  const db = createServerClient();
  const tenant = await getTenantProfile(db, orgId);
  const [{ data: people }, { data: scans }] = await Promise.all([
    db.from('network_people')
      .select('id, network_employments(org_name)')
      .eq('org_id', orgId).in('kind', [...OWN_KINDS]),
    db.from('network_org_scans').select('company, scanned_at').eq('org_id', orgId),
  ]);

  const scanCut = Date.now() - SCAN_STALE_DAYS * 86400000;
  const recentlyScanned = new Set(
    (scans ?? [])
      .filter(s => new Date(s.scanned_at as string).getTime() >= scanCut)
      .map(s => normCo(s.company as string)),
  );

  const byCo = new Map<string, { display: string; viaPersonIds: string[] }>();
  for (const p of people ?? []) {
    for (const e of (p.network_employments ?? []) as { org_name: string }[]) {
      const display = e.org_name.trim();
      const key = normCo(display);
      if (!key || key.length < 3 || GENERIC_ORG.test(display)) continue;
      if (tenant.ownNamePattern.test(display)) continue;   // that's us
      if (recentlyScanned.has(key)) continue;
      const cur = byCo.get(key) ?? { display, viaPersonIds: [] };
      if (!cur.viaPersonIds.includes(p.id as string)) cur.viaPersonIds.push(p.id as string);
      byCo.set(key, cur);
    }
  }
  return {
    companiesPending: [...byCo.values()].sort((a, b) => b.viaPersonIds.length - a.viaPersonIds.length),
  };
}

/** Store the relevant hits from one employer scan as lead people + warm paths. */
async function storeLeads(
  orgId: string,
  company: { display: string; viaPersonIds: string[] },
  hits: EmployeeHit[],
): Promise<number> {
  const db = createServerClient();
  const tenant = await getTenantProfile(db, orgId);

  // Don't rediscover CYC's own people as leads.
  const { data: ownRows } = await db.from('network_people')
    .select('linkedin_url').eq('org_id', orgId).in('kind', [...OWN_KINDS]);
  const ownUrls = new Set((ownRows ?? []).map(r => r.linkedin_url).filter(Boolean));

  const viaCount = company.viaPersonIds.length;
  const { data: viaRows } = await db.from('network_people')
    .select('id, name').in('id', company.viaPersonIds).limit(1);
  const via = viaRows?.[0] ?? null;

  const scoredHits = hits
    .map(h => ({ h, ...scoreHit(h, viaCount, tenant.geo.locationTerms) }))
    .filter(x => x.score > 0 && !ownUrls.has(x.h.url))
    .sort((a, b) => b.score - a.score)
    .slice(0, LEADS_PER_COMPANY);

  let kept = 0;
  for (const { h, score, tier } of scoredHits) {
    // Find-or-create by canonical URL (partial unique index → manual check).
    const { data: existing } = await db.from('network_people')
      .select('id').eq('org_id', orgId).eq('linkedin_url', h.url).maybeSingle();
    let personId = existing?.id as string | undefined;
    if (!personId) {
      const { data: ins, error } = await db.from('network_people').insert({
        org_id: orgId, kind: 'lead', name: h.name ?? '(name withheld)',
        linkedin_url: h.url, headline: h.headline, current_title: h.title,
        current_org: company.display, location: h.location,
      }).select('id').single();
      if (error || !ins) continue;
      personId = ins.id as string;
    }
    const reason = via
      ? `${tier} at ${company.display} — ${via.name} ${viaCount > 1 ? `and ${viaCount - 1} other CYC people` : ''} worked there`.replace(/\s+—\s+/, ' — ').trim()
      : `${tier} at ${company.display}, an org in CYC's board network`;
    // Find-or-insert: the lead identity is a partial unique index (Phase 1),
    // which PostgREST upsert cannot target — the old onConflict silently
    // failed and no person lead was ever stored.
    const leadRow = { org_id: orgId, lead_type: 'person', person_id: personId, via_person_id: via?.id ?? null, via_org: company.display, reason, score, insight_type: 'Warm Introduction', updated_at: new Date().toISOString() };
    const { data: existingLead } = await db.from('network_leads').select('id').eq('org_id', orgId).eq('person_id', personId).eq('via_org', company.display).is('target_org_id', null).maybeSingle();
    const { error: leadErr } = existingLead
      ? await db.from('network_leads').update(leadRow).eq('id', existingLead.id as string)
      : await db.from('network_leads').insert(leadRow);
    if (!leadErr) kept++;
  }
  return kept;
}
