'use client';

// The Data Hub on specimen data, for /lab. Search inside documents runs the
// same matching code as /api/data-hub/search (lib/data-hub-search) over a
// fictional passage set, so the page behaves like production end to end.

import { useMemo } from 'react';
import { DataHubView, type DataHubDemo } from '@/components/data-hub-view';
import { queryTerms, searchPassages, snippetAround, type Passage } from '@/lib/data-hub-search';
import { LAB_ORG } from '@/lib/lab-fixtures';

const daysAgo = (n: number, h = 10) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, 12, 0, 0); return d.toISOString(); };

const FILES: Array<[string, string | null, number, number]> = [
  ['FY27 Program Outcomes Q1.xlsx', null, 1, 182_000],
  ['Board Minutes - October 2026.docx', 'Board', 3, 64_000],
  ['Lakeshore Community Fund LOI draft.docx', null, 4, 41_000],
  ['FY26 Audited Financial Statements.pdf', 'Financials', 9, 2_400_000],
  ['Attendance by site - September.xlsx', null, 12, 96_000],
  ['Case for Support 2026.docx', null, 15, 88_000],
  ['Form 990 FY25.pdf', 'Financials', 21, 1_900_000],
  ['Strategic Plan 2025-2028.pdf', null, 26, 3_100_000],
  ['Summer Camp Narrative.docx', null, 30, 52_000],
  ['Board Roster 2026.xlsx', 'Board', 33, 22_000],
  ['FY27 Operating Budget.xlsx', 'Financials', 38, 140_000],
  ['Youth Survey Results Spring.csv', null, 44, 31_000],
  ['Conflict of Interest Policy.pdf', 'Board', 51, 210_000],
  ['STEM Lab Program Description.docx', null, 58, 47_000],
  ['Harbor Light Final Report.docx', null, 64, 73_000],
  ['Enrollment Dashboard Export.xlsx', null, 70, 118_000],
  ['Teen Workforce Pilot Evaluation.pdf', null, 77, 860_000],
  ['Board Minutes - July 2026.docx', 'Board', 95, 58_000],
  ['Early Learning Narrative.docx', null, 102, 49_000],
  ['FY25 Audit Management Letter.pdf', 'Financials', 130, 340_000],
  ['Site Directors Meeting Notes.docx', null, 141, 28_000],
  ['Parent Engagement Events Log.xlsx', null, 160, 37_000],
  ['About Us Boilerplate.docx', null, 175, 19_000],
  ['Bylaws (amended 2024).pdf', 'Board', 220, 160_000],
  ['Cash Flow Projection FY27.xlsx', 'Financials', 240, 77_000],
  ['Northfield Family Foundation Proposal.docx', null, 260, 66_000],
  ['Meals Served by Month.csv', null, 290, 12_000],
  ['Logic Model - Afterschool.pdf', null, 320, 410_000],
  ['Donor Stewardship Letter Template.docx', null, 365, 15_000],
  ['Program Photos Release Form.pdf', null, 400, 90_000],
];

const DOCS = FILES.map(([name, folder, age, size], i) => ({
  id: `lab-doc-${i}`, name, folder, size, webUrl: null, modified: daysAgo(age), modifiedBy: 'Elle Lapsen',
}));
const id = (name: string) => DOCS.find(d => d.name === name)!.id;

// Fictional passages for the documents Fundir has "read".
const TEXT: Array<[string, string]> = [
  ['FY27 Program Outcomes Q1.xlsx', 'Site | Enrollment | Average daily attendance % | Youth served. Uptown 142 81% 160. Riverside 118 77% 131. Westlawn 96 84% 104. Across all sites average daily attendance rose to 80.6% in Q1, up from 74% a year earlier.'],
  ['Attendance by site - September.xlsx', 'September attendance by site. Uptown 83%, Riverside 76%, Westlawn 86%, Northgate 71%. Northgate attendance dipped during the bus route change and recovered in October.'],
  ['Board Minutes - October 2026.docx', 'The board reviewed the FY27 budget and approved the revised reserve policy. M. Hartigan reported on the Lakeshore Community Fund conversation. The program committee asked for attendance data by site before the next meeting.'],
  ['Board Minutes - July 2026.docx', 'Minutes of the July board meeting. Treasurer J. Lindqvist presented the audit timeline. The board approved the summer camp expansion to a fourth site.'],
  ['FY26 Audited Financial Statements.pdf', 'Independent auditor’s report. In our opinion the financial statements present fairly the financial position of Northside Youth Collaborative as of June 30, 2026. Government grants represented 71% of total revenue. Net assets without donor restrictions were $1.9 million.'],
  ['FY26 Audited Financial Statements.pdf', 'Statement of functional expenses. Program services $6.2 million, management and general $0.8 million, fundraising $0.3 million. Afterschool programs were the largest single program expense.'],
  ['Strategic Plan 2025-2028.pdf', 'Goal 2: diversify revenue so that no single source exceeds 60% of the budget by 2028. Grow foundation and corporate support, deepen board giving, and build an operating reserve of three months.'],
  ['Case for Support 2026.docx', 'Every afternoon, 600 young people walk through our doors. Our afterschool and summer programs keep kids safe, fed and learning, with homework help, STEM labs, arts and mentoring from caring adults.'],
  ['Summer Camp Narrative.docx', 'Summer Day Camp serves 420 children ages 6 to 14 across four sites with field trips, swimming, reading and violence-prevention programming. Daily attendance at camp averaged 88% in 2026.'],
  ['Teen Workforce Pilot Evaluation.pdf', 'Of 48 teens in the workforce pilot, 41 completed paid summer internships and 35 opened a savings account. Mentors met with each teen weekly. Participants reported higher confidence in job interviews.'],
  ['STEM Lab Program Description.docx', 'The STEM Lab gives middle-school youth hands-on robotics, coding and science projects twice a week, taught by a certified science teacher and two college mentors.'],
  ['Lakeshore Community Fund LOI draft.docx', 'We request $60,000 in general operating support to sustain afterschool programming at our Uptown and Riverside sites, where demand exceeds capacity and the waitlist has grown to 85 children.'],
  ['Form 990 FY25.pdf', 'Return of Organization Exempt From Income Tax. Part I summary: total revenue $7,402,118; total expenses $7,288,904. Part VII officers, directors, trustees and key employees.'],
  ['Early Learning Narrative.docx', 'Our early learning classrooms prepare children from 15 months to 5 years for kindergarten with play-based curriculum, developmental screening and family support.'],
];
const PASSAGES: Passage[] = TEXT.map(([name, text], i) => ({ docId: id(name), docName: name, chunkIx: i % 3, text }));
const INDEXED = [...new Set(PASSAGES.map(p => p.docId))];

// Canned "same topic" answers for the meaning search, keyed by a word in the query.
const RELATED: Array<{ re: RegExp; doc: string }> = [
  { re: /kids|children|youth|serve/i, doc: 'Case for Support 2026.docx' },
  { re: /money|revenue|fund|reserve/i, doc: 'Strategic Plan 2025-2028.pdf' },
  { re: /job|employ|career/i, doc: 'Teen Workforce Pilot Evaluation.pdf' },
];

export function LabDataHub() {
  const demo = useMemo<DataHubDemo>(() => ({
    state: {
      connected: true,
      rows: [{ submitted: '2026-11-02', submittedBy: 'elle@example.org', site: 'Uptown', period: 'November 2026', metric: 'Enrollment', value: '142', notes: '' }],
      documents: DOCS,
      indexedDocIds: INDEXED,
      corpus: { documents: INDEXED.length, chunks: PASSAGES.length },
      docsUrl: null, workbookUrl: null,
      location: { kind: 'sharepoint', label: `${LAB_ORG.name} · Data Hub`, webUrl: null },
    },
    search: async (q, mode) => {
      await new Promise(r => setTimeout(r, mode === 'words' ? 220 : 520));
      const terms = queryTerms(q);
      if (mode === 'words') return { documents: searchPassages(PASSAGES, terms, 25) };
      const hit = RELATED.find(r => r.re.test(q));
      if (!hit) return { documents: [] };
      const p = PASSAGES.find(x => x.docName === hit.doc)!;
      return { documents: [{ docId: p.docId, docName: p.docName, score: 52, passages: 1, allTerms: false, snippets: [{ chunkIx: p.chunkIx, snippet: snippetAround(p.text, terms) }] }] };
    },
  }), []);
  return <DataHubView orgName={LAB_ORG.name} userEmail="elle@example.org" demo={demo} />;
}
