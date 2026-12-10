// Board mapping: database reads and writes. Every query is scoped to the
// signed-in organization; the API routes call these after checking who is
// signed in and that they are not viewing as someone else.

import { createServerClient } from '@/lib/supabase';
import { findSuggestions, foundationKey, matchBoardMember, isFormerMember, type Candidate, type FoundationContact, type Suggestion, type BoardPerson } from './match';
import { CHOICES, EDITABLE, priorityRank, type Connection, type ConnectionDraft, type EditableField } from './vocab';
import type { SolicitorListParse, TrackerParse, UploadParse } from './files';

type Db = ReturnType<typeof createServerClient>;

export interface SolicitorList {
  id: string; solicitor_name: string; solicitor_person_id: string | null; re_solicitor: string | null;
  file_name: string | null; constituents: number; imported_at: string; imported_by: string | null;
}
export interface FoundationSummary {
  name: string;
  /** On the organization's cultivation list (not only named in the tracker). */
  cultivation: boolean;
  priority: string | null;
  contacts: Array<{ name: string; title: string | null; source: 'cultivation' | 'graph' }>;
}
export interface BoardMappingState {
  connections: Connection[];
  lists: SolicitorList[];
  boardMembers: Array<BoardPerson & { current: boolean }>;
  foundations: FoundationSummary[];
  suggestions: Suggestion[];
  dismissed: number;
}

const CONNECTION_COLS = 'id, record_no, foundation_name, foundation_contact, contact_role, board_member, board_member_person_id, connector, connector_spouse, solicitee_id, relationship_type, relationship_description, strength, verified, verification_source, source_details, ask_amount, priority, stage, next_action, action_owner, last_review_date, status_notes, origin, suggestion_key, updated_at, updated_by';

const must = <T>(r: { data: T | null; error: { message: string } | null }, what: string): T => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data as T;
};
/** Every row, a page at a time: the API returns at most 1,000 rows per request. */
async function pageAll<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, what: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query(from, from + 999);
    if (error) throw new Error(`${what}: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}
const asConnection = (r: Record<string, unknown>): Connection => ({ ...(r as unknown as Connection), ask_amount: r.ask_amount == null ? null : Number(r.ask_amount) });

/** Everything the board mapping tab shows, suggestions included. */
export async function loadBoardMapping(db: Db, orgId: string): Promise<BoardMappingState> {
  const [conns, lists, solicitees, people, fbm, cult, dismissed] = await Promise.all([
    pageAll((a, b) => db.from('board_connections').select(CONNECTION_COLS).eq('org_id', orgId).order('record_no').range(a, b), 'connections'),
    db.from('board_solicitor_lists').select('id, solicitor_name, solicitor_person_id, re_solicitor, file_name, constituents, imported_at, imported_by').eq('org_id', orgId).order('solicitor_name'),
    pageAll((a, b) => db.from('board_solicitees').select('id, list_id, row_key, name, city, state, employer, notes, lifetime_giving').eq('org_id', orgId).order('id').range(a, b), 'solicitees'),
    db.from('network_people').select('id, name, board_role, current_org').eq('org_id', orgId).eq('kind', 'board').order('name'),
    pageAll((a, b) => db.from('funder_board_members').select('foundation_name, member_name, title').eq('org_id', orgId).order('id').range(a, b), 'funder boards'),
    db.from('cyc_cultivation').select('foundation_name').eq('org_id', orgId),
    db.from('board_suggestion_dismissals').select('suggestion_key').eq('org_id', orgId),
  ]);
  const connections = conns.map(r => asConnection(r as unknown as Record<string, unknown>));
  const listRows = must(lists, 'solicitor lists') as SolicitorList[];
  const boardRows = must(people, 'board members') as Array<BoardPerson & { current_org: string | null }>;

  // Foundations: the cultivation list, the boards on file for it, and anything the tracker names.
  const byKey = new Map<string, FoundationSummary>();
  const touch = (name: string | null | undefined, cultivation: boolean) => {
    const n = (name ?? '').trim(); const k = foundationKey(n);
    if (!k) return null;
    const f = byKey.get(k) ?? { name: n, cultivation: false, priority: null, contacts: [] };
    f.cultivation ||= cultivation;
    byKey.set(k, f);
    return f;
  };
  for (const r of must(cult, 'cultivation') as Array<{ foundation_name: string | null }>) touch(r.foundation_name, true);
  const contacts: FoundationContact[] = [];
  for (const r of fbm as Array<{ foundation_name: string | null; member_name: string | null; title: string | null }>) {
    const f = touch(r.foundation_name, true);
    if (!f || !r.member_name) continue;
    f.contacts.push({ name: r.member_name, title: r.title, source: 'cultivation' });
    contacts.push({ foundation: f.name, name: r.member_name, title: r.title, source: 'cultivation' });
  }
  // Trustees the relationship graph holds for the same foundations (990s, public bios).
  const keys = [...byKey.keys()];
  if (keys.length) {
    const orgs = must(await db.from('network_organizations').select('id, name, normalized_name').in('normalized_name', keys), 'organizations') as Array<{ id: string; name: string; normalized_name: string }>;
    const keyOfOrg = new Map(orgs.map(o => [o.id, o.normalized_name]));
    const ids = orgs.map(o => o.id);
    for (let i = 0; i < ids.length; i += 100) {
      const seats = must(await db.from('network_boards')
        .select('organization_id, title, is_current, network_people!inner(name, kind, org_id, current_org, location)')
        .in('organization_id', ids.slice(i, i + 100)), 'trustees') as Array<{ organization_id: string; title: string | null; is_current: boolean; network_people: unknown }>;
      for (const s of seats) {
        const p = s.network_people as { name: string; kind: string; org_id: string; current_org: string | null; location: string | null };
        if (p.org_id !== orgId || p.kind !== 'trustee' || !s.is_current) continue;
        const f = byKey.get(keyOfOrg.get(s.organization_id) ?? '');
        if (!f) continue;
        if (!f.contacts.some(c => c.name.toLowerCase() === p.name.toLowerCase())) f.contacts.push({ name: p.name, title: s.title, source: 'graph' });
        contacts.push({ foundation: f.name, name: p.name, title: s.title, source: 'graph', current_org: p.current_org, location: p.location });
      }
    }
  }
  const priorities = new Map<string, string>();
  for (const c of connections) {
    const f = touch(c.foundation_name, false);
    const k = foundationKey(c.foundation_name);
    if (c.priority && priorityRank(c.priority) < priorityRank(priorities.get(k))) priorities.set(k, c.priority);
    if (f) f.priority = priorities.get(k) ?? f.priority;
  }

  // People who can open doors: each list's solicitees, and the current board members themselves.
  const listById = new Map(listRows.map(l => [l.id, l]));
  const candidates: Candidate[] = [];
  for (const s of solicitees as unknown as Array<{ id: string; list_id: string; row_key: string; name: string; city: string | null; state: string | null; employer: string | null; notes: string | null; lifetime_giving: number | null }>) {
    const l = listById.get(s.list_id);
    if (!l) continue;
    candidates.push({
      key: `${l.solicitor_person_id ?? l.solicitor_name.toLowerCase()}:${s.row_key}`, kind: 'solicitee', name: s.name,
      board_member: { name: l.solicitor_name, person_id: l.solicitor_person_id }, solicitee_id: s.id,
      city: s.city, state: s.state, employer: s.employer, notes: s.notes, lifetime_giving: s.lifetime_giving == null ? null : Number(s.lifetime_giving),
    });
  }
  for (const p of boardRows) if (!isFormerMember(p)) candidates.push({ key: `board:${p.id}`, kind: 'board', name: p.name, board_member: { name: p.name, person_id: p.id } });

  const dismissedKeys = new Set((must(dismissed, 'dismissals') as Array<{ suggestion_key: string }>).map(d => d.suggestion_key));
  const suggestions = findSuggestions({ candidates, contacts, tracked: connections, dismissed: dismissedKeys, priorities });

  return {
    connections,
    lists: listRows,
    boardMembers: boardRows.map(p => ({ id: p.id, name: p.name, board_role: p.board_role, current: !isFormerMember(p) })),
    foundations: [...byKey.values()].sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || a.name.localeCompare(b.name)),
    suggestions,
    dismissed: dismissedKeys.size,
  };
}

// ── Tracker rows ────────────────────────────────────────────────────────────

const LIMITS: Partial<Record<EditableField, number>> = { relationship_description: 4000, source_details: 2000, status_notes: 4000, next_action: 1000 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Check a set of edits. Fields with a list must use one of its choices; text is
 * trimmed and capped; an empty value clears the field.
 */
export function cleanDraft(input: Record<string, unknown>): { draft: ConnectionDraft; errors: string[] } {
  const draft: Record<string, unknown> = {};
  const errors: string[] = [];
  for (const f of EDITABLE) {
    if (!(f in input)) continue;
    const v = input[f];
    if (v == null || (typeof v === 'string' && !v.trim())) { draft[f] = null; continue; }
    if (f === 'ask_amount') {
      const n = typeof v === 'number' ? v : Number(String(v).replace(/[$,\s]/g, ''));
      if (!Number.isFinite(n) || n < 0 || n > 1e10) errors.push('Ask amount must be a dollar amount'); else draft[f] = Math.round(n * 100) / 100;
      continue;
    }
    if (f === 'last_review_date') {
      const s = String(v).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) errors.push('Review date must be a date'); else draft[f] = s;
      continue;
    }
    if (f === 'board_member_person_id' || f === 'solicitee_id') { if (UUID.test(String(v))) draft[f] = String(v); else errors.push(`${f} is not an id`); continue; }
    const s = String(v).trim();
    const list = CHOICES[f];
    if (list && !list.includes(s)) { errors.push(`“${s}” is not one of the choices for ${f.replace(/_/g, ' ')}`); continue; }
    draft[f] = s.slice(0, LIMITS[f] ?? 300);
  }
  return { draft: draft as ConnectionDraft, errors };
}

async function nextRecordNo(db: Db, orgId: string): Promise<number> {
  const { data } = await db.from('board_connections').select('record_no').eq('org_id', orgId).order('record_no', { ascending: false }).limit(1);
  return ((data?.[0]?.record_no as number | undefined) ?? 0) + 1;
}

export async function createConnection(db: Db, orgId: string, draft: ConnectionDraft, by: string, origin: Connection['origin'] = 'manual', suggestionKey: string | null = null): Promise<Connection> {
  if (!draft.foundation_name) throw new Error('Foundation is required');
  // Two people adding at once can race for the same number; the unique index catches it, so try again.
  for (let attempt = 0; attempt < 3; attempt++) {
    const record_no = await nextRecordNo(db, orgId);
    const { data, error } = await db.from('board_connections')
      .insert({ ...draft, org_id: orgId, record_no, origin, suggestion_key: suggestionKey, updated_by: by })
      .select(CONNECTION_COLS).single();
    if (!error) return asConnection(data as Record<string, unknown>);
    if (!/duplicate key/i.test(error.message)) throw new Error(error.message);
  }
  throw new Error('Could not number the new connection; try again');
}

export async function updateConnection(db: Db, orgId: string, id: string, draft: ConnectionDraft, by: string): Promise<Connection> {
  if ('foundation_name' in draft && !draft.foundation_name) throw new Error('Foundation is required');
  const { data, error } = await db.from('board_connections')
    .update({ ...draft, updated_at: new Date().toISOString(), updated_by: by })
    .eq('org_id', orgId).eq('id', id).select(CONNECTION_COLS).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('That connection is gone');
  return asConnection(data as Record<string, unknown>);
}

export async function deleteConnection(db: Db, orgId: string, id: string): Promise<void> {
  const { error } = await db.from('board_connections').delete().eq('org_id', orgId).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function setDismissed(db: Db, orgId: string, key: string, dismissed: boolean, by: string): Promise<void> {
  const k = key.slice(0, 400);
  const { error } = dismissed
    ? await db.from('board_suggestion_dismissals').upsert({ org_id: orgId, suggestion_key: k, dismissed_by: by }, { onConflict: 'org_id,suggestion_key' })
    : await db.from('board_suggestion_dismissals').delete().eq('org_id', orgId).eq('suggestion_key', k);
  if (error) throw new Error(error.message);
}

export async function restoreAllDismissed(db: Db, orgId: string): Promise<void> {
  const { error } = await db.from('board_suggestion_dismissals').delete().eq('org_id', orgId);
  if (error) throw new Error(error.message);
}

// ── Uploads ─────────────────────────────────────────────────────────────────

export type UploadPreview =
  | {
      kind: 'solicitor_list'; sheet: string; constituents: number; skipped: number; dropped: string[];
      withEmployer: number; withNotes: number;
      solicitors: Array<{ name: string; count: number }>;
      /** The board member the list's primary solicitor matches, if any. */
      member: { id: string; name: string } | null;
      boardMembers: Array<{ id: string; name: string; current: boolean }>;
      /** The list already on file for that board member, which this one would replace. */
      replaces: { constituents: number; imported_at: string } | null;
    }
  | { kind: 'tracker'; sheet: string; rows: number; added: number; updated: number; skipped: number; offList: TrackerParse['offList'] };

export async function previewUpload(db: Db, orgId: string, parsed: UploadParse): Promise<UploadPreview> {
  if (parsed.kind === 'tracker') {
    const existing = new Set((await pageAll<{ record_no: number }>((a, b) => db.from('board_connections').select('record_no').eq('org_id', orgId).order('record_no').range(a, b), 'connections')).map(r => r.record_no));
    const updated = parsed.rows.filter(r => r.record_no != null && existing.has(r.record_no)).length;
    return { kind: 'tracker', sheet: parsed.sheet, rows: parsed.rows.length, added: parsed.rows.length - updated, updated, skipped: parsed.skipped, offList: parsed.offList.slice(0, 20) };
  }
  const people = must(await db.from('network_people').select('id, name, board_role').eq('org_id', orgId).eq('kind', 'board').order('name'), 'board members') as BoardPerson[];
  const primary = parsed.solicitors[0]?.name ?? '';
  const member = primary ? matchBoardMember(primary, people) : null;
  let replaces: { constituents: number; imported_at: string } | null = null;
  if (member) {
    const { data } = await db.from('board_solicitor_lists').select('constituents, imported_at').eq('org_id', orgId).eq('solicitor_person_id', member.id).maybeSingle();
    replaces = (data as { constituents: number; imported_at: string } | null) ?? null;
  }
  return {
    kind: 'solicitor_list', sheet: parsed.sheet, constituents: parsed.rows.length, skipped: parsed.skipped, dropped: parsed.dropped,
    withEmployer: parsed.rows.filter(r => r.employer).length, withNotes: parsed.rows.filter(r => r.notes).length,
    solicitors: parsed.solicitors.slice(0, 6),
    member: member ? { id: member.id, name: member.name } : null,
    boardMembers: people.map(p => ({ id: p.id, name: p.name, current: !isFormerMember(p) })),
    replaces,
  };
}

/** Save a solicitor list for one board member, replacing the one on file. People who left the list are removed. */
export async function commitSolicitorList(db: Db, orgId: string, parsed: SolicitorListParse, member: { id: string }, fileName: string, by: string): Promise<{ listId: string; constituents: number; removed: number; memberName: string }> {
  const person = must(await db.from('network_people').select('id, name').eq('org_id', orgId).eq('id', member.id).eq('kind', 'board').maybeSingle(), 'board member') as { id: string; name: string } | null;
  if (!person) throw new Error('Choose a board member for this list');
  const existing = must(await db.from('board_solicitor_lists').select('id').eq('org_id', orgId).eq('solicitor_person_id', person.id).maybeSingle(), 'solicitor list') as { id: string } | null;
  const listFields = { solicitor_name: person.name, re_solicitor: parsed.solicitors[0]?.name ?? null, file_name: fileName.slice(0, 200), constituents: parsed.rows.length, imported_at: new Date().toISOString(), imported_by: by };
  let listId = existing?.id;
  if (listId) must(await db.from('board_solicitor_lists').update(listFields).eq('id', listId).select('id'), 'update list');
  else listId = (must(await db.from('board_solicitor_lists').insert({ ...listFields, org_id: orgId, solicitor_person_id: person.id }).select('id').single(), 'create list') as { id: string }).id;

  const rows = parsed.rows.map(r => ({ ...r, org_id: orgId, list_id: listId! }));
  for (let i = 0; i < rows.length; i += 500) must(await db.from('board_solicitees').upsert(rows.slice(i, i + 500), { onConflict: 'list_id,row_key' }).select('id'), 'save solicitees');
  const keep = new Set(parsed.rows.map(r => r.row_key));
  const onFile = await pageAll<{ id: string; row_key: string }>((a, b) => db.from('board_solicitees').select('id, row_key').eq('list_id', listId!).order('id').range(a, b), 'solicitees');
  const gone = onFile.filter(r => !keep.has(r.row_key)).map(r => r.id);
  for (let i = 0; i < gone.length; i += 100) must(await db.from('board_solicitees').delete().in('id', gone.slice(i, i + 100)).select('id'), 'remove solicitees');
  return { listId, constituents: parsed.rows.length, removed: gone.length, memberName: person.name };
}

export async function deleteSolicitorList(db: Db, orgId: string, listId: string): Promise<void> {
  const { error } = await db.from('board_solicitor_lists').delete().eq('org_id', orgId).eq('id', listId);
  if (error) throw new Error(error.message);
}

/** Bring in a tracker spreadsheet: rows whose Record ID is already here are updated, the rest added. */
export async function commitTracker(db: Db, orgId: string, parsed: TrackerParse, by: string): Promise<{ added: number; updated: number }> {
  const existing = await pageAll<{ id: string; record_no: number }>((a, b) => db.from('board_connections').select('id, record_no').eq('org_id', orgId).order('record_no').range(a, b), 'connections');
  const byNo = new Map(existing.map(r => [r.record_no, r.id]));
  let next = Math.max(0, ...existing.map(r => r.record_no), ...parsed.rows.map(r => r.record_no ?? 0)) + 1;
  // Link board members named in the sheet to the board roster when the name matches.
  const people = must(await db.from('network_people').select('id, name, board_role').eq('org_id', orgId).eq('kind', 'board'), 'board members') as BoardPerson[];
  let added = 0, updated = 0;
  const inserts: Array<Record<string, unknown>> = [];
  for (const r of parsed.rows) {
    const draft: ConnectionDraft = { ...r.draft };
    if (draft.board_member && !draft.board_member_person_id) draft.board_member_person_id = matchBoardMember(draft.board_member, people)?.id ?? null;
    const id = r.record_no != null ? byNo.get(r.record_no) : undefined;
    if (id) { must(await db.from('board_connections').update({ ...draft, updated_at: new Date().toISOString(), updated_by: by }).eq('id', id).select('id'), 'update row'); updated++; }
    else { inserts.push({ ...draft, org_id: orgId, record_no: r.record_no ?? next++, origin: 'sheet', updated_by: by }); added++; }
  }
  for (let i = 0; i < inserts.length; i += 200) must(await db.from('board_connections').insert(inserts.slice(i, i + 200)).select('id'), 'add rows');
  return { added, updated };
}
