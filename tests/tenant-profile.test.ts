// The tenant layer: CYC must resolve to exactly the constants the engine used
// before tenants existed (copied literally below from the pre-tenant code), and
// any other organization must get its own name, geography and vocabulary.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildTenantProfile, askRangeFor, CYC_TENANT } from '@/lib/tenant/profile';
import { YOUTH_CAUSE, inferCause, populationPhrase } from '@/lib/tenant/causes';
import { CHICAGO_GEO, geoFor, inChicagoMetro } from '@/lib/tenant/geo';
import { scoreLead, describeUntapped, leadVoiceOf, CYC_LEAD_VOICE, type LeadSignals } from '@/lib/network/scoring';
import { CYC_PEER_PROFILE, peerProfileOf, scorePeer } from '@/lib/network/peers';
import { CYC_PACK_VOICE, packVoiceOf } from '@/lib/network/evidence';
import { systemPrompt } from '@/lib/network/explain';
import { CYC_CORP_VOICE, corpVoiceOf, scoreCorporate, type CorpSignals } from '@/lib/network/corporate';
import { corroborate } from '@/lib/network/candidates';
import { usText } from '@/lib/network/snapshot';

// ── The pre-tenant constants, verbatim ──────────────────────────────────────
const LEGACY = {
  PROGRAM_TERMS: /after.?school|out.?of.?school|early childhood|pre-?k|head start|educat|mentor|workforce|career|literacy|stem|college|tutor|enrichment|summer|youth development|leadership/i,
  POPULATION_TERMS: /\byouth\b|\bchildren\b|\bchild\b|\bteens?\b|young people|young adults|\bstudents?\b|\bkids\b|adolescen|\bfamilies\b/i,
  CHICAGO_TERMS: /chicago|illinois|\bil\b|cook county/i,
  PEER_KEYWORDS: /youth|boys|girls|children|child|teen|student|school|education|learning|mentor|after.?school|stem|science|workforce|career|financial literacy|entrepreneur|community center|settlement|family/i,
  RELATED_MAJORS: { O: 0.75, B: 0.55, P: 0.5, N: 0.45, S: 0.35 },
  POPULATION_NAME: /youth|children|child|teen|student|kids|boys|girls/i,
  CANDIDATE_LOCAL: /chicago|illinois|\bil\b|evanston|oak park|naperville|wheaton|elgin/i,
  LOCATION: /chicago|illinois|\bil\b/i,
  COOK_ZIPS: ['600', '601', '602', '603', '604', '605', '606', '607', '608'],
};

const sameRe = (a: RegExp, b: RegExp) => a.source === b.source && a.flags === b.flags;

describe('CYC resolves to the pre-tenant engine, exactly', () => {
  it('keeps every vocabulary and geography expression', () => {
    expect(sameRe(YOUTH_CAUSE.programTerms, LEGACY.PROGRAM_TERMS)).toBe(true);
    expect(sameRe(YOUTH_CAUSE.populationTerms, LEGACY.POPULATION_TERMS)).toBe(true);
    expect(sameRe(YOUTH_CAUSE.nameKeywords, LEGACY.PEER_KEYWORDS)).toBe(true);
    expect(sameRe(YOUTH_CAUSE.population.nameTerms, LEGACY.POPULATION_NAME)).toBe(true);
    expect(YOUTH_CAUSE.relatedMajors).toEqual(LEGACY.RELATED_MAJORS);
    expect(sameRe(CHICAGO_GEO.localTerms, LEGACY.CHICAGO_TERMS)).toBe(true);
    expect(sameRe(CHICAGO_GEO.locationLooseTerms, LEGACY.CANDIDATE_LOCAL)).toBe(true);
    expect(sameRe(CHICAGO_GEO.locationTerms, LEGACY.LOCATION)).toBe(true);
    expect(CHICAGO_GEO.zipPrefixes).toEqual(LEGACY.COOK_ZIPS);
  });

  it('builds CYC\'s profile from its org code, whatever else the record says', () => {
    const t = buildTenantProfile({ orgId: 'x', orgCode: 'CYC2026', name: 'Chicago Youth Centers', city: 'Somewhere', state: 'WI', ntee: 'E20' });
    expect(t.preset).toBe('cyc');
    expect(t.short).toBe('CYC');
    expect(t.geo).toBe(CHICAGO_GEO);
    expect(t.cause).toBe(YOUTH_CAUSE);
    expect(t.dataHub).toEqual({ folder: 'CYC Data Hub', workbook: 'CYC Data Collection.xlsx' });
    expect(t.outreachBy).toBe('Tina or Elle');
    expect(t.askRange).toMatchObject({ min: 10_000, max: 500_000, softMin: 5_000, softMax: 1_000_000 });
  });

  it('gives every engine module CYC\'s own wording', () => {
    expect(peerProfileOf(CYC_TENANT)).toBe(CYC_PEER_PROFILE);
    expect(packVoiceOf(CYC_TENANT)).toBe(CYC_PACK_VOICE);
    expect(corpVoiceOf(CYC_TENANT)).toBe(CYC_CORP_VOICE);
    expect(leadVoiceOf(CYC_TENANT)).toEqual(CYC_LEAD_VOICE);
    expect(populationPhrase(YOUTH_CAUSE)).toBe('youth, children or families');
  });

  it('writes the "Why this lead?" system prompt character for character', () => {
    const legacy = readFileSync(join(__dirname, 'fixtures', 'legacy-explain-system.txt'), 'utf8');
    expect(systemPrompt()).toBe(legacy);
    expect(systemPrompt(CYC_PACK_VOICE)).toBe(legacy);
  });

  it('leaves the export workbook text alone', () => {
    const t = 'Rows that run through a CYC person, for Chicago Youth Centers.';
    expect(usText(t)).toBe(t);
  });
});

// ── Another organization ────────────────────────────────────────────────────
const bgcc = buildTenantProfile({ orgId: 'b', orgCode: 'BGC2027', name: 'Boys & Girls Clubs of Chicago', city: 'Chicago', state: 'IL', ntee: 'O23', revenue: 30_000_000 });
const mke = buildTenantProfile({ orgId: 'm', orgCode: 'MKE2027', name: 'Milwaukee Community Health Partners', city: 'Milwaukee', state: 'WI', ntee: 'E32', revenue: 2_000_000 });

const signals: LeadSignals = {
  relationships: [{ type: 'existing_cyc_relationship', verification: 'verified', confidence: 0.9, current: true }],
  funding: { peerGrants: 4, peerRecipients: 3, avgSimilarity: 0.8, chicagoShare: 0.75, programHits: 2, populationHits: 2, latestYear: 2025, medianAmount: 40_000, fundedCyc: true, cited: true, evidenceIds: ['g1'] },
  access: { programOfficer: true, localPresence: true, publicContact: false, corporateLeadership: false },
  sourceTypes: ['irs_990_xml'], asOfYear: 2026,
};

describe('a Chicago youth nonprofit', () => {
  it('shares CYC\'s Chicago geography and youth vocabulary under its own name', () => {
    expect(bgcc.preset).toBe('derived');
    expect(bgcc.short).toBe('BGCC');
    expect(bgcc.geo).toBe(CHICAGO_GEO);
    expect(bgcc.cause.key).toBe('youth');
    expect(bgcc.dataHub.folder).toBe('BGCC Data Hub');
    expect(bgcc.ownNamePattern.test('Boys and Girls Clubs of Chicago')).toBe(true);
    expect(bgcc.ownNamePattern.test('Chicago Youth Centers')).toBe(false);
  });

  it('never says CYC in its lead scoring', () => {
    const labels = JSON.stringify(scoreLead(signals, leadVoiceOf(bgcc)).breakdown);
    expect(labels).not.toMatch(/\bCYC\b/);
    expect(labels).toContain('Funding to BGCC on record');
    expect(labels).toContain('Existing BGCC relationship');
  });
});

describe('a nonprofit outside Chicago, in another field', () => {
  it('reads its own city, state and cause', () => {
    expect(mke.geo.regionSlug).toBeNull();
    expect(mke.geo.localTerms.test('Milwaukee County, WI')).toBe(true);
    expect(mke.geo.localTerms.test('Chicago, IL')).toBe(false);
    expect(mke.cause.key).toBe('health');
    expect(mke.askRange.basis).toBe('budget');
  });

  it('scores leads and words white space in its own terms', () => {
    const r = scoreLead(signals, leadVoiceOf(mke));
    const text = JSON.stringify(r.breakdown);
    expect(text).toContain('Milwaukee / Wisconsin giving');
    expect(text).not.toMatch(/Chicago|\bCYC\b/);
    const w = describeUntapped({ funder: 'Bader Fund', peerNames: ['A', 'B'], grants: 3, firstYear: 2023, latestYear: 2025, latestAmount: 25_000, chicagoShare: 0.8, programHits: 2, path: null }, leadVoiceOf(mke));
    expect(w).toContain('comparable to MCHP');
    expect(w).toContain('Largely Milwaukee-area giving');
    expect(w).toContain('with health purposes');
    expect(w).toContain('No MCHP funding relationship identified in available data.');
  });

  it('matches peers on its own field and city', () => {
    const p = peerProfileOf(mke);
    const s = scorePeer({ organization_id: 'x', name: 'Sixteenth Street Community Health Center', ntee_code: 'E32', city: 'Milwaukee', state: 'WI', zip: '53204', revenue: 3_000_000, total_assets: null, peer_category: null }, p);
    expect(s.components.program).toBe(1);
    expect(s.components.geography).toBe(1);
    expect(s.reasons.join(' ')).not.toMatch(/youth|Cook County/i);
  });

  it('reads company giving pages against its own area and cause', () => {
    const base: CorpSignals = { people: [], foundation: null, peerEvents: 0, fundedCyc: false, craOverlap: false,
      program: { company: 'X', vehicles: [], focus_areas: ['community health'], geographic_scope: 'Milwaukee', chicago_named: true, youth_named: true, places_named: ['Milwaukee'], audiences_named: ['patients'], application_path: null, contact: null, leadership: [], named_recipients: [], gaps: [] } };
    const r = scoreCorporate(base, corpVoiceOf(mke));
    expect(r.reasons).toContain('Names Milwaukee/Wisconsin giving publicly');
    expect(r.reasons.join(' ')).not.toMatch(/Chicago|youth/i);
    // CYC still reads the stored Chicago / youth flags.
    expect(scoreCorporate(base).reasons).toContain('Names Chicago/Illinois giving publicly');
  });

  it('corroborates LinkedIn identities in its own area', () => {
    const prof = { name: 'Dana Ortiz', headline: null, currentTitle: null, currentOrg: null, location: 'Milwaukee, Wisconsin', summary: null, experiences: [], education: [] } as unknown as Parameters<typeof corroborate>[1];
    const v = corroborate({ name: 'Dana Ortiz', knownOrgs: [], hasEmployer: false }, prof, { terms: mke.geo.locationLooseTerms, label: mke.geo.locationLabel });
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.why).toContain('the Milwaukee area');
  });
});

describe('inference from an organization\'s record', () => {
  it('places Chicago-area organizations in the Chicago region by city or ZIP', () => {
    expect(inChicagoMetro('Evanston', 'IL')).toBe(true);
    expect(inChicagoMetro('Springfield', 'IL', '62701')).toBe(false);
    expect(inChicagoMetro('', 'IL', '60623')).toBe(true);
    expect(geoFor({ city: 'Rockford', state: 'IL' }).localLabel).toBe('Rockford / Illinois');
  });

  it('reads the cause from the segment, then NTEE, then the mission', () => {
    expect(inferCause({ segmentSlug: 'youth-ost' }).key).toBe('youth');
    expect(inferCause({ ntee: 'L41' }).key).toBe('housing');
    expect(inferCause({ text: 'We run a food pantry and community meals for neighbors facing hunger.' }).key).toBe('food');
    expect(inferCause({ text: 'Hello world' }).key).toBe('general');
  });

  it('sets the ask range from wins first, then budget, then the default', () => {
    const hist = askRangeFor(5_000_000, [15_000, 20_000, 25_000, 50_000, 75_000, 100_000, 30_000]);
    expect(hist.basis).toBe('history');
    expect(hist.min).toBeGreaterThanOrEqual(15_000);
    expect(hist.max).toBeLessThanOrEqual(100_000);
    expect(askRangeFor(2_000_000).basis).toBe('budget');
    expect(askRangeFor(0)).toMatchObject({ min: 10_000, max: 500_000, basis: 'default' });
  });

  it('never leaves an organization without a usable profile', () => {
    const t = buildTenantProfile({ orgId: 'n', orgCode: 'NEW', name: null });
    expect(t.short).toBeTruthy();
    expect(t.geo.localTerms.test('Chicago')).toBe(false);
    expect(t.cause.key).toBe('general');
  });
});
