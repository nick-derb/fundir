import { describe, expect, it } from 'vitest';
import { queryTerms, scoreName, searchPassages, snippetAround, highlightRuns, staleDocIds, fold, dbPattern, type Passage } from '@/lib/data-hub-search';

describe('queryTerms', () => {
  it('splits on separators, lower-cases and drops stop words', () => {
    expect(queryTerms('The FY25 Audit_final')).toEqual(['audit', 'final', 'fy25']);
  });
  it('drops question words so a plain-English query keeps its subject', () => {
    expect(queryTerms('how many kids do we serve')).toEqual(['serve', 'kids']);
  });
  it('trims plural and verb endings so other forms still match', () => {
    expect(queryTerms('programs families serving reserves')).toEqual(['program', 'reserve', 'family', 'serv']);
    expect(queryTerms('status analysis class 2024s')).toEqual(['analysis', 'status', 'class', '2024s']);
  });
  it('keeps stop words when they are all the query has', () => {
    expect(queryTerms('the')).toEqual(['the']);
  });
  it('ignores accents and keeps single digits', () => {
    expect(queryTerms('Résumé 5')).toEqual(['resume', '5']);
  });
  it('returns nothing for punctuation only', () => {
    expect(queryTerms('  -- // ')).toEqual([]);
  });
  it('caps the number of terms', () => {
    expect(queryTerms('one two three four five six seven eight')).toHaveLength(6);
  });
});

describe('scoreName', () => {
  const doc = { name: 'FY25_Board-Minutes March.docx', folder: 'Governance', collection: 'Board & governance' };
  it('matches words in any order across separators', () => {
    expect(scoreName(doc, queryTerms('minutes board'))).toBeGreaterThan(0);
  });
  it('matches word prefixes', () => {
    expect(scoreName(doc, queryTerms('min'))).toBeGreaterThan(0);
  });
  it('requires every word', () => {
    expect(scoreName(doc, queryTerms('board budget'))).toBe(0);
  });
  it('lets the folder and collection satisfy a word', () => {
    expect(scoreName(doc, queryTerms('governance minutes'))).toBeGreaterThan(0);
  });
  it('ranks a name hit above a folder-only hit', () => {
    const inName = scoreName({ name: 'Governance policy.pdf' }, ['governance']);
    const inFolder = scoreName({ name: 'Policy.pdf', folder: 'Governance' }, ['governance']);
    expect(inName).toBeGreaterThan(inFolder);
  });
  it('matches short terms only as whole words', () => {
    expect(scoreName({ name: 'Doors and windows.pdf' }, ['do'])).toBe(0);
    expect(scoreName({ name: 'Site 5 report.pdf' }, ['5'])).toBeGreaterThan(0);
    expect(scoreName({ name: 'Site 500 report.pdf' }, ['5'])).toBe(0);
  });
  it('matches other forms of a word in either direction', () => {
    expect(scoreName({ name: 'Family support.docx' }, queryTerms('families'))).toBeGreaterThan(0);
    expect(scoreName({ name: 'Families served.docx' }, queryTerms('family'))).toBeGreaterThan(0);
    expect(scoreName({ name: 'Reserve policy.pdf' }, queryTerms('reserves'))).toBeGreaterThan(0);
    expect(dbPattern('family')).toBe('famil');
    expect(dbPattern('audit')).toBe('audit');
  });
  it('does not match the middle of a word', () => {
    expect(scoreName({ name: 'Attendance.xlsx' }, ['tend'])).toBe(0);
  });
});

describe('searchPassages', () => {
  const P = (docId: string, docName: string, text: string, chunkIx = 0): Passage => ({ docId, docName, text, chunkIx });
  const passages = [
    P('a', 'Program report.docx', 'Average daily attendance rose to 82% across all 19 sites this spring.'),
    P('a', 'Program report.docx', 'Summer camp attendance held steady.', 1),
    P('b', 'Board minutes.docx', 'The board discussed attendance briefly before turning to the budget.'),
    P('c', 'Audit FY24.pdf', 'Independent auditor report on the financial statements.'),
  ];
  it('finds documents by what is inside them', () => {
    const hits = searchPassages(passages, queryTerms('attendance'));
    expect(hits.map(h => h.docId)).toEqual(['a', 'b']);
    expect(hits[0].passages).toBe(2);
  });
  it('puts documents holding every word first', () => {
    const hits = searchPassages(passages, queryTerms('attendance budget'));
    expect(hits[0].docId).toBe('b');
    expect(hits[0].allTerms).toBe(true);
    expect(hits[1].allTerms).toBe(false);
  });
  it('counts a word in the document name toward a full match', () => {
    const hits = searchPassages(passages, queryTerms('audit financial'));
    expect(hits[0]).toMatchObject({ docId: 'c', allTerms: true });
  });
  it('returns nothing for no terms', () => {
    expect(searchPassages(passages, [])).toEqual([]);
  });
});

describe('snippetAround', () => {
  it('keeps short text whole', () => {
    expect(snippetAround('Short text.', ['short'])).toBe('Short text.');
  });
  it('centres long text on the match with ellipses', () => {
    const text = `${'filler '.repeat(80)}the attendance figure was 82%${' more'.repeat(80)}`;
    const s = snippetAround(text, ['attendance'], 120);
    expect(s).toContain('attendance');
    expect(s.startsWith('… ')).toBe(true);
    expect(s.endsWith(' …')).toBe(true);
    expect(s.length).toBeLessThan(140);
  });
});

describe('highlightRuns', () => {
  it('marks the matched part of each word', () => {
    expect(highlightRuns('Attendance at camp', ['attend'])).toEqual([
      { text: 'Attend', hit: true }, { text: 'ance at camp', hit: false },
    ]);
  });
  it('leaves text alone with no terms', () => {
    expect(highlightRuns('abc', [])).toEqual([{ text: 'abc', hit: false }]);
  });
});

describe('staleDocIds', () => {
  it('drops documents missing from a complete listing', () => {
    expect(staleDocIds(['a', 'b'], new Set(['a']), true)).toEqual(['b']);
  });
  it('never drops anything when the listing may be partial', () => {
    expect(staleDocIds(['a', 'b'], new Set(['a']), false)).toEqual([]);
  });
  it('never drops everything because a listing came back empty', () => {
    expect(staleDocIds(['a', 'b'], new Set(), true)).toEqual([]);
  });
});

describe('fold', () => {
  it('keeps length for accented Latin text', () => {
    expect(fold('Café Résumé')).toBe('cafe resume');
  });
});
