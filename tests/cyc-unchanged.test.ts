// CYC's experience must not move: everything here exercises a path CYC takes
// and checks it against what the code produced before organizations had their
// own profiles.

import { describe, it, expect } from 'vitest';
import { computeMatchScore, type OrgMatchProfile } from '@/lib/matching';
import { CYC_PROFILE } from '@/lib/cyc-profile';
import { hubNamesFor } from '@/lib/data-hub';
import { sourceLabel } from '@/lib/network/evidence';
import { describePath } from '@/lib/network/crossref';
import { scoreTargetHit } from '@/lib/network/targets';
import { scorePeerHit } from '@/lib/network/peer-staff';
import { buildTenantProfile } from '@/lib/tenant/profile';
import { blendComposite, DEFAULT_MATCH_CONFIG } from '@/lib/match-config';
import type { ExtractedFields } from '@/types';

const profile = CYC_PROFILE as unknown as OrgMatchProfile;
const emb = (seed: number) => Array.from({ length: 16 }, (_, i) => Math.sin(i * seed + 1));
const fields = { program_areas: ['youth development', 'afterschool'], target_population: ['youth'], geographic_scope: 'state', geographic_states: ['IL'], award_ceiling: 250_000, award_floor: 50_000, eligible_entity_types: ['nonprofit'] } as unknown as ExtractedFields;

describe('CYC grant matching', () => {
  it('scores exactly as before when no track-record function is given (classic mode)', () => {
    const programs = [{ programName: 'Afterschool Programs', embedding: emb(1.1), weight: 1 }];
    const a = computeMatchScore(emb(1), programs, fields, 'ED', ['84.287'], undefined, profile, null, null);
    const b = computeMatchScore(emb(1), programs, fields, 'ED', ['84.287'], undefined, profile, null, null, undefined);
    expect(b).toEqual(a);
    expect(a.historical).toBeCloseTo(0.7 * 100, 5);       // CYC's hand-set ED win rate, as always
    expect(a.trackRecordReasons).toBeUndefined();
  });

  it('uses the learned track record only when one is supplied', () => {
    const r = computeMatchScore(emb(1), [{ programName: 'Afterschool Programs', embedding: emb(1.1), weight: 1 }], fields, 'ED', ['84.287'], undefined, profile, null, null,
      program => ({ score: 0.5, reasons: [`${program}: 3 of 4 won`] }));
    expect(r.historical).toBeCloseTo(50, 5);
    expect(r.trackRecordReasons).toEqual(['Afterschool Programs: 3 of 4 won']);
  });

  it('stores the same composite as the engine when the weights are the engine\'s own', () => {
    const programs = [{ programName: 'Afterschool Programs', embedding: emb(1.1), weight: 1 }];
    const a = computeMatchScore(emb(1), programs, fields, 'ED', ['84.287'], undefined, profile, null, null);
    expect(blendComposite(a, DEFAULT_MATCH_CONFIG.weights)).toBeCloseTo(a.composite, 9);
    const shifted = { ...DEFAULT_MATCH_CONFIG.weights, semantic: 27, eligibility: 17, financial: 15, strategic: 14, historical: 15 };
    expect(blendComposite(a, shifted)).not.toBeCloseTo(a.composite, 3);
  });

  it('keeps CYC on classic scoring unless it opts in', () => {
    expect(buildTenantProfile({ orgId: 'c', orgCode: 'CYC2026', name: 'Chicago Youth Centers' }).scoring).toBe('classic');
    expect(buildTenantProfile({ orgId: 'c', orgCode: 'CYC2026', name: 'Chicago Youth Centers', scoringMode: 'learned' }).scoring).toBe('learned');
    expect(buildTenantProfile({ orgId: 'n', orgCode: 'NEW2027', name: 'New Org' }).scoring).toBe('learned');
  });
});

describe('CYC wording and names', () => {
  it('keeps the Data Hub folder and workbook names its OneDrive already holds', async () => {
    const n = await hubNamesFor('CYC2026');
    expect(n.folder).toBe('CYC Data Hub');
    expect(n.workbook).toBe('CYC Data Collection.xlsx');
    expect(n.stray.test('CYC Data Hub 2')).toBe(true);
    expect(n.personal.test('CYC Data Hub')).toBe(true);
  });

  it('labels sources and warm paths as before', () => {
    expect(sourceLabel('cyc_workbook')).toBe('CYC records');
    expect(sourceLabel('seed')).toBe('CYC seed list (uncited)');
    expect(sourceLabel('cyc_workbook', 'BGCC')).toBe('BGCC records');
    const p = {
      foundation: { id: 'f', name: 'Polk Bros Foundation', ein: null }, trustee: { id: 't', name: 'Pat Doe', title: 'Trustee' },
      cycPerson: { id: 'c', name: 'Sam Roe', kind: 'board', board_role: 'Chair' }, sharedOrg: 'Northern Trust',
      edge: { id: 'e', relationship_type: 'existing_cyc_relationship', verification: 'verified', relationship_strength: 10, confidence: 0.9, evidence: {}, source_id: null, source_type: null },
    } as unknown as Parameters<typeof describePath>[0];
    const legacy = describePath(p, null);
    expect(legacy).toContain('(CYC Chair)');
    expect(legacy).toContain("are connected in CYC's own records");
    expect(describePath(p, null, 'CYC')).toBe(legacy);
    expect(describePath(p, null, 'BGCC')).not.toMatch(/\bCYC\b/);
  });

  it('scores LinkedIn contacts in the Chicago area as before', () => {
    const hit = (location: string) => ({ url: 'u', name: 'A', headline: null, title: 'Director of Community Affairs', location });
    expect(scoreTargetHit(hit('Chicago, Illinois'))!.score).toBeGreaterThan(scoreTargetHit(hit('Boise, Idaho'))!.score);
    expect(scorePeerHit({ url: 'u', name: 'A', headline: null, title: 'Development Director', location: 'Chicago, IL' })!.score)
      .toBeGreaterThan(scorePeerHit({ url: 'u', name: 'A', headline: null, title: 'Development Director', location: 'Denver, CO' })!.score);
  });
});
