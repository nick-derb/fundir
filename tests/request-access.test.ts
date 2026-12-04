import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/request-access/route';

// The /onboarding form: an incomplete request must be stopped in the browser
// and refused by the server, and the visitor sees "Request received" only once
// the server has the request.

const root = join(__dirname, '..');
const page = readFileSync(join(root, 'public/request-access/index.html'), 'utf8');
const template = readFileSync(join(root, 'templates/request-access/RequestAccess.dc.html'), 'utf8');

const send = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/request-access', { method: 'POST', body: JSON.stringify(body) }));
const full = { first: 'Ada', last: 'Test', email: 'ada@example.org', org: 'Example Org' };

describe('the request-access page as built', () => {
  const fieldNames = (html: string, req: RegExp) =>
    [...html.matchAll(/<(?:input|select|textarea)\b[^>]*>/g)].map(m => m[0]).filter(t => req.test(t)).map(t => t.match(/name="([^"]+)"/)?.[1]).sort();

  it('keeps every field the design marks required, in a form the runtime renders', () => {
    const designed = fieldNames(template, /\srequired(?=[\s/>])/);
    expect(designed).toEqual(['email', 'first', 'last', 'org']);
    expect(fieldNames(page, /\srequired="required"/)).toEqual(designed);
    expect(fieldNames(page, /\srequired(?=[\s/>])/)).toEqual([]);
  });

  it('confirms only after the server accepts the request, and says so when it does not', () => {
    const handler = page.slice(page.indexOf("fetch('/api/request-access'"));
    const confirm = handler.indexOf("done.style.display = 'block'");
    expect(handler.indexOf('if (!res.ok) throw')).toBeGreaterThan(-1);
    expect(handler.indexOf('if (!res.ok) throw')).toBeLessThan(confirm);
    expect(handler.indexOf('.catch(')).toBeGreaterThan(confirm);
    expect(handler).toContain('Please try again.');
  });
});

describe('POST /api/request-access', () => {
  const key = process.env.RESEND_API_KEY;
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (key === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = key;
  });

  it('refuses an empty or incomplete request', async () => {
    for (const body of [{}, { ...full, first: '' }, { ...full, last: '  ' }, { ...full, org: '' }, { ...full, email: 'ada@example' }]) {
      expect((await send(body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it('accepts a complete request and emails it', async () => {
    process.env.RESEND_API_KEY = 'test-key';
    const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const res = await send(full);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, delivered: true });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('still accepts a request it logged when the email fails, so the visitor is not told to resend', async () => {
    process.env.RESEND_API_KEY = 'test-key';
    for (const fetch of [vi.fn().mockResolvedValue(new Response('down', { status: 500 })), vi.fn().mockRejectedValue(new Error('offline'))]) {
      vi.stubGlobal('fetch', fetch);
      const res = await send(full);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, delivered: false });
    }
    expect(console.log).toHaveBeenCalledWith('[request-access]', expect.stringContaining('ada@example.org'));
  });
});
