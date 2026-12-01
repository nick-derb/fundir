import { NextRequest, NextResponse } from 'next/server';
import { getAuthContext } from '@/lib/auth-context';
import { findPassages, passagesWithEmbeddings, type StoredPassage } from '@/lib/cyc-context/index-read';
import { queryTerms, searchPassages, snippetAround, cosine, type Passage } from '@/lib/data-hub-search';

// Search inside the documents Fundir has read (cyc_context_chunks, kind
// 'document'). Read-only, so it is open to view-as sessions too.
//
//   GET ?q=attendance%20report            → words found in the text (fast)
//   GET ?q=how%20many%20kids&mode=meaning → passages closest in meaning
//
// The page runs the word search as you type, then asks for meaning matches
// only when the words alone found little, so the embedding call is rare.
export const maxDuration = 30;

const toPassage = (p: StoredPassage): Passage | null =>
  p.source_doc_id ? { docId: p.source_doc_id, docName: p.source_name ?? 'Untitled', chunkIx: p.chunk_ix, text: p.text } : null;

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });

  const q = (req.nextUrl.searchParams.get('q') ?? '').slice(0, 200);
  const mode = req.nextUrl.searchParams.get('mode') === 'meaning' ? 'meaning' : 'words';
  const terms = queryTerms(q);
  if (!terms.length) return NextResponse.json({ q, terms, mode, documents: [] });

  try {
    if (mode === 'words') {
      const rows = await findPassages(ctx.orgId, terms);
      const passages = rows.map(toPassage).filter((p): p is Passage => !!p);
      return NextResponse.json({ q, terms, mode, documents: searchPassages(passages, terms, 25) });
    }

    // Meaning: embed the query and rank every passage by cosine similarity.
    // Loaded lazily so a missing embedding key can never break word search.
    let qvec: number[];
    try {
      const { generateEmbedding } = await import('@/lib/embeddings');
      qvec = await generateEmbedding(q);
    } catch {
      return NextResponse.json({ q, terms, mode, documents: [], unavailable: true });
    }
    const rows = await passagesWithEmbeddings(ctx.orgId);
    const MIN = 0.32; // below this, passages are rarely about the query at all
    const best = new Map<string, { name: string; score: number; text: string; chunkIx: number | null }>();
    for (const r of rows) {
      if (!r.source_doc_id || !Array.isArray(r.embedding)) continue;
      const s = cosine(qvec, r.embedding);
      if (s < MIN) continue;
      const cur = best.get(r.source_doc_id);
      if (!cur || s > cur.score) best.set(r.source_doc_id, { name: r.source_name ?? 'Untitled', score: s, text: r.text, chunkIx: r.chunk_ix });
    }
    const documents = [...best.entries()]
      .sort((a, b) => b[1].score - a[1].score)
      .slice(0, 8)
      .map(([docId, d]) => ({
        docId, docName: d.name, score: Math.round(d.score * 100), passages: 1, allTerms: false,
        snippets: [{ chunkIx: d.chunkIx, snippet: snippetAround(d.text, terms) }],
      }));
    return NextResponse.json({ q, terms, mode, documents });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Search failed' }, { status: 500 });
  }
}
