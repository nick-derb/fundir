// What an organization works on, as the vocabulary Fundir's network engine
// reads funders' grants and peer organizations with. One preset per broad
// cause (NTEE major group); every tenant resolves to one of them.
//
// The youth preset is CYC's vocabulary, character for character, so CYC's
// scoring, peer matching and wording are exactly what they were when these
// lived as constants in lib/network/scoring.ts and lib/network/peers.ts. Pure
// data and functions only: no I/O, safe to import anywhere and to unit-test.

export interface CausePopulation {
  /** A peer whose category contains this reads as the closest population match. */
  primary: string;
  primaryLabel: string;
  /** Categories that read as the same population, a step down. */
  secondary: string[];
  secondaryLabel: string;
  /** Population words in a peer's name. */
  nameTerms: RegExp;
  nameLabel: string;
}

export interface CauseProfile {
  key: string;
  label: string;
  /** NTEE major groups that are natural neighbors, with how close (0–1). */
  relatedMajors: Record<string, number>;
  /** Program vocabulary in a grant's stated purpose. Deliberately narrow. */
  programTerms: RegExp;
  /** Population vocabulary in a grant's stated purpose. */
  populationTerms: RegExp;
  /** Program vocabulary in a peer organization's name. */
  nameKeywords: RegExp;
  population: CausePopulation;
  /** "(youth centers)" after an exact NTEE match, "(youth development)" after a group match. */
  nteeLabel: string;
  nteeGroupLabel: string;
  /** "… grants with youth / education purposes" (untapped-funder wording). */
  programLabel: string;
  /** "… grants naming youth / children / families" (lead scoring). */
  populationLabel: string;
  /** "names youth or education programs" (a company's public giving page). */
  namedProgramsLabel: string;
  /** What a company's giving page must name for `youth_named` to be true. */
  namedProgramsDefinition: string;
}

const NEVER = /(?!)/;

/** CYC's vocabulary. Every value here is the one the engine used before tenants existed. */
export const YOUTH_CAUSE: CauseProfile = {
  key: 'youth',
  label: 'Youth development',
  relatedMajors: { O: 0.75, B: 0.55, P: 0.5, N: 0.45, S: 0.35 },
  programTerms: /after.?school|out.?of.?school|early childhood|pre-?k|head start|educat|mentor|workforce|career|literacy|stem|college|tutor|enrichment|summer|youth development|leadership/i,
  populationTerms: /\byouth\b|\bchildren\b|\bchild\b|\bteens?\b|young people|young adults|\bstudents?\b|\bkids\b|adolescen|\bfamilies\b/i,
  nameKeywords: /youth|boys|girls|children|child|teen|student|school|education|learning|mentor|after.?school|stem|science|workforce|career|financial literacy|entrepreneur|community center|settlement|family/i,
  population: {
    primary: 'youth development', primaryLabel: 'Youth development category',
    secondary: ['children', 'youth'], secondaryLabel: 'Children & youth services',
    nameTerms: /youth|children|child|teen|student|kids|boys|girls/i, nameLabel: 'Serves young people (by name)',
  },
  nteeLabel: 'youth centers',
  nteeGroupLabel: 'youth development',
  programLabel: 'youth / education',
  populationLabel: 'youth / children / families',
  namedProgramsLabel: 'names youth or education programs',
  namedProgramsDefinition: 'youth, children, students, teens, schools or K-12',
};

const cause = (c: Omit<CauseProfile, 'namedProgramsLabel'> & { namedProgramsLabel?: string }): CauseProfile => ({
  ...c,
  namedProgramsLabel: c.namedProgramsLabel ?? `names ${c.programLabel.replace(' / ', ' or ')} programs`,
});

export const CAUSES: Record<string, CauseProfile> = {
  youth: YOUTH_CAUSE,
  education: cause({
    key: 'education', label: 'Education',
    relatedMajors: { B: 0.8, O: 0.6, P: 0.4, A: 0.35, S: 0.3 },
    programTerms: /educat|literacy|tutor|school|academic|college|scholarship|stem|teacher|curriculum|learning|reading|math/i,
    populationTerms: /\bstudents?\b|\bchildren\b|\byouth\b|learners|\bteachers?\b|\bfamilies\b|first.?generation/i,
    nameKeywords: /school|academy|education|learning|literacy|college|scholar|tutor|reading|stem|teach/i,
    population: { primary: 'education', primaryLabel: 'Education category', secondary: ['school', 'students', 'literacy'], secondaryLabel: 'Students & schools', nameTerms: /school|student|academy|learning|literacy|scholar/i, nameLabel: 'Serves students (by name)' },
    nteeLabel: 'education', nteeGroupLabel: 'education',
    programLabel: 'education', populationLabel: 'students / schools / families',
    namedProgramsDefinition: 'education, schools, students, literacy or college access',
  }),
  human_services: cause({
    key: 'human_services', label: 'Human services',
    relatedMajors: { P: 0.8, L: 0.5, K: 0.5, F: 0.45, O: 0.45, S: 0.4 },
    programTerms: /human services|social services|case management|family support|basic needs|emergency assistance|self.?sufficiency|financial stability|domestic violence|reentry|senior services|disabilit/i,
    populationTerms: /\bfamilies\b|low.?income|\bseniors?\b|older adults|homeless|\bwomen\b|survivors|immigrants?|refugees?|people with disabilities|veterans?/i,
    nameKeywords: /family|families|services|community|center|aid|support|care|help|neighbor/i,
    population: { primary: 'human services', primaryLabel: 'Human services category', secondary: ['family', 'social services'], secondaryLabel: 'Family & social services', nameTerms: /family|families|senior|women|immigrant|refugee|veteran|disabilit/i, nameLabel: 'Serves families or a named community (by name)' },
    nteeLabel: 'human services', nteeGroupLabel: 'human services',
    programLabel: 'human services', populationLabel: 'families / low-income communities',
    namedProgramsDefinition: 'families, basic needs, social services or economic security',
  }),
  health: cause({
    key: 'health', label: 'Health',
    relatedMajors: { E: 0.8, F: 0.7, G: 0.65, H: 0.6, P: 0.45 },
    programTerms: /health|clinic|medical|mental health|behavioral|wellness|disease|prevention|treatment|substance|nutrition|maternal|hospital|care/i,
    populationTerms: /patients?|uninsured|underinsured|\bfamilies\b|\bchildren\b|\bseniors?\b|low.?income|people living with/i,
    nameKeywords: /health|clinic|medical|care|wellness|hospital|mental|recovery|hope/i,
    population: { primary: 'health', primaryLabel: 'Health category', secondary: ['clinic', 'mental health', 'medical'], secondaryLabel: 'Health & care services', nameTerms: /health|clinic|care|medical|wellness|recovery/i, nameLabel: 'Provides care (by name)' },
    nteeLabel: 'health', nteeGroupLabel: 'health',
    programLabel: 'health', populationLabel: 'patients / families / underserved communities',
    namedProgramsDefinition: 'health, wellness, medical care or mental health',
  }),
  arts: cause({
    key: 'arts', label: 'Arts & culture',
    relatedMajors: { A: 0.85, B: 0.4, O: 0.35, N: 0.3 },
    programTerms: /\barts?\b|music|theater|theatre|dance|museum|cultur|creative|artist|gallery|film|performance/i,
    populationTerms: /artists?|audiences?|\byouth\b|\bstudents?\b|communit/i,
    nameKeywords: /art|music|theat|dance|museum|cultur|creative|symphony|opera|gallery|film/i,
    population: { primary: 'arts', primaryLabel: 'Arts & culture category', secondary: ['music', 'theater', 'culture'], secondaryLabel: 'Arts programs', nameTerms: /art|music|theat|dance|museum|cultur/i, nameLabel: 'Arts organization (by name)' },
    nteeLabel: 'arts & culture', nteeGroupLabel: 'arts & culture',
    programLabel: 'arts / culture', populationLabel: 'artists / audiences / communities',
    namedProgramsDefinition: 'arts, music, theater, museums or culture',
  }),
  community: cause({
    key: 'community', label: 'Community development',
    relatedMajors: { S: 0.8, L: 0.6, J: 0.5, P: 0.45, W: 0.4 },
    programTerms: /community development|economic development|neighborhood|small business|revitaliz|civic|organizing|affordable|capacity building|entrepreneur/i,
    populationTerms: /residents|neighborhoods?|communit|small businesses|entrepreneurs|low.?income/i,
    nameKeywords: /community|neighborhood|development|alliance|council|partnership|renewal|united/i,
    population: { primary: 'community', primaryLabel: 'Community development category', secondary: ['neighborhood', 'economic development'], secondaryLabel: 'Neighborhood & economic development', nameTerms: /community|neighborhood|residents|renewal/i, nameLabel: 'Community-based (by name)' },
    nteeLabel: 'community development', nteeGroupLabel: 'community improvement',
    programLabel: 'community / economic development', populationLabel: 'residents / neighborhoods',
    namedProgramsDefinition: 'community development, neighborhoods or economic opportunity',
  }),
  environment: cause({
    key: 'environment', label: 'Environment & animals',
    relatedMajors: { C: 0.85, D: 0.6, S: 0.3 },
    programTerms: /environment|conservation|climate|sustainab|water|land|park|nature|energy|wildlife|animal|green/i,
    populationTerms: /communit|residents|\byouth\b|volunteers?/i,
    nameKeywords: /environment|conservation|nature|green|river|lake|park|land|climate|wildlife|animal|garden/i,
    population: { primary: 'environment', primaryLabel: 'Environment category', secondary: ['conservation', 'animals'], secondaryLabel: 'Conservation & animal welfare', nameTerms: /nature|green|river|park|land|wildlife|animal/i, nameLabel: 'Environmental organization (by name)' },
    nteeLabel: 'environment', nteeGroupLabel: 'environment',
    programLabel: 'environment / conservation', populationLabel: 'communities / volunteers',
    namedProgramsDefinition: 'environment, conservation, climate or animals',
  }),
  housing: cause({
    key: 'housing', label: 'Housing & shelter',
    relatedMajors: { L: 0.85, P: 0.55, S: 0.5 },
    programTerms: /housing|shelter|homeless|eviction|rental|home.?ownership|affordable|supportive housing/i,
    populationTerms: /homeless|unhoused|tenants?|renters?|\bfamilies\b|low.?income|veterans?/i,
    nameKeywords: /housing|home|shelter|habitat|homes|dwelling/i,
    population: { primary: 'housing', primaryLabel: 'Housing category', secondary: ['shelter', 'homeless'], secondaryLabel: 'Shelter & homelessness services', nameTerms: /housing|home|shelter|habitat/i, nameLabel: 'Housing provider (by name)' },
    nteeLabel: 'housing', nteeGroupLabel: 'housing & shelter',
    programLabel: 'housing / shelter', populationLabel: 'tenants / families / people experiencing homelessness',
    namedProgramsDefinition: 'housing, shelter or homelessness',
  }),
  workforce: cause({
    key: 'workforce', label: 'Workforce & employment',
    relatedMajors: { J: 0.85, B: 0.5, P: 0.5, S: 0.45, O: 0.4 },
    programTerms: /workforce|job training|employment|career|apprentice|skills|vocational|reentry|placement/i,
    populationTerms: /job.?seekers|workers|adults|young adults|\byouth\b|returning citizens|unemployed/i,
    nameKeywords: /work|jobs|career|employment|skills|training|opportunit/i,
    population: { primary: 'employment', primaryLabel: 'Employment category', secondary: ['workforce', 'job training'], secondaryLabel: 'Workforce development', nameTerms: /work|jobs|career|employment|skills/i, nameLabel: 'Workforce program (by name)' },
    nteeLabel: 'employment', nteeGroupLabel: 'employment',
    programLabel: 'workforce / employment', populationLabel: 'job seekers / workers / young adults',
    namedProgramsDefinition: 'workforce development, jobs or career training',
  }),
  food: cause({
    key: 'food', label: 'Food & nutrition',
    relatedMajors: { K: 0.85, P: 0.55, E: 0.35 },
    programTerms: /food|hunger|nutrition|meals?|pantry|food bank|agricultur|garden|grocery/i,
    populationTerms: /\bfamilies\b|low.?income|\bseniors?\b|\bchildren\b|food.?insecure|neighbors/i,
    nameKeywords: /food|pantry|hunger|meal|kitchen|farm|garden|nutrition/i,
    population: { primary: 'food', primaryLabel: 'Food & nutrition category', secondary: ['hunger', 'nutrition'], secondaryLabel: 'Hunger relief', nameTerms: /food|pantry|hunger|meal|kitchen/i, nameLabel: 'Food program (by name)' },
    nteeLabel: 'food & nutrition', nteeGroupLabel: 'food, agriculture & nutrition',
    programLabel: 'food / nutrition', populationLabel: 'families / neighbors facing food insecurity',
    namedProgramsDefinition: 'food access, hunger relief or nutrition',
  }),
  general: cause({
    key: 'general', label: 'Community nonprofit',
    relatedMajors: { P: 0.5, S: 0.5, B: 0.4, O: 0.4 },
    programTerms: /community|program|services|support|capacity/i,
    populationTerms: /communit|residents|\bfamilies\b|low.?income|underserved/i,
    nameKeywords: NEVER,
    population: { primary: 'community', primaryLabel: 'Community category', secondary: [], secondaryLabel: 'Community services', nameTerms: NEVER, nameLabel: 'Community-serving (by name)' },
    nteeLabel: 'same field', nteeGroupLabel: 'same field',
    programLabel: 'community', populationLabel: 'communities / families',
    namedProgramsDefinition: 'community programs',
  }),
};

/** NTEE major group → cause. "N" (recreation & sports) reads as youth, as CYC's peer model did. */
const MAJOR_TO_CAUSE: Record<string, string> = {
  O: 'youth', N: 'youth', B: 'education', P: 'human_services', E: 'health', F: 'health', G: 'health', H: 'health',
  A: 'arts', S: 'community', W: 'community', C: 'environment', D: 'environment', L: 'housing', J: 'workforce', K: 'food',
};

/** Segment rows (config) → cause, for orgs pinned to a segment. */
const SEGMENT_TO_CAUSE: Record<string, string> = { 'youth-ost': 'youth' };

/**
 * Which cause an organization works on: its segment when pinned, else its
 * NTEE code, else the words of its mission, priorities and name. Falls back to
 * the general preset, which scores conservatively rather than guessing.
 */
export function inferCause(input: { segmentSlug?: string | null; ntee?: string | null; text?: string | null }): CauseProfile {
  const seg = input.segmentSlug ? SEGMENT_TO_CAUSE[input.segmentSlug] : undefined;
  if (seg) return CAUSES[seg];
  const major = (input.ntee ?? '').trim().toUpperCase()[0];
  if (major && MAJOR_TO_CAUSE[major]) return CAUSES[MAJOR_TO_CAUSE[major]];
  const text = (input.text ?? '').trim();
  if (text) {
    let best: CauseProfile | null = null, bestHits = 0;
    for (const c of Object.values(CAUSES)) {
      if (c.key === 'general') continue;
      const words = text.split(/[^A-Za-z-]+/).filter(Boolean);
      const hits = words.filter(w => c.programTerms.test(w) || c.populationTerms.test(w) || c.nameKeywords.test(w)).length;
      if (hits > bestHits) { best = c; bestHits = hits; }
    }
    if (best && bestHits >= 2) return best;
  }
  return CAUSES.general;
}

/** "youth / children / families" → "youth, children or families" (evidence wording). */
export function populationPhrase(c: Pick<CauseProfile, 'populationLabel'>): string {
  const p = c.populationLabel.split(' / ');
  return p.length > 1 ? `${p.slice(0, -1).join(', ')} or ${p[p.length - 1]}` : p[0];
}

/** "youth" in "the program officer for youth grants". */
export const grantNoun = (c: Pick<CauseProfile, 'key' | 'programLabel'>) => (c.key === 'youth' ? 'youth' : c.programLabel.split(' / ')[0]);

/** The NTEE code that best stands for a cause when an org has none on file. */
export const CAUSE_DEFAULT_NTEE: Record<string, string> = {
  youth: 'O20', education: 'B90', human_services: 'P20', health: 'E20', arts: 'A20', community: 'S20',
  environment: 'C30', housing: 'L20', workforce: 'J20', food: 'K30', general: 'P99',
};
