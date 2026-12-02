'use client';

// The frame around a prospect's preview (app/preview/[token]): a floating bar
// that says whose preview this is, switches between the day-one and sample
// views, explains what is real and what is specimen, and carries the call to
// action. Everything inside is read-only: links and buttons in the workspace
// show a note instead of leaving the preview (the hero's replay still works).

import { useState } from 'react';
import Link from 'next/link';
import { Info, X, ArrowRight, RotateCcw } from 'lucide-react';

const CSS = `
.pv-bar{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:70;display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:center;
 max-width:min(760px,calc(100vw - 32px));padding:8px 10px 8px 14px;background:var(--bg-surface);border:1px solid var(--border-hairline);border-radius:10px;box-shadow:0 8px 28px rgba(11,18,32,.16)}
.pv-who{font-size:12.5px;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px}
.pv-who b{color:var(--text-primary);font-weight:600}
.pv-seg{display:inline-flex;border:1px solid var(--border-hairline);border-radius:7px;overflow:hidden}
.pv-seg a{font-size:12px;padding:5px 10px;color:var(--text-secondary);text-decoration:none;white-space:nowrap}
.pv-seg a[aria-current="page"]{background:var(--text-primary);color:var(--bg-surface)}
.pv-icon{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:7px;border:1px solid var(--border-hairline);background:none;color:var(--text-secondary);cursor:pointer}
.pv-cta{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;padding:7px 12px;border-radius:7px;background:var(--accent);color:#fff;text-decoration:none;white-space:nowrap}
.pv-note{font-size:12px;color:var(--text-tertiary);white-space:nowrap}
.pv-panel{position:fixed;left:50%;bottom:76px;transform:translateX(-50%);z-index:70;width:min(560px,calc(100vw - 32px));background:var(--bg-surface);border:1px solid var(--border-hairline);
 border-radius:10px;box-shadow:0 8px 28px rgba(11,18,32,.16);padding:16px 18px;font-size:12.5px;line-height:1.5;color:var(--text-secondary)}
.pv-panel h3{font-size:13px;color:var(--text-primary);margin:0 0 6px;font-weight:600}
.pv-panel ul{margin:4px 0 10px;padding-left:16px}
.pv-panel a{color:var(--accent)}
.pv-toast{position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:80;background:var(--text-primary);color:var(--bg-surface);font-size:12.5px;padding:9px 14px;border-radius:8px;
 box-shadow:0 8px 28px rgba(11,18,32,.2);max-width:calc(100vw - 32px)}
@media (max-width:760px){.pv-bar{bottom:72px}.pv-panel{bottom:136px}.pv-who{max-width:180px}}
`;

export function PreviewFrame({ orgName, shortName, view, base, contactHref, expires, facts, replayable = false, children }: {
  orgName: string;
  shortName: string;
  /** The workspace opens with a full-screen opening that can be played again. */
  replayable?: boolean;
  view: 'day-one' | 'sample';
  /** The preview's own path, for the view switch. */
  base: string;
  /** Where "Start your free beta" goes; without one the bar asks them to reply to the email the link came in. */
  contactHref: string | null;
  expires: string | null;
  facts: Array<{ text: string; source: string }>;
  children: React.ReactNode;
}) {
  const [toast, setToast] = useState<string | null>(null);
  const [about, setAbout] = useState(false);

  function intercept(e: React.MouseEvent) {
    const el = (e.target as HTMLElement).closest('a,button,[role="button"]');
    if (!el || el.closest('[data-preview-allow]') || el.classList.contains('replay')) return;
    e.preventDefault();
    e.stopPropagation();
    setToast('This preview shows your dashboard. The rest of Fundir opens once your workspace is set up.');
    window.setTimeout(() => setToast(null), 3200);
  }

  return (
    <div onClickCapture={intercept}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      {children}
      {toast && <div className="pv-toast" role="status">{toast}</div>}
      {about && (
        <div className="pv-panel" data-preview-allow role="dialog" aria-label="About this preview">
          <h3>About this preview</h3>
          <p style={{ margin: 0 }}>Built for {orgName} from public information. Nothing you do here is saved{expires ? `, and the link stops working after ${new Date(`${expires}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}` : ''}.</p>
          {facts.length > 0 && (
            <ul>
              {facts.map((f, i) => <li key={i}>{f.text} (<a href={f.source} target="_blank" rel="noreferrer">source</a>)</li>)}
            </ul>
          )}
          <p style={{ margin: 0 }}>
            <b style={{ color: 'var(--text-primary)' }}>Day one</b> is your workspace the day it opens.{' '}
            <b style={{ color: 'var(--text-primary)' }}>A few weeks in</b> shows the same dashboard on sample data (fictional people, illustrative funders), once your history, calendar and roster are connected.
          </p>
        </div>
      )}
      <div className="pv-bar" data-preview-allow>
        <span className="pv-who">Preview for <b>{shortName}</b></span>
        <nav className="pv-seg" aria-label="Preview view">
          <Link href={base} aria-current={view === 'day-one' ? 'page' : undefined} scroll={false}>Day one</Link>
          <Link href={`${base}?view=sample`} aria-current={view === 'sample' ? 'page' : undefined} scroll={false}>A few weeks in</Link>
        </nav>
        {view === 'sample' && <span className="fd-tag" data-tone="warning">Sample data</span>}
        {replayable && (
          <button type="button" className="pv-icon" aria-label="Replay the opening" title="Replay the opening"
            onClick={() => window.dispatchEvent(new Event('fundir:replay-opening'))}>
            <RotateCcw style={{ width: 14, height: 14 }} />
          </button>
        )}
        <button type="button" className="pv-icon" aria-label={about ? 'Close details' : 'About this preview'} aria-expanded={about} onClick={() => setAbout(a => !a)}>
          {about ? <X style={{ width: 14, height: 14 }} /> : <Info style={{ width: 14, height: 14 }} />}
        </button>
        {contactHref
          ? <a className="pv-cta" href={contactHref}>Start your free beta <ArrowRight style={{ width: 13, height: 13 }} /></a>
          : <span className="pv-note">Interested? Reply to the email this link came in.</span>}
      </div>
    </div>
  );
}
