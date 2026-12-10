'use client';

// Board mapping: the team's foundation relationship tracker, inside Fundir.
// Upload each board member's Raiser's Edge solicitor list; Fundir compares
// everyone on it with the boards of the foundations on the cultivation list
// and lists what it finds for review. Accepted connections live in a tracker
// with the spreadsheet's fields, readable by foundation and by board member,
// and export back to the same spreadsheet.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Upload, Download, Plus, Loader2 } from 'lucide-react';
import type { BoardMappingState } from '@/lib/board-mapping/store';
import type { Suggestion } from '@/lib/board-mapping/match';
import { roleFor } from '@/lib/board-mapping/match';
import { CLOSED_STAGES, type Connection } from '@/lib/board-mapping/vocab';
import { CSS, Money } from './parts';
import { ConnectionDrawer, type DrawerTarget } from './connection-drawer';
import { UploadPanel, type UploadResult } from './upload-panel';
import { TrackerView, FoundationsView, MembersView, ReviewView } from './views';

export type MappingView = 'tracker' | 'foundations' | 'members' | 'review';
const VIEWS: Array<{ key: MappingView; label: string }> = [
  { key: 'tracker', label: 'Tracker' }, { key: 'foundations', label: 'By foundation' }, { key: 'members', label: 'By board member' }, { key: 'review', label: 'To review' },
];

interface Toast { text: string; undo?: () => void }

export function BoardMappingView({ view, onView, team, readOnly, initial }: { view: string | null; onView: (v: MappingView) => void; team: string[]; readOnly?: boolean; /** Specimen data for the design lab; skips loading. */ initial?: BoardMappingState }) {
  const [data, setData] = useState<BoardMappingState | null>(initial ?? null);
  const [error, setError] = useState('');
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);
  const [upload, setUpload] = useState<{ member: string | null } | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [filter, setFilter] = useState<{ member: string; foundation: string }>({ member: '', foundation: '' });

  useEffect(() => {
    if (initial) return;
    let alive = true;
    fetch('/api/board-mapping').then(r => r.json()).then(b => { if (!alive) return; if (b.error) setError(b.error); else setData(b as BoardMappingState); })
      .catch(() => { if (alive) setError('Could not load the board mapping'); });
    return () => { alive = false; };
  }, [initial]);
  const reload = useCallback(async () => {
    if (initial) return;
    try { const b = await fetch('/api/board-mapping').then(r => r.json()); if (!b.error) setData(b as BoardMappingState); } catch { /* keep what is shown */ }
  }, [initial]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.undo ? 7000 : 3800); return () => clearTimeout(t); }, [toast]);

  const active: MappingView = (VIEWS.find(v => v.key === view)?.key) ?? (data && !data.connections.length && data.suggestions.length ? 'review' : 'tracker');

  const kpis = useMemo(() => {
    if (!data) return null;
    const open = data.connections.filter(c => !CLOSED_STAGES.has(c.stage ?? ''));
    const reached = new Set(data.connections.map(c => c.foundation_name.toLowerCase())).size;
    const onList = data.foundations.filter(f => f.cultivation).length;
    const members = new Set(data.connections.map(c => (c.board_member ?? '').toLowerCase()).filter(Boolean)).size;
    return {
      connections: data.connections.length, open: open.length, verified: data.connections.filter(c => c.verified === 'Yes').length,
      reached, onList, members, lists: data.lists.length,
      ask: open.reduce((s, c) => s + (c.ask_amount ?? 0), 0), review: data.suggestions.length,
    };
  }, [data]);

  const openConnection = (c: Connection) => setDrawer({ connection: c });
  const addBlank = (foundation?: string, contact?: { name: string; title: string | null }) => setDrawer({ draft: { foundation_name: foundation, foundation_contact: contact?.name ?? null, contact_role: roleFor(contact?.title) ?? null, priority: data?.foundations.find(f => f.name === foundation)?.priority ?? null } });
  const accept = (s: Suggestion) => setDrawer({ draft: s.draft, suggestionKey: s.key, title: s.foundation });

  async function dismiss(s: Suggestion, dismissed = true) {
    if (data && dismissed) setData({ ...data, suggestions: data.suggestions.filter(x => x.key !== s.key), dismissed: data.dismissed + 1 });
    const res = await fetch('/api/board-mapping', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: s.key, dismissed }) }).catch(() => null);
    if (!res?.ok) { setToast({ text: 'Could not save that; try again' }); void reload(); return; }
    if (dismissed) setToast({ text: `Marked not a match: ${s.candidate.name} and ${s.foundation}`, undo: () => { void dismiss(s, false); } });
    else void reload();
  }
  async function restoreAll() {
    const res = await fetch('/api/board-mapping', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ all: true, dismissed: false }) }).catch(() => null);
    if (res?.ok) { await reload(); setToast({ text: 'Hidden suggestions are back' }); }
  }
  async function removeList(id: string, name: string) {
    if (!window.confirm(`Remove ${name}’s solicitor list? The people on it are deleted from Fundir; tracker rows stay.`)) return;
    const res = await fetch(`/api/board-mapping/import?list=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
    if (res?.ok) { await reload(); setToast({ text: `Removed ${name}’s solicitor list` }); } else setToast({ text: 'Could not remove the list' });
  }
  async function uploaded(r: UploadResult) {
    setUpload(null);
    await reload();
    if (r.kind === 'tracker') { setToast({ text: `Imported ${r.added ?? 0} new and ${r.updated ?? 0} updated rows` }); onView('tracker'); return; }
    setFilter({ member: r.memberName ?? '', foundation: '' });
    setToast({ text: `Saved ${r.constituents ?? 0} people for ${r.memberName}${r.removed ? `; ${r.removed} no longer on the list were removed` : ''}` });
    onView('review');
  }
  async function saved(c: Connection, isNew: boolean) {
    setDrawer(null);
    if (isNew) { await reload(); setToast({ text: `Added record ${c.record_no}: ${c.foundation_name}` }); }
    else { setData(d => (d ? { ...d, connections: d.connections.map(x => (x.id === c.id ? c : x)) } : d)); setToast({ text: 'Saved' }); }
  }
  async function deleted() {
    setDrawer(null);
    await reload();
    setToast({ text: 'Removed from the tracker' });
  }
  async function copied(text: string) {
    try { await navigator.clipboard.writeText(text); setToast({ text: 'Packet copied; paste it into an email' }); } catch { setToast({ text: 'Your browser blocked copying' }); }
  }

  return (
    <div className="bm-root">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="bm-head">
        <div>
          <h2 className="bm-title">Board mapping</h2>
          <p className="bm-sub">Which board members can reach which foundations, through whom, and what happens next.</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} className="bm-noprint">
          {!readOnly && <button type="button" className="ni-ghost" onClick={() => setUpload({ member: null })}><Upload style={{ width: 13, height: 13 }} />Upload a list</button>}
          <a className="ni-ghost" href="/api/board-mapping/export" style={{ textDecoration: 'none' }} title="Download the tracker as a spreadsheet in the original layout"><Download style={{ width: 13, height: 13 }} />Export</a>
          {!readOnly && <button type="button" className="ni-primary" onClick={() => addBlank()}><Plus style={{ width: 13, height: 13 }} />Add connection</button>}
        </div>
      </div>

      {error && <div role="alert" className="bm-card" style={{ padding: 16, color: 'var(--critical)', fontSize: 13 }}>{error}</div>}
      {!data && !error && <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '40px 0', color: 'var(--text-tertiary)', fontSize: 13 }}><Loader2 className="animate-spin" style={{ width: 14, height: 14 }} />Loading</div>}

      {data && kpis && (
        <>
          <div className="fd-stats" style={{ marginTop: 6 }}>
            <div className="fd-stat"><span className="fd-eyebrow">Connections</span><b>{kpis.connections}</b><small>{kpis.verified} verified · {kpis.open} open</small></div>
            <div className="fd-stat"><span className="fd-eyebrow">Foundations reached</span><b>{kpis.reached}</b><small>of {kpis.onList} on the cultivation list</small></div>
            <div className="fd-stat"><span className="fd-eyebrow">Board members</span><b>{kpis.members}</b><small>with a connection · {kpis.lists} list{kpis.lists === 1 ? '' : 's'} uploaded</small></div>
            <div className="fd-stat"><span className="fd-eyebrow">Open asks</span><b><Money n={kpis.ask} style={{ fontSize: 20, fontWeight: 600 }} /></b><small>potential, across open connections</small></div>
            <div className="fd-stat" data-accent={kpis.review ? 'true' : undefined}><span className="fd-eyebrow">To review</span><b>{kpis.review}</b><small>possible connections found</small></div>
          </div>

          <div role="group" aria-label="Board mapping views" className="bm-bar" style={{ marginTop: 18 }}>
            {VIEWS.map(v => (
              <button key={v.key} type="button" className="ni-seg" aria-pressed={active === v.key} style={{ height: 32, fontSize: 12.5, padding: '0 12px' }}
                onClick={() => { if (v.key !== 'review') setFilter({ member: '', foundation: '' }); onView(v.key); }}>
                {v.label}{v.key === 'review' && kpis.review ? <i>{kpis.review}</i> : v.key === 'tracker' && kpis.connections ? <i>{kpis.connections}</i> : null}
              </button>
            ))}
          </div>

          {active === 'tracker' && (data.connections.length === 0 ? (
            <Welcome hasLists={data.lists.length > 0} review={kpis.review} readOnly={readOnly} onUpload={() => setUpload({ member: null })} onAdd={() => addBlank()} onReview={() => onView('review')} />
          ) : <TrackerView data={data} onOpen={openConnection} />)}
          {active === 'foundations' && <FoundationsView data={data} onOpen={openConnection} onAdd={addBlank} readOnly={readOnly} onReview={f => { setFilter({ member: '', foundation: f }); onView('review'); }} />}
          {active === 'members' && <MembersView data={data} onOpen={openConnection} onUpload={id => setUpload({ member: id })} onRemoveList={removeList} onReview={m => { setFilter({ member: m, foundation: '' }); onView('review'); }} onCopied={copied} readOnly={readOnly} />}
          {active === 'review' && <ReviewView data={data} member={filter.member} foundation={filter.foundation} onFilter={p => setFilter(f => ({ ...f, ...p }))} onAccept={accept} onDismiss={s => { void dismiss(s); }} onRestoreAll={restoreAll} readOnly={readOnly} />}
        </>
      )}

      {drawer && data && <ConnectionDrawer key={drawer.connection?.id ?? drawer.suggestionKey ?? 'new'} target={drawer} state={data} team={team} readOnly={readOnly} onClose={() => setDrawer(null)} onSaved={saved} onDeleted={deleted} />}
      {upload && <UploadPanel presetMember={upload.member} onClose={() => setUpload(null)} onDone={uploaded} />}
      {toast && (
        <div className="bm-toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && <button type="button" onClick={() => { toast.undo?.(); setToast(null); }}>Undo</button>}
        </div>
      )}
    </div>
  );
}

function Welcome({ hasLists, review, readOnly, onUpload, onAdd, onReview }: { hasLists: boolean; review: number; readOnly?: boolean; onUpload: () => void; onAdd: () => void; onReview: () => void }) {
  return (
    <div className="ni-rise" style={{ marginTop: 6 }}>
      <div className="bm-steps">
        <div className="bm-step"><b>1</b><h4>Upload solicitor lists</h4><p>Export each board member’s primary solicitor list from Raiser’s Edge and upload it here. Contact details are not stored.</p></div>
        <div className="bm-step"><b>2</b><h4>Review what Fundir finds</h4><p>Everyone on the list is compared with the boards of the foundations on your cultivation list: same names, shared surnames, employers, notes.</p></div>
        <div className="bm-step"><b>3</b><h4>Track each connection</h4><p>Confirm the tie, note the evidence, and move it from research to a warm introduction and a proposal.</p></div>
      </div>
      {!readOnly && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {review > 0 ? <button type="button" className="ni-primary" onClick={onReview}>Review {review} possible connection{review === 1 ? '' : 's'}</button>
            : <button type="button" className="ni-primary" onClick={onUpload}><Upload style={{ width: 13, height: 13 }} />{hasLists ? 'Upload another list' : 'Upload a solicitor list'}</button>}
          <button type="button" className="ni-ghost" onClick={onAdd}><Plus style={{ width: 13, height: 13 }} />Add a connection by hand</button>
          <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>Already keep a tracker spreadsheet? Upload it too; its rows come in as they are.</span>
        </div>
      )}
    </div>
  );
}
