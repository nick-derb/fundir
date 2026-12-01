import { NextRequest, NextResponse } from 'next/server';
import { getAuthContext } from '@/lib/auth-context';
import { createServerClient } from '@/lib/supabase';
import { runBootstrapStep, BOOTSTRAP_STEPS, type BootstrapStep } from '@/lib/network/bootstrap';

// Build a new organization's network, one bounded step per call:
//   POST { step: 'own_node' | 'peers' | 'graph' | 'leads' | 'insights' | 'explain' | 'matching', aiExplanations?: number, maxCostUsd?: number }
// Each result names the next step, so a caller (the admin console, or an
// operator with `Authorization: Bearer $NETWORK_JOB_TOKEN` and ?org=CODE) runs
// them in order. Organization admins run it for their own organization.
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  let orgId: string | null = null;
  const bearer = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const jobToken = process.env.NETWORK_JOB_TOKEN;
  if (bearer && jobToken && bearer.length === jobToken.length && bearer === jobToken) {
    const code = req.nextUrl.searchParams.get('org');
    if (!code) return NextResponse.json({ error: 'org is required with the job token' }, { status: 400 });
    const { data } = await createServerClient().from('organizations').select('id').eq('org_code', code).maybeSingle();
    if (!data) return NextResponse.json({ error: 'Unknown org' }, { status: 404 });
    orgId = data.id as string;
  } else {
    const ctx = await getAuthContext();
    if (!ctx) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    if (ctx.impersonating) return NextResponse.json({ error: 'Read-only while viewing as another user' }, { status: 403 });
    if (!ctx.isAdmin && ctx.role !== 'admin') return NextResponse.json({ error: 'Organization admins only' }, { status: 403 });
    orgId = ctx.orgId;
    // A Fundir admin may build any organization's network (Admin → Organizations).
    const code = req.nextUrl.searchParams.get('org');
    if (code && ctx.isAdmin) {
      const { data } = await createServerClient().from('organizations').select('id').eq('org_code', code).maybeSingle();
      if (!data) return NextResponse.json({ error: 'Unknown org' }, { status: 404 });
      orgId = data.id as string;
    }
  }

  const body = await req.json().catch(() => ({})) as { step?: string; aiExplanations?: number; maxCostUsd?: number };
  const step = (BOOTSTRAP_STEPS as readonly string[]).includes(body.step ?? '') ? (body.step as BootstrapStep) : null;
  if (!step) return NextResponse.json({ error: `step must be one of ${BOOTSTRAP_STEPS.join(', ')}` }, { status: 400 });
  try {
    return NextResponse.json(await runBootstrapStep(orgId, step, {
      aiExplanations: Math.min(50, Math.max(0, Number(body.aiExplanations) || 0)),
      maxCostUsd: Math.min(10, Math.max(0, Number(body.maxCostUsd) || 1)),
    }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Bootstrap step failed' }, { status: 500 });
  }
}
