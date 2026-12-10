'use client';

// The four ways to look at the board mapping:
//   Tracker          every connection, the spreadsheet as a readable table
//   By foundation    each foundation's board, and who on ours reaches whom
//   By board member  each board member's prospect packet and solicitor list
//   To review        connections Fundir found, waiting for a yes or a no

import { useMemo, useState } from 'react';
import { Search, Check, Copy, Upload, Trash2, Plus, Sparkles, Users } from 'lucide-react';
import { MONO, SERIF, Avatar, OrgMark } from '@/components/connections/intel/shared';
import { foundationKey, KIND_LABEL, type Suggestion, type SuggestionKind } from '@/lib/board-mapping/match';
import { CLOSED_STAGES, STAGES, STRENGTHS, priorityRank, strengthRank, stageIndex, type Connection } from '@/lib/board-mapping/vocab';
import type { BoardMappingState } from '@/lib/board-mapping/store';
import { Chain, StackChain, StrengthMark, VerifiedMark, StageMark, PriorityTag, Money, say, dollars } from './parts';

const fmt = (iso: string | null | undefined) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const lower = (s: string | null | undefined) => (s ?? '').toLowerCase();

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <span style={{ position: 'relative', flex: '1 1 220px', maxWidth: 320 }}>
      <Search aria-hidden style={{ position: 'absolute', left: 10, top: 9, width: 14, height: 14, color: 'var(--text-tertiary)' }} />
      <input className="ni-input" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </span>
  );
}

function Empty({ icon, title, children }: { icon: React.ReactNode; title: string; children?: React.ReactNode }) {
  return (
    <div className="bm-card" style={{ padding: '36px 20px', display: 'grid', justifyItems: 'center', gap: 8, textAlign: 'center' }}>
      <span style={{ color: 'var(--text-tertiary)' }}>{icon}</span>
      <b style={{ fontSize: 14, fontWeight: 600 }}>{title}</b>
      {children ? <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 460, lineHeight: 1.5 }}>{children}</div> : null}
    </div>
  );
}

const chainOf = (c: Connection) => [
  { name: c.board_member || 'Board member', own: true },
  ...(c.connector ? [{ name: c.connector, sub: c.connector_spouse ? `with ${c.connector_spouse}` : null }] : []),
  { name: c.foundation_contact || 'Contact not set', sub: c.contact_role ? say(c.contact_role) : null },
];

// ── Tracker ─────────────────────────────────────────────────────────────────

type Sort = 'priority' | 'updated' | 'ask' | 'record';
export function TrackerView({ data, onOpen }: { data: BoardMappingState; onOpen: (c: Connection) => void }) {
  const [q, setQ] = useState('');
  const [member, setMember] = useState('');
  const [stage, setStage] = useState('open');
  const [strength, setStrength] = useState('');
  const [sort, setSort] = useState<Sort>('priority');
  const members = useMemo(() => [...new Set(data.connections.map(c => c.board_member).filter(Boolean) as string[])].sort(), [data.connections]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = data.connections.filter(c =>
      (!needle || [c.foundation_name, c.foundation_contact, c.board_member, c.connector, c.connector_spouse, c.next_action, c.action_owner].some(v => lower(v).includes(needle)))
      && (!member || c.board_member === member)
      && (stage === 'all' || (stage === 'open' ? !CLOSED_STAGES.has(c.stage ?? '') : stage === 'closed' ? CLOSED_STAGES.has(c.stage ?? '') : c.stage === stage))
      && (!strength || c.strength === strength));
    const by: Record<Sort, (a: Connection, b: Connection) => number> = {
      priority: (a, b) => priorityRank(a.priority) - priorityRank(b.priority) || strengthRank(a.strength) - strengthRank(b.strength) || a.foundation_name.localeCompare(b.foundation_name),
      updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
      ask: (a, b) => (b.ask_amount ?? -1) - (a.ask_amount ?? -1),
      record: (a, b) => a.record_no - b.record_no,
    };
    return out.sort(by[sort]);
  }, [data.connections, q, member, stage, strength, sort]);

  const filtered = q || member || stage !== 'open' || strength;
  return (
    <>
      <div className="bm-bar">
        <SearchBox value={q} onChange={setQ} placeholder="Search foundations and people" />
        <select className="ni-select" value={member} onChange={e => setMember(e.target.value)} aria-label="Board member"><option value="">All board members</option>{members.map(m => <option key={m}>{m}</option>)}</select>
        <select className="ni-select" value={stage} onChange={e => setStage(e.target.value)} aria-label="Stage">
          <option value="open">Open</option><option value="all">All stages</option><option value="closed">Awarded, declined or dormant</option>
          {STAGES.map(s => <option key={s} value={s}>{say(s)}</option>)}
        </select>
        <select className="ni-select" value={strength} onChange={e => setStrength(e.target.value)} aria-label="Strength"><option value="">Any strength</option>{STRENGTHS.map(s => <option key={s} value={s}>{say(s)}</option>)}</select>
        <span style={{ flex: 1 }} />
        <select className="ni-select" value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label="Sort">
          <option value="priority">Sort by priority</option><option value="updated">Recently updated</option><option value="ask">Largest ask</option><option value="record">Record number</option>
        </select>
      </div>
      {rows.length === 0 ? (
        <Empty icon={<Search style={{ width: 20, height: 20 }} />} title={filtered ? 'No connections match' : 'No open connections'}>{filtered ? 'Try clearing a filter.' : null}</Empty>
      ) : (
        <div className="bm-card" style={{ overflow: 'auto' }}>
          <table className="bm-table">
            <thead><tr>
              <th style={{ width: 44 }}>#</th><th>Foundation</th><th>Path</th><th data-bm-hide-sm>Evidence</th><th data-bm-hide-md>Stage</th>
              <th style={{ textAlign: 'right' }} data-bm-hide-sm>Ask</th><th data-bm-hide-md>Next action</th>
            </tr></thead>
            <tbody>
              {rows.map(c => (
                <tr key={c.id} className="ni-row" tabIndex={0} onClick={() => onOpen(c)} onKeyDown={e => { if (e.key === 'Enter') onOpen(c); }}>
                  <td style={{ fontFamily: MONO, color: 'var(--text-tertiary)', fontSize: 11.5 }}>{c.record_no}</td>
                  <td style={{ minWidth: 170 }}>
                    <div style={{ fontWeight: 500, fontSize: 13, marginBottom: 5 }}>{c.foundation_name}</div>
                    <PriorityTag value={c.priority} />
                  </td>
                  <td style={{ minWidth: 260 }}>
                    <StackChain nodes={chainOf(c)} />
                    {c.relationship_type ? <div style={{ marginTop: 6 }}><i className="fd-tag">{say(c.relationship_type)}</i></div> : null}
                  </td>
                  <td data-bm-hide-sm style={{ minWidth: 150 }}><div style={{ display: 'grid', gap: 6 }}><StrengthMark value={c.strength} /><VerifiedMark value={c.verified} source={c.verified === 'No' ? null : c.verification_source} /></div></td>
                  <td data-bm-hide-md><StageMark value={c.stage} /></td>
                  <td data-bm-hide-sm style={{ textAlign: 'right' }}><Money n={c.ask_amount} /></td>
                  <td data-bm-hide-md style={{ maxWidth: 260 }}>
                    {c.next_action ? <div className="bm-clamp" style={{ lineHeight: 1.45 }}>{c.next_action}</div> : <span style={{ color: 'var(--text-tertiary)' }}>None set</span>}
                    {(c.action_owner || c.last_review_date) && <div style={{ marginTop: 4, fontSize: 11.5, color: 'var(--text-tertiary)' }}>{[c.action_owner, c.last_review_date ? `reviewed ${fmt(c.last_review_date)}` : ''].filter(Boolean).join(' · ')}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ── By foundation ───────────────────────────────────────────────────────────

export function FoundationsView({ data, onOpen, onReview, onAdd, readOnly }: { data: BoardMappingState; onOpen: (c: Connection) => void; onReview: (foundation: string) => void; onAdd: (foundation: string, contact?: { name: string; title: string | null }) => void; readOnly?: boolean }) {
  const [q, setQ] = useState('');
  const [only, setOnly] = useState(false);
  const byFoundation = useMemo(() => {
    const m = new Map<string, Connection[]>();
    for (const c of data.connections) { const k = foundationKey(c.foundation_name); m.set(k, [...(m.get(k) ?? []), c]); }
    return m;
  }, [data.connections]);
  const pending = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of data.suggestions) { const k = foundationKey(s.foundation); m.set(k, (m.get(k) ?? 0) + 1); }
    return m;
  }, [data.suggestions]);
  const list = data.foundations
    .filter(f => f.cultivation || byFoundation.has(foundationKey(f.name)))
    .filter(f => !q.trim() || lower(f.name).includes(q.trim().toLowerCase()) || f.contacts.some(c => lower(c.name).includes(q.trim().toLowerCase())))
    .filter(f => !only || byFoundation.has(foundationKey(f.name)))
    .sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || Number(byFoundation.has(foundationKey(b.name))) - Number(byFoundation.has(foundationKey(a.name))) || a.name.localeCompare(b.name));
  const reached = data.foundations.filter(f => byFoundation.has(foundationKey(f.name))).length;

  return (
    <>
      <div className="bm-bar">
        <SearchBox value={q} onChange={setQ} placeholder="Search foundations and trustees" />
        <button type="button" className="ni-seg" aria-pressed={only} onClick={() => setOnly(v => !v)}>With a connection <i>{reached}</i></button>
      </div>
      {list.length === 0 ? <Empty icon={<Search style={{ width: 20, height: 20 }} />} title="No foundations match" /> : (
        <div className="bm-cards">
          {list.map(f => {
            const k = foundationKey(f.name);
            const conns = byFoundation.get(k) ?? [];
            const open = conns.filter(c => !CLOSED_STAGES.has(c.stage ?? ''));
            const ask = open.reduce((s, c) => s + (c.ask_amount ?? 0), 0);
            const toReview = pending.get(k) ?? 0;
            const reachOf = (name: string) => conns.filter(c => lower(c.foundation_contact) === lower(name));
            const named = new Set(f.contacts.map(c => lower(c.name)));
            const offRoster = conns.filter(c => !c.foundation_contact || !named.has(lower(c.foundation_contact)));
            return (
              <article key={f.name} className="bm-card ni-rise" style={{ display: 'flex', flexDirection: 'column' }}>
                <header style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '14px 16px 12px', borderBottom: '1px solid var(--border-hairline)' }}>
                  <OrgMark name={f.name} size={34} accent={conns.length > 0} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.3 }}>{f.name}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 5, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                      <PriorityTag value={f.priority} />
                      <span>{conns.length ? `${conns.length} connection${conns.length === 1 ? '' : 's'}` : 'No connection yet'}</span>
                      {ask > 0 && <span>· <Money n={ask} style={{ fontSize: 11.5 }} /> in open asks</span>}
                    </div>
                  </div>
                  {!readOnly && <button type="button" className="ni-ghost" style={{ height: 28, fontSize: 11.5 }} onClick={() => onAdd(f.name)}><Plus style={{ width: 12, height: 12 }} />Add</button>}
                </header>
                <div style={{ padding: '6px 0', flex: 1 }}>
                  {f.contacts.length === 0 && offRoster.length === 0 && <p style={{ margin: '10px 16px', fontSize: 12.5, color: 'var(--text-tertiary)' }}>No board roster on file for this foundation.</p>}
                  {f.contacts.map(person => {
                    const reach = reachOf(person.name);
                    return (
                      <div key={person.name} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.3fr)', gap: 10, alignItems: 'center', padding: '7px 16px', opacity: reach.length ? 1 : 0.62 }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <Avatar name={person.name} size={24} />
                          <span style={{ minWidth: 0 }}>
                            <span style={{ display: 'block', fontSize: 12.5, fontWeight: reach.length ? 500 : 400, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{person.name}</span>
                            {person.title && <span style={{ display: 'block', fontSize: 11, color: 'var(--text-tertiary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{person.title}</span>}
                          </span>
                        </span>
                        <span style={{ display: 'grid', gap: 4, justifyItems: 'start', minWidth: 0 }}>
                          {reach.map(c => <ReachChip key={c.id} c={c} onOpen={onOpen} />)}
                          {!reach.length && !readOnly && <button type="button" onClick={() => onAdd(f.name, person)} style={{ border: 'none', background: 'none', padding: 0, font: 'inherit', fontSize: 11.5, color: 'var(--text-tertiary)', cursor: 'pointer' }}>+ Record a connection</button>}
                        </span>
                      </div>
                    );
                  })}
                  {offRoster.map(c => (
                    <div key={c.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.3fr)', gap: 10, alignItems: 'center', padding: '7px 16px' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <Avatar name={c.foundation_contact || '?'} size={24} />
                        <span style={{ fontSize: 12.5, fontWeight: 500 }}>{c.foundation_contact || 'Contact not set'}</span>
                      </span>
                      <ReachChip c={c} onOpen={onOpen} />
                    </div>
                  ))}
                </div>
                {toReview > 0 && (
                  <button type="button" onClick={() => onReview(f.name)} style={{ display: 'flex', alignItems: 'center', gap: 7, border: 'none', borderTop: '1px solid var(--border-hairline)', background: 'var(--accent-tint)', color: 'var(--accent)', font: 'inherit', fontSize: 12, padding: '9px 16px', cursor: 'pointer', borderRadius: '0 0 var(--radius) var(--radius)', textAlign: 'left' }}>
                    <Sparkles style={{ width: 13, height: 13 }} />{toReview} possible connection{toReview === 1 ? '' : 's'} to review
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

function ReachChip({ c, onOpen }: { c: Connection; onOpen: (c: Connection) => void }) {
  return (
    <button type="button" onClick={() => onOpen(c)} title="Open this connection"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, maxWidth: '100%', border: '1px solid var(--border-hairline)', background: 'var(--bg-surface)', borderRadius: 999, padding: '2px 9px 2px 3px', font: 'inherit', fontSize: 11.5, color: 'var(--text-primary)', cursor: 'pointer' }}>
      <Avatar name={c.board_member || '?'} size={18} own />
      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.board_member || 'Board member'}{c.connector ? <span style={{ color: 'var(--text-tertiary)' }}> via {c.connector}</span> : null}</span>
      <span aria-hidden style={{ width: 6, height: 6, borderRadius: 3, flex: 'none', background: c.strength === 'High' ? 'var(--accent)' : c.strength === 'Medium' ? '#5B7383' : c.strength === 'Low' ? '#9C7A2A' : 'transparent', border: '1px solid var(--border-strong)' }} />
    </button>
  );
}

// ── By board member ─────────────────────────────────────────────────────────

export function packetText(member: string, conns: Connection[]): string {
  const open = conns.filter(c => !CLOSED_STAGES.has(c.stage ?? '')).sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || a.foundation_name.localeCompare(b.foundation_name));
  const lines = [`${member}: foundation connections (${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })})`, ''];
  for (const c of open) {
    lines.push(`${c.foundation_name}${c.priority ? ` (${say(c.priority)})` : ''}`);
    if (c.foundation_contact) lines.push(`  ${c.foundation_contact}${c.contact_role ? `, ${say(c.contact_role)}` : ''}`);
    const how = [c.connector ? `Through ${c.connector}` : 'Direct', c.relationship_type ? say(c.relationship_type).toLowerCase() : '', c.strength ? `strength ${say(c.strength).toLowerCase()}` : ''].filter(Boolean).join(', ');
    lines.push(`  ${how}`);
    if (c.next_action) lines.push(`  Next: ${c.next_action}`);
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function MembersView({ data, onOpen, onUpload, onRemoveList, onReview, onCopied, readOnly }: {
  data: BoardMappingState; onOpen: (c: Connection) => void; onUpload: (memberId: string) => void; onRemoveList: (id: string, name: string) => void;
  onReview: (member: string) => void; onCopied: (text: string) => void; readOnly?: boolean;
}) {
  const [q, setQ] = useState('');
  const [everyone, setEveryone] = useState(false);
  const cards = data.boardMembers.filter(b => b.current).map(b => {
    const conns = data.connections.filter(c => c.board_member_person_id === b.id || (!c.board_member_person_id && lower(c.board_member) === lower(b.name)));
    const list = data.lists.find(l => l.solicitor_person_id === b.id) ?? null;
    const toReview = data.suggestions.filter(s => s.board_member.person_id === b.id).length;
    return { b, conns, list, toReview, active: conns.length > 0 || !!list || toReview > 0 };
  });
  const shown = cards.filter(c => (everyone || c.active) && (!q.trim() || lower(c.b.name).includes(q.trim().toLowerCase())))
    .sort((a, b) => b.conns.length - a.conns.length || Number(!!b.list) - Number(!!a.list) || a.b.name.localeCompare(b.b.name));
  const idle = cards.filter(c => !c.active).length;

  return (
    <>
      <div className="bm-bar">
        <SearchBox value={q} onChange={setQ} placeholder="Search board members" />
        {idle > 0 && <button type="button" className="ni-seg" aria-pressed={everyone} onClick={() => setEveryone(v => !v)}>Include members with nothing yet <i>{idle}</i></button>}
      </div>
      {shown.length === 0 ? (
        <Empty icon={<Users style={{ width: 20, height: 20 }} />} title="No board members with connections yet">Upload a board member’s solicitor list, or add a connection, and their packet appears here.</Empty>
      ) : (
        <div className="bm-cards">
          {shown.map(({ b, conns, list, toReview }) => {
            const open = conns.filter(c => !CLOSED_STAGES.has(c.stage ?? '')).sort((x, y) => priorityRank(x.priority) - priorityRank(y.priority) || stageIndex(y.stage) - stageIndex(x.stage));
            const ask = open.reduce((s, c) => s + (c.ask_amount ?? 0), 0);
            return (
              <article key={b.id} className="bm-card ni-rise">
                <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', borderBottom: '1px solid var(--border-hairline)' }}>
                  <Avatar name={b.name} size={36} own />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontFamily: SERIF, fontSize: 20, lineHeight: 1.15 }}>{b.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', marginTop: 3 }}>
                      {open.length} open connection{open.length === 1 ? '' : 's'}{ask > 0 ? <> · <Money n={ask} style={{ fontSize: 11.5 }} /> in asks</> : null}
                    </div>
                  </div>
                  {open.length > 0 && <button type="button" className="ni-ghost" style={{ height: 28, fontSize: 11.5 }} onClick={() => onCopied(packetText(b.name, conns))} title="Copy this packet as text, to paste into an email"><Copy style={{ width: 12, height: 12 }} />Copy packet</button>}
                </header>
                {open.length > 0 ? (
                  <ul style={{ listStyle: 'none', margin: 0, padding: '4px 0' }}>
                    {open.map(c => (
                      <li key={c.id}>
                        <button type="button" className="ni-row" onClick={() => onOpen(c)} style={{ width: '100%', display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 10, alignItems: 'center', textAlign: 'left', border: 'none', background: 'none', font: 'inherit', color: 'inherit', padding: '8px 16px' }}>
                          <span style={{ minWidth: 0 }}>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 500 }}>{c.foundation_name}<PriorityTag value={c.priority} /></span>
                            <span style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {c.foundation_contact || 'Contact not set'}{c.contact_role ? `, ${say(c.contact_role)}` : ''} · {c.connector ? `through ${c.connector}` : 'direct'}{c.relationship_type ? ` (${say(c.relationship_type).toLowerCase()})` : ''}
                            </span>
                            {c.next_action && <span style={{ display: 'block', fontSize: 11.5, color: 'var(--text-tertiary)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Next: {c.next_action}</span>}
                          </span>
                          <span style={{ display: 'grid', justifyItems: 'end', gap: 4 }}><StrengthMark value={c.strength} /><StageMark value={c.stage} compact /></span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : <p style={{ margin: '12px 16px', fontSize: 12.5, color: 'var(--text-tertiary)' }}>No open connections yet.</p>}
                <footer style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '10px 16px', borderTop: '1px solid var(--border-hairline)', background: 'var(--bg-page)', borderRadius: '0 0 var(--radius) var(--radius)', fontSize: 12, color: 'var(--text-secondary)' }}>
                  <span style={{ flex: 1, minWidth: 180 }}>
                    {list ? <>Solicitor list: <span style={{ fontFamily: MONO }}>{list.constituents}</span> people, uploaded {fmt(list.imported_at)}</> : 'No solicitor list uploaded'}
                  </span>
                  {toReview > 0 && <button type="button" className="ni-ghost" style={{ height: 26, fontSize: 11.5, color: 'var(--accent)' }} onClick={() => onReview(b.name)}><Sparkles style={{ width: 12, height: 12 }} />{toReview} to review</button>}
                  {!readOnly && <button type="button" className="ni-ghost" style={{ height: 26, fontSize: 11.5 }} onClick={() => onUpload(b.id)}><Upload style={{ width: 12, height: 12 }} />{list ? 'Replace list' : 'Upload list'}</button>}
                  {!readOnly && list && <button type="button" className="ni-ghost" style={{ height: 26, width: 26, padding: 0, justifyContent: 'center' }} aria-label={`Remove ${b.name}’s solicitor list`} title="Remove this solicitor list" onClick={() => onRemoveList(list.id, b.name)}><Trash2 style={{ width: 12, height: 12 }} /></button>}
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

// ── To review ───────────────────────────────────────────────────────────────

const likelihood = (score: number) => (score >= 70 ? { label: 'Strong lead', tone: 'var(--accent)' } : score >= 50 ? { label: 'Worth a look', tone: '#5B7383' } : { label: 'Long shot', tone: '#9C7A2A' });
const KINDS: Array<SuggestionKind | ''> = ['', 'same_person', 'family', 'employer', 'mentioned'];

export function ReviewView({ data, member, foundation, onFilter, onAccept, onDismiss, onRestoreAll, readOnly }: {
  data: BoardMappingState; member: string; foundation: string; onFilter: (patch: { member?: string; foundation?: string }) => void;
  onAccept: (s: Suggestion) => void; onDismiss: (s: Suggestion) => void; onRestoreAll: () => void; readOnly?: boolean;
}) {
  const [kind, setKind] = useState<SuggestionKind | ''>('');
  const members = [...new Set(data.suggestions.map(s => s.board_member.name))].sort();
  const base = data.suggestions.filter(s => (!member || s.board_member.name === member) && (!foundation || foundationKey(s.foundation) === foundationKey(foundation)));
  const list = base.filter(s => !kind || s.kind === kind);
  const count = (k: SuggestionKind | '') => base.filter(s => !k || s.kind === k).length;

  if (!data.suggestions.length) {
    return (
      <div style={{ marginTop: 16 }}>
        <Empty icon={<Check style={{ width: 20, height: 20 }} />} title={data.lists.length ? 'Nothing left to review' : 'No suggestions yet'}>
          {data.lists.length ? 'Every suggestion has been added to the tracker or marked not a match. New ones appear when a solicitor list or the cultivation list changes.' : 'Upload a board member’s Raiser’s Edge solicitor list. Fundir compares everyone on it with the boards of the foundations on your cultivation list.'}
          {data.dismissed > 0 && !readOnly && <div style={{ marginTop: 10 }}><button type="button" className="ni-ghost" style={{ height: 28, fontSize: 11.5, margin: '0 auto' }} onClick={onRestoreAll}>Show the {data.dismissed} marked not a match</button></div>}
        </Empty>
      </div>
    );
  }
  return (
    <>
      <div className="bm-bar">
        {KINDS.map(k => <button key={k || 'all'} type="button" className="ni-seg" aria-pressed={kind === k} onClick={() => setKind(k)}>{k ? KIND_LABEL[k] : 'All'} <i>{count(k)}</i></button>)}
        <span style={{ flex: 1 }} />
        <select className="ni-select" value={member} onChange={e => onFilter({ member: e.target.value })} aria-label="Board member"><option value="">All board members</option>{members.map(m => <option key={m}>{m}</option>)}</select>
        {foundation && <button type="button" className="ni-seg" aria-pressed onClick={() => onFilter({ foundation: '' })}>{foundation} <i>×</i></button>}
      </div>
      <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
        Each is a lead to check, not a confirmed tie. Adding one opens it so you can set the type and evidence; it starts as unverified.
      </p>
      {list.length === 0 ? <Empty icon={<Search style={{ width: 20, height: 20 }} />} title="None of this kind" /> : (
        <div style={{ display: 'grid', gap: 10 }}>
          {list.map(s => {
            const l = likelihood(s.score);
            const where = [s.candidate.city, s.candidate.state].filter(Boolean).join(', ');
            return (
              <article key={s.key} className="bm-card ni-rise bm-sug">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 500, color: l.tone }}><span aria-hidden style={{ width: 7, height: 7, borderRadius: 4, background: l.tone }} />{l.label}</span>
                    <i className="fd-tag">{KIND_LABEL[s.kind]}</i>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>{s.foundation}</span>
                  </div>
                  {s.candidate.kind === 'board' && s.kind === 'same_person' ? (
                    <Chain size={26} relation="On its board?" nodes={[{ name: s.board_member.name, sub: 'Board member', own: true }, { name: s.foundation, sub: s.contact?.title ? `Lists this name as ${s.contact.title.toLowerCase()}` : 'Foundation' }]} />
                  ) : (
                    <Chain size={26} relation={s.kind === 'family' ? 'Family?' : s.kind === 'same_person' ? 'Same person?' : s.kind === 'employer' ? 'Employer' : null} nodes={[
                      { name: s.board_member.name, sub: 'Board member', own: true },
                      ...(s.candidate.kind === 'solicitee' ? [{ name: s.candidate.name, sub: [where, s.candidate.lifetime_giving ? `gave ${dollars(s.candidate.lifetime_giving)}` : ''].filter(Boolean).join(' · ') || 'On their solicitor list' }] : []),
                      ...(s.contact ? [{ name: s.contact.name, sub: s.contact.title ?? 'Trustee' }] : [{ name: s.foundation, sub: 'Foundation' }]),
                    ]} />
                  )}
                  <ul className="bm-why">{s.reasons.map(r => <li key={r}><Check style={{ width: 12, height: 12 }} aria-hidden />{r}</li>)}</ul>
                  {s.others.length > 0 && <p style={{ margin: '8px 0 0', fontSize: 11.5, color: 'var(--text-tertiary)' }}>Also on the board: {s.others.map(o => o.name).join(', ')}</p>}
                </div>
                {!readOnly && (
                  <div className="bm-sug-actions">
                    <button type="button" className="ni-primary" onClick={() => onAccept(s)}><Plus style={{ width: 13, height: 13 }} />Add to tracker</button>
                    <button type="button" className="ni-ghost" onClick={() => onDismiss(s)}>Not a match</button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {data.dismissed > 0 && !readOnly && <p style={{ margin: '14px 0 0', fontSize: 12, color: 'var(--text-tertiary)' }}>{data.dismissed} marked not a match are hidden. <button type="button" onClick={onRestoreAll} style={{ border: 'none', background: 'none', padding: 0, font: 'inherit', color: 'var(--accent)', cursor: 'pointer' }}>Show them again</button></p>}
    </>
  );
}
