// Where an organization works, as the geography Fundir's network engine reads
// funders' grants, LinkedIn locations and peer organizations with.
//
// The Chicago preset is CYC's geography, character for character: the same
// expressions and labels the engine used when they were constants, so CYC's
// scoring and wording do not move. Any other organization gets its own city
// and state; Chicago-area organizations get the Chicago preset. Pure: no I/O.

export interface TenantGeo {
  /** The region preset this geography came from, or null when derived. */
  regionSlug: string | null;
  city: string;
  state: string;
  stateName: string;
  /** ZIP prefixes of the home county/metro (peer geography). Empty when unknown. */
  zipPrefixes: string[];
  /** "Cook County": what a ZIP-prefix match is called in a peer's reasons. */
  homeAreaLabel: string;
  /** A grant's stated geography in the home area. */
  localTerms: RegExp;
  /** A grant's stated purpose naming the home city. */
  purposeLocalTerms: RegExp;
  /** "Chicago / Illinois": scoring labels. */
  localLabel: string;
  /** "Chicago-area": untapped-funder wording. */
  areaLabel: string;
  /** A person's or company's location in the home area (LinkedIn). */
  locationTerms: RegExp;
  /** Same, including nearby towns, for corroborating a profile's identity. */
  locationLooseTerms: RegExp;
  /** "the Chicago area": identity-check wording. */
  locationLabel: string;
  /** "names Chicago / Illinois giving": a company's giving page. */
  namesLocalLabel: string;
  /** What a company's giving page must name for `chicago_named` (home area named) to be true. */
  localDefinition: string;
}

const NEVER = /(?!)/;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const STATE_NAMES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico',
  NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico',
};

/** CYC's geography. Every value here is the one the engine used before tenants existed. */
export const CHICAGO_GEO: TenantGeo = {
  regionSlug: 'chicago-metro',
  city: 'Chicago',
  state: 'IL',
  stateName: 'Illinois',
  zipPrefixes: ['600', '601', '602', '603', '604', '605', '606', '607', '608'],
  homeAreaLabel: 'Cook County',
  localTerms: /chicago|illinois|\bil\b|cook county/i,
  purposeLocalTerms: /chicago/i,
  localLabel: 'Chicago / Illinois',
  areaLabel: 'Chicago-area',
  locationTerms: /chicago|illinois|\bil\b/i,
  locationLooseTerms: /chicago|illinois|\bil\b|evanston|oak park|naperville|wheaton|elgin/i,
  locationLabel: 'the Chicago area',
  namesLocalLabel: 'names Chicago / Illinois giving',
  localDefinition: 'Chicago, Illinois or a Chicago neighborhood',
};

/** Municipalities of the six-county Chicago metro that a nonprofit is likely to list as its city. */
const CHICAGO_METRO_CITIES = new Set([
  'chicago', 'evanston', 'oak park', 'cicero', 'berwyn', 'skokie', 'des plaines', 'arlington heights', 'schaumburg', 'palatine',
  'oak lawn', 'orland park', 'tinley park', 'harvey', 'maywood', 'blue island', 'chicago heights', 'calumet city', 'park forest',
  'naperville', 'wheaton', 'downers grove', 'elmhurst', 'lombard', 'glen ellyn', 'aurora', 'elgin', 'waukegan', 'north chicago',
  'highland park', 'lake forest', 'joliet', 'bolingbrook', 'romeoville', 'mchenry', 'crystal lake', 'wilmette', 'winnetka',
  'glenview', 'northbrook', 'park ridge', 'niles', 'lincolnwood', 'morton grove', 'forest park', 'river forest', 'la grange',
  'westchester', 'bellwood', 'melrose park', 'franklin park', 'summit', 'bridgeview', 'burbank', 'evergreen park', 'markham',
  'dolton', 'riverdale', 'lansing', 'homewood', 'matteson', 'country club hills', 'hazel crest', 'carpentersville', 'mundelein',
]);

/** Is this city/ZIP in the Chicago metro (the region CYC's preset describes)? */
export function inChicagoMetro(city: string | null | undefined, state: string | null | undefined, zip?: string | null): boolean {
  if ((state ?? '').trim().toUpperCase() !== 'IL') return false;
  if (CHICAGO_METRO_CITIES.has((city ?? '').trim().toLowerCase())) return true;
  const z = (zip ?? '').trim();
  return !!z && CHICAGO_GEO.zipPrefixes.some(p => z.startsWith(p));
}

/**
 * An organization's geography. Chicago-metro organizations (by region pin,
 * city or ZIP) share CYC's preset, so the scorer reads Chicago and Cook County
 * giving as local for them too. Anyone else gets their own city and state;
 * an organization with neither gets a neutral geography that never claims a
 * local match.
 */
export function geoFor(input: { regionSlug?: string | null; city?: string | null; state?: string | null; zips?: string[] }): TenantGeo {
  const zips = (input.zips ?? []).filter(Boolean);
  if (input.regionSlug === 'chicago-metro' || inChicagoMetro(input.city, input.state, zips[0])) return CHICAGO_GEO;
  const city = (input.city ?? '').trim();
  const state = (input.state ?? '').trim().toUpperCase();
  const stateName = STATE_NAMES[state] ?? '';
  if (!city && !state) {
    return {
      regionSlug: null, city: '', state: '', stateName: '', zipPrefixes: [], homeAreaLabel: 'home area',
      localTerms: NEVER, purposeLocalTerms: NEVER, localLabel: 'Local', areaLabel: 'local',
      locationTerms: NEVER, locationLooseTerms: NEVER, locationLabel: 'the home area',
      namesLocalLabel: 'names local giving', localDefinition: 'the organization\'s home city or state',
    };
  }
  const parts = [city && esc(city), stateName && esc(stateName), state && `\\b${state}\\b`].filter(Boolean) as string[];
  const local = new RegExp(parts.join('|'), 'i');
  const label = [city, stateName].filter(Boolean).join(' / ') || state;
  const home = city || stateName || state;
  return {
    regionSlug: null,
    city, state, stateName,
    zipPrefixes: [...new Set(zips.map(z => z.slice(0, 3)).filter(p => /^\d{3}$/.test(p)))],
    homeAreaLabel: `${home} area`,
    localTerms: local,
    purposeLocalTerms: city ? new RegExp(esc(city), 'i') : local,
    localLabel: label,
    areaLabel: `${home}-area`,
    locationTerms: local,
    locationLooseTerms: local,
    locationLabel: `the ${home} area`,
    namesLocalLabel: `names ${label} giving`,
    localDefinition: [city, stateName].filter(Boolean).join(', ') || state,
  };
}
