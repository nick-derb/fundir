// Specimen data for the design lab (/lab/board-mapping). Every person and
// foundation is invented; the suggestions come from the real matcher.

import { findSuggestions, foundationKey, type Candidate, type FoundationContact } from './match';
import type { BoardMappingState, FoundationSummary } from './store';
import type { Connection } from './vocab';

const BOARD = [
  { id: '00000000-0000-4000-8000-000000000001', name: 'Rowan Ashby', board_role: 'Chair' },
  { id: '00000000-0000-4000-8000-000000000002', name: 'Imani Castellanos', board_role: 'Member' },
  { id: '00000000-0000-4000-8000-000000000003', name: 'Theo Marchetti', board_role: 'Treasurer' },
  { id: '00000000-0000-4000-8000-000000000004', name: 'Priya Venkataraman', board_role: 'Member' },
  { id: '00000000-0000-4000-8000-000000000005', name: 'Gus Holloway', board_role: 'Member' },
];
const CONTACTS: FoundationContact[] = [
  { foundation: 'Quillfeather Family Foundation', name: 'Marigold Quillfeather', title: 'President and Director', source: 'cultivation' },
  { foundation: 'Quillfeather Family Foundation', name: 'Basil Quillfeather', title: 'Treasurer and Director', source: 'cultivation' },
  { foundation: 'Quillfeather Family Foundation', name: 'Juniper Quillfeather', title: 'Director', source: 'graph' },
  { foundation: 'Lindqvist Fund', name: 'Ada Pinecrest', title: 'Trustee', source: 'cultivation', location: 'Evanston, IL' },
  { foundation: 'Lindqvist Fund', name: 'Oskar Lindqvist', title: 'Chair', source: 'cultivation' },
  { foundation: 'Harborview Foundation', name: 'Wes Varga', title: 'Trustee', source: 'graph', current_org: 'Brightwater Partners' },
  { foundation: 'Harborview Foundation', name: 'Celeste Ambrose', title: 'Executive Director', source: 'cultivation' },
  { foundation: 'Okonjo Charitable Trust', name: 'Ines Okonjo', title: 'President', source: 'cultivation' },
  { foundation: 'Okonjo Charitable Trust', name: 'Femi Okonjo', title: 'Director', source: 'cultivation' },
  { foundation: 'Meridian Bank Foundation', name: 'Laura Feld', title: 'Program Officer', source: 'cultivation' },
  { foundation: 'Meridian Bank Foundation', name: 'Victor Sandoval', title: 'Chair', source: 'cultivation' },
  { foundation: 'Tamsin Reed Fund', name: 'Tamsin Reed', title: 'Trustee', source: 'cultivation' },
  { foundation: 'Northgate Community Trust', name: 'Hal Brennan', title: 'Chair', source: 'cultivation' },
];
const at = (d: number) => new Date(Date.UTC(2026, 11, 10) - d * 86400000).toISOString();
let n = 0;
const row = (c: Partial<Connection>): Connection => ({
  id: `00000000-0000-4000-9000-${String(++n).padStart(12, '0')}`, record_no: n, foundation_name: '', foundation_contact: null, contact_role: null, board_member: null,
  board_member_person_id: null, connector: null, connector_spouse: null, solicitee_id: null, relationship_type: null, relationship_description: null,
  strength: null, verified: 'No', verification_source: null, source_details: null, ask_amount: null, priority: null, stage: 'Research', next_action: null,
  action_owner: null, last_review_date: null, status_notes: null, origin: 'manual', suggestion_key: null, updated_at: at(n), updated_by: 'morgan@example.org', ...c,
});

export function labBoardMapping(): BoardMappingState {
  n = 0;
  const b = (i: number) => ({ board_member: BOARD[i].name, board_member_person_id: BOARD[i].id });
  const connections: Connection[] = [
    row({ foundation_name: 'Quillfeather Family Foundation', foundation_contact: 'Marigold Quillfeather', contact_role: 'President', ...b(0), connector: 'Theodore Quillfeather Jr.', connector_spouse: 'Wren Quillfeather', relationship_type: 'Family - Immediate', relationship_description: 'Theodore appears to be the brother of the foundation president, Marigold Quillfeather.', strength: 'High', verified: 'Yes', verification_source: 'Obituary', source_details: 'Obituary + donor database', ask_amount: 25000, priority: 'Tier 1', stage: 'Warm Introduction', next_action: 'Discuss intro strategy with Rowan', action_owner: 'Morgan Reyes', last_review_date: '2026-12-08', origin: 'suggestion' }),
    row({ foundation_name: 'Lindqvist Fund', foundation_contact: 'Oskar Lindqvist', contact_role: 'Chair', ...b(1), relationship_type: 'Corporate Board', relationship_description: 'Both sit on the Lakeshore Arts board.', strength: 'Medium', verified: 'Partially', verification_source: 'Board Roster', ask_amount: 15000, priority: 'Tier 1', stage: 'Cultivation', next_action: 'Invite Oskar to the spring site visit', action_owner: 'Morgan Reyes', last_review_date: '2026-11-20' }),
    row({ foundation_name: 'Harborview Foundation', foundation_contact: 'Celeste Ambrose', contact_role: 'Executive Director', ...b(2), relationship_type: 'Former Employer', relationship_description: 'Worked together at Lakemont Capital, 2009–2014.', strength: 'Medium', verified: 'Yes', verification_source: 'LinkedIn', ask_amount: 50000, priority: 'Tier 2', stage: 'Proposal Planned', next_action: 'Draft LOI for the summer program', action_owner: 'Dana Whitfield', last_review_date: '2026-12-02' }),
    row({ foundation_name: 'Okonjo Charitable Trust', foundation_contact: 'Femi Okonjo', contact_role: 'Director', ...b(3), connector: 'Adaeze Okonjo', relationship_type: 'Family - Extended', strength: 'Research Needed', verified: 'No', priority: 'Tier 2', stage: 'Research', next_action: 'Confirm whether Adaeze and Femi are cousins', action_owner: 'Morgan Reyes' }),
    row({ foundation_name: 'Meridian Bank Foundation', foundation_contact: 'Laura Feld', contact_role: 'Program Officer', ...b(4), relationship_type: 'Employer', relationship_description: 'Gus is a managing director at Meridian Bank.', strength: 'High', verified: 'Yes', verification_source: 'Personal Knowledge', ask_amount: 10000, priority: 'Tier 1', stage: 'Proposal Submitted', next_action: 'Decision expected in March', action_owner: 'Dana Whitfield', last_review_date: '2026-12-01' }),
    row({ foundation_name: 'Northgate Community Trust', foundation_contact: 'Hal Brennan', contact_role: 'Chair', ...b(0), relationship_type: 'Neighborhood', strength: 'Low', verified: 'No', priority: 'Tier 3', stage: 'Identify Connector', next_action: 'Ask Rowan whether he knows Hal well enough to call', action_owner: 'Morgan Reyes' }),
    row({ foundation_name: 'Tamsin Reed Fund', foundation_contact: 'Tamsin Reed', contact_role: 'Trustee', ...b(1), relationship_type: 'University', strength: 'Medium', verified: 'Yes', verification_source: 'LinkedIn', ask_amount: 5000, priority: 'Monitor', stage: 'Awarded', status_notes: 'Awarded $5,000 in November.' }),
  ];
  const lists = [
    { id: '00000000-0000-4000-a000-000000000001', solicitor_name: 'Rowan Ashby', solicitor_person_id: BOARD[0].id, re_solicitor: 'Rowan T Ashby, Jr.', file_name: 'Rowan Ashby primary solicitor list.xlsx', constituents: 68, imported_at: at(1), imported_by: 'morgan@example.org' },
    { id: '00000000-0000-4000-a000-000000000002', solicitor_name: 'Priya Venkataraman', solicitor_person_id: BOARD[3].id, re_solicitor: 'Priya Venkataraman', file_name: 'Venkataraman list.xlsx', constituents: 41, imported_at: at(3), imported_by: 'morgan@example.org' },
  ];
  const sol = (list: number, i: number, name: string, extra: Partial<Candidate> = {}): Candidate => ({
    key: `${lists[list].solicitor_person_id}:id:${list}${i}`, kind: 'solicitee', name, board_member: { name: lists[list].solicitor_name, person_id: lists[list].solicitor_person_id }, solicitee_id: null, ...extra,
  });
  const candidates: Candidate[] = [
    sol(0, 1, 'Theodore Quillfeather Jr.', { city: 'Glenview', state: 'IL', lifetime_giving: 12500 }),
    sol(0, 2, 'Ada M Pinecrest', { city: 'Evanston', state: 'IL', lifetime_giving: 3400 }),
    sol(0, 3, 'Kit Moreau', { city: 'Chicago', state: 'IL', employer: 'Brightwater Partners LLC', lifetime_giving: 900 }),
    sol(1, 1, 'Nadia Lindqvist', { city: 'Lake Forest', state: 'IL', notes: 'Daughter-in-law of Oskar Lindqvist; met at the 2024 gala.', lifetime_giving: 2500 }),
    sol(1, 2, 'Sam Smith', { city: 'Chicago', state: 'IL' }),
    sol(1, 3, 'Lou Ferris', { city: 'Oak Park', state: 'IL', employer: 'Meridian Bank', lifetime_giving: 600 }),
    { key: `board:${BOARD[4].id}`, kind: 'board', name: BOARD[4].name, board_member: { name: BOARD[4].name, person_id: BOARD[4].id } },
    { key: `board:${BOARD[2].id}`, kind: 'board', name: 'Theo Marchetti', board_member: { name: BOARD[2].name, person_id: BOARD[2].id } },
  ];
  const extra: FoundationContact[] = [{ foundation: 'Okonjo Charitable Trust', name: 'Theo Marchetti', title: 'Advisor', source: 'graph' }];
  const priorities = new Map(connections.filter(c => c.priority).map(c => [foundationKey(c.foundation_name), c.priority!]));
  const suggestions = findSuggestions({ candidates, contacts: [...CONTACTS, ...extra], tracked: connections, priorities });

  const foundations = new Map<string, FoundationSummary>();
  for (const c of [...CONTACTS, ...extra]) {
    const f = foundations.get(c.foundation) ?? { name: c.foundation, cultivation: true, priority: priorities.get(foundationKey(c.foundation)) ?? null, contacts: [] };
    f.contacts.push({ name: c.name, title: c.title, source: c.source });
    foundations.set(c.foundation, f);
  }
  for (const name of ['Ellery Arts Foundation', 'Cobalt Health Fund']) foundations.set(name, { name, cultivation: true, priority: null, contacts: [] });

  return {
    connections, lists,
    boardMembers: BOARD.map(p => ({ ...p, current: true })),
    foundations: [...foundations.values()],
    suggestions, dismissed: 2,
  };
}
