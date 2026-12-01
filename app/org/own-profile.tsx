// "What Fundir knows about you" for every organization except CYC (whose page
// reads its own audited statements, impact report and board records). Built
// from the organization's own record: its profile, the programs and grant
// sizes its history shows, what its wins and misses say about where it
// succeeds, the match-score blend that came from that, and its network.

import { createServerClient } from '@/lib/supabase';
import { AppShell } from '@/components/app-shell';
import { OrgProfileView, type OrgFacet, type OrgKpi } from '@/components/org-profile/org-profile-view';
import { getTenantProfile } from '@/lib/tenant/resolve';
import { resolveOrgMatchProfile } from '@/lib/discovery/org-match-profile';
import { getSuccessProfile } from '@/lib/success-profile/load';
import { getMatchConfig, WEIGHT_FIELDS } from '@/lib/match-config';
import type { AuthContext } from '@/lib/auth-context';
import type { RateCell } from '@/lib/success-profile/analyze';

type St = 'confirmed' | 'pending' | 'corrected';
const row = (name: string, scope: string, value: string, period: string, source: string, state: St = 'confirmed') => ({ name, scope, value, period, source, state });
const M = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${Math.round(n)}`);
const pct = (x: number) => `${Math.round(x * 100)}%`;

export async function OwnOrgProfile({ ctx }: { ctx: AuthContext }) {
  const db = createServerClient();
  const [{ data: org }, tenant, match, success, config, board, own] = await Promise.all([
    db.from('organizations').select('name, ein, city, state, ntee_code, financial_data, profile_data').eq('id', ctx.orgId).maybeSingle(),
    getTenantProfile(db, ctx.orgId),
    resolveOrgMatchProfile(ctx.orgCode, ctx.orgId),
    getSuccessProfile(ctx.orgId).catch(() => null),
    getMatchConfig(ctx.orgId),
    db.from('funder_board_members').select('foundation_name', { count: 'exact' }).eq('org_id', ctx.orgId),
    db.from('network_people').select('kind').eq('org_id', ctx.orgId).in('kind', ['board', 'staff', 'auxiliary', 'council']),
  ]);
  const fin = ((org?.financial_data ?? {}) as { computed?: { totalRevenue?: number; governmentGrantsPct?: number; privateGrantsPct?: number; programEfficiencyPct?: number; netAssets?: number; monthsOfReserves?: number; filingYear?: number } }).computed ?? null;
  const prof = (org?.profile_data ?? {}) as { mission_statement?: string; current_annual_budget?: number; participants_served_annually?: number; num_program_sites?: number; num_full_time_staff?: number };
  const fromHistory = !!success && success.byProgram.length > 0;

  const cellRows = (cells: RateCell[], source: string) => cells.filter(c => c.asks > 0).slice(0, 8).map(c =>
    row(c.label, `${c.wins} of ${c.asks} won`, pct(c.rate), 'History', source, c.asks >= 3 && c.lift <= 0.85 ? 'pending' : 'confirmed'));
  const historySource = 'Your grant history';

  const facets: OrgFacet[] = [
    {
      key: 'programs', label: 'Programs', title: 'Programs', blurb: 'What grant matching scores opportunities against: your programs, from your grant history and profile.',
      rows: match.programs.map(p => row(p.name, p.areas.slice(0, 3).join(', '), '', 'Current', fromHistory ? 'Grant history' : 'Profile')),
    },
    {
      key: 'wins', label: 'Where you win', title: 'Where you win', blurb: 'What your decided grants say about the funders, ask sizes and programs that say yes. Rates are smoothed toward your overall rate until the history is deep enough.',
      rows: success && success.decided ? [
        row('Overall', `${success.wins} of ${success.decided} decided asks won`, pct(success.wins / success.decided), 'History', historySource),
        ...cellRows(success.byFunderType, historySource),
        ...cellRows(success.bySize, historySource),
        ...cellRows(success.byProgram, historySource),
        ...(success.sweetSpot ? [row('Typical award', 'Middle half of your awards', `${M(success.sweetSpot.min)}–${M(success.sweetSpot.max)}`, 'History', historySource)] : []),
      ] : [row('No decided grants yet', 'Import your Instrumentl export or grant report in the Data Hub', '—', '—', 'Data Hub', 'pending')],
    },
    {
      key: 'blend', label: 'Match scoring', title: 'How your matches are scored', blurb: config.learned
        ? 'The six factors behind every match score, weighted by what your own history shows. Changing them in Settings makes them yours to manage.'
        : 'The six factors behind every match score, as set in Settings.',
      rows: WEIGHT_FIELDS.map(f => row(f.label.replace(/ weight$/, ''), f.desc, `${config.weights[f.key]}%`, 'Current', config.learned ? 'Learned from your history' : 'Settings')),
    },
    {
      key: 'financials', label: 'Financials', title: 'Financials', blurb: fin ? 'Read from your most recent IRS Form 990.' : 'Self-reported on your profile. Fundir reads your Form 990 once your EIN resolves.',
      rows: fin ? [
        ...(fin.totalRevenue ? [row('Total revenue', 'Organization-wide', M(fin.totalRevenue), fin.filingYear ? `FY${String(fin.filingYear).slice(-2)}` : 'Latest', 'IRS Form 990')] : []),
        ...(fin.governmentGrantsPct != null ? [row('Government grants', 'Share of revenue', `${Math.round(fin.governmentGrantsPct)}%`, 'Latest', 'IRS Form 990')] : []),
        ...(fin.privateGrantsPct != null ? [row('Private gifts & grants', 'Share of revenue', `${Math.round(fin.privateGrantsPct)}%`, 'Latest', 'IRS Form 990')] : []),
        ...(fin.netAssets ? [row('Net assets', 'Organization-wide', M(fin.netAssets), 'Latest', 'IRS Form 990')] : []),
        ...(fin.monthsOfReserves ? [row('Reserves', 'Months of expenses', fin.monthsOfReserves.toFixed(1), 'Latest', 'IRS Form 990', fin.monthsOfReserves < 3 ? 'pending' : 'confirmed')] : []),
      ] : [
        row('Annual budget', 'Self-reported', prof.current_annual_budget ? M(prof.current_annual_budget) : 'Not entered', 'Current', 'Profile', prof.current_annual_budget ? 'confirmed' : 'pending'),
      ],
    },
    {
      key: 'network', label: 'Board & network', title: 'Board & network', blurb: 'Your people in the relationship graph, and the funder-board connections you track.',
      rows: [
        row('Board & staff in the graph', 'Your own people', String((own.data ?? []).length), 'Current', 'Board roster'),
        row('Funder board members tracked', 'Prospect network', String(board.count ?? 0), 'Current', 'funder_board_members'),
        row('Home area', 'Local giving and peers are read against this', tenant.geo.localLabel || 'Not set', 'Current', 'Profile'),
        row('Field', 'Peer matching and program vocabulary', tenant.cause.label, 'Current', tenant.ntee ? `NTEE ${tenant.ntee}` : 'Profile'),
      ],
    },
  ];

  const kpis: OrgKpi[] = [
    { label: 'Programs', value: String(match.programs.length) },
    { label: 'Annual budget', value: M(Number(prof.current_annual_budget) || fin?.totalRevenue || tenant.revenue || 0) },
    { label: 'Grants won', value: success && success.decided ? `${success.wins} of ${success.decided}` : '—' },
    { label: 'Typical ask', value: `${M(tenant.askRange.min)}–${M(tenant.askRange.max)}` },
  ];

  const gaps = [
    ...(success?.insights ?? []).slice(0, 3),
    ...(!prof.mission_statement ? ['Add your mission statement on your profile so grant matching reads your programs in your words.'] : []),
    ...(!org?.ein ? ['Add your EIN so Fundir can read your Form 990 and find your peers.'] : []),
  ].slice(0, 5);

  return (
    <AppShell orgName={ctx.orgName} orgId={ctx.orgId} userEmail={ctx.email} userName={ctx.displayName} userAvatar={ctx.avatarUrl} isAdmin={ctx.isAdmin} availableOrgs={ctx.availableOrgs} currentOrgCode={ctx.orgCode}>
      <OrgProfileView ein={(org?.ein as string | null) ?? '—'} facets={facets} kpis={kpis} gaps={gaps} />
    </AppShell>
  );
}
