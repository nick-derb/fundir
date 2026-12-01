// Data Hub document search — the pure half, shared by the browser (file-name
// matches, highlighting) and the /api/data-hub/search route (matches inside the
// passages Fundir has read into cyc_context_chunks). No I/O here, so every rule
// below is covered by tests/data-hub-search.test.ts.
//
// Matching is word-based and forgiving: case, accents and separators are
// ignored ("fy25_audit-final.pdf" matches "FY25 audit"), every word must
// appear but in any order, and a word also matches the start of a longer word
// ("attend" finds "attendance").

/** Words that carry no meaning on their own; ignored unless they are all you typed. */
const STOP = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'is', 'it', 'its', 'of', 'on', 'or',
  'that', 'the', 'this', 'these', 'those', 'to', 'was', 'were', 'with', 'our', 'we', 'us', 'i', 'me', 'my',
  'you', 'your', 'they', 'their', 'them', 'there', 'here', 'what', 'which', 'who', 'whom', 'when', 'where',
  'why', 'how', 'many', 'much', 'do', 'does', 'did', 'can', 'could', 'will', 'would', 'should', 'have',
  'has', 'had', 'about', 'any', 'some', 'all', 'into', 'than', 'then', 'so', 'if', 'not', 'no', 'find',
  'documents', 'document', 'file', 'files',
]);

const MAX_TERMS = 6;

/** Lower-case, strip accents, so "Résumé" and "resume" compare equal. */
export function fold(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * The words a query is made of. Separators, punctuation and stop words drop
 * out; a query made only of stop words keeps them so it still searches.
 * Returns at most six distinct terms, longest (most selective) first.
 */
export function queryTerms(q: string): string[] {
  const words = fold(q).match(/[\p{L}\p{N}]+/gu) ?? [];
  const uniq = [...new Set(words.filter(w => w.length > 0))];
  const meaningful = uniq.filter(w => !STOP.has(w) && (w.length > 1 || /\d/.test(w)));
  const terms = [...new Set((meaningful.length ? meaningful : uniq).map(stem))];
  return terms.sort((a, b) => b.length - a.length).slice(0, MAX_TERMS);
}

/**
 * Trim common English endings so a term matches its other forms by prefix:
 * "reserves" → "reserve" (finds reserve, reserves), "families" → "family",
 * "serving"/"served" → "serv" (finds serve, served, serves). Words under five
 * letters and anything with a digit are left alone.
 */
export function stem(w: string): string {
  if (w.length < 5 || /\d/.test(w)) return w;
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ing') && w.length > 6) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 5) return w.slice(0, -2);
  if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

/** The words of a piece of text, folded, for prefix matching. */
function wordsOf(s: string): string[] {
  return fold(s).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * Whether a word matches a term. Terms of three or more characters match the
 * start of a word ("attend" → "attendance"); shorter ones must be the whole
 * word, so "do" does not light up "doors" and "5" does not match "500".
 */
export function wordMatches(word: string, term: string): boolean {
  if (term.length < 3) return word === term;
  return word.startsWith(term) || (word.length >= 5 && stem(word).startsWith(term));
}

/**
 * The pattern the database pre-filter uses for a term: a term that stemming
 * ended in "y" (family) drops it, so the substring also finds "families".
 */
export function dbPattern(term: string): string {
  return term.length > 4 && term.endsWith('y') ? term.slice(0, -1) : term;
}

/** True when some word in `words` matches `term`. */
function hasPrefix(words: string[], term: string): boolean {
  for (const w of words) if (wordMatches(w, term)) return true;
  return false;
}

export interface NameMatchInput { name: string; folder?: string | null; collection?: string | null }

/**
 * Score a file against the query terms using its name, sub-folder and
 * collection label. 0 means no match; every term must appear somewhere.
 * Name hits outrank folder/collection hits, and the whole query appearing as
 * one phrase in the name ranks highest.
 */
export function scoreName(doc: NameMatchInput, terms: string[], rawQuery = ''): number {
  if (!terms.length) return 0;
  const nameWords = wordsOf(doc.name);
  const otherWords = wordsOf(`${doc.folder ?? ''} ${doc.collection ?? ''}`);
  let score = 0;
  for (const t of terms) {
    if (hasPrefix(nameWords, t)) score += 3;
    else if (hasPrefix(otherWords, t)) score += 1;
    else return 0;
  }
  const phrase = fold(rawQuery).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (phrase && fold(doc.name).replace(/[^\p{L}\p{N}]+/gu, ' ').includes(phrase)) score += 4;
  return score;
}

export interface Passage { docId: string; docName: string; chunkIx: number | null; text: string }

export interface PassageHit { chunkIx: number | null; snippet: string }

export interface DocumentHit {
  docId: string;
  docName: string;
  /** Higher is better. Documents where every term appears in one passage come first. */
  score: number;
  /** Passages in this document that matched. */
  passages: number;
  /** Up to two short excerpts around the first match, best passage first. */
  snippets: PassageHit[];
  /** False when only some of the query's words were found. */
  allTerms: boolean;
}

/** Character positions where any term starts a word, in reading order. */
function matchPositions(folded: string, terms: string[]): Array<{ at: number; term: string }> {
  const out: Array<{ at: number; term: string }> = [];
  const re = /[\p{L}\p{N}]+/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(folded))) {
    for (const t of terms) if (wordMatches(m[0], t)) { out.push({ at: m.index, term: t }); break; }
  }
  return out;
}

/**
 * A short excerpt of `text` around the densest cluster of matches, cut on word
 * boundaries, with ellipses where it was trimmed. Folding never changes
 * length for the Latin text Fundir indexes, so positions map back 1:1.
 */
export function snippetAround(text: string, terms: string[], width = 220): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= width) return clean;
  const folded = fold(clean);
  const hits = folded.length === clean.length ? matchPositions(folded, terms) : [];
  let center = 0;
  if (hits.length) {
    // Pick the hit whose window covers the most distinct terms.
    let best = -1;
    for (const h of hits) {
      const inWindow = new Set(hits.filter(x => x.at >= h.at - width / 3 && x.at <= h.at + (width * 2) / 3).map(x => x.term));
      if (inWindow.size > best) { best = inWindow.size; center = h.at; }
    }
  }
  let start = Math.max(0, center - Math.floor(width / 3));
  let end = Math.min(clean.length, start + width);
  start = Math.max(0, end - width);
  if (start > 0) { const sp = clean.indexOf(' ', start); if (sp > -1 && sp < start + 24) start = sp + 1; }
  if (end < clean.length) { const sp = clean.lastIndexOf(' ', end); if (sp > end - 24) end = sp; }
  return `${start > 0 ? '… ' : ''}${clean.slice(start, end).trim()}${end < clean.length ? ' …' : ''}`;
}

/**
 * Search the passages Fundir has read. A passage counts when it contains at
 * least one term; documents are ranked by how many distinct terms their best
 * passage holds (all terms first), then by how many passages matched.
 */
export function searchPassages(passages: Passage[], terms: string[], limit = 20): DocumentHit[] {
  if (!terms.length) return [];
  const byDoc = new Map<string, { name: string; best: number; count: number; scored: Array<{ p: Passage; n: number; density: number }> }>();
  for (const p of passages) {
    const words = wordsOf(p.text);
    let n = 0;
    for (const t of terms) if (hasPrefix(words, t)) n++;
    if (!n) continue;
    // Also count name words, so "audit 2024" finds the 2024 audit's passages.
    const nameWords = wordsOf(p.docName);
    for (const t of terms) if (!hasPrefix(words, t) && hasPrefix(nameWords, t)) n++;
    const folded = fold(p.text);
    const density = terms.reduce((s, t) => s + (folded.split(t).length - 1), 0);
    const cur = byDoc.get(p.docId) ?? { name: p.docName, best: 0, count: 0, scored: [] };
    cur.best = Math.max(cur.best, n);
    cur.count++;
    cur.scored.push({ p, n, density });
    byDoc.set(p.docId, cur);
  }
  const hits: DocumentHit[] = [];
  for (const [docId, d] of byDoc) {
    const ranked = d.scored.sort((a, b) => b.n - a.n || b.density - a.density || (a.p.chunkIx ?? 0) - (b.p.chunkIx ?? 0));
    const allTerms = d.best >= terms.length;
    hits.push({
      docId,
      docName: d.name,
      score: d.best * 100 + Math.min(d.count, 50) + (allTerms ? 1000 : 0),
      passages: d.count,
      allTerms,
      snippets: ranked.slice(0, 2).map(x => ({ chunkIx: x.p.chunkIx, snippet: snippetAround(x.p.text, terms) })),
    });
  }
  return hits.sort((a, b) => b.score - a.score || a.docName.localeCompare(b.docName)).slice(0, limit);
}

/** Cosine similarity of two equal-length vectors (0 when either is empty). */
export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

/**
 * Split text into plain and highlighted runs for rendering. Highlights the
 * part of each word that the term matched ("attend" in "attendance").
 */
export function highlightRuns(text: string, terms: string[]): Array<{ text: string; hit: boolean }> {
  if (!terms.length || !text) return [{ text, hit: false }];
  const folded = fold(text);
  if (folded.length !== text.length) return [{ text, hit: false }];
  const runs: Array<{ text: string; hit: boolean }> = [];
  let last = 0;
  const re = /[\p{L}\p{N}]+/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(folded))) {
    const t = terms.find(x => wordMatches(m![0], x));
    if (!t) continue;
    // A prefix hit marks the matched part; a hit through stemming marks the word.
    const len = m[0].startsWith(t) ? t.length : m[0].length;
    if (m.index > last) runs.push({ text: text.slice(last, m.index), hit: false });
    runs.push({ text: text.slice(m.index, m.index + len), hit: true });
    last = m.index + len;
  }
  if (last < text.length) runs.push({ text: text.slice(last), hit: false });
  return runs;
}

/**
 * Which indexed documents may be dropped from the index because they are no
 * longer in the folder. Only safe when the folder listing is known complete:
 * a partial listing (a sub-folder that failed to load, a capped page) must
 * never read as "deleted", or older documents silently fall out of search.
 */
export function staleDocIds(indexedIds: Iterable<string>, liveIds: Set<string>, listingComplete: boolean): string[] {
  if (!listingComplete || liveIds.size === 0) return [];
  return [...indexedIds].filter(id => !liveIds.has(id));
}
