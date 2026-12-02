'use client';

/* ==================================================================
   AssembleHero — a tenant's post-login hero, built entirely from its
   brand record (lib/brand/types.ts): logo, traced mark pieces, colors,
   city, site count, captions, tagline and stats.

   The sequence (≈6.5s, once per browser session, then a static rest):
     1. The city: street grid, shoreline, river and diagonal avenues draw.
     2. The sites: every school/center appears on the map.
     3. The community: partner lines reach in from outside the city; each
        site lights up in a brand color and is ringed (surrounded).
     4. The flag: the map steps aside; the city's flag forms, one star per
        logo piece; the stars take the brand colors…
     5. …and fly into place as the pieces of the mark, which assembles; its
        flag (if any) rises; the mark hops. A flag stripe becomes the logo's
        rule; the wordmark wipes in; tagline and stats settle.
   The rest state is the base state; motion only ever adds to it, so
   reduced-motion users and the server render see the finished picture.
================================================================== */

import React, { useEffect, useId, useMemo, useState } from 'react';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import { accentsOf, type BrandLogo, type HeroConfig, type TenantBrand } from '@/lib/brand/types';
import { MAP_H, MAP_W, motifFor } from '@/lib/brand/cities';
import { layoutSites } from '@/lib/brand/sites';

type AssembleConfig = Extract<HeroConfig, { scene: 'assemble' }>;

const INK = '#14181A';
const RULE = '#D9DDDB';
const MUTED = '#6B7371';
const PAPER = '#FBFBFA';
const FUNDIR = '#0C6B5A';

const VW = 1200, VH = 400;
const LX = 72, LY = 104, LH = 176, LW_MAX = 420;          // logo lockup at rest
const MX = 612, MY = 36;                                    // map at rest
const INTRO_S = 1.42;                                       // map scale while the city is the subject
const INTRO_X = VW / 2 - (MAP_W / 2) * INTRO_S, INTRO_Y = VH / 2 - (MAP_H / 2) * INTRO_S;
const BAND_X = 60, BAND_W = 470, STRIPE_H = 22, TOP_Y = 150, BOT_Y = 232, STAR_Y = 202, STAR_R = 21;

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

function buildCss(id: string, logo: BrandLogo | undefined, pieceTargets: Array<{ sx: number; tx: number; ty: number }>) {
  const p = `.ah-${id}`;
  const box = logo ? logoBox(logo) : null;
  const rule = logo?.rule && box
    ? { x: LX + logo.rule.x * box.s, y: LY + logo.rule.y * box.s, w: logo.rule.w * box.s, h: Math.max(1.5, logo.rule.h * box.s), color: logo.rule.color }
    : null;
  const flights = pieceTargets.map((pt, i) => {
    const total = 1.15;
    return `@keyframes ah-st-${id}-${i}{
 0%{transform:translate(${pt.sx}px,${STAR_Y}px) scale(0) rotate(-70deg);opacity:1}
 20%{transform:translate(${pt.sx}px,${STAR_Y}px) scale(1.16) rotate(0deg)}
 26%{transform:translate(${pt.sx}px,${STAR_Y}px) scale(1) rotate(0deg)}
 ${((0.65 / total) * 100).toFixed(1)}%{transform:translate(${pt.sx}px,${STAR_Y}px) scale(1) rotate(0deg);animation-timing-function:cubic-bezier(.5,0,.2,1)}
 100%{transform:translate(${pt.tx}px,${pt.ty}px) scale(.3) rotate(140deg);opacity:0}
}`;
  }).join('\n');
  const toRule = rule ? (() => {
    const sx = rule.w / BAND_W, sy = rule.h / STRIPE_H;
    return `@keyframes ah-rule-${id}{0%{transform:none}100%{transform:translate(${(rule.x - sx * BAND_X).toFixed(2)}px,${(rule.y - sy * BOT_Y).toFixed(2)}px) scale(${sx.toFixed(4)},${sy.toFixed(4)})}}
@keyframes ah-rulec-${id}{to{fill:${rule.color}}}`;
  })() : '';

  return `
${p}{position:relative;width:100%;background:${PAPER};border:1px solid ${RULE};border-radius:8px;overflow:hidden}
${p} svg{display:block;width:100%;height:auto}
${p} text{font-family:'JetBrains Mono Variable',ui-monospace,SFMono-Regular,Menlo,monospace;font-feature-settings:'tnum' 1}
${p} .tf{transform-box:view-box;transform-origin:0 0}
${p} .fb{transform-box:fill-box;transform-origin:center}

/* rest state = base state */
${p} .map{transform:translate(${MX}px,${MY}px)}
${p} .cap,${p} .fb-band{opacity:0}
${p} .arc{opacity:.12}
${p} .cap{paint-order:stroke;stroke:${PAPER};stroke-width:5px;stroke-linejoin:round}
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
${p}.animate .cap{animation:ah-cap var(--l) ease-out var(--d) both}
${p}.animate .fb-band{opacity:1;animation:ah-on .01s linear ${t(2.95)} both}
${p}.animate .stripe{animation:ah-sx .36s cubic-bezier(.3,.7,.3,1) var(--d) both}
${p}.animate .stt-c{transform-origin:${BAND_X + BAND_W}px ${TOP_Y}px;animation:ah-sxout .3s cubic-bezier(.6,0,.8,.4) ${t(4.05)} forwards}
${p}.animate .sb-m{animation:ah-rule-${id} .5s cubic-bezier(.6,0,.2,1) ${t(4.15)} both${rule ? '' : `,ah-out .3s ease-in ${t(4.15)} forwards`}}
${p}.animate .sb-r{animation:ah-sx .36s cubic-bezier(.3,.7,.3,1) ${t(3.01)} both${rule ? `,ah-rulec-${id} .5s ease ${t(4.15)} forwards,ah-out .25s ease-in ${t(5.15)} forwards` : ''}}
${p}.animate .st{animation:var(--n) ${t(1.15)} linear var(--d) both}
${p}.animate .stc{animation:ah-in .22s ease-out var(--c) both}
${p}.animate .pc{animation:ah-pop .48s cubic-bezier(.3,1.5,.5,1) var(--d) both}
${p}.animate .pflag{transform-box:fill-box;transform-origin:0% 100%;animation:ah-rise .38s cubic-bezier(.3,1.3,.5,1) ${t(4.5)} both,ah-wave .7s ease-in-out ${t(4.9)} 1}
${p}.animate .hop{transform-box:fill-box;transform-origin:center bottom;animation:ah-hop .45s cubic-bezier(.3,0,.3,1) ${t(4.62)} 1}
${p}.animate .wipe{animation:ah-wipe .66s cubic-bezier(.2,.8,.3,1) ${t(4.72)} both}
${p}.animate .pdet{animation:ah-in .3s ease-out ${t(5.2)} both}
${p}.animate .rest{animation:ah-rest .45s ease-out var(--d) both}

@keyframes ah-map-${id}{0%{transform:translate(${INTRO_X.toFixed(1)}px,${INTRO_Y.toFixed(1)}px) scale(${INTRO_S})}100%{transform:translate(${MX}px,${MY}px) scale(1)}}
@keyframes ah-in{from{opacity:0}to{opacity:1}}
@keyframes ah-out{to{opacity:0}}
@keyframes ah-on{from{opacity:1}to{opacity:1}}
@keyframes ah-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes ah-grid{from{opacity:0}to{opacity:1}}
@keyframes ah-dot{0%{opacity:0;transform:scale(0)}70%{opacity:1;transform:scale(1.5)}100%{opacity:1;transform:scale(1)}}
@keyframes ah-pulse{0%{opacity:0;transform:scale(1)}1%{opacity:.9;transform:scale(1)}100%{opacity:0;transform:scale(3.6)}}
@keyframes ah-ring{from{opacity:0;transform:scale(.3)}to{opacity:.5;transform:scale(1)}}
@keyframes ah-arcrest{to{opacity:.12}}
@keyframes ah-cap{0%{opacity:0;transform:translateY(5px)}12%{opacity:1;transform:none}86%{opacity:1;transform:none}100%{opacity:0;transform:translateY(-3px)}}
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

${p} .replay{position:absolute;top:14px;right:16px;font-family:'JetBrains Mono Variable',ui-monospace,monospace;font-size:10px;
 letter-spacing:.14em;color:${MUTED};background:${PAPER};border:1px solid ${RULE};border-radius:4px;padding:5px 9px;
 cursor:pointer;opacity:0;transition:opacity .18s ease,color .18s ease,border-color .18s ease}
${p}:hover .replay,${p} .replay:focus-visible{opacity:1}
${p} .replay:hover{color:${INK};border-color:#B9C0BD}
${p} .replay:focus-visible{outline:2px solid ${FUNDIR};outline-offset:2px}

@media (prefers-reduced-motion: reduce){ ${p}.animate *{animation:none!important} }
`;
}

export function AssembleHero({ brand, orgName, seed, storageKey }: {
  brand: TenantBrand & { hero: AssembleConfig };
  orgName: string;
  /** Fixes where the sites land (stable per organization). */
  seed: string;
  storageKey: string;
}) {
  const cfg = brand.hero;
  const logo = brand.logo;
  const rawId = useId();
  const id = rawId.replace(/[^a-zA-Z0-9]/g, '');
  const [run, setRun] = useState(false);
  const [nonce, setNonce] = useState(0);

  // Decide on the client only (the server renders the rest state): play once per session, from the next frame.
  useEffect(() => {
    let played = false;
    try { played = sessionStorage.getItem(storageKey) === '1'; } catch { /* private mode */ }
    if (played) return;
    const f = requestAnimationFrame(() => {
      try { sessionStorage.setItem(storageKey, '1'); } catch { /* ignore */ }
      setRun(true);
    });
    return () => cancelAnimationFrame(f);
  }, [storageKey]);

  const motif = useMemo(() => motifFor(cfg.city), [cfg.city]);
  const accents = useMemo(() => accentsOf(brand), [brand]);
  const { sites, arcs } = useMemo(() => layoutSites(seed, cfg.sites, motif, accents.length), [seed, cfg.sites, motif, accents.length]);
  const box = logo ? logoBox(logo) : null;
  const pieces = (logo?.pieces ?? []).filter(pc => pc.kind === 'piece');
  const flagPieces = (logo?.pieces ?? []).filter(pc => pc.kind === 'flag');
  const details = (logo?.pieces ?? []).filter(pc => pc.kind === 'detail');
  const targets = useMemo(() => {
    if (!logo) return [];
    const b = logoBox(logo);
    const ps = (logo.pieces ?? []).filter(pc => pc.kind === 'piece');
    return ps.map((pc, i) => ({
      sx: BAND_X + (i + 0.5) * (BAND_W / ps.length),
      tx: +(LX + pc.cx * b.s).toFixed(1), ty: +(LY + pc.cy * b.s).toFixed(1),
    }));
  }, [logo]);
  const css = useMemo(() => buildCss(id, logo, targets), [id, logo, targets]);

  const land = motif.shore ? `M0 0 L${motif.shore.slice(1)} L0 ${MAP_H} Z` : `M0 0H${MAP_W}V${MAP_H}H0Z`;
  const water = motif.shore ? `${motif.shore} L${MAP_W + 40} ${MAP_H} L${MAP_W + 40} 0 Z` : null;
  const wmFrom = logo && box ? LX + (pieces.length ? (logo.wordmarkFromX ?? 0) : 0) * box.s : LX;
  const v = (k: string, val: string) => ({ [k]: val }) as React.CSSProperties;
  const label = `${orgName}${cfg.tagline ? ` — ${cfg.tagline}` : ''}`;

  const gridLines: string[] = [];
  for (let x = motif.grid; x < MAP_W; x += motif.grid) gridLines.push(`M${x} 0V${MAP_H}`);
  for (let y = motif.grid; y < MAP_H; y += motif.grid) gridLines.push(`M0 ${y}H${MAP_W}`);

  const capWindows: Array<[number, number]> = [[0.45, 1.85], [1.85, 3.15], [3.15, 4.5]];

  return (
    <div className={`ah-${id}${run ? ' animate' : ''}`}>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <svg key={nonce} viewBox={`0 0 ${VW} ${VH}`} role="img" aria-label={label}>
        <defs>
          <clipPath id={`land-${id}`}><path d={land} /></clipPath>
          <pattern id={`hatch-${id}`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M0 0V7" stroke={motif.water} strokeWidth="1.2" />
          </pattern>
          {box && logo && (
            <clipPath id={`wm-${id}`}>
              <rect className="wipe tf" x={wmFrom} y={LY - 8} width={LX + box.w - wmFrom + 4} height={box.h + 16}
                style={{ transformOrigin: `${wmFrom}px 0px` }} />
            </clipPath>
          )}
        </defs>

        {/* ── the city ───────────────────────────────────────────── */}
        <g className="map tf">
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
          {motif.label && (
            <text className="fade" x="8" y="-8" fontSize="9" letterSpacing="2.2" fill={MUTED} style={v('--d', t(0.2))}>{motif.label.toUpperCase()}</text>
          )}
          {motif.waterLabel && (
            <text className="fade" transform={`translate(${MAP_W - 14} 26) rotate(90)`} fontSize="8" letterSpacing="2.6" fill="#3E7FA8" fillOpacity=".75" style={v('--d', t(0.5))}>
              {motif.waterLabel.toUpperCase()}
            </text>
          )}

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
        </g>

        {/* ── narration ──────────────────────────────────────────── */}
        <text className="fade" x={LX} y="52" fontSize="11" letterSpacing="3.3" fill={MUTED} style={v('--d', t(0.05))}>FUNDIR.AI</text>
        {cfg.captions.slice(0, 3).map((c, i) => (
          <text key={i} className="cap" x={LX} y="80" fontSize="13" letterSpacing="2.4" fill={INK}
            style={{ ['--d' as string]: t(capWindows[i][0]), ['--l' as string]: t(capWindows[i][1] - capWindows[i][0]) } as React.CSSProperties}>
            {c.toUpperCase()}
          </text>
        ))}

        {/* ── the flag beat ──────────────────────────────────────── */}
        {pieces.length > 0 && (
          <g className="fb-band">
            <g className="stt-c tf">
              <rect className="stripe tf" x={BAND_X} y={TOP_Y} width={BAND_W} height={STRIPE_H} fill={motif.flag.stripe}
                style={{ transformOrigin: `${BAND_X}px ${TOP_Y}px`, ['--d' as string]: t(2.95) } as React.CSSProperties} />
            </g>
            <g className="sb-m tf">
              <rect className="sb-r tf" x={BAND_X} y={BOT_Y} width={BAND_W} height={STRIPE_H} fill={motif.flag.stripe}
                style={{ transformOrigin: `${BAND_X}px ${BOT_Y}px` }} />
            </g>
            {targets.map((pt, i) => (
              <g key={i} className="st tf" style={{ ['--n' as string]: `ah-st-${id}-${i}`, ['--d' as string]: t(3.15 + i * 0.07) } as React.CSSProperties}>
                <path d={starPath(motif.flag.starPoints, STAR_R)} fill={motif.flag.star} />
                <path className="stc" d={starPath(motif.flag.starPoints, STAR_R)} fill={pieces[i].color} style={v('--c', t(3.55 + i * 0.05))} />
              </g>
            ))}
          </g>
        )}

        {/* ── the lockup ─────────────────────────────────────────── */}
        {logo && box && (
          <>
            <image href={logo.url} x={LX} y={LY} width={box.w} height={box.h} preserveAspectRatio="xMinYMin meet" clipPath={`url(#wm-${id})`} />
            {pieces.length > 0 && (
              <g transform={`translate(${LX} ${LY}) scale(${box.s.toFixed(5)})`}>
                <g className="hop">
                  {pieces.map((pc, i) => (
                    <path key={i} className="pc fb" d={pc.d} fill={pc.color} fillRule="evenodd" style={v('--d', t(4.08 + i * 0.07))} />
                  ))}
                  {flagPieces.map((pc, i) => <path key={`f${i}`} className="pflag" d={pc.d} fill={pc.color} fillRule="evenodd" />)}
                </g>
                {details.map((pc, i) => <path key={`d${i}`} className="pdet" d={pc.d} fill={pc.color} fillRule="evenodd" />)}
              </g>
            )}
          </>
        )}
        {!logo && <text className="rest" x={LX} y={LY + 90} fontSize="44" fontWeight="800" fill={accents[0]} style={{ fontFamily: "'Inter Variable',system-ui,sans-serif", ['--d' as string]: t(4.7) } as React.CSSProperties}>{orgName}</text>}

        {cfg.tagline && (
          <text className="rest" x={LX} y={LY + (box?.h ?? LH) + 36} fontSize="11" letterSpacing="2.4" fill={MUTED} style={v('--d', t(5.25))}>
            {cfg.tagline.toUpperCase()}
          </text>
        )}
        {cfg.stats.length > 0 && (
          <text className="rest" x={LX} y={LY + (box?.h ?? LH) + 66} fontSize="12.5" letterSpacing="1.2" style={v('--d', t(5.35))}>
            {cfg.stats.map((s, i) => (
              <React.Fragment key={i}>
                <tspan dx={i ? 26 : 0} fill={(brand.palette ?? accents)[i % (brand.palette ?? accents).length]} fontWeight="700">{s.value}</tspan>
                <tspan fill={MUTED}> {s.label.toUpperCase()}</tspan>
              </React.Fragment>
            ))}
          </text>
        )}
      </svg>
      <button type="button" className="replay" onClick={() => { setRun(true); setNonce(n => n + 1); }}>REPLAY</button>
    </div>
  );
}
