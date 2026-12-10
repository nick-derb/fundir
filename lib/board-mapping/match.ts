// The cross-reference: people a board member can reach (their Raiser's Edge
// solicitees, and the board members themselves) against the boards of the
// foundations on the cultivation list. It does by rule what the team was
// doing by hand with a chatbot, and says only what the data shows:
//
//   same name       the solicitee (or board member) has the same name as a
//                   foundation's trustee: maybe the same person
//   possible family a shared surname that is not a common one, made stronger
//                   when the foundation carries the name, the notes mention
//                   the foundation or trustee, or the city matches
//   same employer   the address block's employer is the trustee's employer,
//                   or the company behind a corporate foundation
//   named in notes  the Raiser's Edge notes name the foundation or a trustee
//
// A suggestion is a lead to verify, never a finding. Accepting one creates a
// tracker row marked "Research needed" and unverified; dismissing one hides it.
// Pure: no server imports, so it runs in tests on made-up people.

import { normalizeOrgName, ORG_STOPWORDS, canonicalEmployer } from '@/lib/network/normalize';
import { nameParts, splitCouple, sameName, sharesSurname, isCommonSurname, type NameParts } from './names';
import type { ConnectionDraft } from './vocab';

export interface Candidate {
  /** Stable across uploads: the list's board member plus the constituent. */
  key: string;
  kind: 'solicitee' | 'board';
  name: string;
  board_member: { name: string; person_id: string | null };
  solicitee_id?: string | null;
  city?: string | null;
  state?: string | null;
  employer?: string | null;
  notes?: string | null;
  lifetime_giving?: number | null;
}

export interface FoundationContact {
  foundation: string;
  name: string;
  title: string | null;
  source: 'cultivation' | 'graph';
  current_org?: string | null;
  location?: string | null;
}

export type SuggestionKind = 'same_person' | 'family' | 'employer' | 'mentioned';

export interface Suggestion {
  key: string;
  kind: SuggestionKind;
  score: number;
  candidate: Pick<Candidate, 'kind' | 'name' | 'solicitee_id' | 'city' | 'state' | 'employer' | 'lifetime_giving'>;
  board_member: { name: string; person_id: string | null };
  foundation: string;
  contact: { name: string; title: string | null } | null;
  /** Other trustees of the same foundation the same evidence touches (e.g. the rest of the family). */
  others: Array<{ name: string; title: string | null }>;
  reasons: string[];
  draft: ConnectionDraft;
}

export interface Tracked { foundation_name: string; connector: string | null; board_member: string | null; foundation_contact: string | null }

export const KIND_LABEL: Record<SuggestionKind, string> = {
  same_person: 'Same name', family: 'Possible family', employer: 'Same employer', mentioned: 'Named in notes',
};

const STOP = new Set([...ORG_STOPWORDS, 'family', 'charitable', 'memorial', 'endowment', 'giving', 'program']);
/** "The Quillfeather Family Foundation" → "quillfeather"; used for employer and mention checks. */
export function foundationCore(name: string): string {
  return normalizeOrgName(name).split(' ').filter(w => w && !STOP.has(w)).join(' ');
}
export const foundationKey = (name: string) => normalizeOrgName(name);

const ROLE_RULES: Array<[RegExp, string]> = [
  [/vice[ -]?chair/i, 'Vice Chair'], [/\bpresident\b/i, 'President'], [/\bchair/i, 'Chair'], [/executive director/i, 'Executive Director'],
  [/\bceo\b|chief executive/i, 'CEO'], [/program officer/i, 'Program Officer'], [/trustee/i, 'Trustee'], [/director/i, 'Director'],
  [/advis[oe]r/i, 'Advisor'], [/member/i, 'Board Member'],
];
/** A trustee's title as one of the tracker's roles ("President and Director" → President); null when none fits. */
export function roleFor(title: string | null | undefined): string | null {
  const t = title ?? '';
  if (/vice president/i.test(t)) return /director/i.test(t) ? 'Director' : null;
  return ROLE_RULES.find(([re]) => re.test(t))?.[1] ?? null;
}
const seniority = (title: string | null) => {
  const t = (title ?? '').toLowerCase();
  if (/vice/.test(t)) return 2;
  if (/president|chair/.test(t)) return 0;
  if (/ceo|chief executive|executive director/.test(t)) return 1;
  if (/treasurer|secretary/.test(t)) return 3;
  if (/director|trustee/.test(t)) return 4;
  return 5;
};

const words = (s: string) => ` ${s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
const mentions = (haystack: string, needle: string) => needle.trim().length >= 5 && haystack.includes(` ${words(needle).trim()} `);

interface Group { foundation: string; key: string; core: string; contacts: Array<FoundationContact & { parts: NameParts | null }> }

export function findSuggestions(input: {
  candidates: Candidate[];
  contacts: FoundationContact[];
  tracked?: Tracked[];
  dismissed?: ReadonlySet<string>;
  /** Priority already set for a foundation in the tracker, by foundationKey. */
  priorities?: ReadonlyMap<string, string>;
}): Suggestion[] {
  const groups = new Map<string, Group>();
  for (const c of input.contacts) {
    const key = foundationKey(c.foundation);
    if (!key || !c.name) continue;
    const g = groups.get(key) ?? { foundation: c.foundation, key, core: foundationCore(c.foundation), contacts: [] };
    const parts = nameParts(c.name);
    // The same trustee from two sources (cultivation list and 990): keep the first, which is the cultivation list.
    // Within one source two similar names are two people (Basil and Basil Jr.).
    if (!g.contacts.some(x => x.source !== c.source && x.parts && parts && sameName(x.parts, parts))) g.contacts.push({ ...c, parts });
    groups.set(key, g);
  }
  // How many foundations each surname appears at: a name on five boards is not a family signal.
  const surnameSpread = new Map<string, number>();
  for (const g of groups.values()) for (const s of new Set(g.contacts.flatMap(c => c.parts?.surnames ?? []))) surnameSpread.set(s, (surnameSpread.get(s) ?? 0) + 1);

  const trackedKeys = new Set<string>();
  for (const t of input.tracked ?? []) {
    const fk = foundationKey(t.foundation_name);
    const who = nameParts(t.connector) ?? nameParts(t.board_member);
    if (who) trackedKeys.add(`${fk}|${who.first[0]}|${who.last}`);
  }
  const isTracked = (fk: string, p: NameParts) => trackedKeys.has(`${fk}|${p.first[0]}|${p.last}`);

  const out: Suggestion[] = [];
  for (const cand of input.candidates) {
    const names = splitCouple(cand.name);
    const people = names.map(n => ({ raw: n, parts: nameParts(n) })).filter((p): p is { raw: string; parts: NameParts } => !!p.parts);
    if (!people.length) continue;
    const notes = cand.notes ? words(cand.notes) : '';
    const employer = cand.kind === 'solicitee' ? canonicalEmployer(cand.employer) : null;
    const employerCore = employer ? foundationCore(employer.display) : '';
    const city = (cand.city ?? '').trim().toLowerCase();

    for (const g of groups.values()) {
      if (people.some(p => isTracked(g.key, p.parts))) continue;
      const key = `${cand.key}|${g.key}`;
      if (input.dismissed?.has(key)) continue;

      let kind: SuggestionKind | null = null;
      let score = 0;
      const reasons: string[] = [];
      let hits: Group['contacts'] = [];
      let who = people[0];

      // 1. Same name as a trustee.
      for (const p of people) {
        const same = g.contacts.filter(c => c.parts && sameName(p.parts, c.parts));
        if (same.length) {
          kind = 'same_person'; hits = same; who = p;
          score = cand.kind === 'board' ? 85 : 72;
          reasons.push(cand.kind === 'board'
            ? `${p.raw} has the same name as ${same[0].name}, ${same[0].title ?? 'a trustee'} of ${g.foundation}`
            : `${p.raw} has the same name as ${same[0].name}, ${same[0].title ?? 'a trustee'}; it may be the same person`);
          break;
        }
      }
      // 2. Shared surname.
      if (!kind) {
        for (const p of people) {
          const fam = g.contacts.filter(c => c.parts && sharesSurname(p.parts, c.parts));
          if (!fam.length) continue;
          const surname = p.parts.surnames.find(s => fam.some(c => c.parts!.surnames.includes(s)))!;
          const common = isCommonSurname(surname) || (surnameSpread.get(surname) ?? 0) > 2;
          const inName = g.core.split(' ').includes(surname);
          const named = !!notes && (mentions(notes, g.foundation) || fam.some(c => mentions(notes, c.name)));
          if (common && !inName && !named) continue;
          kind = 'family'; hits = fam; who = p;
          const Surname = fam[0].name.split(/\s+/).find(w => w.toLowerCase().replace(/[^a-z]/g, '') === surname) ?? surname;
          score = 38 + (common ? 0 : 14) + (inName ? 14 : 0) + (fam.length > 1 ? 4 : 0);
          reasons.push(fam.length > 1
            ? `Shares the surname ${Surname} with ${fam.length} of the foundation’s trustees`
            : `Shares the surname ${Surname} with ${fam[0].name}, ${fam[0].title ?? 'a trustee'}`);
          if (inName) reasons.push(`The foundation carries the ${Surname} name`);
          if (!common) reasons.push(`${Surname} is not a common surname`);
          break;
        }
      }
      // 3. Same employer, or the company behind a corporate foundation.
      if (employer) {
        const coworkers = g.contacts.filter(c => { const e = canonicalEmployer(c.current_org); return !!e && e.key === employer.key; });
        const parent = employerCore.length >= 4 && employerCore === g.core;
        if (coworkers.length || parent) {
          if (!kind) { kind = 'employer'; hits = coworkers; score = parent ? 50 : 55; } else score += 8;
          reasons.push(parent ? `Works at ${employer.display}, the company behind the foundation` : `Works at ${employer.display}, where ${coworkers[0].name} works`);
        }
      }
      // 4. The Raiser's Edge notes name the foundation or one of its trustees.
      if (notes) {
        const namedPeople = g.contacts.filter(c => c.parts && !people.some(p => sameName(p.parts, c.parts!)) && mentions(notes, c.name));
        const namedFoundation = mentions(notes, g.foundation) || (g.core.length >= 6 && g.core.includes(' ') && mentions(notes, g.core));
        if (namedPeople.length || namedFoundation) {
          if (!kind) { kind = 'mentioned'; hits = namedPeople; score = 55; } else score += 20;
          reasons.push(namedFoundation ? `The Raiser’s Edge notes mention ${g.foundation}` : `The Raiser’s Edge notes mention ${namedPeople[0].name}`);
        }
      }
      if (!kind) continue;
      // Same city, when the trustee's location is known.
      if (city && hits.some(h => (h.location ?? '').toLowerCase().includes(city))) { score += 8; reasons.push(`Both in ${cand.city}`); }

      const ranked = [...hits].sort((a, b) => seniority(a.title) - seniority(b.title));
      const lead = ranked[0] ?? null;
      const spouse = people.length > 1 ? people.find(p => p !== who)?.raw ?? null : null;
      const connector = cand.kind === 'solicitee' ? who.raw : null;
      const reach = cand.kind === 'solicitee' ? `${who.raw} (on ${cand.board_member.name}’s solicitor list)` : cand.board_member.name;
      const description = kind === 'same_person'
        ? cand.kind === 'board' ? `${cand.board_member.name} may sit on the ${g.foundation} board as ${lead?.title ?? 'a trustee'}.` : `${reach} may be ${lead?.name}, ${lead?.title ?? 'a trustee'} of ${g.foundation}.`
        : kind === 'family' ? `${reach} shares a surname with ${lead?.name}, ${lead?.title ?? 'a trustee'} of ${g.foundation}. Family tie not yet confirmed.`
        : kind === 'employer' ? `${reach} works at ${employer?.display}${lead ? `, as does ${lead.name} of ${g.foundation}` : `, the company behind ${g.foundation}`}.`
        : `${reach}: the Raiser’s Edge notes mention ${lead ? lead.name : g.foundation}.`;

      out.push({
        key, kind, score: Math.min(98, score),
        candidate: { kind: cand.kind, name: cand.name, solicitee_id: cand.solicitee_id ?? null, city: cand.city ?? null, state: cand.state ?? null, employer: cand.employer ?? null, lifetime_giving: cand.lifetime_giving ?? null },
        board_member: cand.board_member,
        foundation: g.foundation,
        contact: lead ? { name: lead.name, title: lead.title } : null,
        others: ranked.slice(1).map(h => ({ name: h.name, title: h.title })),
        reasons,
        draft: {
          foundation_name: g.foundation,
          foundation_contact: lead?.name ?? null,
          contact_role: roleFor(lead?.title),
          board_member: cand.board_member.name,
          board_member_person_id: cand.board_member.person_id,
          connector,
          connector_spouse: spouse,
          solicitee_id: cand.solicitee_id ?? null,
          relationship_type: kind === 'employer' ? 'Employer' : kind === 'same_person' ? (cand.kind === 'board' ? 'Nonprofit Board' : 'Donor Relationship') : null,
          relationship_description: description,
          strength: 'Research Needed',
          verified: 'No',
          source_details: reasons.join('. ') + '.',
          priority: input.priorities?.get(g.key) ?? null,
          stage: 'Research',
        },
      });
    }
  }
  return out.sort((a, b) => b.score - a.score || a.foundation.localeCompare(b.foundation));
}

export interface BoardPerson { id: string; name: string; board_role: string | null }
export const isFormerMember = (p: { board_role: string | null }) => /^former/i.test(p.board_role ?? '');

/**
 * The board member a solicitor list belongs to: "Rowan T Ashby, Jr." in
 * Raiser's Edge is "Ro Ashby" on the board page. A current member wins over a
 * former one with the same name; null when nobody matches.
 */
export function matchBoardMember(solicitor: string, people: BoardPerson[]): BoardPerson | null {
  const want = nameParts(solicitor);
  if (!want) return null;
  const hits = people.filter(p => { const n = nameParts(p.name); return !!n && sameName(want, n); });
  return hits.sort((a, b) => Number(isFormerMember(a)) - Number(isFormerMember(b)))[0] ?? null;
}
