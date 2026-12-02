'use client';

// The opening for a brand with hero.dock: the hero sequence plays full-screen
// over the workspace, once per browser session; when the logo has formed, its
// mark lifts off and flies into its place in the sidebar while the opening
// dissolves into the dashboard beneath. What stays is the mark in the
// workspace's own chrome, not a banner on the page.
//
// It never takes layout space (fixed overlay), the server leaves it out once
// it has played this session (openingCookieName), a click skips it, and
// reduced-motion users never see it. On a narrow screen, where the sidebar is
// tucked away, the opening simply dissolves.

import { useEffect, useRef, useState } from 'react';
import { AssembleHero } from '@/components/tenant-hero/assemble-hero';
import { brandIconSrc } from '@/lib/brand/icon';
import { openingCookieName } from '@/lib/brand/opening';
import type { HeroConfig, TenantBrand } from '@/lib/brand/types';

type AssembleConfig = Extract<HeroConfig, { scene: 'assemble' }>;

const CSS = `
.fo{position:fixed;inset:0;z-index:65;background:var(--bg-page,#F6F7F8);display:flex;align-items:center;justify-content:center;cursor:pointer}
.fo-stage{width:min(1080px,92vw);transform:translateY(-3vh)}
@media (prefers-reduced-motion: reduce){.fo{display:none}}
@media (prefers-reduced-motion: no-preference){html:not([data-fundir-docked]) [data-org-logo]{opacity:0}}
`;

const HOLD_MS = 450;     // the finished logo, still, before its mark moves

export function DockingOpening({ brand, orgName, seed, played }: {
  brand: TenantBrand & { hero: AssembleConfig };
  orgName: string;
  seed: string;
  /** Already played this session (read from the cookie by the server): render nothing. */
  played: boolean;
}) {
  const [showing, setShowing] = useState(!played);
  const [nonce, setNonce] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const phase = useRef<'playing' | 'formed' | 'leaving'>('playing');
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Record that the opening has played this session, so the next page load leaves it out.
  useEffect(() => {
    if (!showing) return;
    document.cookie = `${openingCookieName(seed)}=1; path=/; SameSite=Lax`;
    delete document.documentElement.dataset.fundirDocked;
    phase.current = 'playing';
  }, [showing, nonce, seed]);

  // A preview (or anything else) can ask for it again.
  useEffect(() => {
    const replay = () => { setNonce(n => n + 1); setShowing(true); };
    window.addEventListener('fundir:replay-opening', replay);
    return () => window.removeEventListener('fundir:replay-opening', replay);
  }, []);

  useEffect(() => () => { if (holdTimer.current) clearTimeout(holdTimer.current); }, []);

  function finish() {
    document.documentElement.dataset.fundirDocked = '1';
    setShowing(false);
  }

  function dissolve(ms: number) {
    const root = stage.current?.parentElement;
    if (!root) return finish();
    root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease', fill: 'forwards' }).onfinish = finish;
  }

  function dock() {
    if (phase.current === 'leaving') return;
    phase.current = 'leaving';
    const root = stage.current?.parentElement;
    const icon = brandIconSrc(brand);
    const target = document.querySelector<HTMLElement>('[data-org-logo]');
    const tr = target?.getBoundingClientRect();
    const onScreen = !!tr && tr.width > 0 && tr.right > 0 && tr.left < window.innerWidth && tr.bottom > 0 && tr.top < window.innerHeight;
    const parts = Array.from(stage.current?.querySelectorAll<SVGGraphicsElement>('.hop, .pdet') ?? []);
    const rects = parts.map(p => p.getBoundingClientRect()).filter(r => r.width > 0);
    if (!root || !icon || !onScreen || !tr || !rects.length) return dissolve(420);

    // A stand-in for the mark, drawn exactly where the assembled one sits (the icon is the same
    // pieces, squared with 3% padding a side), flies to the sidebar slot, which shows the same icon.
    const x0 = Math.min(...rects.map(r => r.left)), x1 = Math.max(...rects.map(r => r.right));
    const y0 = Math.min(...rects.map(r => r.top)), y1 = Math.max(...rects.map(r => r.bottom));
    const side = Math.max(x1 - x0, y1 - y0) * 1.06, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const img = document.createElement('img');
    img.src = icon;
    img.alt = '';
    Object.assign(img.style, { position: 'fixed', left: `${cx - side / 2}px`, top: `${cy - side / 2}px`, width: `${side}px`, height: `${side}px`, zIndex: '66', pointerEvents: 'none' });
    document.body.appendChild(img);
    parts.forEach(p => { p.style.opacity = '0'; });

    const dx = tr.left + tr.width / 2 - cx, dy = tr.top + tr.height / 2 - cy;
    const k = Math.min(tr.width, tr.height) / side;
    root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 560, delay: 160, easing: 'ease', fill: 'forwards' });
    img.animate([
      { transform: 'translate(0,0) scale(1)' },
      { transform: `translate(${dx * 0.42}px, ${dy * 0.42 - 70}px) scale(${(1 + k) / 2})`, offset: 0.5 },
      { transform: `translate(${dx}px, ${dy}px) scale(${k})` },
    ], { duration: 860, easing: 'cubic-bezier(.55,0,.25,1)', fill: 'forwards' }).onfinish = () => {
      finish();
      img.remove();
    };
  }

  /** A click skips: once the logo has formed, straight to the docking; before that, a quick dissolve. */
  function skip() {
    if (phase.current === 'formed') {
      if (holdTimer.current) clearTimeout(holdTimer.current);
      dock();
    } else if (phase.current === 'playing') {
      phase.current = 'leaving';
      dissolve(260);
    }
  }

  if (!showing) return null;
  return (
    <div className="fo" role="presentation" title="Click to skip" onClick={skip}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div ref={stage} className="fo-stage">
        <AssembleHero key={nonce} bare autoplay brand={brand} orgName={orgName} seed={seed} storageKey={`fundir:opening:${seed}`}
          onDone={() => {
            if (phase.current !== 'playing') return;
            phase.current = 'formed';
            holdTimer.current = setTimeout(dock, HOLD_MS);
          }} />
      </div>
    </div>
  );
}
