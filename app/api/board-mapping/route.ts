import { NextRequest, NextResponse } from 'next/server';
import { getAuthContext } from '@/lib/auth-context';
import { createServerClient } from '@/lib/supabase';
import { loadBoardMapping, cleanDraft, createConnection, updateConnection, deleteConnection, setDismissed, restoreAllDismissed } from '@/lib/board-mapping/store';

export const maxDuration = 60;

const READ_ONLY = { error: 'Read-only while viewing as another user' };
const fail = (e: unknown, status = 500) => NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status });

// GET — the tracker, the solicitor lists on file, the foundations and their
// boards, and the suggested connections still to review.
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  try { return NextResponse.json(await loadBoardMapping(createServerClient(), ctx.orgId)); }
  catch (e) { return fail(e); }
}

// POST { ...fields, suggestionKey? } — add a connection to the tracker,
// from scratch or from a suggestion.
export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  if (ctx.impersonating) return NextResponse.json(READ_ONLY, { status: 403 });
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const { draft, errors } = cleanDraft(body);
  if (!draft.foundation_name) errors.unshift('Foundation is required');
  if (errors.length) return NextResponse.json({ error: errors[0], errors }, { status: 400 });
  const key = typeof body.suggestionKey === 'string' && body.suggestionKey ? body.suggestionKey.slice(0, 400) : null;
  try {
    const connection = await createConnection(createServerClient(), ctx.orgId, draft, ctx.email, key ? 'suggestion' : 'manual', key);
    return NextResponse.json({ ok: true, connection });
  } catch (e) { return fail(e); }
}

// PATCH { id, ...fields } — change some fields of a connection.
export async function PATCH(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  if (ctx.impersonating) return NextResponse.json(READ_ONLY, { status: 403 });
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const id = typeof body.id === 'string' ? body.id : '';
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });
  const { draft, errors } = cleanDraft(body);
  if (errors.length) return NextResponse.json({ error: errors[0], errors }, { status: 400 });
  if (!Object.keys(draft).length) return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });
  try { return NextResponse.json({ ok: true, connection: await updateConnection(createServerClient(), ctx.orgId, id, draft, ctx.email) }); }
  catch (e) { return fail(e, /required|gone/.test(e instanceof Error ? e.message : '') ? 400 : 500); }
}

// DELETE ?id= — remove a connection from the tracker.
export async function DELETE(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  if (ctx.impersonating) return NextResponse.json(READ_ONLY, { status: 403 });
  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });
  try { await deleteConnection(createServerClient(), ctx.orgId, id); return NextResponse.json({ ok: true }); }
  catch (e) { return fail(e); }
}

// PUT { key, dismissed } — mark a suggestion "not a match", or bring it back.
// PUT { all: true, dismissed: false } — bring back every hidden suggestion.
export async function PUT(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  if (ctx.impersonating) return NextResponse.json(READ_ONLY, { status: 403 });
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (body.all === true && body.dismissed === false) {
    try { await restoreAllDismissed(createServerClient(), ctx.orgId); return NextResponse.json({ ok: true }); }
    catch (e) { return fail(e); }
  }
  const key = typeof body.key === 'string' ? body.key : '';
  if (!key) return NextResponse.json({ error: 'key is required' }, { status: 400 });
  try { await setDismissed(createServerClient(), ctx.orgId, key, body.dismissed !== false, ctx.email); return NextResponse.json({ ok: true }); }
  catch (e) { return fail(e); }
}
