'use client';

// Upload a Raiser's Edge solicitor list (or a tracker spreadsheet): drop the
// file, see what it holds and what will be kept, confirm whose list it is,
// save. Nothing is written until the person presses the button.

import { useRef, useState } from 'react';
import { X, Upload, Loader2, ShieldCheck, FileSpreadsheet, AlertTriangle } from 'lucide-react';
import { SERIF, MONO } from '@/components/connections/intel/shared';
import type { UploadPreview } from '@/lib/board-mapping/store';

export interface UploadResult { kind: 'solicitor_list' | 'tracker'; memberName?: string; constituents?: number; removed?: number; added?: number; updated?: number }

const num = (n: number) => <span style={{ fontFamily: MONO, fontVariantNumeric: 'tabular-nums' }}>{n.toLocaleString('en-US')}</span>;

export function UploadPanel({ onClose, onDone, presetMember }: { onClose: () => void; onDone: (r: UploadResult) => void; presetMember?: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<UploadPreview | null>(null);
  const [member, setMember] = useState('');
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<'' | 'read' | 'save'>('');
  const [error, setError] = useState('');

  async function read(f: File) {
    setFile(f); setPreview(null); setError(''); setBusy('read');
    const fd = new FormData(); fd.append('file', f);
    try {
      const res = await fetch('/api/board-mapping/import', { method: 'POST', body: fd });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(b.error ?? 'Could not read that file');
      const p = b.preview as UploadPreview;
      setPreview(p);
      if (p.kind === 'solicitor_list') setMember(presetMember && p.boardMembers.some(m => m.id === presetMember) ? presetMember : p.member?.id ?? '');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read that file'); }
    setBusy('');
  }

  async function save() {
    if (!file || !preview) return;
    if (preview.kind === 'solicitor_list' && !member) { setError('Choose whose list this is'); return; }
    setBusy('save'); setError('');
    const fd = new FormData(); fd.append('file', file); if (member) fd.append('member', member);
    try {
      const res = await fetch('/api/board-mapping/import?commit=1', { method: 'POST', body: fd });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(b.error ?? 'Could not save');
      onDone(b as UploadResult);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); setBusy(''); }
  }

  const chosen = preview?.kind === 'solicitor_list' ? preview.boardMembers.find(m => m.id === member) : null;

  return (
    <div className="bm-modal-bg" onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }} onKeyDown={e => { if (e.key === 'Escape' && !busy) onClose(); }}>
      <div className="bm-modal" role="dialog" aria-modal="true" aria-labelledby="bm-upload-title">
        <header style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '18px 20px 6px' }}>
          <div style={{ flex: 1 }}>
            <h2 id="bm-upload-title" style={{ margin: 0, fontFamily: SERIF, fontWeight: 400, fontSize: 24 }}>Upload a list</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>A board member’s solicitor list exported from Raiser’s Edge, or a relationship tracker spreadsheet you already keep.</p>
          </div>
          <button type="button" className="ni-ghost" onClick={onClose} disabled={!!busy} aria-label="Close" style={{ width: 32, padding: 0, justifyContent: 'center' }}><X style={{ width: 14, height: 14 }} /></button>
        </header>

        <div style={{ padding: '12px 20px 18px', display: 'grid', gap: 14 }}>
          <div className="bm-drop" data-over={over} role="button" tabIndex={0}
            onClick={() => input.current?.click()} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
            onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) void read(f); }}>
            {busy === 'read' ? <Loader2 className="animate-spin" style={{ width: 20, height: 20, color: 'var(--accent)' }} /> : file ? <FileSpreadsheet style={{ width: 20, height: 20, color: 'var(--accent)' }} /> : <Upload style={{ width: 20, height: 20, color: 'var(--text-tertiary)' }} />}
            <span style={{ fontSize: 13, fontWeight: 500 }}>{file ? file.name : 'Drop the file here, or choose one'}</span>
            <span style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>{file ? 'Choose a different file' : '.xlsx or .csv'}</span>
            <input ref={input} type="file" accept=".xlsx,.xls,.csv" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
          </div>

          {preview?.kind === 'solicitor_list' && (
            <div className="ni-rise" style={{ display: 'grid', gap: 12 }}>
              <div style={{ fontSize: 13, lineHeight: 1.55 }}>
                A solicitor list of {num(preview.constituents)} people{preview.solicitors[0] ? <> assigned to <b style={{ fontWeight: 600 }}>{preview.solicitors[0].name.replace(/\.$/, '')}</b></> : null}.
                {' '}{num(preview.withEmployer)} name an employer{preview.withNotes ? <>, {num(preview.withNotes)} have notes</> : null}.
                {preview.skipped ? <> {num(preview.skipped)} blank or repeated rows are skipped.</> : null}
              </div>
              <label className="bm-field">
                <span>Whose list is this?</span>
                <select value={member} onChange={e => setMember(e.target.value)}>
                  <option value="">Choose a board member</option>
                  {preview.boardMembers.filter(m => m.current || m.id === member).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                {preview.member && member === preview.member.id ? <small style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>Matched from “{preview.solicitors[0]?.name}” in the file.</small> : null}
                {!preview.member && !member ? <small style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>No board member matched the name in the file; choose one.</small> : null}
              </label>
              {preview.replaces && chosen && (
                <div style={{ display: 'flex', gap: 8, fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  <AlertTriangle style={{ width: 14, height: 14, flex: 'none', marginTop: 2, color: 'var(--warning)' }} />
                  <span>This replaces {chosen.name}’s list from {new Date(preview.replaces.imported_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} ({num(preview.replaces.constituents)} people). Tracker rows stay as they are.</span>
                </div>
              )}
              <div style={{ display: 'flex', gap: 10, padding: '11px 12px', borderRadius: 'var(--radius)', background: 'var(--accent-tint)', fontSize: 12.5, lineHeight: 1.5 }}>
                <ShieldCheck style={{ width: 15, height: 15, flex: 'none', marginTop: 1, color: 'var(--accent)' }} />
                <span>Fundir keeps each person’s name, city and state, employer, giving totals and notes. <b style={{ fontWeight: 600 }}>Email addresses, phone numbers and street addresses are not stored.</b></span>
              </div>
            </div>
          )}

          {preview?.kind === 'tracker' && (
            <div className="ni-rise" style={{ display: 'grid', gap: 10, fontSize: 13, lineHeight: 1.55 }}>
              <div>A relationship tracker (“{preview.sheet}”) with {num(preview.rows)} rows: {num(preview.added)} new{preview.updated ? <>, {num(preview.updated)} update records already here (matched by Record ID)</> : null}.</div>
              {preview.offList.length > 0 && (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  Kept as written, though not one of the usual choices: {preview.offList.slice(0, 4).map(o => `“${o.value}”`).join(', ')}{preview.offList.length > 4 ? ` and ${preview.offList.length - 4} more` : ''}.
                </div>
              )}
            </div>
          )}

          {error && <div role="alert" style={{ fontSize: 12.5, color: 'var(--critical)' }}>{error}</div>}
        </div>

        <footer style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '12px 20px', borderTop: '1px solid var(--border-hairline)' }}>
          <button type="button" className="ni-ghost" onClick={onClose} disabled={!!busy}>Cancel</button>
          <button type="button" className="ni-primary" onClick={save} disabled={!preview || !!busy || (preview.kind === 'solicitor_list' && !member)} style={{ opacity: !preview || (preview.kind === 'solicitor_list' && !member) ? 0.5 : 1 }}>
            {busy === 'save' && <Loader2 className="animate-spin" style={{ width: 13, height: 13 }} />}
            {preview?.kind === 'tracker' ? `Import ${preview.rows} rows` : 'Save list and find connections'}
          </button>
        </footer>
      </div>
    </div>
  );
}
