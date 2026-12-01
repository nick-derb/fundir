// The eo_il sheet on Prospecting: the IRS Business Master File for Illinois,
// largest organizations first, with its row count. It is the same for every
// organization and changes only when an admin replaces the IRS file, so it is
// kept in Next's data cache instead of re-reading the 75,000-row table on
// every visit. The replace route expires it the moment a new file is applied.

import { unstable_cache } from 'next/cache';
import { createServerClient } from '@/lib/supabase';

export const BMF_SHEET_TAG = 'irs-bmf-sheet';

export interface BmfRow { ein: string | null; name: string | null; ico: string | null; street: string | null; city: string | null; state: string | null; zip: string | null; subsection: string | null }

async function loadBmfSheet(limit: number): Promise<{ rows: BmfRow[]; count: number }> {
  const { data, count, error } = await createServerClient()
    .from('irs_bmf_il')
    .select('ein, name, ico, street, city, state, zip, subsection', { count: 'exact' })
    .order('asset_amt', { ascending: false, nullsFirst: false })
    .limit(limit);
  // Throwing keeps a failed read out of the cache; the page shows the sheet empty this once.
  if (error) throw new Error(`irs_bmf_il: ${error.message}`);
  return { rows: (data ?? []) as BmfRow[], count: count ?? 0 };
}

/** Top `limit` rows by assets and the total row count. Cached for an hour at most, and expired on replace. */
export const getBmfSheet = unstable_cache(loadBmfSheet, ['prospecting-bmf-sheet-v1'], { tags: [BMF_SHEET_TAG], revalidate: 3600 });
