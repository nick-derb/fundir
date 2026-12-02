// An organization's brand, as data: its logo (optionally broken into the
// colored pieces its mark is made of), its colors, and the hero its dashboard
// opens with. Stored on organizations.profile_data.brand for a workspace, or
// on a prospect record (lib/prospects) for a preview. Nothing here names an
// organization: every tenant's look comes from its own record.

/** One colored piece of a logo mark, in the logo image's pixel coordinates. */
export interface MarkPiece {
  /** SVG path data (even-odd fill, so a piece can carry holes). */
  d: string;
  color: string;
  /** Centroid, where the piece pops in from. */
  cx: number;
  cy: number;
  /** 'piece': assembles in the hero. 'flag': rises from the roofline once the pieces land. 'detail': fades in last (®, ™). */
  kind: 'piece' | 'flag' | 'detail';
}

export interface BrandLogo {
  /** The full logo (mark and wordmark), any web image format. */
  url: string;
  /** Intrinsic size, so the traced pieces line up with the image. */
  width: number;
  height: number;
  /** The mark traced into pieces (scripts/trace-logo-mark.py). Without them the hero reveals the whole image. */
  pieces?: MarkPiece[];
  /** Where the wordmark begins (logo x); the image is revealed from here, the traced mark draws the rest. */
  wordmarkFromX?: number;
  /** A rule in the lockup (logo coordinates) the hero can draw into place. */
  rule?: { x: number; y: number; w: number; h: number; color: string };
}

export type HeroConfig =
  /** CYC's hand-built skyline-to-wordmark sequence. */
  | { scene: 'cyc-skyline' }
  /**
   * The organization's city drawn as a map; its sites appear and are
   * connected; motifs from the city's flag carry the logo's colors into
   * place; the mark assembles; the wordmark, tagline and stats settle.
   */
  | {
      scene: 'assemble';
      /** A city motif from lib/brand/cities (map, river, lakefront, flag). Unknown cities get a plain grid. */
      city?: string;
      /** How many sites (schools, centers, clinics…) the organization has. */
      sites: number;
      /** How many to draw on the map (a picture, not a census). Default: up to 90. */
      dots?: number;
      /** false: no city map; the city's flag forms on its own and turns into the logo. Default true. */
      map?: boolean;
      /**
       * true: play as a full-screen opening, once per session, whose mark then flies into its place
       * in the sidebar as the dashboard appears, instead of a card on the dashboard.
       */
      dock?: boolean;
      /** Read to screen readers with the organization's name; never drawn (the hero's only text is the logo). */
      tagline?: string;
    };

export interface TenantBrand {
  logo?: BrandLogo;
  /** Brand colors, most prominent first. */
  palette?: string[];
  hero?: HeroConfig | null;
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const HEX = /^#[0-9a-f]{3,8}$/i;
const SAFE_URL = /^(\/[\w\-./]+|https:\/\/[\w\-./%?=&]+|data:image\/(?:png|webp|jpeg|svg\+xml);base64,[A-Za-z0-9+/=]+)$/i;

/** Read a brand from untrusted JSON (profile_data.brand or a prospect record); drops anything malformed. */
export function parseBrand(raw: unknown): TenantBrand | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const out: TenantBrand = {};

  const l = r.logo as Record<string, unknown> | undefined;
  if (l && isStr(l.url) && SAFE_URL.test(l.url) && isNum(l.width) && isNum(l.height) && l.width > 0 && l.height > 0) {
    const pieces = Array.isArray(l.pieces)
      ? (l.pieces as Array<Record<string, unknown>>).filter(p => isStr(p.d) && !/[^MLHVCSQTAZmlhvcsqtaz0-9.,\-\s]/.test(p.d as string) && isStr(p.color) && HEX.test(p.color as string) && isNum(p.cx) && isNum(p.cy))
        .map(p => ({ d: p.d as string, color: p.color as string, cx: p.cx as number, cy: p.cy as number, kind: (['piece', 'flag', 'detail'] as const).find(k => k === p.kind) ?? 'piece' }))
      : undefined;
    const rule = l.rule as Record<string, unknown> | undefined;
    out.logo = {
      url: l.url, width: l.width, height: l.height,
      ...(pieces?.length ? { pieces } : {}),
      ...(isNum(l.wordmarkFromX) ? { wordmarkFromX: l.wordmarkFromX } : {}),
      ...(rule && isNum(rule.x) && isNum(rule.y) && isNum(rule.w) && isNum(rule.h) && isStr(rule.color) && HEX.test(rule.color)
        ? { rule: { x: rule.x, y: rule.y, w: rule.w, h: rule.h, color: rule.color } } : {}),
    };
  }

  if (Array.isArray(r.palette)) {
    const p = (r.palette as unknown[]).filter((c): c is string => isStr(c) && HEX.test(c));
    if (p.length) out.palette = p;
  }

  const h = r.hero as Record<string, unknown> | null | undefined;
  if (h === null) out.hero = null;
  else if (h && h.scene === 'cyc-skyline') out.hero = { scene: 'cyc-skyline' };
  else if (h && h.scene === 'assemble') {
    out.hero = {
      scene: 'assemble',
      ...(isStr(h.city) ? { city: h.city.toLowerCase() } : {}),
      sites: Math.max(0, Math.min(400, Math.round(isNum(h.sites) ? h.sites : 0))),
      ...(isNum(h.dots) ? { dots: Math.max(0, Math.min(400, Math.round(h.dots))) } : {}),
      ...(typeof h.map === 'boolean' ? { map: h.map } : {}),
      ...(typeof h.dock === 'boolean' ? { dock: h.dock } : {}),
      ...(isStr(h.tagline) ? { tagline: h.tagline } : {}),
    };
  }

  return out.logo || out.palette || out.hero !== undefined ? out : null;
}

/** The hero's colors: the logo pieces' colors, else the palette, else Fundir's. */
export function accentsOf(brand: TenantBrand): string[] {
  const fromPieces = [...new Set((brand.logo?.pieces ?? []).filter(p => p.kind === 'piece').map(p => p.color))];
  if (fromPieces.length) return fromPieces;
  if (brand.palette?.length) return brand.palette;
  return ['#0C6B5A'];
}
