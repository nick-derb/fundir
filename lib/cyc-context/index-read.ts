// Read-only helpers over the document passages in cyc_context_chunks. Kept
// apart from documents.ts (which loads the embedding and PDF clients) so the
// page-load and search routes stay light.

import { createServerClient } from '@/lib/supabase';
import { dbPattern } from '@/lib/data-hub-search';

export const DOCUMENT_KIND = 'document';
const PAGE = 1000;

/**
 * Which documents are in the index, and how many passages there are in all.
 * Read in pages: a plain select stops at the API's 1,000-row default, which
 * made large indexes under-count passages and show read documents as "Not
 * read" (and the reconcile then re-read them).
 */
export async function listIndexedDocuments(orgId: string): Promise<{ docIds: Set<string>; passages: number }> {
  const db = createServerClient();
  const docIds = new Set<string>();
  let passages = 0;
  for (let from = 0; from < 200_000; from += PAGE) {
    const { data, error } = await db
      .from('cyc_context_chunks')
      .select('id, source_doc_id')
      .eq('org_id', orgId)
      .eq('kind', DOCUMENT_KIND)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`index read failed: ${error.message}`);
    for (const r of data ?? []) { passages++; if (r.source_doc_id) docIds.add(r.source_doc_id as string); }
    if (!data || data.length < PAGE) break;
  }
  return { docIds, passages };
}


export interface StoredPassage { source_doc_id: string | null; source_name: string | null; chunk_ix: number | null; text: string }

/**
 * Passages whose text contains any of the terms (case-insensitive), in pages.
 * Terms must already be plain letters/digits (queryTerms guarantees it), so
 * they are safe inside the PostgREST filter. Capped so one search stays fast.
 */
export async function findPassages(orgId: string, terms: string[], cap = 4000): Promise<StoredPassage[]> {
  const safe = terms.filter(t => /^[\p{L}\p{N}]+$/u.test(t));
  if (!safe.length) return [];
  const db = createServerClient();
  const out: StoredPassage[] = [];
  for (let from = 0; from < cap; from += PAGE) {
    const { data, error } = await db
      .from('cyc_context_chunks')
      .select('id, source_doc_id, source_name, chunk_ix, text')
      .eq('org_id', orgId)
      .eq('kind', DOCUMENT_KIND)
      .or(safe.map(t => `text.ilike.*${dbPattern(t)}*`).join(','))
      .order('id')
      .range(from, Math.min(from + PAGE, cap) - 1);
    if (error) throw new Error(`search failed: ${error.message}`);
    out.push(...((data ?? []) as StoredPassage[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

/**
 * Document passages with their embeddings, for search by meaning. An
 * embedding is ~30 KB of JSON, so this reads at most `cap` passages, the most
 * recently read first; word search (findPassages) still covers everything.
 */
export async function passagesWithEmbeddings(orgId: string, cap = 1000): Promise<Array<StoredPassage & { embedding: number[] }>> {
  const db = createServerClient();
  const out: Array<StoredPassage & { embedding: number[] }> = [];
  for (let from = 0; from < cap; from += PAGE) {
    const { data, error } = await db
      .from('cyc_context_chunks')
      .select('id, source_doc_id, source_name, chunk_ix, text, embedding')
      .eq('org_id', orgId)
      .eq('kind', DOCUMENT_KIND)
      .order('updated_at', { ascending: false })
      .order('id')
      .range(from, Math.min(from + PAGE, cap) - 1);
    if (error) throw new Error(`search failed: ${error.message}`);
    out.push(...((data ?? []) as Array<StoredPassage & { embedding: number[] }>));
    if (!data || data.length < PAGE) break;
  }
  return out;
}
