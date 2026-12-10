'use client';

// One tracker row, opened beside the list: the path at the top, then the
// connection, the evidence and the plan, in the spreadsheet's fields. New rows
// (from scratch or from a suggestion) open here too, so nothing is saved until
// the person has looked at it.

import { useEffect, useMemo, useState } from 'react';
import { X, Trash2, Loader2 } from 'lucide-react';
import { SERIF } from '@/components/connections/intel/shared';
import { roleFor } from '@/lib/board-mapping/match';
import { RELATIONSHIP_TYPES, STRENGTHS, VERIFIED, SOURCES, PRIORITIES, STAGES, ROLES, type Connection, type ConnectionDraft, type EditableField } from '@/lib/board-mapping/vocab';
import type { BoardMappingState } from '@/lib/board-mapping/store';
import { StackChain, Field, Choice, say, strengthTone } from './parts';

export interface DrawerTarget { connection?: Connection; draft?: ConnectionDraft; suggestionKey?: string | null; title?: string }

interface Props {
  target: DrawerTarget;
  state: Pick<BoardMappingState, 'foundations' | 'boardMembers'>;
  team: string[];
  readOnly?: boolean;
  onClose: () => void;
  onSaved: (c: Connection, isNew: boolean) => void;
  onDeleted: (id: string) => void;
}

const FIELDS_OF = (c: Connection): ConnectionDraft => ({
  foundation_name: c.foundation_name, foundation_contact: c.foundation_contact, contact_role: c.contact_role, board_member: c.board_member,
  board_member_person_id: c.board_member_person_id, connector: c.connector, connector_spouse: c.connector_spouse, solicitee_id: c.solicitee_id,
  relationship_type: c.relationship_type, relationship_description: c.relationship_description, strength: c.strength, verified: c.verified,
  verification_source: c.verification_source, source_details: c.source_details, ask_amount: c.ask_amount, priority: c.priority, stage: c.stage,
  next_action: c.next_action, action_owner: c.action_owner, last_review_date: c.last_review_date, status_notes: c.status_notes,
});
const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null) || String(a ?? '') === String(b ?? '');
const today = () => new Date().toISOString().slice(0, 10);

export function ConnectionDrawer({ target, state, team, readOnly, onClose, onSaved, onDeleted }: Props) {
  const existing = target.connection ?? null;
  const start = useMemo<ConnectionDraft>(() => (existing ? FIELDS_OF(existing) : { stage: 'Research', ...target.draft }), [existing, target.draft]);
  const [form, setForm] = useState<ConnectionDraft>(start);
  const [ask, setAsk] = useState(start.ask_amount != null ? String(start.ask_amount) : '');
  const [busy, setBusy] = useState<'' | 'save' | 'delete'>('');
  const [error, setError] = useState('');

  const askNumber = ask.trim() === '' ? null : Number(ask.replace(/[$,\s]/g, ''));
  const askBad = askNumber !== null && (!Number.isFinite(askNumber) || askNumber < 0);
  const current: ConnectionDraft = { ...form, ask_amount: askBad ? form.ask_amount : askNumber };
  const changed = (Object.keys(current) as EditableField[]).filter(k => !same(current[k], start[k]));
  const dirty = !existing || changed.length > 0;
  const canSave = !readOnly && !!current.foundation_name?.trim() && !askBad && dirty && !busy;

  const set = <K extends EditableField>(k: K, v: ConnectionDraft[K]) => setForm(f => ({ ...f, [k]: v }));
  const foundation = state.foundations.find(f => f.name.toLowerCase() === (form.foundation_name ?? '').trim().toLowerCase());
  const contacts = foundation?.contacts ?? [];
  const members = state.boardMembers.filter(b => b.current);

  const close = () => { if (existing && changed.length && !readOnly && !window.confirm('Discard your changes?')) return; onClose(); };

  async function save() {
    if (!canSave) return;
    setBusy('save'); setError('');
    try {
      const body = existing ? { id: existing.id, ...Object.fromEntries(changed.map(k => [k, current[k] ?? null])) } : { ...current, suggestionKey: target.suggestionKey ?? undefined };
      const res = await fetch('/api/board-mapping', { method: existing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(b.error ?? 'Could not save');
      onSaved(b.connection as Connection, !existing);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); setBusy(''); }
  }
  async function remove() {
    if (!existing || readOnly || !window.confirm(`Remove record ${existing.record_no} (${existing.foundation_name}) from the tracker?`)) return;
    setBusy('delete'); setError('');
    const res = await fetch(`/api/board-mapping?id=${encodeURIComponent(existing.id)}`, { method: 'DELETE' });
    if (res.ok) onDeleted(existing.id); else { setError('Could not remove it'); setBusy(''); }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const text = (k: EditableField, props: { placeholder?: string; list?: string; onPick?: (v: string) => void } = {}) => (
    <input value={(form[k] as string | null) ?? ''} disabled={readOnly} placeholder={props.placeholder} list={props.list}
      onChange={e => { set(k, e.target.value as never); props.onPick?.(e.target.value); }} />
  );
  const select = (k: EditableField, options: readonly string[], empty = 'Not set') => {
    const v = (form[k] as string | null) ?? '';
    return (
      <select value={v} disabled={readOnly} onChange={e => set(k, (e.target.value || null) as never)}>
        <option value="">{empty}</option>
        {v && !options.includes(v) ? <option value={v}>{v}</option> : null}
        {options.map(o => <option key={o} value={o}>{say(o)}</option>)}
      </select>
    );
  };
  const area = (k: EditableField, placeholder?: string, rows = 3) => (
    <textarea rows={rows} value={(form[k] as string | null) ?? ''} disabled={readOnly} placeholder={placeholder} onChange={e => set(k, e.target.value as never)} />
  );

  return (
    <>
      <div onClick={close} style={{ position: 'fixed', inset: 0, zIndex: 61, background: 'rgba(11,18,32,.12)' }} aria-hidden />
      <aside className="ni-peek" style={{ zIndex: 62 }} role="dialog" aria-modal="true" aria-label={existing ? `Record ${existing.record_no}` : 'New connection'}>
        <header style={{ padding: '18px 22px 14px', display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h2 style={{ margin: 0, fontFamily: SERIF, fontWeight: 400, fontSize: 26, lineHeight: 1.15 }}>{form.foundation_name?.trim() || target.title || 'New connection'}</h2>
              <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-tertiary)' }}>
                {existing ? <>Record <span style={{ fontFamily: 'var(--font-mono)' }}>{existing.record_no}</span> · updated {new Date(existing.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}{existing.updated_by ? ` by ${existing.updated_by.split('@')[0]}` : ''}</> : target.suggestionKey ? 'From a suggestion. Check the details, then add it to the tracker.' : 'Not saved yet'}
              </p>
            </div>
            <button type="button" className="ni-ghost" onClick={close} aria-label="Close" style={{ width: 32, padding: 0, justifyContent: 'center' }}><X style={{ width: 14, height: 14 }} /></button>
          </div>
          <div style={{ padding: '12px 14px', borderRadius: 'var(--radius)', background: 'var(--bg-page)', border: '1px solid var(--border-hairline)' }}>
            <StackChain size={26} nodes={[
              { name: form.board_member?.trim() || 'Board member', sub: 'Board member', own: true },
              ...(form.connector?.trim() ? [{ name: form.connector.trim(), sub: form.connector_spouse?.trim() ? `with ${form.connector_spouse.trim()}` : 'Connector' }] : []),
              { name: form.foundation_contact?.trim() || 'Foundation contact', sub: form.contact_role ? say(form.contact_role) : 'Foundation contact' },
            ]} />
            {form.relationship_type ? <div style={{ marginTop: 8 }}><i className="fd-tag">{say(form.relationship_type)}</i></div> : null}
          </div>
        </header>

        <div style={{ flex: 1, overflowY: 'auto' }}>
          <section className="bm-section">
            <h3>The connection</h3>
            <div className="bm-grid2">
              <Field label="Foundation" span>{text('foundation_name', { list: 'bm-foundations', placeholder: 'Start typing a foundation' })}</Field>
              <Field label="Foundation contact">{text('foundation_contact', { list: 'bm-contacts', placeholder: contacts.length ? 'Pick from the board or type' : 'Name', onPick: v => { const c = contacts.find(x => x.name === v); if (c && !form.contact_role) set('contact_role', roleFor(c.title)); } })}</Field>
              <Field label="Contact role">{select('contact_role', ROLES)}</Field>
              <Field label="Board member">{text('board_member', { list: 'bm-members', placeholder: 'Who on the board', onPick: v => set('board_member_person_id', members.find(m => m.name.toLowerCase() === v.trim().toLowerCase())?.id ?? null) })}</Field>
              <Field label="Connector" hint="The person between them, if any">{text('connector', { placeholder: 'e.g. a solicitee' })}</Field>
              <Field label="Connector’s spouse">{text('connector_spouse')}</Field>
              <Field label="Relationship type">{select('relationship_type', RELATIONSHIP_TYPES)}</Field>
              <Field label="How they’re connected" span>{area('relationship_description', 'What links them, in a sentence or two')}</Field>
            </div>
          </section>

          <section className="bm-section">
            <h3>Evidence</h3>
            <Field label="Connection strength"><Choice value={form.strength} options={STRENGTHS} disabled={readOnly} onChange={v => set('strength', v)} dot={strengthTone} /></Field>
            <Field label="Verified"><Choice value={form.verified} options={VERIFIED} disabled={readOnly} onChange={v => set('verified', v)} /></Field>
            <div className="bm-grid2">
              <Field label="Verification source">{select('verification_source', SOURCES)}</Field>
              <Field label="Source details" span>{area('source_details', 'Where it’s written down: an obituary, a 990, a link', 2)}</Field>
            </div>
          </section>

          <section className="bm-section">
            <h3>Plan</h3>
            <div className="bm-grid2">
              <Field label="Potential ask" hint={askBad ? <span style={{ color: 'var(--critical)' }}>Enter a dollar amount</span> : undefined}>
                <input inputMode="decimal" value={ask} disabled={readOnly} placeholder="$0" style={{ fontFamily: 'var(--font-mono)' }} onChange={e => setAsk(e.target.value)} />
              </Field>
              <Field label="Current stage">{select('stage', STAGES)}</Field>
            </div>
            <Field label="Foundation priority"><Choice value={form.priority} options={PRIORITIES} disabled={readOnly} onChange={v => set('priority', v)} /></Field>
            <div className="bm-grid2">
              <Field label="Next action" span>{text('next_action', { placeholder: 'e.g. Discuss intro strategy with the board member' })}</Field>
              <Field label="Action owner">{text('action_owner', { list: 'bm-team', placeholder: 'Who does it' })}</Field>
              <Field label="Last review date">
                <span style={{ display: 'flex', gap: 6 }}>
                  <input type="date" value={form.last_review_date ?? ''} disabled={readOnly} onChange={e => set('last_review_date', e.target.value || null)} />
                  {!readOnly && <button type="button" className="ni-ghost" style={{ height: 34 }} onClick={() => set('last_review_date', today())}>Today</button>}
                </span>
              </Field>
              <Field label="Status notes" span>{area('status_notes')}</Field>
            </div>
          </section>
        </div>

        <footer style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 22px', borderTop: '1px solid var(--border-hairline)', background: 'var(--bg-surface)' }}>
          {existing && !readOnly && <button type="button" className="ni-ghost" onClick={remove} disabled={!!busy} style={{ color: 'var(--critical)' }}>{busy === 'delete' ? <Loader2 className="animate-spin" style={{ width: 13, height: 13 }} /> : <Trash2 style={{ width: 13, height: 13 }} />}Remove</button>}
          <span style={{ flex: 1, fontSize: 12, color: 'var(--critical)' }} role="alert">{error}</span>
          {readOnly ? <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>Read-only while viewing as someone else</span> : (
            <>
              <button type="button" className="ni-ghost" onClick={close}>Cancel</button>
              <button type="button" className="ni-primary" onClick={save} disabled={!canSave} style={{ opacity: canSave ? 1 : 0.5 }} title="Save (Ctrl+Enter)">
                {busy === 'save' && <Loader2 className="animate-spin" style={{ width: 13, height: 13 }} />}{existing ? 'Save changes' : 'Add to tracker'}
              </button>
            </>
          )}
        </footer>

        <datalist id="bm-foundations">{state.foundations.map(f => <option key={f.name} value={f.name} />)}</datalist>
        <datalist id="bm-contacts">{contacts.map(c => <option key={c.name} value={c.name}>{c.title ?? ''}</option>)}</datalist>
        <datalist id="bm-members">{members.map(m => <option key={m.id} value={m.name} />)}</datalist>
        <datalist id="bm-team">{team.map(n => <option key={n} value={n} />)}</datalist>
      </aside>
    </>
  );
}
