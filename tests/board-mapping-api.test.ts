import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// Board mapping API: who may call it, and what it accepts. The database is
// never reached in these tests: every call either stops at the guards or at
// validation, and the client factory throws if anything gets that far.

const auth = vi.hoisted(() => ({ ctx: null as null | { orgId: string; email: string; impersonating: boolean } }));
vi.mock('@/lib/auth-context', () => ({ getAuthContext: async () => auth.ctx }));
vi.mock('@/lib/supabase', () => ({ createServerClient: () => { throw new Error('database reached'); } }));

import { GET, POST, PATCH, DELETE, PUT } from '@/app/api/board-mapping/route';
import { POST as IMPORT } from '@/app/api/board-mapping/import/route';
import { GET as EXPORT } from '@/app/api/board-mapping/export/route';
import { cleanDraft } from '@/lib/board-mapping/store';

const req = (method: string, body?: unknown, url = 'http://localhost/api/board-mapping') =>
  new NextRequest(url, { method, body: body === undefined ? undefined : JSON.stringify(body) });

beforeEach(() => { auth.ctx = null; });

describe('board mapping API guards', () => {
  it('refuses anyone not signed in', async () => {
    for (const res of [await GET(), await POST(req('POST', { foundation_name: 'X' })), await PATCH(req('PATCH', { id: 'a' })), await DELETE(req('DELETE', undefined, 'http://localhost/api/board-mapping?id=a')), await PUT(req('PUT', { key: 'k' })), await EXPORT()]) {
      expect(res.status).toBe(401);
    }
    const form = new FormData(); form.append('file', new File(['x'], 'list.xlsx'));
    expect((await IMPORT(new NextRequest('http://localhost/api/board-mapping/import', { method: 'POST', body: form }))).status).toBe(401);
  });
  it('is read-only while viewing as someone else', async () => {
    auth.ctx = { orgId: 'o', email: 'admin@example.org', impersonating: true };
    for (const res of [await POST(req('POST', { foundation_name: 'X' })), await PATCH(req('PATCH', { id: 'a', stage: 'Research' })), await DELETE(req('DELETE', undefined, 'http://localhost/api/board-mapping?id=a')), await PUT(req('PUT', { key: 'k' }))]) {
      expect(res.status).toBe(403);
    }
  });
  it('validates before touching the database', async () => {
    auth.ctx = { orgId: 'o', email: 'staff@example.org', impersonating: false };
    expect((await POST(req('POST', {}))).status).toBe(400);
    expect((await POST(req('POST', { foundation_name: 'X', strength: 'Huge' }))).status).toBe(400);
    expect((await PATCH(req('PATCH', { stage: 'Research' }))).status).toBe(400);
    expect((await PATCH(req('PATCH', { id: 'a' }))).status).toBe(400);
    expect((await PUT(req('PUT', {}))).status).toBe(400);
    const notSheet = new FormData(); notSheet.append('file', new File(['x'], 'notes.pdf'));
    expect((await IMPORT(new NextRequest('http://localhost/api/board-mapping/import', { method: 'POST', body: notSheet }))).status).toBe(400);
  });
});

describe('checking edits', () => {
  it('keeps listed choices and refuses others', () => {
    expect(cleanDraft({ strength: 'High', stage: 'Warm Introduction' })).toEqual({ draft: { strength: 'High', stage: 'Warm Introduction' }, errors: [] });
    expect(cleanDraft({ strength: 'Huge' }).errors[0]).toMatch(/not one of the choices/);
  });
  it('reads amounts and dates, and clears empty fields', () => {
    expect(cleanDraft({ ask_amount: '$25,000', last_review_date: '2026-12-10', next_action: '  ' }).draft).toEqual({ ask_amount: 25000, last_review_date: '2026-12-10', next_action: null });
    expect(cleanDraft({ ask_amount: 'lots' }).errors).toHaveLength(1);
    expect(cleanDraft({ last_review_date: 'soon' }).errors).toHaveLength(1);
    expect(cleanDraft({ board_member_person_id: 'not-an-id' }).errors).toHaveLength(1);
  });
  it('ignores fields that are not editable and caps long text', () => {
    const { draft } = cleanDraft({ org_id: 'other-org', record_no: 99, origin: 'sheet', relationship_description: 'x'.repeat(5000) });
    expect(Object.keys(draft)).toEqual(['relationship_description']);
    expect(draft.relationship_description).toHaveLength(4000);
  });
});
