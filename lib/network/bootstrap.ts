// Build a new organization's relationship network in-app — the steps that
// CYC's network was built with by hand-run scripts, made organization-aware
// and runnable one bounded step at a time:
//
//   own_node  the organization's own node in the graph ("us"), by EIN
//   peers     comparable nonprofits discovered from the IRS master file
//             (same field, same area, similar size), scored with the
//             organization's own peer profile, plus the funders behind each
//   graph     employers resolved to graph nodes, relationships re-derived
//   leads     untapped funders (fund its peers, not it), warm paths through
//             foundation trustees, every lead scored with its own wording
//   insights  multi-hop patterns (co-funders, repeat funders, new entrants…)
//   explain   "Why this lead?" for every lead — template-written (free), or
//             AI-written for the top leads when a budget is given
//   matching  the shared grant corpus scored against its profile and history
//
// None of the steps spend LinkedIn credits (the in-app Refresh does that,
// once a roster is uploaded). CYC's network is maintained by its existing
// pipeline and is never rebuilt here.

import { createServerClient } from '@/lib/supabase';
import { getTenantProfile, clearTenantCache, type ResolvedTenant } from '@/lib/tenant/resolve';
import type { TenantProfile } from '@/lib/tenant/profile';
import { scorePeer, peerProfileOf, refreshPeerSimilarity, type PeerCandidate } from '@/lib/network/peers';
import { ensureOrganization, ensureSource, insertMissingByEin, resolveEmployers, type BulkOrg } from '@/lib/network/bridge';
import { deriveRelationships } from '@/lib/network/edges';
import { generateUntappedFunders, rescoreLeads } from '@/lib/network/opportunity';
import { rankFoundations, computeWarmPaths } from '@/lib/network/crossref';
import { generateInsights } from '@/lib/network/insights';
import { explainLeads } from '@/lib/network/explain';
import { rescoreOrgCorpus } from '@/lib/discovery/rescore';
import { normalizeEin } from '@/lib/network/normalize';

type Db = ReturnType<typeof createServerClient>;

export const BOOTSTRAP_STEPS = ['own_node', 'peers', 'graph', 'leads', 'insights', 'explain', 'matching'] as const;
export type BootstrapStep = typeof BOOTSTRAP_STEPS[number];

export interface BootstrapResult { step: BootstrapStep; ok: boolean; detail: Record<string, unknown>; next: BootstrapStep | null }

const PEER_TARGET = 150;
const PEER_MIN_SIMILARITY = 0.5;

/** Comparable nonprofits from the IRS Business Master File, scored with the tenant's own peer profile (pure ranking). */
export function rankPeerCandidates(t: TenantProfile, rows: Array<{ ein: string; name: string; city: string | null; state: string | null; zip: string | null; ntee_cd: string | null; revenue_amt: number | null; asset_amt: number | null }>, limit = PEER_TARGET) {
  const profile = peerProfileOf(t);
  return rows
    .filter(r => normalizeEin(r.ein) && normalizeEin(r.ein) !== t.ein)
    .map(r => {
      const c: PeerCandidate = { organization_id: r.ein, name: r.name, ntee_code: r.ntee_cd, city: r.city, state: r.state, zip: r.zip, revenue: r.revenue_amt, total_assets: r.asset_amt, peer_category: null };
      return { row: r, score: scorePeer(c, profile) };
    })
    .filter(x => x.score.similarity >= PEER_MIN_SIMILARITY)
    .sort((a, b) => b.score.similarity - a.score.similarity)
    .slice(0, limit);
}

async function discoverPeers(db: Db, orgId: string, t: ResolvedTenant): Promise<Record<string, unknown>> {
  const { count: existing } = await db.from('network_peer_orgs').select('id', { count: 'exact', head: true }).eq('org_id', orgId);
  if ((existing ?? 0) >= PEER_TARGET) return { skipped: `already has ${existing} peers` };
  // The IRS file Fundir holds is Illinois's; an organization elsewhere gets peers once its state's file is loaded.
  if (t.geo.state !== 'IL') return { skipped: `no IRS master file loaded for ${t.geo.state || 'this organization\'s state'} yet` };

  const majors = [...new Set([t.ntee[0], ...Object.keys(t.cause.relatedMajors)].filter(Boolean))];
  const { data, error } = await db.from('irs_bmf_il')
    .select('ein, name, city, state, zip, ntee_cd, revenue_amt, asset_amt')
    .or(majors.map(m => `ntee_cd.like.${m}%`).join(','))
    .in('subsection', ['3', '03'])   // the IRS file stores 501(c)(3) as '3'; older loads padded it
    .gt('revenue_amt', 0)
    .order('revenue_amt', { ascending: false })
    .limit(4000);
  if (error) throw new Error(`irs_bmf_il: ${error.message}`);
  const picked = rankPeerCandidates(t, (data ?? []) as Parameters<typeof rankPeerCandidates>[1]);
  if (!picked.length) return { candidates: (data ?? []).length, peers: 0 };

  const src = await ensureSource(db, { source_type: 'irs_bmf', source_name: 'IRS Business Master File (peer discovery)', raw_reference: 'bootstrap:irs_bmf_peers', confidence: 0.8 });
  const rows: BulkOrg[] = picked.map(p => ({ name: p.row.name, ein: normalizeEin(p.row.ein)!, type: 'nonprofit', city: p.row.city, state: p.row.state, ntee: p.row.ntee_cd }));
  const created = await insertMissingByEin(db, rows, src, 0.8);
  const idByEin = new Map<string, string>();
  const eins = rows.map(r => r.ein);
  for (let i = 0; i < eins.length; i += 300) {
    const { data: nodes } = await db.from('network_organizations').select('id, ein').in('ein', eins.slice(i, i + 300));
    for (const n of nodes ?? []) idByEin.set(n.ein as string, n.id as string);
  }
  const peerRows = picked.flatMap(p => {
    const id = idByEin.get(normalizeEin(p.row.ein)!);
    if (!id || id === t.ownNodeId) return [];
    return [{ org_id: orgId, organization_id: id, similarity: p.score.similarity, components: { ...p.score.components, reasons: p.score.reasons, model: 'peer_similarity_v1', seed: 'bmf_discovery' }, source_id: src }];
  });
  const { error: upErr } = await db.from('network_peer_orgs').upsert(peerRows, { onConflict: 'org_id,organization_id', ignoreDuplicates: true });
  if (upErr) throw new Error(`peer upsert: ${upErr.message}`);
  const refreshed = await refreshPeerSimilarity(orgId);
  return { candidates: (data ?? []).length, peers: peerRows.length, nodesCreated: created, withFunders: refreshed.withFunders, top: refreshed.top.slice(0, 5).map(x => x.name) };
}

export async function runBootstrapStep(orgId: string, step: BootstrapStep, opts: { aiExplanations?: number; maxCostUsd?: number } = {}): Promise<BootstrapResult> {
  const db = createServerClient();
  const t = await getTenantProfile(db, orgId);
  if (t.preset === 'cyc') throw new Error('CYC\'s network is maintained by its existing pipeline; bootstrap is for new organizations.');
  const next = BOOTSTRAP_STEPS[BOOTSTRAP_STEPS.indexOf(step) + 1] ?? null;
  let detail: Record<string, unknown> = {};

  switch (step) {
    case 'own_node': {
      if (t.ownNodeId) { detail = { exists: t.ownNodeId }; break; }
      const { data: org } = await db.from('organizations').select('name, ein, city, state, ntee_code').eq('id', orgId).maybeSingle();
      if (!org) throw new Error('Organization not found');
      const src = await ensureSource(db, { source_type: 'manual', source_name: 'Fundir organization record', raw_reference: `org_record:${orgId}`, confidence: 0.95 });
      const r = await ensureOrganization(db, { name: org.name as string, ein: org.ein as string | null, type: 'nonprofit', city: org.city as string | null, state: org.state as string | null, ntee: org.ntee_code as string | null, sourceId: src, confidence: 0.95 });
      clearTenantCache(orgId);
      detail = { node: r.id, created: r.created };
      break;
    }
    case 'peers':
      detail = await discoverPeers(db, orgId, t);
      break;
    case 'graph': {
      const e = await resolveEmployers(db, orgId);
      const d = await deriveRelationships(orgId);
      detail = { employersResolved: e.people + e.employments, relationships: d.written, byType: d.byType };
      break;
    }
    case 'leads': {
      const untapped = await generateUntappedFunders(db, orgId);
      const foundations = await rankFoundations(db, orgId);
      const paths = await computeWarmPaths(db, orgId, foundations);
      const scored = await rescoreLeads(db, orgId);
      detail = { untappedFunders: untapped.leads, warmPaths: paths.leads, scored: scored.scored, top: scored.audit.slice(0, 5).map(a => `${a.target} (${a.score})`) };
      break;
    }
    case 'insights': {
      const r = await generateInsights(db, orgId);
      detail = { written: r.written, counts: r.counts };
      break;
    }
    case 'explain': {
      const r = await explainLeads(db, orgId, { modelTop: Math.max(0, opts.aiExplanations ?? 0), maxCostUsd: opts.maxCostUsd ?? 1 });
      detail = { considered: r.considered, aiWritten: r.generated, templateWritten: r.deterministic, unchanged: r.unchanged, costUsd: Math.round(r.cost_usd * 100) / 100 };
      break;
    }
    case 'matching': {
      const r = await rescoreOrgCorpus(orgId, t.orgCode ?? '');
      detail = { grantsScored: r.rescored, excluded: r.excluded, errors: r.errors.slice(0, 3) };
      break;
    }
  }
  return { step, ok: true, detail, next };
}
