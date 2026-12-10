// Board mapping vocabulary: the tracker's fields and the choices for each,
// taken from the team's Foundation Relationship Tracker spreadsheet so an
// export opens in the same shape and an upload of that sheet reads back.
// Shared by the server and the browser, so nothing here imports server code.

export const RELATIONSHIP_TYPES = [
  'Family - Immediate', 'Family - Extended', 'Employer', 'Former Employer', 'Corporate Board', 'Nonprofit Board',
  'University', 'Graduate School', 'Professional Network', 'Investor Network', 'Donor Relationship',
  'Business Relationship', 'Religious Organization', 'Civic Organization', 'Neighborhood', 'Social', 'Political',
  'Volunteer Service', 'Unknown',
] as const;
export const STRENGTHS = ['High', 'Medium', 'Low', 'Research Needed'] as const;
export const VERIFIED = ['Yes', 'Partially', 'No'] as const;
export const SOURCES = [
  'LinkedIn', 'Obituary', 'Foundation Website', 'IRS 990', 'Annual Report', 'Board Roster', 'Donor Database',
  'News Article', 'Personal Knowledge', 'Conversation', 'Other',
] as const;
export const PRIORITIES = ['Tier 1', 'Tier 2', 'Tier 3', 'Monitor'] as const;
export const STAGES = [
  'Research', 'Identify Connector', 'Warm Introduction', 'Cultivation', 'Proposal Planned', 'Proposal Submitted',
  'Pending Decision', 'Awarded', 'Declined', 'Dormant',
] as const;
export const ROLES = [
  'President', 'Chair', 'Vice Chair', 'Director', 'Trustee', 'Board Member', 'Executive Director', 'CEO',
  'Program Officer', 'Family Member', 'Advisor',
] as const;

export type Strength = typeof STRENGTHS[number];
export type Stage = typeof STAGES[number];

/** One tracker row, as the API sends it to the browser. */
export interface Connection {
  id: string;
  record_no: number;
  foundation_name: string;
  foundation_contact: string | null;
  contact_role: string | null;
  board_member: string | null;
  board_member_person_id: string | null;
  connector: string | null;
  connector_spouse: string | null;
  solicitee_id: string | null;
  relationship_type: string | null;
  relationship_description: string | null;
  strength: string | null;
  verified: string | null;
  verification_source: string | null;
  source_details: string | null;
  ask_amount: number | null;
  priority: string | null;
  stage: string | null;
  next_action: string | null;
  action_owner: string | null;
  last_review_date: string | null;
  status_notes: string | null;
  origin: 'manual' | 'suggestion' | 'sheet';
  suggestion_key: string | null;
  updated_at: string;
  updated_by: string | null;
}

/** The fields a person edits. Everything else is set by the server. */
export const EDITABLE = [
  'foundation_name', 'foundation_contact', 'contact_role', 'board_member', 'board_member_person_id', 'connector',
  'connector_spouse', 'solicitee_id', 'relationship_type', 'relationship_description', 'strength', 'verified',
  'verification_source', 'source_details', 'ask_amount', 'priority', 'stage', 'next_action', 'action_owner',
  'last_review_date', 'status_notes',
] as const;
export type EditableField = typeof EDITABLE[number];
export type ConnectionDraft = Partial<Pick<Connection, EditableField>>;

/** The fields with a fixed list of choices, and that list. */
export const CHOICES: Partial<Record<EditableField, readonly string[]>> = {
  relationship_type: RELATIONSHIP_TYPES, strength: STRENGTHS, verified: VERIFIED, verification_source: SOURCES,
  priority: PRIORITIES, stage: STAGES, contact_role: ROLES,
};

/** The spreadsheet's columns, in its order, and the field each one holds. */
export const SHEET_COLUMNS: Array<{ header: string; field: EditableField | 'record_no' | 'updated_at' }> = [
  { header: 'Record ID', field: 'record_no' },
  { header: 'Foundation Name', field: 'foundation_name' },
  { header: 'Foundation Contact', field: 'foundation_contact' },
  { header: 'Contact Role', field: 'contact_role' },
  { header: 'CYC Board Member', field: 'board_member' },
  { header: 'Connector / Prospect', field: 'connector' },
  { header: 'Connector Spouse', field: 'connector_spouse' },
  { header: 'Relationship Type', field: 'relationship_type' },
  { header: 'Relationship Description', field: 'relationship_description' },
  { header: 'Connection Strength', field: 'strength' },
  { header: 'Verified', field: 'verified' },
  { header: 'Verification Source', field: 'verification_source' },
  { header: 'Source Details', field: 'source_details' },
  { header: 'Potential Ask Amount', field: 'ask_amount' },
  { header: 'Foundation Priority', field: 'priority' },
  { header: 'Current Stage', field: 'stage' },
  { header: 'Next Action', field: 'next_action' },
  { header: 'Action Owner', field: 'action_owner' },
  { header: 'Last Review Date', field: 'last_review_date' },
  { header: 'Status Notes', field: 'status_notes' },
  { header: 'Last Updated', field: 'updated_at' },
];

/** Match a free-text value to one of a field's choices, ignoring case, spacing and dash style. */
export function choiceFor(field: EditableField, value: unknown): string | null {
  const list = CHOICES[field];
  const text = value == null ? '' : String(value).trim();
  if (!text) return null;
  if (!list) return text;
  const key = (s: string) => s.toLowerCase().replace(/[–—-]/g, '-').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ');
  return list.find(c => key(c) === key(text)) ?? null;
}

/** Stages that are finished, one way or another. */
export const CLOSED_STAGES: ReadonlySet<string> = new Set(['Awarded', 'Declined', 'Dormant']);

const rankIn = (list: readonly string[], v: string | null | undefined) => { const i = v ? list.indexOf(v) : -1; return i >= 0 ? i : 9; };
/** Sort keys: earlier in the list sorts first, unset sorts last. */
export const priorityRank = (p: string | null | undefined) => rankIn(PRIORITIES, p);
export const strengthRank = (s: string | null | undefined) => rankIn(STRENGTHS, s);
export const stageIndex = (s: string | null | undefined) => { const i = s ? (STAGES as readonly string[]).indexOf(s) : -1; return i; };
