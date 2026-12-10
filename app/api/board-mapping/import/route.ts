import { NextRequest, NextResponse } from 'next/server';
import { getAuthContext } from '@/lib/auth-context';
import { createServerClient } from '@/lib/supabase';
import { parseUpload } from '@/lib/board-mapping/files';
import { previewUpload, commitSolicitorList, commitTracker, deleteSolicitorList } from '@/lib/board-mapping/store';

export const maxDuration = 120;

const READ_ONLY = { error: 'Read-only while viewing as another user' };

// POST multipart {file, member?} [?commit=1] — read a Raiser's Edge solicitor
// list or a relationship tracker spreadsheet. Without commit it only says what
// the file holds and what it would change; with commit it saves it. A
// solicitor list is saved for the board member given in `member`. Contact
// details in the file (email, phone, street address) are never stored.
export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  if (ctx.impersonating) return NextResponse.json(READ_ONLY, { status: 403 });
  const commit = req.nextUrl.searchParams.get('commit') === '1';
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'No file provided' }, { status: 400 });
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return NextResponse.json({ error: 'Upload the list as .xlsx or .csv' }, { status: 400 });
  if (file.size > 8_000_000) return NextResponse.json({ error: 'File too large (max 8 MB)' }, { status: 413 });
  const db = createServerClient();
  try {
    const parsed = parseUpload(Buffer.from(await file.arrayBuffer()));
    if (!commit) return NextResponse.json({ preview: await previewUpload(db, ctx.orgId, parsed) });
    if (parsed.kind === 'tracker') return NextResponse.json({ ok: true, kind: 'tracker', ...(await commitTracker(db, ctx.orgId, parsed, ctx.email)) });
    const member = String(form?.get('member') ?? '');
    if (!member) return NextResponse.json({ error: 'Choose the board member this list belongs to' }, { status: 400 });
    return NextResponse.json({ ok: true, kind: 'solicitor_list', ...(await commitSolicitorList(db, ctx.orgId, parsed, { id: member }, file.name, ctx.email)) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Import failed' }, { status: 400 });
  }
}

// DELETE ?list= — remove a board member's solicitor list and everyone on it.
// Tracker rows that came from it stay; they keep the names they were saved with.
export async function DELETE(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  if (ctx.impersonating) return NextResponse.json(READ_ONLY, { status: 403 });
  const id = req.nextUrl.searchParams.get('list') ?? '';
  if (!id) return NextResponse.json({ error: 'list is required' }, { status: 400 });
  try { await deleteSolicitorList(createServerClient(), ctx.orgId, id); return NextResponse.json({ ok: true }); }
  catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: 500 }); }
}
