// The two spreadsheets the board mapping reads, and the one it writes.
//
//   • A Raiser's Edge solicitor list: one board member's assigned
//     constituents. Only what the cross-reference needs is kept (name, city,
//     state, an employer when the address block opens with one, giving totals,
//     notes). Email, phone, street address and postcode are dropped here, before
//     anything reaches the database.
//   • The relationship tracker (Relationship_Master), so a team that already
//     keeps one can bring its rows in.
//   • The export: the tracker in the same columns, plus prospect packets by
//     board member and the dropdown lists, so it opens like the original.

import * as XLSX from 'xlsx';
import { readWorkbook } from '@/lib/instrumentl-import';
import {
  SHEET_COLUMNS, CHOICES, choiceFor, RELATIONSHIP_TYPES, STRENGTHS, VERIFIED, SOURCES, PRIORITIES, STAGES, ROLES, CLOSED_STAGES,
  type Connection, type ConnectionDraft, type EditableField,
} from './vocab';

const norm = (h: unknown) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const text = (v: unknown): string => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).replace(/_x000D_/g, '').trim();

export function money(v: unknown): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/** A date cell as YYYY-MM-DD: a Date, an Excel serial number, or text like 3/4/2016. */
export function isoDate(v: unknown): string | null {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  return null;
}

interface Grid { sheet: string; header: string[]; rows: unknown[][] }

/** Each sheet as a header row (the first of the top ten rows that names `want`) plus the rows under it. */
function grids(wb: XLSX.WorkBook, want: (normalizedHeaders: string[]) => boolean): Grid[] {
  const out: Grid[] = [];
  for (const sheet of wb.SheetNames) {
    const ws = wb.Sheets[sheet];
    if (!ws) continue;
    const all = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: false });
    for (let i = 0; i < Math.min(10, all.length); i++) {
      const header = (all[i] ?? []).map(h => text(h));
      if (want(header.map(norm))) { out.push({ sheet, header, rows: all.slice(i + 1) }); break; }
    }
  }
  return out;
}

const col = (header: string[], ...names: string[]) => {
  const n = header.map(norm);
  for (const name of names) { const i = n.indexOf(name); if (i >= 0) return i; }
  return -1;
};

// ── Raiser's Edge solicitor list ────────────────────────────────────────────

export interface Solicitee {
  row_key: string;
  constituent_id: string | null;
  name: string;
  city: string | null;
  state: string | null;
  employer: string | null;
  lifetime_giving: number | null;
  latest_gift_amount: number | null;
  latest_gift_date: string | null;
  notes: string | null;
}
export interface SolicitorListParse {
  kind: 'solicitor_list';
  sheet: string;
  rows: Solicitee[];
  /** Everyone the "Assigned to" column names as a solicitor, most-assigned first. */
  solicitors: Array<{ name: string; count: number }>;
  /** Columns in the file that are not kept. */
  dropped: string[];
  skipped: number;
}

const STREETISH = /^(\d|p\.?\s?o\.?\s?box|post office|box\s\d|c\/o|attn|apt|suite|ste\b|unit|floor|fl\b|rr\s?\d|one |two |three |four |five |\w+ (street|st\.?|avenue|ave\.?|road|rd\.?|drive|dr\.?|lane|ln\.?|boulevard|blvd\.?|court|ct\.?|place|pl\.?|way|terrace|parkway)$)/i;

/**
 * An address block that opens with an organization ("Acme Partners LLC\n100 Main St")
 * names the person's employer. Only the first line, and only when a street line follows.
 */
export function employerFromAddress(block: unknown, personName?: string): string | null {
  const lines = text(block).split(/\r?\n|\r/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  const first = lines[0];
  if (STREETISH.test(first)) return null;
  if (personName && norm(first) === norm(personName)) return null;
  if (!lines.slice(1).some(l => STREETISH.test(l))) return null;
  return first.slice(0, 160);
}

/** "Rowan T Ashby, Jr. (Primary Solicitor);Pat Lee (Staff Manager)" → the solicitor names. */
export function solicitorsIn(assigned: unknown): string[] {
  return text(assigned).split(/;|\n/).map(p => p.trim()).filter(Boolean)
    .map(p => { const m = p.match(/^(.*?)\s*\(([^)]*)\)\s*$/); return m ? { name: m[1].trim(), role: m[2] } : { name: p, role: '' }; })
    .filter(p => p.name && (!p.role || /solicitor/i.test(p.role)))
    .map(p => p.name);
}

const isSolicitorList = (h: string[]) => (h.includes('name') || (h.includes('firstname') && h.includes('lastname'))) && (h.includes('assignedto') || h.includes('constituentid') || h.includes('lifetimegiving'));

export function parseSolicitorList(wb: XLSX.WorkBook): SolicitorListParse | null {
  const g = grids(wb, isSolicitorList)[0];
  if (!g) return null;
  const h = g.header;
  const c = {
    id: col(h, 'constituentid', 'lookupid', 'id'), name: col(h, 'name', 'fullname', 'constituentname'),
    first: col(h, 'firstname'), last: col(h, 'lastname'), address: col(h, 'addressblock', 'address', 'addresslines'),
    city: col(h, 'city'), state: col(h, 'state', 'stateprovince', 'province'), assigned: col(h, 'assignedto', 'solicitor', 'solicitors', 'primarysolicitor', 'fundraiser'),
    lifetime: col(h, 'lifetimegiving', 'totalgiving', 'lifetimegiftamount'), latestAmt: col(h, 'latestgiftamount', 'lastgiftamount'),
    latestDate: col(h, 'latestgiftdate', 'lastgiftdate'), notes: col(h, 'notes', 'note', 'comments'),
  };
  const kept = new Set(Object.values(c).filter(i => i >= 0));
  const dropped = h.map((name, i) => (!kept.has(i) && name ? name : '')).filter(Boolean);
  if (c.address >= 0) dropped.unshift('Street address (only an employer line is kept)');

  const rows: Solicitee[] = [];
  const seen = new Set<string>();
  const tally = new Map<string, number>();
  let skipped = 0;
  for (const r of g.rows) {
    const get = (i: number) => (i >= 0 ? r[i] : null);
    const name = text(get(c.name)) || [text(get(c.first)), text(get(c.last))].filter(Boolean).join(' ');
    if (!name) { skipped++; continue; }
    const constituent_id = text(get(c.id)) || null;
    const row_key = constituent_id ? `id:${constituent_id}` : `name:${norm(name)}`;
    if (seen.has(row_key)) { skipped++; continue; }
    seen.add(row_key);
    for (const s of new Set(solicitorsIn(get(c.assigned)))) tally.set(s, (tally.get(s) ?? 0) + 1);
    rows.push({
      row_key, constituent_id, name: name.slice(0, 200),
      city: text(get(c.city)).slice(0, 80) || null,
      state: text(get(c.state)).slice(0, 40) || null,
      employer: employerFromAddress(get(c.address), name),
      lifetime_giving: money(get(c.lifetime)),
      latest_gift_amount: money(get(c.latestAmt)),
      latest_gift_date: isoDate(get(c.latestDate)),
      notes: text(get(c.notes)).slice(0, 4000) || null,
    });
  }
  const solicitors = [...tally].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  return { kind: 'solicitor_list', sheet: g.sheet, rows, solicitors, dropped, skipped };
}

// ── Relationship tracker ────────────────────────────────────────────────────

export interface TrackerRow { record_no: number | null; draft: ConnectionDraft }
export interface TrackerParse {
  kind: 'tracker';
  sheet: string;
  rows: TrackerRow[];
  /** Values that are not one of the field's choices; they are kept as written. */
  offList: Array<{ record: string; field: string; value: string }>;
  skipped: number;
}

const headerField = (h: string): EditableField | 'record_no' | 'updated_at' | null => {
  const n = norm(h);
  if (/boardmember$/.test(n)) return 'board_member';
  return SHEET_COLUMNS.find(c => norm(c.header) === n)?.field ?? null;
};
const isTracker = (h: string[]) => h.includes('foundationname') && h.some(x => /boardmember$/.test(x));

export function parseTracker(wb: XLSX.WorkBook): TrackerParse | null {
  const g = grids(wb, isTracker).sort((a, b) => Number(b.sheet === 'Relationship_Master') - Number(a.sheet === 'Relationship_Master'))[0];
  if (!g) return null;
  const fields = g.header.map(headerField);
  const rows: TrackerRow[] = [];
  const offList: TrackerParse['offList'] = [];
  let skipped = 0;
  for (const r of g.rows) {
    const draft: ConnectionDraft = {};
    let record_no: number | null = null;
    fields.forEach((f, i) => {
      if (!f || f === 'updated_at') return;
      const v = r[i];
      if (f === 'record_no') { const n = Number(v); record_no = Number.isInteger(n) && n > 0 ? n : null; return; }
      if (f === 'ask_amount') { draft.ask_amount = money(v); return; }
      if (f === 'last_review_date') { draft.last_review_date = isoDate(v); return; }
      const t = text(v);
      if (!t) return;
      if (CHOICES[f]) {
        const hit = choiceFor(f, t);
        if (!hit) offList.push({ record: String(record_no ?? rows.length + 1), field: f, value: t });
        (draft as Record<string, unknown>)[f] = (hit ?? t).slice(0, 120);
      } else (draft as Record<string, unknown>)[f] = t.slice(0, 4000);
    });
    if (!draft.foundation_name) { if (Object.keys(draft).length) skipped++; continue; }
    rows.push({ record_no, draft });
  }
  return { kind: 'tracker', sheet: g.sheet, rows, offList, skipped };
}

export type UploadParse = SolicitorListParse | TrackerParse;

/** Work out which of the two files this is and read it. */
export function parseUpload(buffer: Buffer): UploadParse {
  const wb = readWorkbook(buffer);
  const tracker = parseTracker(wb);
  if (tracker) return tracker;
  const list = parseSolicitorList(wb);
  if (list) return list;
  throw new Error('This file is neither a Raiser’s Edge solicitor list (it needs Name and Assigned to columns) nor a relationship tracker (it needs Foundation Name and Board Member columns).');
}

// ── Export ──────────────────────────────────────────────────────────────────

/** The tracker as a workbook in the original spreadsheet's layout. */
export function buildTrackerWorkbook(connections: Connection[], opts: { short: string; boardMembers: string[]; foundations: string[] }): Buffer {
  const wb = XLSX.utils.book_new();
  const header = SHEET_COLUMNS.map(c => (c.field === 'board_member' ? `${opts.short} Board Member` : c.header));
  const sorted = [...connections].sort((a, b) => a.record_no - b.record_no);
  const master = sorted.map(c => SHEET_COLUMNS.map(({ field }) => {
    if (field === 'updated_at') return c.updated_at ? new Date(c.updated_at) : null;
    if (field === 'last_review_date') return c.last_review_date ? new Date(`${c.last_review_date}T12:00:00Z`) : null;
    return (c as unknown as Record<string, unknown>)[field] ?? null;
  }));
  const ws = XLSX.utils.aoa_to_sheet([header, ...master], { cellDates: true });
  ws['!cols'] = header.map(h => ({ wch: Math.min(40, Math.max(12, h.length + 2)) }));
  XLSX.utils.book_append_sheet(wb, ws, 'Relationship_Master');

  const packets = sorted.filter(c => !CLOSED_STAGES.has(c.stage ?? ''))
    .sort((a, b) => (a.board_member ?? '').localeCompare(b.board_member ?? '') || a.foundation_name.localeCompare(b.foundation_name))
    .map(c => [c.board_member, c.foundation_name, c.foundation_contact, c.connector, c.relationship_type, c.strength, c.next_action]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Board Member', 'Foundation', 'Foundation Contact', 'Connector', 'Relationship', 'Strength', 'Next Action'], ...packets]), 'Prospect_Packets');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Board Member'], ...opts.boardMembers.map(n => [n])]), 'Board_Members');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Foundation'], ...opts.foundations.map(n => [n])]), 'Foundations');
  const lists = [RELATIONSHIP_TYPES, STRENGTHS, VERIFIED, SOURCES, PRIORITIES, STAGES, ROLES] as readonly (readonly string[])[];
  const depth = Math.max(...lists.map(l => l.length));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Relationship Type', 'Connection Strength', 'Verified', 'Verification Source', 'Foundation Priority', 'Current Stage', 'Contact Role'],
    ...Array.from({ length: depth }, (_, i) => lists.map(l => l[i] ?? null)),
  ]), 'Dropdowns');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
