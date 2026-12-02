// "Setting up your workspace · Beta": what Fundir has built, what it is still
// building, and what it needs from the organization (lib/setup-steps.ts).
// Shown on a new workspace's dashboard until every step is in, and on a
// prospect's preview.

import Link from 'next/link';
import { Check, ArrowRight } from 'lucide-react';
import type { SetupState, StepStatus } from '@/lib/setup-steps';

const CSS = `
.sc-root{background:var(--bg-surface);border:1px solid var(--border-hairline);border-radius:var(--radius);margin-bottom:18px}
.sc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:16px 18px 12px;flex-wrap:wrap}
.sc-bar{width:160px;height:4px;border-radius:2px;background:var(--bg-elevated);overflow:hidden;margin-top:7px}
.sc-bar i{display:block;height:100%;background:var(--accent);border-radius:2px}
.sc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));border-top:1px solid var(--border-hairline)}
.sc-step{display:flex;gap:10px;padding:12px 18px 14px;border-bottom:1px solid var(--border-hairline);border-right:1px solid var(--border-hairline);min-width:0}
.sc-dot{flex:0 0 18px;height:18px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;margin-top:1px}
.sc-dot[data-s="done"]{background:var(--accent);color:var(--bg-surface)}
.sc-dot[data-s="active"]{border:1.5px solid var(--accent)}
.sc-dot[data-s="active"] i{width:6px;height:6px;border-radius:50%;background:var(--accent);animation:fd-pulse 2.2s ease-in-out infinite}
.sc-dot[data-s="todo"]{border:1.5px solid var(--border-strong,#C9CFCC)}
.sc-step[data-s="done"] .sc-label{color:var(--text-secondary)}
.sc-label{font-size:13px;font-weight:500;color:var(--text-primary);display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.sc-detail{font-size:12px;line-height:1.45;color:var(--text-tertiary);margin:3px 0 0}
.sc-cta{display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--accent);text-decoration:none;margin-top:6px;font-weight:500}
.sc-cta:hover{text-decoration:underline}
@media (prefers-reduced-motion: reduce){.sc-dot[data-s="active"] i{animation:none}}
`;

const STATE_WORD: Record<StepStatus, string | null> = { done: null, active: 'In progress', todo: null };

export function SetupChecklist({ setup, intro }: { setup: SetupState; intro?: string }) {
  const pct = Math.round((setup.done / Math.max(1, setup.total)) * 100);
  return (
    <section className="sc-root" aria-labelledby="sc-title">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="sc-head">
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="fd-h2" id="sc-title">Setting up your workspace</div>
            <span className="fd-tag" data-tone="accent">Beta</span>
          </div>
          <p className="fd-caption" style={{ color: 'var(--text-tertiary)', margin: '3px 0 0', maxWidth: 640 }}>
            {intro ?? 'Fundir builds most of this for you. Here is what is in, what is running, and what we need from you. Most workspaces are fully built within two weeks.'}
          </p>
        </div>
        <div style={{ textAlign: 'right' }}>
          <span className="fd-eyebrow" style={{ color: 'var(--text-secondary)' }}>{setup.done} of {setup.total} ready</span>
          <div className="sc-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Workspace setup"><i style={{ width: `${pct}%` }} /></div>
        </div>
      </div>
      <div className="sc-grid">
        {setup.steps.map(s => (
          <div key={s.key} className="sc-step" data-s={s.status}>
            <span className="sc-dot" data-s={s.status} aria-hidden="true">
              {s.status === 'done' ? <Check style={{ width: 11, height: 11 }} strokeWidth={3} /> : s.status === 'active' ? <i /> : null}
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="sc-label">
                {s.label}
                {STATE_WORD[s.status] && <span className="fd-tag" data-tone="info" style={{ fontSize: 10, padding: '0 5px' }}>{STATE_WORD[s.status]}</span>}
                <span className="sr-only"> ({s.status === 'done' ? 'done' : s.status === 'active' ? 'in progress' : 'to do'})</span>
              </div>
              <p className="sc-detail">{s.detail}</p>
              {s.href && s.cta && s.status !== 'done' && (
                <Link href={s.href} className="sc-cta">{s.cta} <ArrowRight style={{ width: 11, height: 11 }} /></Link>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
