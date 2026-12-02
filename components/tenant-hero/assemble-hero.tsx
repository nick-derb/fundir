'use client';

/* ==================================================================
   AssembleHero — a tenant's post-login hero: a short, wordless token of
   the organization's logo and roots, built entirely from its brand record
   (lib/brand/types.ts): logo, traced mark pieces, colors, city, sites.

   The sequence (≈6.5s, once per browser session, then a static rest):
     1. The city: street grid, shoreline, river and diagonal avenues draw.
     2. The sites: every school/center appears on the map.
     3. The community: partner lines reach in from outside the city; each
        site lights up in a brand color and is ringed (surrounded).
     4. The flag: the map steps aside; the city's flag forms, one star per
        logo piece; the stars take the brand colors…
     5. …and fly into place as the pieces of the mark, which assembles; its
        flag (if any) rises; the mark hops. A flag stripe becomes the logo's
        rule; the wordmark wipes in. The logo is the only text.
   The rest state is the base state; motion only ever adds to it, so
   reduced-motion users and the server render see the finished picture.
================================================================== */

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { accentsOf, type BrandLogo, type HeroConfig, type TenantBrand } from '@/lib/brand/types';
import { MAP_H, MAP_W, motifFor } from '@/lib/brand/cities';
import { layoutSites } from '@/lib/brand/sites';

type AssembleConfig = Extract<HeroConfig, { scene: 'assemble' }>;

const INK = '#14181A';
const RULE = '#D9DDDB';
const MUTED = '#6B7371';
const PAPER = '#FBFBFA';
const FUNDIR = '#0C6B5A';

// The hero is a token, not a slide: no captions, stats or labels; the logo is the only text.
const VW = 1200;
const LH = 176, LW_MAX = 420;                               // logo lockup size at rest
const INTRO_S = 1.42;                                       // map scale while the city is the subject

const DEFAULT_DOTS = 90;                                    // sites drawn when the record doesn't say
const ARCS = 18;                                            // partner lines drawn
const TIME_SCALE = 1.15;
const t = (s: number) => `${+(s * TIME_SCALE).toFixed(3)}s`;

const starPath = (points: number, r: number, inner = 0.5) => {
  let d = '';
  for (let i = 0; i < points * 2; i++) {
    const a = (Math.PI / points) * i - Math.PI / 2;
    const rr = i % 2 ? r * inner : r;
    d += `${i ? 'L' : 'M'}${(Math.cos(a) * rr).toFixed(2)} ${(Math.sin(a) * rr).toFixed(2)}`;
  }
  return d + 'Z';
};

function logoBox(logo: BrandLogo) {
  const s = Math.min(LH / logo.height, LW_MAX / logo.width);
  return { s, w: logo.width * s, h: logo.height * s };
}

/**
 * Where everything sits, and when the flag beat starts.
 *   With the city (default): the map opens the sequence and rests on the right; the flag forms on
 *   the left at 2.95s and the lockup rests on the left.
 *   Without it (hero.map = false): the flag opens the sequence, larger and centered, holds a beat,
 *   and the lockup rests centered on its own.
 */
function geometry(mapped: boolean, logo: BrandLogo | undefined) {
  const box = logo ? logoBox(logo) : null;
  const vh = mapped ? 360 : 300;
  const stripeH = mapped ? 22 : 24;
  const gap = mapped ? 30 : 36;
  const bandW = mapped ? 470 : 560;
  const starY = vh / 2;
  return {
    vh,
    lx: mapped ? 72 : (VW - (box?.w ?? 600)) / 2,
    ly: (vh - (box?.h ?? LH)) / 2,
    mx: 612, my: (vh - MAP_H) / 2,
    introX: VW / 2 - (MAP_W / 2) * INTRO_S, introY: vh / 2 - (MAP_H / 2) * INTRO_S,
    bandX: mapped ? 60 : (VW - bandW) / 2, bandW, stripeH, starY,
    topY: starY - gap - stripeH, botY: starY + gap, starR: mapped ? 21 : 26,
    /** When the flag starts forming, and how long the finished flag holds before its stars move. */
    flagAt: mapped ? 2.95 : 0.2,
    hold: mapped ? 0 : 0.55,
  };
}
type Geo = ReturnType<typeof geometry>;

/** The flag beat's schedule (seconds before the time scale), from when the flag starts and how long it holds. */
function beats(g: Geo) {
  const F = g.flagAt, H = g.hold;
  return {
    band: F, topStripe: F, botStripe: F + 0.06,
    star: (i: number) => F + 0.2 + i * 0.07, starRun: 1.15 + H, starFly: 0.65 + H,
    recolor: (i: number) => F + 0.6 + H + i * 0.05,
    topOut: F + 1.1 + H, toRule: F + 1.2 + H, ruleOut: F + 2.2 + H,
    piece: (i: number) => F + 1.13 + H + i * 0.07,
    flagRise: F + 1.55 + H, flagWave: F + 1.95 + H, hop: F + 1.67 + H, wipe: F + 1.77 + H, details: F + 2.25 + H,
  };
}

function buildCss(id: string, logo: BrandLogo | undefined, pieceTargets: Array<{ sx: number; tx: number; ty: number }>, g: Geo) {
  const p = `.ah-${id}`;
  const b = beats(g);
  const box = logo ? logoBox(logo) : null;
  const rule = logo?.rule && box
    ? { x: g.lx + logo.rule.x * box.s, y: g.ly + logo.rule.y * box.s, w: logo.rule.w * box.s, h: Math.max(1.5, logo.rule.h * box.s), color: logo.rule.color }
    : null;
  const pct = (s: number) => `${((s / b.starRun) * 100).toFixed(1)}%`;
  const flights = pieceTargets.map((pt, i) => `@keyframes ah-st-${id}-${i}{
 0%{transform:translate(${pt.sx}px,${g.starY}px) scale(0) rotate(-70deg);opacity:1}
 ${pct(0.23)}{transform:translate(${pt.sx}px,${g.starY}px) scale(1.16) rotate(0deg)}
 ${pct(0.3)}{transform:translate(${pt.sx}px,${g.starY}px) scale(1) rotate(0deg)}
 ${pct(b.starFly)}{transform:translate(${pt.sx}px,${g.starY}px) scale(1) rotate(0deg);animation-timing-function:cubic-bezier(.5,0,.2,1)}
 100%{transform:translate(${pt.tx}px,${pt.ty}px) scale(.3) rotate(140deg);opacity:0}
}`).join('\n');
  const toRule = rule ? (() => {
    const sx = rule.w / g.bandW, sy = rule.h / g.stripeH;
    return `@keyframes ah-rule-${id}{0%{transform:none}100%{transform:translate(${(rule.x - sx * g.bandX).toFixed(2)}px,${(rule.y - sy * g.botY).toFixed(2)}px) scale(${sx.toFixed(4)},${sy.toFixed(4)})}}
@keyframes ah-rulec-${id}{to{fill:${rule.color}}}`;
  })() : '';

  return `
${p}{position:relative;width:100%;background:${PAPER};border:1px solid ${RULE};border-radius:8px;overflow:hidden}
${p} svg{display:block;width:100%;height:auto}
${p}.bare{background:transparent;border:0;border-radius:0}
${p} text{font-family:var(--font-display,'Instrument Serif',Georgia,serif)}
${p} .tf{transform-box:view-box;transform-origin:0 0}
${p} .fb{transform-box:fill-box;transform-origin:center}

/* rest state = base state */
${p} .map{transform:translate(${g.mx}px,${g.my}px)}
${p} .fb-band{opacity:0}
${p} .arc{opacity:.07}
${p} .dg,${p} .pl{opacity:0}
${p} .rg{opacity:.5}

/* the run */
${p}.animate .map{animation:ah-map-${id} .72s cubic-bezier(.65,0,.25,1) ${t(2.6)} both}
${p}.animate .fade{animation:ah-in .5s ease-out var(--d) both}
${p}.animate .draw{stroke-dasharray:1;animation:ah-draw .5s cubic-bezier(.3,.7,.4,1) var(--d) both}
${p}.animate .grid{animation:ah-grid .5s ease-out ${t(0.05)} both}
${p}.animate .dg{animation:ah-dot .25s ease-out var(--d) both}
${p}.animate .dc{animation:ah-in .2s ease-out var(--c) both}
${p}.animate .pl{animation:ah-pulse .65s ease-out var(--c) both}
${p}.animate .rg{animation:ah-ring .4s cubic-bezier(.3,1.4,.5,1) var(--r) both}
${p}.animate .arc{opacity:1;stroke-dasharray:1;animation:ah-draw .45s cubic-bezier(.4,0,.2,1) var(--d) both,ah-arcrest .6s ease-out var(--e) forwards}
${p}.animate .fb-band{opacity:1;animation:ah-on .01s linear ${t(b.band)} both}
${p}.animate .stripe{animation:ah-sx .36s cubic-bezier(.3,.7,.3,1) var(--d) both}
${p}.animate .stt-c{transform-origin:${g.bandX + g.bandW}px ${g.topY}px;animation:ah-sxout .3s cubic-bezier(.6,0,.8,.4) ${t(b.topOut)} forwards}
${p}.animate .sb-m{animation:ah-rule-${id} .5s cubic-bezier(.6,0,.2,1) ${t(b.toRule)} both${rule ? '' : `,ah-out .3s ease-in ${t(b.toRule)} forwards`}}
${p}.animate .sb-r{animation:ah-sx .36s cubic-bezier(.3,.7,.3,1) ${t(b.botStripe)} both${rule ? `,ah-rulec-${id} .5s ease ${t(b.toRule)} forwards,ah-out .25s ease-in ${t(b.ruleOut)} forwards` : ''}}
${p}.animate .st{animation:var(--n) ${t(b.starRun)} linear var(--d) both}
${p}.animate .stc{animation:ah-in .22s ease-out var(--c) both}
${p}.animate .pc{animation:ah-pop .48s cubic-bezier(.3,1.5,.5,1) var(--d) both}
${p}.animate .pflag{transform-box:fill-box;transform-origin:0% 100%;animation:ah-rise .38s cubic-bezier(.3,1.3,.5,1) ${t(b.flagRise)} both,ah-wave .7s ease-in-out ${t(b.flagWave)} 1}
${p}.animate .hop{transform-box:fill-box;transform-origin:center bottom;animation:ah-hop .45s cubic-bezier(.3,0,.3,1) ${t(b.hop)} 1}
${p}.animate .wipe{animation:ah-wipe .66s cubic-bezier(.2,.8,.3,1) ${t(b.wipe)} both}
${p}.animate .pdet{animation:ah-in .3s ease-out ${t(b.details)} both}
${p}.animate .rest{animation:ah-rest .45s ease-out var(--d) both}

@keyframes ah-map-${id}{0%{transform:translate(${g.introX.toFixed(1)}px,${g.introY.toFixed(1)}px) scale(${INTRO_S})}100%{transform:translate(${g.mx}px,${g.my}px) scale(1)}}
@keyframes ah-in{from{opacity:0}to{opacity:1}}
@keyframes ah-out{to{opacity:0}}
@keyframes ah-on{from{opacity:1}to{opacity:1}}
@keyframes ah-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes ah-grid{from{opacity:0}to{opacity:1}}
@keyframes ah-dot{0%{opacity:0;transform:scale(0)}70%{opacity:1;transform:scale(1.5)}100%{opacity:1;transform:scale(1)}}
@keyframes ah-pulse{0%{opacity:0;transform:scale(1)}1%{opacity:.9;transform:scale(1)}100%{opacity:0;transform:scale(3.6)}}
@keyframes ah-ring{from{opacity:0;transform:scale(.3)}to{opacity:.5;transform:scale(1)}}
@keyframes ah-arcrest{to{opacity:.07}}
@keyframes ah-sx{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes ah-sxout{to{transform:scaleX(0)}}
@keyframes ah-pop{0%{opacity:0;transform:scale(.25)}35%{opacity:1}100%{opacity:1;transform:scale(1)}}
@keyframes ah-rise{from{opacity:0;transform:translateY(14px) scaleY(.2)}to{opacity:1;transform:none}}
@keyframes ah-wave{0%,100%{transform:skewY(0)}25%{transform:skewY(-7deg)}60%{transform:skewY(5deg)}}
@keyframes ah-hop{0%,100%{transform:none}45%{transform:translateY(-7px)}70%{transform:translateY(1px)}}
@keyframes ah-wipe{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes ah-rest{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
${flights}
${toRule}

${p} .replay{position:absolute;top:12px;right:14px;font-family:var(--font-sans,'Inter Variable',system-ui,sans-serif);font-size:12px;
 font-weight:500;color:${MUTED};background:${PAPER};border:1px solid ${RULE};border-radius:4px;padding:5px 9px;
 cursor:pointer;opacity:0;transition:opacity .18s ease,color .18s ease,border-color .18s ease}
${p}:hover .replay,${p} .replay:focus-visible{opacity:1}
${p} .replay:hover{color:${INK};border-color:#B9C0BD}
${p} .replay:focus-visible{outline:2px solid ${FUNDIR};outline-offset:2px}

@media (prefers-reduced-motion: reduce){ ${p}.animate *{animation:none!important} }
`;
}

export function AssembleHero({ brand, orgName, seed, storageKey, bare = false, autoplay = false, onDone }: {
  brand: TenantBrand & { hero: AssembleConfig };
  orgName: string;
  /** Fixes where the sites land (stable per organization). */
  seed: string;
  storageKey: string;
  /** No card around it (the full-screen opening supplies the stage). */
  bare?: boolean;
  /** Play from the first paint, with no once-per-session check (the caller decides). */
  autoplay?: boolean;
  /** Called once every animation in the sequence has finished. */
  onDone?: () => void;
}) {
  const cfg = brand.hero;
  const logo = brand.logo;
  const rawId = useId();
  const id = rawId.replace(/[^a-zA-Z0-9]/g, '');
  const [run, setRun] = useState(autoplay);
  const [nonce, setNonce] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef(onDone);
  useEffect(() => { doneRef.current = onDone; }, [onDone]);

  // Decide on the client only (the server renders the rest state): play once per session, from the next frame.
  useEffect(() => {
    if (autoplay) return;
    let played = false;
    try { played = sessionStorage.getItem(storageKey) === '1'; } catch { /* private mode */ }
    if (played) return;
    const f = requestAnimationFrame(() => {
      try { sessionStorage.setItem(storageKey, '1'); } catch { /* ignore */ }
      setRun(true);
    });
    return () => cancelAnimationFrame(f);
  }, [storageKey, autoplay]);

  // Report the end of the sequence. It may have started before this code ran (an autoplayed opening
  // starts with the page), so measure what is left of the running animations rather than assume.
  useEffect(() => {
    if (!run || !doneRef.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const f = requestAnimationFrame(() => {
      const anims = rootRef.current?.getAnimations?.({ subtree: true }) ?? [];
      const left = anims.reduce((m, a) => {
        const end = Number(a.effect?.getComputedTiming().endTime ?? 0), now = Number(a.currentTime ?? 0);
        return Math.max(m, end - now);
      }, 0);
      timer = setTimeout(() => doneRef.current?.(), Math.max(0, left) + 30);
    });
    return () => { cancelAnimationFrame(f); if (timer) clearTimeout(timer); };
  }, [run, nonce]);

  const mapped = cfg.map !== false;
  const g = useMemo(() => geometry(mapped, logo), [mapped, logo]);
  const b = beats(g);
  const motif = useMemo(() => motifFor(cfg.city), [cfg.city]);
  const accents = useMemo(() => accentsOf(brand), [brand]);
  // The map is a picture of the network, not a census: draw a calm number of sites and a few partner lines.
  const dotCount = mapped ? cfg.dots ?? Math.min(cfg.sites, DEFAULT_DOTS) : 0;
  const { sites, arcs } = useMemo(() => layoutSites(seed, dotCount, motif, accents.length, ARCS), [seed, dotCount, motif, accents.length]);
  const box = logo ? logoBox(logo) : null;
  const pieces = (logo?.pieces ?? []).filter(pc => pc.kind === 'piece');
  const flagPieces = (logo?.pieces ?? []).filter(pc => pc.kind === 'flag');
  const details = (logo?.pieces ?? []).filter(pc => pc.kind === 'detail');
  const targets = useMemo(() => {
    if (!logo) return [];
    const lb = logoBox(logo);
    const ps = (logo.pieces ?? []).filter(pc => pc.kind === 'piece');
    return ps.map((pc, i) => ({
      sx: g.bandX + (i + 0.5) * (g.bandW / ps.length),
      tx: +(g.lx + pc.cx * lb.s).toFixed(1), ty: +(g.ly + pc.cy * lb.s).toFixed(1),
    }));
  }, [logo, g]);
  const css = useMemo(() => buildCss(id, logo, targets, g), [id, logo, targets, g]);

  const land = motif.shore ? `M0 0 L${motif.shore.slice(1)} L0 ${MAP_H} Z` : `M0 0H${MAP_W}V${MAP_H}H0Z`;
  const water = motif.shore ? `${motif.shore} L${MAP_W + 40} ${MAP_H} L${MAP_W + 40} 0 Z` : null;
  const wmFrom = logo && box ? g.lx + (pieces.length ? (logo.wordmarkFromX ?? 0) : 0) * box.s : g.lx;
  const v = (k: string, val: string) => ({ [k]: val }) as React.CSSProperties;
  const label = `${orgName}${cfg.tagline ? ` — ${cfg.tagline}` : ''}`;

  const gridLines: string[] = [];
  for (let x = motif.grid; x < MAP_W; x += motif.grid) gridLines.push(`M${x} 0V${MAP_H}`);
  for (let y = motif.grid; y < MAP_H; y += motif.grid) gridLines.push(`M0 ${y}H${MAP_W}`);


  return (
    <div ref={rootRef} className={`ah-${id}${run ? ' animate' : ''}${bare ? ' bare' : ''}`}>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <svg key={nonce} viewBox={`0 0 ${VW} ${g.vh}`} role="img" aria-label={label}>
        <defs>
          <clipPath id={`land-${id}`}><path d={land} /></clipPath>
          <pattern id={`hatch-${id}`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M0 0V7" stroke={motif.water} strokeWidth="1.2" />
          </pattern>
          {box && logo && (
            <clipPath id={`wm-${id}`}>
              <rect className="wipe tf" x={wmFrom} y={g.ly - 8} width={g.lx + box.w - wmFrom + 4} height={box.h + 16}
                style={{ transformOrigin: `${wmFrom}px 0px` }} />
            </clipPath>
          )}
        </defs>

        {/* ── the city ───────────────────────────────────────────── */}
        {mapped && <g className="map tf">
          {water && (
            <g className="fade" style={v('--d', t(0.3))}>
              <path d={water} fill={motif.water} fillOpacity=".18" />
              <path d={water} fill={`url(#hatch-${id})`} opacity=".7" />
            </g>
          )}
          <g className="grid" clipPath={`url(#land-${id})`} stroke={INK} strokeOpacity=".09" strokeWidth="1" fill="none">
            {gridLines.map((d, i) => <path key={i} d={d} vectorEffect="non-scaling-stroke" />)}
          </g>
          <g fill="none" stroke={INK} strokeWidth="1" strokeOpacity=".28">
            {motif.diagonals.map((d, i) => <path key={i} className="draw" d={d} pathLength={1} style={v('--d', t(0.6 + i * 0.08))} />)}
          </g>
          {motif.shore && <path className="draw" d={motif.shore} pathLength={1} fill="none" stroke={INK} strokeOpacity=".55" strokeWidth="1.2" style={v('--d', t(0.1))} />}
          <g fill="none" stroke="#5FA8D3" strokeWidth="2.4" strokeLinecap="round">
            {motif.rivers.map((d, i) => <path key={i} className="draw" d={d} pathLength={1} style={v('--d', t(i === 0 ? 0.3 : 0.55))} />)}
          </g>

          {/* partner lines, then the sites they reach */}
          <g fill="none" strokeWidth="1.1" strokeLinecap="round">
            {arcs.map((a, i) => (
              <path key={i} className="arc" d={a.d} pathLength={1} stroke={accents[a.color]}
                style={{ ['--d' as string]: t(a.start), ['--e' as string]: t(a.start + 0.55) } as React.CSSProperties} />
            ))}
          </g>
          {sites.map((s, i) => (
            <g key={i} transform={`translate(${s.x} ${s.y})`}>
              <circle className="rg fb" r="5.4" fill="none" stroke={accents[s.color]} strokeWidth="1" style={v('--r', t(s.connect + 0.25))} />
              <circle className="pl fb" r="3" fill="none" stroke={accents[s.color]} strokeWidth="1.2" style={v('--c', t(s.connect))} />
              <circle className="dg fb" r="2.3" fill={INK} fillOpacity=".55" style={v('--d', t(s.appear))} />
              <circle className="dc" r="2.6" fill={accents[s.color]} style={v('--c', t(s.connect))} />
            </g>
          ))}
        </g>}

        {/* ── the flag beat ──────────────────────────────────────── */}
        {pieces.length > 0 && (
          <g className="fb-band">
            <g className="stt-c tf">
              <rect className="stripe tf" x={g.bandX} y={g.topY} width={g.bandW} height={g.stripeH} fill={motif.flag.stripe}
                style={{ transformOrigin: `${g.bandX}px ${g.topY}px`, ['--d' as string]: t(b.topStripe) } as React.CSSProperties} />
            </g>
            <g className="sb-m tf">
              <rect className="sb-r tf" x={g.bandX} y={g.botY} width={g.bandW} height={g.stripeH} fill={motif.flag.stripe}
                style={{ transformOrigin: `${g.bandX}px ${g.botY}px` }} />
            </g>
            {targets.map((pt, i) => (
              <g key={i} className="st tf" style={{ ['--n' as string]: `ah-st-${id}-${i}`, ['--d' as string]: t(b.star(i)) } as React.CSSProperties}>
                <path d={starPath(motif.flag.starPoints, g.starR)} fill={motif.flag.star} />
                <path className="stc" d={starPath(motif.flag.starPoints, g.starR)} fill={pieces[i].color} style={v('--c', t(b.recolor(i)))} />
              </g>
            ))}
          </g>
        )}

        {/* ── the lockup ─────────────────────────────────────────── */}
        {logo && box && (
          <>
            <image href={logo.url} x={g.lx} y={g.ly} width={box.w} height={box.h} preserveAspectRatio="xMinYMin meet" clipPath={`url(#wm-${id})`} />
            {pieces.length > 0 && (
              <g transform={`translate(${g.lx} ${g.ly}) scale(${box.s.toFixed(5)})`}>
                <g className="hop">
                  {pieces.map((pc, i) => (
                    <path key={i} className="pc fb" d={pc.d} fill={pc.color} fillRule="evenodd" style={v('--d', t(b.piece(i)))} />
                  ))}
                  {flagPieces.map((pc, i) => <path key={`f${i}`} className="pflag" d={pc.d} fill={pc.color} fillRule="evenodd" />)}
                </g>
                {details.map((pc, i) => <path key={`d${i}`} className="pdet" d={pc.d} fill={pc.color} fillRule="evenodd" />)}
              </g>
            )}
          </>
        )}
        {/* Without a logo on file, the name stands in, set like the dashboard's headings. */}
        {!logo && <text className="rest" x={mapped ? g.lx : VW / 2} y={g.vh / 2 + 18} textAnchor={mapped ? 'start' : 'middle'} fontSize="52" fill={INK} letterSpacing="-0.9" style={v('--d', t(b.wipe))}>{orgName}</text>}
      </svg>
      {!bare && <button type="button" className="replay" onClick={() => { setRun(true); setNonce(n => n + 1); }}>Replay</button>}
    </div>
  );
}
