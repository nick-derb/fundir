// Where the 'assemble' hero puts an organization's sites on its city map, and
// the partner lines that reach them. Deterministic for a given seed, so the
// server render and the browser agree (no hydration mismatch) and the picture
// is the same every visit. Times are seconds before the hero's time scale.

import { MAP_H, MAP_W, type CityMotif } from '@/lib/brand/cities';

export interface Site { x: number; y: number; color: number; appear: number; connect: number }
export interface Arc { d: string; color: number; start: number }

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function rng(seed: string): () => number {
  let a = hash(seed) || 1;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function layoutSites(seed: string, count: number, motif: CityMotif, colors: number, maxArcs = 56): { sites: Site[]; arcs: Arc[] } {
  const rand = rng(seed);
  const n = Math.max(0, Math.min(400, Math.round(count)));
  if (!n) return { sites: [], arcs: [] };

  // A jittered grid over the land, so sites spread like a city's schools do rather than clumping.
  let land = 0;
  for (let y = 0; y < MAP_H; y += 2) land += Math.max(0, motif.landRight(y) - 12) * 2;
  const step = Math.max(9, Math.sqrt(land / n) * 0.92);
  const cells: Array<{ x: number; y: number }> = [];
  for (let y = 10; y < MAP_H - 8; y += step) {
    for (let x = 12; x < motif.landRight(y) - 12; x += step) {
      const jx = x + (rand() - 0.5) * step * 0.8, jy = y + (rand() - 0.5) * step * 0.8;
      if (jx > 8 && jx < motif.landRight(jy) - 10 && jy > 8 && jy < MAP_H - 8) cells.push({ x: jx, y: jy });
    }
  }
  for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
  while (cells.length < n) {
    const y = 10 + rand() * (MAP_H - 20);
    cells.push({ x: 12 + rand() * (motif.landRight(y) - 26), y });
  }

  const sites: Site[] = cells.slice(0, n).map(c => ({
    x: r1(c.x), y: r1(c.y),
    color: Math.floor(rand() * colors) % Math.max(1, colors),
    appear: r1(0.55 + rand() * 0.85) ,
    // The connections sweep across the city from west to east.
    connect: Math.round((1.55 + (c.x / MAP_W) * 0.9 + rand() * 0.25) * 100) / 100,
  }));

  // Partners sit just outside the map and reach in to a sample of the sites.
  const hubs = [
    ...[0.15, 0.4, 0.65, 0.9].map(f => ({ x: -26, y: f * MAP_H })),
    ...[0.2, 0.5].map(f => ({ x: f * MAP_W, y: -22 })),
    ...[0.15, 0.45].map(f => ({ x: f * MAP_W, y: MAP_H + 22 })),
  ];
  const every = Math.max(1, Math.ceil(n / maxArcs));
  const arcs: Arc[] = [];
  sites.forEach((s, i) => {
    if (i % every) return;
    const h = hubs[Math.floor(rand() * hubs.length)];
    const mx = (h.x + s.x) / 2, my = (h.y + s.y) / 2;
    const dx = s.x - h.x, dy = s.y - h.y, len = Math.hypot(dx, dy) || 1;
    const bend = (rand() - 0.5) * 0.5 * len;
    const cx = mx - (dy / len) * bend, cy = my + (dx / len) * bend;
    arcs.push({ d: `M${r1(h.x)} ${r1(h.y)}Q${r1(cx)} ${r1(cy)} ${s.x} ${s.y}`, color: s.color, start: Math.round((s.connect - 0.45) * 100) / 100 });
  });
  return { sites, arcs };
}
