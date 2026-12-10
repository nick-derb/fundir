'use client';

// Small pieces the board mapping views share: the path glyph (board member →
// connector → foundation contact), strength, verification, stage and priority
// marks, and the label helper that shows the tracker's values in sentence case
// while the stored values stay exactly as the team's spreadsheet spells them.

import type { CSSProperties, ReactNode } from 'react';
import { Check, CircleDashed, CircleDot, ArrowRight } from 'lucide-react';
import { MONO, AMBER, SLATE, Avatar } from '@/components/connections/intel/shared';
import { STAGES } from '@/lib/board-mapping/vocab';

const KEEP = new Set(['LinkedIn', 'IRS 990', 'CEO']);
/** "Warm Introduction" → "Warm introduction"; "Family - Immediate" → "Family – immediate". */
export function say(v: string | null | undefined): string {
  if (!v) return '';
  if (KEEP.has(v)) return v;
  const s = v.replace(/\s+-\s+/g, ' – ');
  return s[0] + s.slice(1).toLowerCase().replace(/\blinkedin\b/g, 'LinkedIn').replace(/\birs\b/g, 'IRS').replace(/\bceo\b/g, 'CEO');
}

export const CSS = `
.bm-root{padding:20px 26px 40px;max-width:1440px}
.bm-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:14px}
.bm-title{font-family:var(--font-display);font-weight:400;font-size:30px;line-height:1.1;letter-spacing:-.01em;margin:0}
.bm-sub{font-size:13px;color:var(--text-secondary);margin:6px 0 0;max-width:640px;line-height:1.5}
.bm-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:16px 0 12px}
.bm-table{width:100%;border-collapse:separate;border-spacing:0}
.bm-table th{font-size:11.5px;font-weight:500;color:var(--text-tertiary);text-align:left;padding:8px 10px;border-bottom:1px solid var(--border-hairline);white-space:nowrap;background:var(--bg-surface);position:sticky;top:0;z-index:1}
.bm-table td{padding:11px 10px;border-bottom:1px solid var(--border-hairline);vertical-align:top;font-size:12.5px}
.bm-table tr:last-child td{border-bottom:none}
.bm-chain{position:relative;display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.bm-node{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%}
.bm-node b{font-weight:500;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bm-node small{display:block;font-size:11px;color:var(--text-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bm-link{display:inline-flex;align-items:center;color:var(--text-tertiary);flex:none}
.bm-ticks{display:inline-flex;gap:2px;vertical-align:middle}
.bm-ticks i{display:block;width:7px;height:4px;border-radius:1px;background:var(--score-track)}
.bm-field{display:grid;gap:5px;min-width:0;align-content:start}
.bm-field>span{font-size:12px;color:var(--text-secondary);font-weight:500}
.bm-field input,.bm-field select,.bm-field textarea{font:inherit;font-size:13px;color:var(--text-primary);background:var(--bg-surface);border:1px solid var(--border-hairline);border-radius:var(--radius-sm);padding:7px 9px;outline:none;transition:border-color .14s,box-shadow .14s;width:100%;min-width:0}
.bm-field textarea{resize:vertical;min-height:64px;line-height:1.45}
.bm-field select{appearance:none;-webkit-appearance:none;padding-right:26px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 10 10'%3E%3Cpath d='M2 3.5l3 3 3-3' fill='none' stroke='%238696AE' stroke-width='1.4'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 9px center}
.bm-field input:focus,.bm-field select:focus,.bm-field textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-tint)}
.bm-field input:disabled,.bm-field select:disabled,.bm-field textarea:disabled{background:var(--bg-elevated);color:var(--text-secondary)}
.bm-pick{display:flex;gap:4px;flex-wrap:wrap}
.bm-pick button{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:var(--radius-sm);border:1px solid var(--border-hairline);background:var(--bg-surface);color:var(--text-secondary);font:inherit;font-size:12px;cursor:pointer;transition:background .14s,border-color .14s,color .14s}
.bm-pick button:hover{background:var(--bg-elevated);color:var(--text-primary)}
.bm-pick button[aria-pressed="true"]{border-color:var(--accent);color:var(--text-primary);background:var(--accent-tint)}
.bm-pick button:disabled{cursor:default;opacity:.6}
.bm-section{display:grid;gap:12px;padding:16px 22px;border-top:1px solid var(--border-hairline)}
.bm-section h3{margin:0;font-size:13px;font-weight:600}
.bm-grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.bm-card{background:var(--bg-surface);border:1px solid var(--border-hairline);border-radius:var(--radius);min-width:0}
.bm-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:12px}
.bm-drop{display:grid;place-items:center;text-align:center;gap:8px;padding:34px 18px;border:1.5px dashed var(--border-strong);border-radius:var(--radius);background:var(--bg-page);cursor:pointer;transition:border-color .14s,background .14s}
.bm-drop[data-over="true"],.bm-drop:hover{border-color:var(--accent);background:var(--accent-tint)}
.bm-modal-bg{position:fixed;inset:0;background:rgba(11,18,32,.28);z-index:70;display:grid;place-items:center;padding:16px;animation:ni-rise .2s ease both}
.bm-modal{width:min(560px,100%);max-height:calc(100vh - 32px);overflow:auto;background:var(--bg-surface);border:1px solid var(--border-hairline);border-radius:12px;box-shadow:0 24px 60px rgba(11,18,32,.18)}
.bm-toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:80;display:flex;align-items:center;gap:12px;padding:9px 10px 9px 14px;border-radius:10px;background:var(--text-primary);color:var(--bg-surface);font-size:12.5px;box-shadow:0 10px 30px rgba(11,18,32,.2);animation:ni-rise .2s ease both}
.bm-toast button{background:none;border:none;color:inherit;font:inherit;font-weight:600;cursor:pointer;padding:4px 6px;border-radius:6px}
.bm-toast button:hover{background:rgba(255,255,255,.14)}
.bm-steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:18px 0}
.bm-step{padding:16px;border:1px solid var(--border-hairline);border-radius:var(--radius);background:var(--bg-surface)}
.bm-step b{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--accent-tint);color:var(--accent);font-family:var(--font-mono);font-size:11px;margin-bottom:10px}
.bm-step h4{margin:0 0 4px;font-size:13.5px;font-weight:600}
.bm-step p{margin:0;font-size:12.5px;color:var(--text-secondary);line-height:1.5}
.bm-why{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:4px}
.bm-why li{display:flex;gap:7px;font-size:12.5px;color:var(--text-secondary);line-height:1.45}
.bm-why li svg{flex:none;margin-top:3px;color:var(--accent)}
.bm-sug{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:16px;padding:14px 16px}
.bm-sug-actions{display:grid;gap:6px;align-content:start}
.bm-clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
@media (max-width:1100px){.bm-root [data-bm-hide-md]{display:none!important}}
@media (max-width:760px){.bm-root{padding:16px}.bm-sug{grid-template-columns:1fr}.bm-sug-actions{display:flex;flex-wrap:wrap}.bm-root [data-bm-hide-sm]{display:none!important}.bm-grid2,.bm-steps{grid-template-columns:1fr}.bm-cards{grid-template-columns:1fr}}
@media print{.bm-noprint{display:none!important}}
`;

// ── Marks ───────────────────────────────────────────────────────────────────

export const strengthTone = (s: string | null | undefined) => (s === 'High' ? 'var(--accent)' : s === 'Medium' ? SLATE : s === 'Low' ? AMBER : 'var(--text-tertiary)');

export function StrengthMark({ value, style }: { value: string | null | undefined; style?: CSSProperties }) {
  const tone = strengthTone(value);
  const hollow = !value || value === 'Research Needed';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: hollow ? 'var(--text-tertiary)' : 'var(--text-primary)', whiteSpace: 'nowrap', ...style }}>
      <span aria-hidden style={{ width: 7, height: 7, borderRadius: 4, flex: 'none', background: hollow ? 'transparent' : tone, border: `1.5px solid ${tone}` }} />
      {value ? say(value) : 'Strength not set'}
    </span>
  );
}

export function VerifiedMark({ value, source }: { value: string | null | undefined; source?: string | null }) {
  const yes = value === 'Yes', part = value === 'Partially';
  const Icon = yes ? Check : part ? CircleDot : CircleDashed;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: yes ? 'var(--accent)' : part ? SLATE : 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>
      <Icon style={{ width: 12, height: 12 }} aria-hidden />
      {yes ? 'Verified' : part ? 'Partly verified' : 'Not verified'}{source ? <span style={{ color: 'var(--text-tertiary)' }}>· {say(source)}</span> : null}
    </span>
  );
}

const OPEN = STAGES.slice(0, 7);
/** Stage as a row of ticks (research → pending decision) and its name; outcomes read on their own. */
export function StageMark({ value, compact }: { value: string | null | undefined; compact?: boolean }) {
  const i = value ? (OPEN as readonly string[]).indexOf(value) : -1;
  const won = value === 'Awarded', closed = value === 'Declined' || value === 'Dormant';
  return (
    <span style={{ display: 'inline-flex', flexDirection: compact ? 'row' : 'column', alignItems: compact ? 'center' : 'flex-start', gap: compact ? 8 : 5 }}>
      <span className="bm-ticks" aria-hidden>
        {OPEN.map((s, k) => <i key={s} style={{ background: won ? 'var(--accent)' : closed ? 'var(--border-strong)' : k <= i ? 'var(--accent)' : undefined, opacity: closed ? 0.6 : 1 }} />)}
      </span>
      <span style={{ fontSize: 12, color: closed ? 'var(--text-tertiary)' : won ? 'var(--accent)' : value ? 'var(--text-primary)' : 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>{value ? say(value) : 'No stage'}</span>
    </span>
  );
}

export function PriorityTag({ value }: { value: string | null | undefined }) {
  if (!value) return null;
  const tone = value === 'Tier 1' ? 'accent' : value === 'Tier 2' ? 'slate' : undefined;
  return <i className="fd-tag" data-tone={tone} data-fill={value === 'Tier 1' ? 'true' : undefined} style={value === 'Monitor' ? { borderStyle: 'dashed' } : undefined}>{say(value)}</i>;
}

export const dollars = (n: number | null | undefined) => (n == null ? '' : n >= 1e6 ? `$${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(n % 1e3 ? 1 : 0)}k` : `$${Math.round(n)}`);
export const Money = ({ n, style }: { n: number | null | undefined; style?: CSSProperties }) => (n == null ? <span style={{ color: 'var(--text-tertiary)' }}>—</span> : <span style={{ fontFamily: MONO, fontSize: 12.5, fontVariantNumeric: 'tabular-nums', ...style }}>{dollars(n)}</span>);

// ── The path ────────────────────────────────────────────────────────────────

export interface ChainNode { name: string; sub?: string | null; own?: boolean }

/** Board member → connector → foundation contact, with the relationship on the last step. */
export function Chain({ nodes, relation, size = 24, wrap = true }: { nodes: ChainNode[]; relation?: string | null; size?: number; wrap?: boolean }) {
  const shown = nodes.filter(n => n.name);
  return (
    <span className="bm-chain" style={{ flexWrap: wrap ? 'wrap' : 'nowrap' }}>
      {shown.map((n, i) => (
        <span key={`${n.name}-${i}`} style={{ display: 'contents' }}>
          {i > 0 && (
            <span className="bm-link" aria-hidden>
              <span style={{ width: 10, height: 1, background: 'var(--border-strong)' }} />
              {i === shown.length - 1 && relation ? <span style={{ fontSize: 10.5, padding: '0 5px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{say(relation)}</span> : null}
              <ArrowRight style={{ width: 11, height: 11 }} />
            </span>
          )}
          <span className="bm-node">
            <Avatar name={n.name} size={size} own={n.own} />
            <span style={{ minWidth: 0 }}><b>{n.name}</b>{n.sub ? <small>{n.sub}</small> : null}</span>
          </span>
        </span>
      ))}
      {srText(shown, relation)}
    </span>
  );
}
const srText = (nodes: ChainNode[], relation?: string | null) => (
  <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{nodes.map(n => n.name).join(', then ')}{relation ? ` (${say(relation)})` : ''}</span>
);

/** The same path stacked, one person per line on a thin rail: fits a table cell without wrapping mid-path. */
export function StackChain({ nodes, size = 22 }: { nodes: ChainNode[]; size?: number }) {
  const shown = nodes.filter(n => n.name);
  return (
    <span style={{ position: 'relative', display: 'grid', gap: 6, justifyItems: 'start' }}>
      {shown.length > 1 && <span aria-hidden style={{ position: 'absolute', left: size / 2 - 0.5, top: size / 2, bottom: size / 2, width: 1, background: 'var(--border-strong)' }} />}
      {shown.map((n, i) => (
        <span key={`${n.name}-${i}`} className="bm-node" style={{ position: 'relative' }}>
          <Avatar name={n.name} size={size} own={n.own} />
          <span style={{ minWidth: 0, fontSize: 12.5, lineHeight: 1.3 }}>
            <b style={{ fontWeight: 500 }}>{n.name}</b>
            {n.sub ? <span style={{ color: 'var(--text-tertiary)', fontSize: 11.5 }}> · {n.sub}</span> : null}
          </span>
        </span>
      ))}
    </span>
  );
}

export function Field({ label, children, hint, span }: { label: string; children: ReactNode; hint?: ReactNode; span?: boolean }) {
  return (
    <label className="bm-field" style={span ? { gridColumn: '1 / -1' } : undefined}>
      <span>{label}</span>
      {children}
      {hint ? <small style={{ fontSize: 11.5, color: 'var(--text-tertiary)', lineHeight: 1.4 }}>{hint}</small> : null}
    </label>
  );
}

/** A row of choices for a short list (strength, verified, priority): one click instead of a dropdown. */
export function Choice({ value, options, onChange, disabled, dot }: { value: string | null | undefined; options: readonly string[]; onChange: (v: string | null) => void; disabled?: boolean; dot?: (v: string) => string }) {
  return (
    <span className="bm-pick" role="group">
      {options.map(o => (
        <button key={o} type="button" aria-pressed={value === o} disabled={disabled} onClick={() => onChange(value === o ? null : o)}>
          {dot ? <span aria-hidden style={{ width: 7, height: 7, borderRadius: 4, background: o === 'Research Needed' ? 'transparent' : dot(o), border: `1.5px solid ${dot(o)}` }} /> : null}
          {say(o)}
        </button>
      ))}
    </span>
  );
}
