import { describe, it, expect } from 'vitest';
import { buildMatchProfile, FIXTURE_PROFILES } from '@/lib/discovery/org-match-profile';
import { buildTenantProfile } from '@/lib/tenant/profile';
import { CYC_PROFILE } from '@/lib/cyc-profile';

describe('match profiles', () => {
  it('keeps CYC\'s hand-built profile as its own', () => {
    expect(FIXTURE_PROFILES.CYC2026).toBe(CYC_PROFILE);
  });

  const tenant = buildTenantProfile({ orgId: 'h', orgCode: 'HOP2027', name: 'Hope Youth Arts', city: 'Evanston', state: 'IL', ntee: 'O50', revenue: 3_000_000, awardedAmounts: [15_000, 20_000, 25_000, 40_000, 50_000, 30_000] });

  it('matches an organization on its own record, not a placeholder', () => {
    const p = buildMatchProfile({
      tenant, city: 'Evanston', state: 'IL',
      profile: { mission_statement: 'Hope Youth Arts gives low-income teens free studio arts and mentoring after school.', accreditations: ['GATA pre-qualified'], num_program_sites: 3, current_annual_budget: 2_800_000 },
      historyPrograms: ['Genops', 'Teen Studio', 'Summer Mural Corps', 'Restricted'],
    });
    expect(p.name).toBe('Hope Youth Arts');
    expect(p.mission).toContain('studio arts');
    expect(p.city).toBe('Evanston');
    expect(p.state).toBe('IL');
    expect(p.programs.map(x => x.name)).toEqual(['Teen Studio', 'Summer Mural Corps']);
    expect(p.targetPopulations).toEqual(expect.arrayContaining(['youth', 'low-income', 'teens']));
    expect(p.gataRegistered).toBe(true);
    expect(p.sites).toBe(3);
    expect(p.annualBudget).toBe(2_800_000);
    // Ask range from what it has actually won.
    expect(p.orgGrantMin).toBeGreaterThanOrEqual(15_000);
    expect(p.orgGrantMax).toBeLessThanOrEqual(50_000);
  });

  it('falls back to its cause\'s programs when the record names none', () => {
    const p = buildMatchProfile({ tenant, profile: null });
    expect(p.programs.length).toBeGreaterThan(0);
    expect(p.programs[0].areas).toContain('youth development');
    expect(p.mission).toContain('Hope Youth Arts');
  });
});
