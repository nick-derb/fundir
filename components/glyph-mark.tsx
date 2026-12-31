'use client';

/* The Fundir mark drawn in glyphs, as on the home page (public/landing-v2/js/field.js)
   and the request-access page. Used on the sign-in page.

   - The glyphs shimmer slowly, and a lit current runs around the outline of the
     mark: the circle, and the two strokes of the F in the direction the arrow points.
   - A soft circle deepens the glyphs under the pointer, as it does on the home page.
   - `busy` fills the mark with ink, the same move the home page makes on scroll,
     and speeds the current up. It drains again if sign-in fails.

   Decorative only: aria-hidden, no pointer events, paused off screen, and a single
   still frame for visitors who prefer reduced motion. */

import { useEffect, useRef } from 'react';

type Pt = [number, number];
type Cell = { x: number; y: number; m: number; h: number; d: number; sx: number; sy: number; path: number; s: number };

const TAU = Math.PI * 2;
const BOX = 440; // the mark is 425 x 374, centred in a 440 square
const OX = 7.5, OY = 33;
const MAP_N = 220;
const INK = '#101917';
const COLORS = ['58,110,88', '10,62,52', '143,185,164', '232,244,237']; // on paper, lit on paper, on ink, lit on ink
const SET = [0, 1, 2, 0, 1, 3, 4, 5, 6, 1, 0, 3];

const ARROW: Pt[] = [[161, 143], [174, 76], [301, 76], [301, 57], [377, 100], [301, 144], [301, 125], [215, 125], [211, 143], [161, 143]];
const STEM: Pt[] = [[20, 210], [148, 210], [131, 296], [181, 296], [198, 210], [252, 210], [288, 192], [301, 161], [20, 161]];

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (t: number) => t * t * (3 - 2 * t);
const outCubic = (t: number) => 1 - Math.pow(1 - t, 3);

function rng(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

/** How solid the mark is at each point of a MAP_N square. */
function markMap(): Float32Array {
  const map = new Float32Array(MAP_N * MAP_N);
  const c = document.createElement('canvas'); c.width = c.height = MAP_N;
  const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return map;
  const k = MAP_N / BOX; g.setTransform(k, 0, 0, k, OX * k, OY * k);
  const gr = g.createLinearGradient(70, 40, 400, 340);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.55, 'rgba(0,0,0,.78)'); gr.addColorStop(1, 'rgba(0,0,0,.5)');
  g.fillStyle = gr; g.beginPath(); g.arc(239, 187, 186, 0, TAU); g.rect(0, 132, 70, 29); g.fill();
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
  g.beginPath(); ARROW.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.fill();
  g.beginPath(); g.moveTo(0, 161); g.lineTo(301, 161); g.quadraticCurveTo(299, 206, 252, 210);
  g.lineTo(198, 210); g.lineTo(181, 296); g.lineTo(131, 296); g.lineTo(148, 210); g.lineTo(0, 210); g.closePath(); g.fill();
  const d = g.getImageData(0, 0, MAP_N, MAP_N).data;
  for (let i = 0; i < map.length; i++) map[i] = d[i * 4 + 3] / 255;
  return map;
}

/** The three outlines the current runs along, sampled at even steps. */
function outlines(): Pt[][] {
  const even = (pts: Pt[], n: number) => {
    const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])), total = seg.reduce((a, b) => a + b, 0), out: Pt[] = [];
    for (let j = 0; j < n; j++) {
      let left = (j / n) * total, i = 0; while (i < seg.length - 1 && left > seg[i]) left -= seg[i++];
      const t = left / seg[i]; out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]);
    }
    return out;
  };
  const circle: Pt[] = Array.from({ length: 260 }, (_, i) => { const a = Math.PI * 1.07 + (i / 260) * TAU; return [239 + Math.cos(a) * 181, 187 + Math.sin(a) * 181]; });
  return [circle, even(ARROW, 200), even(STEM, 220)];
}

/** Glyphs drawn as strokes, so they never wait for a font. */
function atlas(cell: number, dpr: number) {
  const s = Math.ceil(cell * dpr), c = document.createElement('canvas'); c.width = s * 7; c.height = s * COLORS.length;
  const g = c.getContext('2d')!;
  COLORS.forEach((col, row) => {
    for (let i = 0; i < 7; i++) {
      g.save(); g.translate(i * s + s / 2, row * s + s / 2); g.scale(s, s);
      g.strokeStyle = g.fillStyle = `rgb(${col})`; g.lineWidth = Math.max(1 / s, 0.115); g.lineCap = g.lineJoin = 'round'; g.beginPath();
      if (i === 0) { g.moveTo(-.24, .26); g.lineTo(0, -.28); g.lineTo(.24, .26); g.stroke(); }
      if (i === 1) { g.moveTo(-.24, -.26); g.lineTo(0, .28); g.lineTo(.24, -.26); g.stroke(); }
      if (i === 2) { g.moveTo(-.16, -.34); g.lineTo(.2, .3); g.moveTo(0, -.04); g.lineTo(-.22, .3); g.stroke(); }
      if (i === 3) { g.arc(0, 0, .1, 0, TAU); g.fill(); }
      if (i === 4) { g.moveTo(-.24, -.11); g.lineTo(.24, -.11); g.moveTo(-.24, .11); g.lineTo(.24, .11); g.stroke(); }
      if (i === 5) { g.moveTo(-.22, 0); g.lineTo(.22, 0); g.stroke(); }
      if (i === 6) { g.arc(0, -.18, .085, 0, TAU); g.fill(); g.beginPath(); g.arc(0, .18, .085, 0, TAU); g.fill(); }
      g.restore();
    }
  });
  return { c, s };
}

export function GlyphMark({ busy = false, className }: { busy?: boolean; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const busyRef = useRef(busy);
  const redraw = useRef<(() => void) | null>(null);

  useEffect(() => { busyRef.current = busy; redraw.current?.(); }, [busy]);

  useEffect(() => {
    const canvas = ref.current, g = canvas?.getContext('2d'); if (!canvas || !g) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const map = markMap(), paths = outlines();
    let cells: Cell[] = [], sprite = atlas(8, 1), w = 0, h = 0, L = 0, cx = 0, cy = 0, dpr = 1;
    let raf = 0, last = 0, t = still ? 6 : 0, run = 0, fill = 0, visible = true;
    const ptr = { x: 0, y: 0, tx: 0, ty: 0, on: false, a: 0 };

    const layout = () => {
      w = canvas.clientWidth; h = canvas.clientHeight; if (!w || !h) return;
      dpr = Math.min(2, window.devicePixelRatio || 1); canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      L = Math.min(w, h) * 0.98; const step = L / clamp(Math.round(L / 8.4), 30, 74), k = BOX / L, x0 = (w - L) / 2, y0 = (h - L) / 2, R = rng(77);
      cx = x0 + (239 + OX) / k; cy = y0 + (187 + OY) / k; cells = [];
      for (let gy = step / 2; gy < L; gy += step) for (let gx = step / 2; gx < L; gx += step) {
        const m = map[((gy / L * MAP_N) | 0) * MAP_N + ((gx / L * MAP_N) | 0)]; if (m < 0.09) continue;
        const ux = gx * k - OX, uy = gy * k - OY; let best = 1e9, path = -1, s = 0;
        paths.forEach((p, pi) => p.forEach(([px, py], j) => { const d = (px - ux) ** 2 + (py - uy) ** 2; if (d < best) { best = d; path = pi; s = j / p.length; } }));
        if (Math.sqrt(best) > step * k * 1.05) path = -1;
        const a = Math.atan2(gy - L / 2, gx - L / 2) + (R() - 0.5) * 0.8, r = L * (0.5 + R() * 0.32);
        cells.push({ x: x0 + gx, y: y0 + gy, m, h: R(), d: R(), sx: w / 2 + Math.cos(a) * r, sy: h / 2 + Math.sin(a) * r, path, s });
      }
      sprite = atlas(step * 1.02, dpr);
    };

    /* Brightness of the current at position s on an outline: a head and a fading tail. */
    const current = (path: number, s: number) => {
      if (path < 0) return 0;
      const heads = path === 0 ? 2 : 1, tail = path === 0 ? 0.2 : 0.42; let b = 0;
      for (let i = 0; i < heads; i++) { const back = (((run * (path === 0 ? 0.062 : 0.085) + i / heads + path * 0.37) - s) % 1 + 1) % 1; if (back < tail) b = Math.max(b, Math.pow(1 - back / tail, 1.5)); }
      return b;
    };

    const draw = () => {
      if (!w) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      const intro = still ? 1 : clamp(t / 1.7, 0, 1), rad = fill * L * 0.462, s = sprite.s, ds = s / dpr, pr = L * 0.2;
      if (rad > 0.5) { g.fillStyle = INK; g.beginPath(); g.arc(cx, cy, rad, 0, TAU); g.fill(); }
      for (const c of cells) {
        const e = intro >= 1 ? 1 : outCubic(clamp((intro - c.d * 0.42) / 0.58, 0, 1)); if (e <= 0) continue;
        const x = c.sx + (c.x - c.sx) * e, y = c.sy + (c.y - c.sy) * e;
        const n = (Math.sin(x * 0.022 + t * 0.95) + Math.sin(y * 0.0185 - t * 0.74) + Math.sin((x + y) * 0.0147 + t * 1.22)) / 3;
        const gi = SET[(((n * 0.5 + 0.5) * 0.7 + c.h * 0.3) * 11.99) | 0];
        const onInk = rad > 0.5 && (x - cx) ** 2 + (y - cy) ** 2 < (rad - 2) ** 2;
        let a = (0.2 + c.m * 0.5) * (c.m < 0.6 ? 0.76 + 0.24 * n : 1) * (onInk ? 1.25 : 1);
        if (c.path >= 0) a = Math.max(a, onInk ? 0.62 : 0.5);
        g.globalAlpha = Math.min(1, a * e); g.drawImage(sprite.c, gi * s, (onInk ? 2 : 0) * s, s, s, x - ds / 2, y - ds / 2, ds, ds);
        let lit = current(c.path, c.s) * smooth(clamp((intro - 0.75) * 4, 0, 1));
        if (ptr.a > 0.01) { const q = Math.hypot(x - ptr.x, y - ptr.y) / pr; if (q < 1) lit = Math.max(lit, smooth(1 - clamp((q - 0.55) / 0.45, 0, 1)) * ptr.a * 0.85); }
        if (lit > 0.02) { g.globalAlpha = lit; g.drawImage(sprite.c, gi * s, (onInk ? 3 : 1) * s, s, s, x - ds / 2, y - ds / 2, ds, ds); }
      }
      g.globalAlpha = 1;
    };

    const frame = (now: number) => {
      raf = 0; const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      const b = busyRef.current; run += dt * (1 + fill * 2.4);
      fill += ((b ? 1 : 0) - fill) * (1 - Math.exp(-dt * (b ? 5 : 7))); if (!b && fill < 0.004) fill = 0;
      if (ptr.on && ptr.a < 0.02) { ptr.x = ptr.tx; ptr.y = ptr.ty; }
      const k = 1 - Math.exp(-dt * 8); ptr.x += (ptr.tx - ptr.x) * k; ptr.y += (ptr.ty - ptr.y) * k;
      ptr.a += ((ptr.on ? 1 : 0) - ptr.a) * (1 - Math.exp(-dt * 5));
      draw(); if (visible && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (still) { fill = busyRef.current ? 1 : 0; draw(); return; } if (!raf && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    redraw.current = kick;

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return; const r = canvas.getBoundingClientRect(); ptr.tx = e.clientX - r.left; ptr.ty = e.clientY - r.top;
      ptr.on = Math.hypot(ptr.tx - cx, ptr.ty - cy) < L * 0.56;
    };
    const onLeave = () => { ptr.on = false; };
    const ro = new ResizeObserver(() => { layout(); if (still) draw(); });
    const io = new IntersectionObserver(es => { visible = es[es.length - 1].isIntersecting; kick(); });
    layout(); ro.observe(canvas); io.observe(canvas); kick();
    if (!still) { window.addEventListener('pointermove', onMove, { passive: true }); document.documentElement.addEventListener('pointerleave', onLeave); }
    document.addEventListener('visibilitychange', kick);
    return () => {
      cancelAnimationFrame(raf); raf = 0; visible = false; redraw.current = null; ro.disconnect(); io.disconnect();
      window.removeEventListener('pointermove', onMove); document.documentElement.removeEventListener('pointerleave', onLeave); document.removeEventListener('visibilitychange', kick);
    };
  }, []);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
