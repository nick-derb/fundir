// The dashboard a prospect sees in its preview, in two views:
//   day-one  what its workspace looks like the day it opens: its hero, the
//            beta setup checklist, and empty sections that say what fills them
//   sample   the same dashboard a few weeks in, on clearly labelled specimen
//            data (lib/lab-fixtures), so the prospect sees what it becomes

import type { DashData } from '@/components/dashboard/dashboard-view';
import type { Brief } from '@/lib/brief';
import { labBrief, labDash } from '@/lib/lab-fixtures';
import { summarize } from '@/lib/setup-steps';
import type { Prospect } from '@/lib/prospects';

export type PreviewView = 'day-one' | 'sample';

export function previewDashboard(p: Prospect, view: PreviewView, now = new Date()): { data: DashData; brief?: Brief } {
  const base = labDash();
  const hero = { brand: p.brand, orgName: p.orgName, seed: p.slug };
  const today = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  if (view === 'sample') {
    return { data: { ...base, greeting: 'Good morning', firstName: p.shortName, today, isCyc: false, hero, setup: null }, brief: labBrief() };
  }
  return {
    data: {
      ...base,
      greeting: 'Welcome to Fundir', firstName: p.shortName, today, isCyc: false, hero,
      setup: summarize(p.setup),
      kpis: [
        { label: 'Submitted', value: '0', sub: 'arrives with your grant history', icon: 'send' },
        { label: 'Awarded', value: '0', sub: 'arrives with your grant history', icon: 'check-circle-2', accent: true },
        { label: 'Awaiting decision', value: '0', sub: 'submitted, pending', icon: 'hourglass' },
        { label: 'In pipeline', value: '0', sub: 'opportunities you track', icon: 'radar' },
      ],
      report: null, deadlines: [], goals: [], needs: [], todayEvents: [], calendarConnected: false,
      monthly: base.monthly.map(() => 0),
      week: base.week.map(w => ({ ...w, events: [] })),
    },
  };
}
