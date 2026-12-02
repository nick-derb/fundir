import { describe, it, expect } from 'vitest';
import { parseBrand, accentsOf, type MarkPiece } from '@/lib/brand/types';
import { brandFor, logoUrlFor, CYC_BRAND } from '@/lib/brand/resolve';
import { brandIconSrc } from '@/lib/brand/icon';
import { openingCookieName } from '@/lib/brand/opening';
import { layoutSites } from '@/lib/brand/sites';
import { motifFor, MAP_H, MAP_W } from '@/lib/brand/cities';
import { prospectFrom } from '@/lib/prospects';
import { previewDashboard } from '@/lib/prospects/preview-data';
import { workspaceSetup } from '@/lib/setup-steps';

const piece = (over: Record<string, unknown> = {}) => ({ d: 'M0 0L10 0L10 10Z', color: '#05559D', cx: 5, cy: 3, kind: 'piece', ...over }) as MarkPiece;

// A fictional prospect (real prospect records are kept out of the repository).
const TOKEN = 'fixture-token-0123456789abc';
const record = {
  slug: 'northside-youth', orgName: 'Northside Youth Collaborative', shortName: 'Northside Youth', expiresAt: '2027-03-31',
  brand: {
    logo: { url: 'data:image/png;base64,iVBORw0KGgo=', width: 400, height: 180, wordmarkFromX: 120,
      pieces: [piece({ color: '#0A7F4F', cx: 20 }), piece({ color: '#D7263D', cx: 60 }), piece({ kind: 'flag', cx: 40, cy: 1 }), piece({ kind: 'detail', cx: 90 })] },
    palette: ['#0A7F4F', '#D7263D'],
    hero: { scene: 'assemble', city: 'chicago', sites: 120, tagline: 'Youth, together' },
  },
  facts: [{ text: 'A cited fact', source: 'https://example.org/report' }, { text: 'Uncited', source: 'javascript:void(0)' }],
  setup: [{ key: 'record', status: 'done', label: 'Built', detail: 'd' }, { key: 'history', status: 'todo', label: 'History', detail: 'd' }, { key: 'x', status: 'weird', label: 'X', detail: 'd' }],
};
const rows = [{ token: TOKEN, record }];

describe('brand records', () => {
  it('reads a well-formed brand and drops anything unsafe or malformed', () => {
    const b = parseBrand({
      logo: { url: '/brands/x/logo.webp', width: 500, height: 225, pieces: [piece(), piece({ d: 'M0 0<script>' }), piece({ color: 'red' })], rule: { x: 1, y: 2, w: 3, h: 1, color: '#F69021' } },
      palette: ['#05559D', 'not-a-color'],
      hero: { scene: 'assemble', city: 'Chicago', sites: 9999, tagline: 'T', captions: ['ignored'], stats: [{ value: '1', label: 'ignored' }] },
    })!;
    expect(b.logo!.pieces).toHaveLength(1);
    expect(b.logo!.rule!.color).toBe('#F69021');
    expect(b.palette).toEqual(['#05559D']);
    expect(b.hero).toEqual({ scene: 'assemble', city: 'chicago', sites: 400, tagline: 'T' });
    expect(parseBrand({ hero: { scene: 'assemble', sites: 239, dots: 60.4 } })!.hero).toMatchObject({ sites: 239, dots: 60 });
    expect(parseBrand({ hero: { scene: 'assemble', sites: 239 } })!.hero).not.toHaveProperty('dots');
    expect(parseBrand({ hero: { scene: 'assemble', sites: 0, map: false } })!.hero).toMatchObject({ map: false });
    expect(parseBrand({ hero: { scene: 'assemble', sites: 0, map: 'no' } })!.hero).not.toHaveProperty('map');
    expect(parseBrand({ hero: { scene: 'assemble', sites: 0, map: false, dock: true } })!.hero).toMatchObject({ map: false, dock: true });
    expect(parseBrand({ hero: { scene: 'assemble', sites: 0, dock: 1 } })!.hero).not.toHaveProperty('dock');
    expect(parseBrand({ logo: { url: 'javascript:alert(1)', width: 1, height: 1 } })).toBeNull();
    expect(parseBrand({ hero: { scene: 'unknown' } })).toBeNull();
    expect(parseBrand(null)).toBeNull();
  });

  it('keeps CYC on its own hero whatever its record says, and reads everyone else from theirs', () => {
    expect(brandFor('CYC2026', { brand: { hero: { scene: 'assemble', sites: 3 } } })).toBe(CYC_BRAND);
    expect(CYC_BRAND.hero).toEqual({ scene: 'cyc-skyline' });
    expect(brandFor('NEW2027', { brand: { hero: { scene: 'cyc-skyline' } } })!.hero).toEqual({ scene: 'cyc-skyline' });
    expect(brandFor('NEW2027', {})).toBeNull();
    expect(logoUrlFor('CYC2026', {})).toBe('/cyc-logo.png');
    expect(logoUrlFor('NEW2027', { brand: { logo: { url: '/b/l.png', width: 2, height: 1 } } })).toBe('/b/l.png');
  });

  it('takes hero colors from the traced pieces, then the palette', () => {
    expect(accentsOf({ logo: { url: '/l.png', width: 1, height: 1, pieces: [piece({ color: '#111111' }), piece({ color: '#222222' }), piece({ color: '#111111' })] } })).toEqual(['#111111', '#222222']);
    expect(accentsOf({ palette: ['#333333'] })).toEqual(['#333333']);
    expect(accentsOf({})).toHaveLength(1);
  });

  it('names the once-per-session opening cookie safely', () => {
    expect(openingCookieName('21c106ca-ac94-49d1-864f-d627de191c05')).toBe('fundir_opened_21c106ca-ac94-49d1-864f-d627de191c05');
    expect(openingCookieName('a b;c=d')).toBe('fundir_opened_a_b_c_d');
  });

  it('builds a square, crisp sidebar icon from the traced mark', () => {
    const src = brandIconSrc({ logo: { url: '/l.png', width: 100, height: 50, pieces: [piece()] } })!;
    expect(src.startsWith('data:image/svg+xml')).toBe(true);
    expect(decodeURIComponent(src)).toMatch(/viewBox="-?[\d.]+ -?[\d.]+ ([\d.]+) \1"/);
    expect(brandIconSrc({ logo: { url: '/l.png', width: 1, height: 1 } })).toBe('/l.png');
  });
});

describe('the hero city map', () => {
  const chicago = motifFor('chicago');
  it('places every site on land, the same way every time', () => {
    const a = layoutSites('northside-youth', 239, chicago, 4), b = layoutSites('northside-youth', 239, chicago, 4);
    expect(a).toEqual(b);
    expect(a.sites).toHaveLength(239);
    for (const s of a.sites) {
      expect(s.x).toBeGreaterThan(0); expect(s.y).toBeGreaterThan(0); expect(s.y).toBeLessThan(MAP_H);
      expect(s.x).toBeLessThan(chicago.landRight(s.y));
      expect(s.appear).toBeLessThan(s.connect);
    }
    expect(a.arcs.length).toBeLessThanOrEqual(57);
    expect(layoutSites('other-org', 239, chicago, 4).sites).not.toEqual(a.sites);
  });
  it('falls back to a plain grid for a city without a motif', () => {
    const m = motifFor('Milwaukee');
    expect(m.rivers).toEqual([]);
    expect(layoutSites('x', 20, m, 2).sites.every(s => s.x < MAP_W)).toBe(true);
  });
});

describe('prospect previews', () => {
  it('opens only with the right token, and not after the link expires', () => {
    const p = prospectFrom(TOKEN, rows, new Date('2026-12-02'))!;
    expect(p.orgName).toBe('Northside Youth Collaborative');
    expect(p.brand.logo!.url.startsWith('data:image/png;base64,')).toBe(true);
    expect(p.brand.logo!.pieces!.filter(x => x.kind === 'piece')).toHaveLength(2);
    expect(p.facts).toEqual([{ text: 'A cited fact', source: 'https://example.org/report' }]);
    expect(p.setup.map(s => s.status)).toEqual(['done', 'todo', 'todo']);
    expect(prospectFrom('not-the-token-at-all', rows)).toBeNull();
    expect(prospectFrom(TOKEN.slice(0, 10), rows)).toBeNull();
    expect(prospectFrom(TOKEN, rows, new Date('2030-01-01'))).toBeNull();
  });

  it('shows day one with the setup checklist, and the sample view without it', () => {
    const p = prospectFrom(TOKEN, rows, new Date('2026-12-02'))!;
    const day1 = previewDashboard(p, 'day-one').data;
    expect(day1.setup!.total).toBe(3);
    expect(day1.firstName).toBe('Northside Youth');
    expect(day1.hero!.brand.hero).toMatchObject({ scene: 'assemble', sites: 120 });
    expect(day1.deadlines).toEqual([]);
    const sample = previewDashboard(p, 'sample');
    expect(sample.data.hero).toEqual(day1.hero);
    expect(sample.data.setup).toBeNull();
    expect(sample.brief).toBeDefined();
  });
});

describe('workspace setup', () => {
  const none = { hasBrand: false, peers: 0, leads: 0, history: false, calendar: false, roster: 0, briefSignals: 0 };
  it('tracks what is in, running and needed', () => {
    const s = workspaceSetup(none)!;
    expect(s.done).toBe(1);
    expect(s.steps.find(x => x.key === 'network')!.status).toBe('todo');
    expect(workspaceSetup({ ...none, peers: 40 })!.steps.find(x => x.key === 'network')!.status).toBe('active');
    expect(workspaceSetup({ ...none, peers: 40, leads: 12, history: true })!.done).toBe(3);
  });
  it('goes away once everything is in', () => {
    expect(workspaceSetup({ hasBrand: true, peers: 40, leads: 12, history: true, calendar: true, roster: 9, briefSignals: 3 })).toBeNull();
  });
});
