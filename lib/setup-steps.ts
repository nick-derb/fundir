// The beta setup checklist a new workspace opens with: what Fundir has built,
// what it is still building, and what it needs from the organization. One
// model for both a live workspace (statuses from its own data) and a prospect
// preview (statuses from the prospect record).

export type StepStatus = 'done' | 'active' | 'todo';
export interface SetupStep { key: string; status: StepStatus; label: string; detail: string; href?: string; cta?: string }
export interface SetupState { steps: SetupStep[]; done: number; total: number }

export interface WorkspaceSignals {
  hasBrand: boolean;
  peers: number;
  leads: number;
  history: boolean;
  calendar: boolean;
  roster: number;
  briefSignals: number;
}

export function summarize(steps: SetupStep[]): SetupState {
  return { steps, done: steps.filter(s => s.status === 'done').length, total: steps.length };
}

/** The checklist for a live workspace, or null once everything is in. */
export function workspaceSetup(s: WorkspaceSignals): SetupState | null {
  const steps: SetupStep[] = [
    { key: 'record', status: 'done', label: 'Workspace created', detail: 'Your organization, its IRS record and your team’s access.' },
    {
      key: 'brand', status: s.hasBrand ? 'done' : 'todo', label: 'Your brand',
      detail: s.hasBrand ? 'Logo, colors and the opening above, made for your team.' : 'Send your logo and Fundir builds the opening and colors your team sees.',
    },
    {
      key: 'network', status: s.leads > 0 ? 'done' : s.peers > 0 ? 'active' : 'todo', label: 'Funder network',
      detail: s.leads > 0 ? `${s.peers} comparable organizations and ${s.leads} funder leads, from public 990 data.`
        : s.peers > 0 ? `${s.peers} comparable organizations found; reading the funders behind them now.`
        : 'Comparable organizations, the funders behind them, and the ones not funding you yet. Runs automatically, about a day.',
      href: '/connections', cta: 'Open',
    },
    {
      key: 'history', status: s.history ? 'done' : 'todo', label: 'Grant history',
      detail: s.history ? 'Your history is in; matches are scored against where you win.' : 'Your Instrumentl export or annual grant report. Fundir learns where you win and scores every match against it.',
      href: '/data', cta: 'Import',
    },
    {
      key: 'calendar', status: s.calendar ? 'done' : 'todo', label: 'Calendar',
      detail: s.calendar ? 'Your week sits next to your deadlines.' : 'Connect Microsoft 365 or Google so deadlines and funder meetings sit in one week.',
      href: '/settings', cta: 'Connect',
    },
    {
      key: 'roster', status: s.roster > 0 ? 'done' : 'todo', label: 'Board and staff roster',
      detail: s.roster > 0 ? `${s.roster} people on file; their public profiles feed your warm paths.` : 'Upload a list; public profiles are enriched over 3 to 5 days to find warm paths to funders.',
      href: '/connections', cta: 'Upload',
    },
    {
      key: 'brief', status: s.briefSignals > 0 ? 'done' : 'todo', label: 'First weekly brief',
      detail: 'What changed, who to ask, what is due. Arrives once the steps above are in.',
    },
  ];
  const state = summarize(steps);
  return state.done === state.total ? null : state;
}

const STATUSES: StepStatus[] = ['done', 'active', 'todo'];

/** Steps from untrusted JSON (a prospect record). */
export function parseSteps(raw: unknown): SetupStep[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(r => {
    const o = r as Record<string, unknown>;
    if (typeof o?.key !== 'string' || typeof o.label !== 'string' || typeof o.detail !== 'string') return [];
    return [{ key: o.key, label: o.label, detail: o.detail, status: STATUSES.find(s => s === o.status) ?? 'todo' }];
  });
}
