// Person-name handling for the board cross-reference: split a name into
// first / middle / last, treat common nicknames as the same first name
// (Rick = Richard), and know which surnames are too common to mean anything
// on their own. Pure; no server imports.

export interface NameParts {
  /** Lowercase, accents and punctuation removed. */
  first: string;
  middle: string[];
  last: string;
  /** Every surname form a match may use: "garcia-lopez" gives garcialopez, garcia and lopez. */
  surnames: string[];
  /** Generational suffix (jr, sr, ii, iii…) when the name has one: Basil Sr. and Basil Jr. are two people. */
  gen: string | null;
  display: string;
}

const HONORIFICS = /^(mr|mrs|ms|miss|mx|dr|hon|rev|prof|sir|dame|judge|the)$/;
const GENERATIONS = /^(jr|sr|ii|iii|iv)$/;
const SUFFIXES = /^(jr|sr|ii|iii|iv|v|esq|phd|md|mba|cpa|cfa|jd|dds|msw|med|rn|ret)$/;
const PARTICLES = new Set(['de', 'del', 'della', 'der', 'di', 'da', 'du', 'la', 'le', 'van', 'von', 'st', 'mac']);

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** "Basil Quillfeather Jr." → { first: basil, last: quillfeather }. Null when there is no usable name. */
export function nameParts(raw: string | null | undefined): NameParts | null {
  if (!raw) return null;
  const display = String(raw).replace(/\s+/g, ' ').trim();
  let s = fold(display).replace(/\(.*?\)|["“”]/g, ' ');
  // "Quillfeather, Theodore P." → "Theodore P. Quillfeather" (only when the comma is not before a suffix)
  const comma = s.match(/^([^,]+),\s*([^,]+)$/);
  if (comma && !SUFFIXES.test(comma[2].replace(/[.\s]/g, ''))) s = `${comma[2]} ${comma[1]}`;
  s = s.replace(/['’`]/g, '').replace(/[^a-z\- ]/g, ' ');
  const all = s.split(/\s+/).filter(Boolean);
  const gen = all.find(t => GENERATIONS.test(t)) ?? null;
  const tokens = all.filter(t => !HONORIFICS.test(t) && !SUFFIXES.test(t));
  if (tokens.length < 2) return null;
  const first = tokens[0];
  let lastStart = tokens.length - 1;
  while (lastStart > 1 && PARTICLES.has(tokens[lastStart - 1])) lastStart--;
  const last = tokens.slice(lastStart).join('').replace(/-/g, '');
  const lastRaw = tokens.slice(lastStart).join(' ');
  const middle = tokens.slice(1, lastStart);
  const surnames = new Set<string>([last]);
  // "garcia-lopez" also matches garcia and lopez; "van der berg" also matches berg.
  if (/[-\s]/.test(lastRaw)) for (const p of lastRaw.split(/[-\s]/)) if (p.length > 1 && !PARTICLES.has(p)) surnames.add(p);
  // A middle token right before a hyphenless last name can be a maiden name ("Mary Smith Jones"); it is not added — too noisy.
  return { first: first.replace(/-/g, ''), middle, last, surnames: [...surnames], gen, display };
}

/** Names with "and" / "&" in them name two people ("Theodore and Wren Quillfeather"). */
export function splitCouple(raw: string | null | undefined): string[] {
  const s = String(raw ?? '').trim();
  const m = s.match(/^(.+?)\s+(?:and|&)\s+(.+)$/i);
  if (!m) return s ? [s] : [];
  const a = m[1].trim(), b = m[2].trim();
  // "Theodore and Wren Quillfeather": the first half has no surname, so it borrows the second's.
  if (!/\s/.test(a) && /\s/.test(b)) return [`${a} ${b.split(/\s+/).slice(1).join(' ')}`, b];
  return [a, b];
}

const NICKNAME_GROUPS = [
  'richard rick rich dick ricky', 'robert rob bob bobby robbie bert', 'william will bill billy liam willy', 'james jim jimmy jamie',
  'joseph joe joey', 'thomas tom tommy', 'michael mike mikey mick', 'david dave davey', 'daniel dan danny', 'christopher chris kit',
  'christine chris chrissy christina tina', 'katherine catherine kathryn kate katie kathy cathy kay kat kathleen', 'elizabeth liz beth betsy eliza lisa libby betty',
  'margaret peggy peg maggie meg marge margie greta', 'susan sue susie suzanne', 'edward ed eddie ted ned', 'theodore ted teddy theo', 'anthony tony',
  'andrew andy drew', 'steven stephen steve', 'gregory greg', 'jeffrey jeff geoffrey', 'john jack johnny jon', 'jonathan jon', 'nicholas nick nicky',
  'matthew matt', 'patrick pat paddy', 'patricia pat patty trish tricia', 'samuel sam sammy', 'samantha sam', 'alexander alex al sandy', 'alexandra alex sandra sandy',
  'benjamin ben benny', 'charles charlie chuck chas', 'lawrence larry laurence', 'kenneth ken kenny', 'ronald ron ronnie', 'donald don donnie',
  'timothy tim timmy', 'gerald jerry gerry', 'jennifer jen jenny jenn', 'rebecca becky becca', 'deborah debbie deb debra', 'abigail abby abbie gail',
  'frederick fred freddy', 'henry hank harry', 'harold harry hal', 'francis frank fran', 'franklin frank', 'albert al bert', 'alan al allen allan',
  'philip phil phillip', 'douglas doug', 'raymond ray', 'walter walt wally', 'joan joanie', 'terrence terry', 'theresa teresa terry tess', 'victoria vicky tori',
  'cynthia cindy', 'amanda mandy', 'allison alison ally allie', 'nathan nate', 'nathaniel nate nat', 'zachary zach zack', 'joshua josh', 'eugene gene',
  'martin marty', 'mitchell mitch', 'leonard len lenny leo', 'eleanor ellie nora', 'dorothy dot dottie', 'barbara barb barbie', 'jacqueline jackie',
  'judith judy', 'pamela pam', 'carolyn carol', 'caroline carrie', 'stanley stan', 'vincent vince vinny', 'louis lou', 'louise lou', 'gabriel gabe',
  'jacob jake', 'maximilian max', 'maxwell max', 'peter pete', 'russell russ', 'ronald ron', 'william bill', 'evan ev', 'frances fran frannie',
];
const NICK: Map<string, Set<string>> = (() => {
  const m = new Map<string, Set<string>>();
  for (const g of NICKNAME_GROUPS) {
    const names = g.split(' ');
    for (const n of names) { const set = m.get(n) ?? new Set<string>(); names.forEach(x => set.add(x)); m.set(n, set); }
  }
  return m;
})();

/** Same first name, allowing for nicknames (Rick / Richard) and a bare initial ("R."). */
export function sameFirstName(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length === 1 || b.length === 1) return a[0] === b[0];
  return NICK.get(a)?.has(b) ?? false;
}

/** Middle names only disagree when both are given and neither is an initial of the other. */
export function middlesAgree(a: string[], b: string[]): boolean {
  if (!a.length || !b.length) return true;
  return a[0][0] === b[0][0];
}

/** The same person's name written two ways: same surname, compatible first and middle names. */
export function sameName(a: NameParts, b: NameParts): boolean {
  if (a.gen && b.gen && a.gen !== b.gen) return false;
  return a.last === b.last && sameFirstName(a.first, b.first) && middlesAgree(a.middle, b.middle);
}

export const sharesSurname = (a: NameParts, b: NameParts) => a.surnames.some(s => b.surnames.includes(s));

// The most common US surnames (Census 2010, roughly the top 250). Two people
// sharing one of these say nothing about family on their own.
const COMMON = new Set(`smith johnson williams brown jones garcia miller davis rodriguez martinez hernandez lopez gonzalez wilson anderson thomas taylor moore
jackson martin lee perez thompson white harris sanchez clark ramirez lewis robinson walker young allen king wright scott torres nguyen hill flores green adams
nelson baker hall rivera campbell mitchell carter roberts gomez phillips evans turner diaz parker cruz edwards collins reyes stewart morris morales murphy cook
rogers gutierrez ortiz morgan cooper peterson bailey reed kelly howard ramos kim cox ward richardson watson brooks chavez wood james bennett gray mendoza ruiz
hughes price alvarez castillo sanders patel myers long ross foster jimenez powell jenkins perry russell sullivan bell coleman butler henderson barnes gonzales
fisher vasquez simmons romero jordan patterson alexander hamilton graham reynolds griffin wallace moreno west cole hayes bryant herrera gibson ellis tran
medina aguilar stevens murray ford castro marshall owens harrison fernandez mcdonald woods washington kennedy wells vargas henry chen freeman webb tucker
guzman burns crawford olson simpson porter hunter gordon mendez silva shaw snyder mason dixon munoz hunt hicks holmes palmer wagner black robertson boyd rose
stone salazar fox warren mills meyer rice schmidt garza daniels ferguson nichols stephens soto weaver ryan gardner payne grant dunn kelley spencer hawkins
arnold pierce vazquez hansen peters santos hart bradley knight elliott cunningham duncan armstrong hudson carroll lane riley andrews alvarado ray delgado berry
perkins hoffman johnston matthews pena richards contreras willis carpenter lawrence sandoval wang li liu zhang singh shah khan cohen obrien oconnor
miller weber schneider fischer becker schultz walsh byrne quinn`.split(/\s+/).filter(Boolean));

export const isCommonSurname = (s: string) => COMMON.has(s);
