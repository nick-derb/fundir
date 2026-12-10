import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { nameParts, splitCouple, sameFirstName, sameName, isCommonSurname } from '@/lib/board-mapping/names';
import { parseUpload, parseSolicitorList, employerFromAddress, solicitorsIn, isoDate, money, buildTrackerWorkbook, type SolicitorListParse, type TrackerParse } from '@/lib/board-mapping/files';
import { findSuggestions, roleFor, foundationCore, matchBoardMember, type Candidate, type FoundationContact } from '@/lib/board-mapping/match';
import { choiceFor, SHEET_COLUMNS, type Connection } from '@/lib/board-mapping/vocab';

// Board mapping: reading a Raiser's Edge solicitor list without keeping
// contact details, reading and writing the relationship tracker, and the
// rule-based cross-reference. Every person and foundation here is made up.

const book = (sheets: Record<string, unknown[][]>) => {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
};

const RE_HEADER = ['Constituent ID', 'Name', 'Address block', 'City', 'State', 'Postcode', 'Country', 'Email address', 'Phone', 'Constituent type', 'Assigned to', 'Constituent codes', 'Lifetime giving', 'Latest gift amount', 'Latest gift date', 'Notes'];
const reList = () => book({
  'Primary solicitor list': [
    RE_HEADER,
    ['1001', 'Theodore Quillfeather', 'Brightwater Partners LLC_x000D_\n410 Harbor Road', 'Lakeview', 'IL', '60000', 'United States', 'ted@example.com', '555-0100', 'Individual', 'Rowan T Ashby, Jr. (Primary Solicitor);Pat Lee (Staff Manager)', 'Individual', 2500, 500, new Date('2024-05-01T12:00:00Z'), 'Brother of Marigold Quillfeather; she chairs the Quillfeather Family Foundation.'],
    ['1002', 'Ada M Pinecrest', '22 Elm Street', 'Oak Grove', 'IL', '60001', 'United States', 'ada@example.com', '555-0101', 'Individual', 'Rowan T Ashby, Jr. (Primary Solicitor)', 'Individual', '$1,200.50', null, null, null],
    ['1003', 'Sam Smith', '9 Birch Lane', 'Oak Grove', 'IL', '60001', 'United States', 'sam@example.com', '555-0102', 'Individual', 'Rowan T Ashby, Jr. (Primary Solicitor)', 'Individual', 100, null, null, null],
    ['1001', 'Theodore Quillfeather', 'duplicate row', null, null, null, null, null, null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  ],
});

describe('names', () => {
  it('splits names and drops suffixes, honorifics and middle initials into parts', () => {
    expect(nameParts('Larkspur Ondine Jr.')).toMatchObject({ first: 'larkspur', last: 'ondine', middle: [] });
    expect(nameParts('Dr. Ada M. Pinecrest')).toMatchObject({ first: 'ada', middle: ['m'], last: 'pinecrest' });
    expect(nameParts('Pinecrest, Ada')).toMatchObject({ first: 'ada', last: 'pinecrest' });
    expect(nameParts("Mae O'Tierney")?.last).toBe('otierney');
    expect(nameParts('Lena Garcia-Okafor')?.surnames).toEqual(expect.arrayContaining(['garciaokafor', 'garcia', 'okafor']));
    expect(nameParts('Cher')).toBeNull();
  });
  it('treats nicknames and initials as the same first name', () => {
    expect(sameFirstName('rick', 'richard')).toBe(true);
    expect(sameFirstName('peggy', 'margaret')).toBe(true);
    expect(sameFirstName('r', 'richard')).toBe(true);
    expect(sameFirstName('christopher', 'christine')).toBe(false);
    expect(sameName(nameParts('Rick Ashby')!, nameParts('Richard T. Ashby, Jr.')!)).toBe(true);
    expect(sameName(nameParts('Ada M Pinecrest')!, nameParts('Ada K Pinecrest')!)).toBe(false);
    // A generational suffix on both sides that differs means two people; on one side only, it may be the same.
    expect(sameName(nameParts('Basil Quillfeather Sr.')!, nameParts('Basil Quillfeather Jr.')!)).toBe(false);
    expect(sameName(nameParts('Basil Quillfeather')!, nameParts('Basil Quillfeather Jr.')!)).toBe(true);
  });
  it('splits couples and lends the shared surname', () => {
    expect(splitCouple('Theodore and Wren Quillfeather')).toEqual(['Theodore Quillfeather', 'Wren Quillfeather']);
    expect(splitCouple('Ada Pinecrest & Bo Lindqvist')).toEqual(['Ada Pinecrest', 'Bo Lindqvist']);
    expect(splitCouple('Ada Pinecrest')).toEqual(['Ada Pinecrest']);
  });
  it('knows the common surnames', () => {
    expect(isCommonSurname('smith')).toBe(true);
    expect(isCommonSurname('quillfeather')).toBe(false);
  });
});

describe("reading a Raiser's Edge solicitor list", () => {
  const parsed = parseUpload(reList()) as SolicitorListParse;
  it('recognizes the file and keeps one row per constituent', () => {
    expect(parsed.kind).toBe('solicitor_list');
    expect(parsed.rows.map(r => r.name)).toEqual(['Theodore Quillfeather', 'Ada M Pinecrest', 'Sam Smith']);
    expect(parsed.skipped).toBe(1);
  });
  it('never keeps email, phone, street address or postcode', () => {
    const json = JSON.stringify(parsed.rows);
    for (const leaked of ['ted@example.com', '555-0100', '410 Harbor Road', '22 Elm Street', '60000']) expect(json).not.toContain(leaked);
    expect(parsed.dropped).toEqual(expect.arrayContaining(['Email address', 'Phone', 'Postcode']));
    expect(parsed.dropped[0]).toMatch(/street address/i);
  });
  it('keeps the employer line of an address block, city, state, giving and notes', () => {
    const ted = parsed.rows[0];
    expect(ted).toMatchObject({ row_key: 'id:1001', constituent_id: '1001', employer: 'Brightwater Partners LLC', city: 'Lakeview', state: 'IL', lifetime_giving: 2500, latest_gift_amount: 500, latest_gift_date: '2024-05-01' });
    expect(ted.notes).toMatch(/Quillfeather Family Foundation/);
    expect(parsed.rows[1]).toMatchObject({ employer: null, lifetime_giving: 1200.5 });
  });
  it('finds the primary solicitor in "Assigned to"', () => {
    expect(parsed.solicitors[0]).toEqual({ name: 'Rowan T Ashby, Jr.', count: 3 });
    expect(parsed.solicitors.some(s => s.name === 'Pat Lee')).toBe(false);
    expect(solicitorsIn('A B (Primary Solicitor);C D (Staff Manager);A B (Primary Solicitor)')).toEqual(['A B', 'A B']);
  });
  it('reads employers only when a street line follows', () => {
    expect(employerFromAddress('Acme Mills Inc\n100 Main St')).toBe('Acme Mills Inc');
    expect(employerFromAddress('100 Main St\nApt 4')).toBeNull();
    expect(employerFromAddress('PO Box 12\nSpringfield')).toBeNull();
    expect(employerFromAddress('Acme Mills Inc')).toBeNull();
    expect(employerFromAddress('Ada Pinecrest\n100 Main St', 'Ada Pinecrest')).toBeNull();
  });
  it('reads dates and amounts in the forms exports use', () => {
    expect(isoDate('3/4/2016')).toBe('2016-03-04');
    expect(isoDate(46366)).toBe('2026-12-10');
    expect(isoDate('2025-01-02T00:00:00Z')).toBe('2025-01-02');
    expect(money('$25,000')).toBe(25000);
    expect(money('n/a')).toBeNull();
  });
  it('refuses a file that is neither kind', () => {
    expect(() => parseUpload(book({ Sheet1: [['Foo', 'Bar'], [1, 2]] }))).toThrow(/neither/);
    expect(parseSolicitorList(XLSX.read(book({ Sheet1: [['Foo'], [1]] })))).toBeNull();
  });
});

const connection = (over: Partial<Connection>): Connection => ({
  id: 'c1', record_no: 1, foundation_name: 'Quillfeather Family Foundation', foundation_contact: 'Marigold Quillfeather', contact_role: 'Chair',
  board_member: 'Rowan Ashby', board_member_person_id: null, connector: 'Theodore Quillfeather', connector_spouse: 'Wren Quillfeather', solicitee_id: null,
  relationship_type: 'Family - Immediate', relationship_description: 'Siblings.', strength: 'High', verified: 'Yes', verification_source: 'Obituary',
  source_details: 'Obituary + donor database', ask_amount: 25000, priority: 'Tier 1', stage: 'Warm Introduction', next_action: 'Talk with Rowan',
  action_owner: 'Dana', last_review_date: '2026-12-01', status_notes: null, origin: 'manual', suggestion_key: null, updated_at: '2026-12-09T15:00:00Z', updated_by: null, ...over,
});

describe('the tracker spreadsheet', () => {
  it('writes the original columns and reads them back', () => {
    const buf = buildTrackerWorkbook([connection({}), connection({ id: 'c2', record_no: 2, stage: 'Declined', foundation_name: 'Lindqvist Fund' })], { short: 'CYC', boardMembers: ['Rowan Ashby'], foundations: ['Quillfeather Family Foundation'] });
    const wb = XLSX.read(buf, { cellDates: true });
    expect(wb.SheetNames).toEqual(['Relationship_Master', 'Prospect_Packets', 'Board_Members', 'Foundations', 'Dropdowns']);
    const header = XLSX.utils.sheet_to_json<string[]>(wb.Sheets.Relationship_Master, { header: 1 })[0];
    expect(header).toEqual(SHEET_COLUMNS.map(c => (c.field === 'board_member' ? 'CYC Board Member' : c.header)));
    // Packets leave out closed connections.
    expect(XLSX.utils.sheet_to_json(wb.Sheets.Prospect_Packets)).toHaveLength(1);

    const back = parseUpload(Buffer.from(buf)) as TrackerParse;
    expect(back.kind).toBe('tracker');
    expect(back.rows).toHaveLength(2);
    expect(back.rows[0]).toMatchObject({ record_no: 1, draft: { foundation_name: 'Quillfeather Family Foundation', board_member: 'Rowan Ashby', relationship_type: 'Family - Immediate', ask_amount: 25000, last_review_date: '2026-12-01', stage: 'Warm Introduction' } });
    expect(back.offList).toEqual([]);
  });
  it("keeps values that are not on a field's list, and says so", () => {
    const buf = book({ Relationship_Master: [['Record ID', 'Foundation Name', 'Our Board Member', 'Relationship Type', 'Current Stage'], [7, 'Lindqvist Fund', 'Rowan Ashby', 'Cousins', 'warm introduction'], [null, null, null, null, null]] });
    const back = parseUpload(buf) as TrackerParse;
    expect(back.rows[0].draft).toMatchObject({ relationship_type: 'Cousins', stage: 'Warm Introduction', board_member: 'Rowan Ashby' });
    expect(back.offList).toEqual([{ record: '7', field: 'relationship_type', value: 'Cousins' }]);
  });
  it('matches choices regardless of case and dash style', () => {
    expect(choiceFor('relationship_type', 'family – immediate')).toBe('Family - Immediate');
    expect(choiceFor('strength', 'research needed')).toBe('Research Needed');
    expect(choiceFor('strength', 'Very high')).toBeNull();
    expect(choiceFor('next_action', ' Call ')).toBe('Call');
  });
});

describe('the cross-reference', () => {
  const rowan = { name: 'Rowan Ashby', person_id: 'p-rowan' };
  const solicitee = (key: string, name: string, extra: Partial<Candidate> = {}): Candidate => ({ key: `list:${key}`, kind: 'solicitee', name, board_member: rowan, solicitee_id: `s-${key}`, ...extra });
  const contacts: FoundationContact[] = [
    { foundation: 'Quillfeather Family Foundation', name: 'Marigold Quillfeather', title: 'Chair and Director', source: 'cultivation' },
    { foundation: 'Quillfeather Family Foundation', name: 'Basil Quillfeather', title: 'Director', source: 'cultivation' },
    { foundation: 'Lindqvist Fund', name: 'Ada M. Pinecrest', title: 'Trustee', source: 'graph', location: 'Oak Grove, IL' },
    { foundation: 'Lindqvist Fund', name: 'Jordan Smith', title: 'Treasurer', source: 'cultivation' },
    { foundation: 'Brightwater Foundation', name: 'Ines Okonjo', title: 'President', source: 'cultivation' },
    { foundation: 'Harbor Trust', name: 'Wes Varga', title: 'Trustee', source: 'graph', current_org: 'Brightwater Partners' },
  ];

  it('finds a possible family tie, leads with the senior trustee and fills a cautious draft', () => {
    const [s] = findSuggestions({ candidates: [solicitee('1', 'Theodore Quillfeather')], contacts });
    expect(s.kind).toBe('family');
    expect(s.foundation).toBe('Quillfeather Family Foundation');
    expect(s.contact).toEqual({ name: 'Marigold Quillfeather', title: 'Chair and Director' });
    expect(s.others.map(o => o.name)).toEqual(['Basil Quillfeather']);
    expect(s.reasons.join(' ')).toMatch(/carries the Quillfeather name/);
    expect(s.draft).toMatchObject({ connector: 'Theodore Quillfeather', board_member: 'Rowan Ashby', board_member_person_id: 'p-rowan', contact_role: 'Chair', strength: 'Research Needed', verified: 'No', stage: 'Research', relationship_type: null });
    expect(s.draft.relationship_description).toMatch(/not yet confirmed/);
  });

  it('scores a family tie higher when the notes name the foundation', () => {
    const plain = findSuggestions({ candidates: [solicitee('1', 'Theodore Quillfeather')], contacts })[0];
    const noted = findSuggestions({ candidates: [solicitee('1', 'Theodore Quillfeather', { notes: 'Sister chairs the Quillfeather Family Foundation.' })], contacts })[0];
    expect(noted.score).toBeGreaterThan(plain.score);
    expect(noted.reasons.join(' ')).toMatch(/notes mention Quillfeather Family Foundation/);
  });

  it('ignores a common surname unless something else backs it up', () => {
    expect(findSuggestions({ candidates: [solicitee('3', 'Sam Smith')], contacts })).toEqual([]);
    const backed = findSuggestions({ candidates: [solicitee('3', 'Sam Smith', { notes: 'Cousin of Jordan Smith at the Lindqvist Fund.' })], contacts });
    expect(backed[0]).toMatchObject({ kind: 'family', foundation: 'Lindqvist Fund' });
  });

  it('flags the same name, with a nickname or middle initial, as maybe the same person', () => {
    const [s] = findSuggestions({ candidates: [solicitee('2', 'Ada Pinecrest', { city: 'Oak Grove' })], contacts });
    expect(s).toMatchObject({ kind: 'same_person', foundation: 'Lindqvist Fund', draft: { relationship_type: 'Donor Relationship', contact_role: 'Trustee' } });
    expect(s.reasons).toContain('Both in Oak Grove');
  });

  it('flags a board member who sits on a foundation board', () => {
    const [s] = findSuggestions({ candidates: [{ key: 'board:p-ines', kind: 'board', name: 'Ines Okonjo', board_member: { name: 'Ines Okonjo', person_id: 'p-ines' } }], contacts });
    expect(s).toMatchObject({ kind: 'same_person', foundation: 'Brightwater Foundation', score: 85, draft: { connector: null, relationship_type: 'Nonprofit Board', contact_role: 'President' } });
  });

  it('finds a shared employer and the company behind a foundation', () => {
    const found = findSuggestions({ candidates: [solicitee('4', 'Kit Moreau', { employer: 'Brightwater Partners LLC' })], contacts });
    const harbor = found.find(s => s.foundation === 'Harbor Trust');
    expect(harbor).toMatchObject({ kind: 'employer', contact: { name: 'Wes Varga' }, draft: { relationship_type: 'Employer' } });
    expect(found.some(s => s.foundation === 'Brightwater Foundation')).toBe(false);
    const [parent] = findSuggestions({ candidates: [solicitee('6', 'Lou Ferris', { employer: 'Brightwater, Inc.' })], contacts });
    expect(parent).toMatchObject({ kind: 'employer', foundation: 'Brightwater Foundation', contact: null });
    expect(parent.reasons[0]).toMatch(/company behind the foundation/);
  });

  it('splits a couple and records the spouse', () => {
    const [s] = findSuggestions({ candidates: [solicitee('5', 'Wren and Theodore Quillfeather')], contacts });
    expect(s.draft).toMatchObject({ connector: 'Wren Quillfeather', connector_spouse: 'Theodore Quillfeather' });
  });

  it('keeps a father and son on the same roster as two trustees', () => {
    const roster = [...contacts, { foundation: 'Quillfeather Family Foundation', name: 'Basil Quillfeather Jr.', title: 'Director', source: 'cultivation' as const }];
    const [s] = findSuggestions({ candidates: [solicitee('1', 'Theodore Quillfeather')], contacts: roster });
    expect(s.others.map(o => o.name)).toEqual(['Basil Quillfeather', 'Basil Quillfeather Jr.']);
    // The same trustee from the cultivation list and a 990 is one person.
    const dup = [...contacts, { foundation: 'Quillfeather Family Foundation', name: 'Marigold Quillfeather', title: 'President', source: 'graph' as const }];
    expect(findSuggestions({ candidates: [solicitee('1', 'Theodore Quillfeather')], contacts: dup })[0].others).toHaveLength(1);
  });

  it('leaves out dismissed suggestions and connections already tracked', () => {
    const all = findSuggestions({ candidates: [solicitee('1', 'Theodore Quillfeather')], contacts });
    expect(findSuggestions({ candidates: [solicitee('1', 'Theodore Quillfeather')], contacts, dismissed: new Set([all[0].key]) })).toEqual([]);
    expect(findSuggestions({ candidates: [solicitee('1', 'Theodore Quillfeather')], contacts, tracked: [{ foundation_name: 'The Quillfeather Family Foundation', connector: 'Ted Quillfeather', board_member: 'Rowan Ashby', foundation_contact: null }] })).toEqual([]);
  });

  it('keeps suggestion keys stable for the same person and foundation', () => {
    const a = findSuggestions({ candidates: [solicitee('1', 'Theodore Quillfeather')], contacts })[0].key;
    const b = findSuggestions({ candidates: [solicitee('1', 'Theodore Quillfeather', { notes: 'new note' })], contacts })[0].key;
    expect(a).toBe(b);
  });

  it('maps trustee titles to the tracker roles', () => {
    expect(roleFor('President and Director')).toBe('President');
    expect(roleFor('Vice Chair')).toBe('Vice Chair');
    expect(roleFor('Secretary and Director')).toBe('Director');
    expect(roleFor('Vice President')).toBeNull();
    expect(roleFor('Treasurer')).toBeNull();
    expect(foundationCore('The Quillfeather Family Foundation')).toBe('quillfeather');
  });
});

describe('matching a solicitor to a board member', () => {
  const people = [
    { id: 'old', name: 'Rowan T. Ashby, Jr.', board_role: 'Former member' },
    { id: 'now', name: 'Ro Ashby', board_role: 'Member' },
    { id: 'ada', name: 'Ada Pinecrest', board_role: 'Chair' },
  ];
  it('prefers the current member, allowing for suffixes and nicknames', () => {
    expect(matchBoardMember('Rowan T Ashby, Jr.', people)?.id).toBe('old');
    expect(matchBoardMember('Rowan T Ashby, Jr.', [...people, { id: 'cur', name: 'Rowan Ashby', board_role: 'Member' }])?.id).toBe('cur');
    expect(matchBoardMember('Adaline Pinecrest', people)).toBeNull();
    expect(matchBoardMember('A. Pinecrest', people)?.id).toBe('ada');
  });
});
