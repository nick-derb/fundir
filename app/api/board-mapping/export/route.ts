import { NextResponse } from 'next/server';
import { getAuthContext } from '@/lib/auth-context';
import { createServerClient } from '@/lib/supabase';
import { orgShortName } from '@/lib/org-label';
import { loadBoardMapping } from '@/lib/board-mapping/store';
import { buildTrackerWorkbook } from '@/lib/board-mapping/files';

export const maxDuration = 60;
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// GET — the tracker as a spreadsheet in the team's original layout:
// Relationship_Master, Prospect_Packets, Board_Members, Foundations, Dropdowns.
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  try {
    const state = await loadBoardMapping(createServerClient(), ctx.orgId);
    const short = orgShortName(ctx.orgName);
    const buf = buildTrackerWorkbook(state.connections, {
      short,
      boardMembers: state.boardMembers.filter(b => b.current).map(b => b.name),
      foundations: state.foundations.filter(f => f.cultivation || state.connections.some(c => c.foundation_name === f.name)).map(f => f.name),
    });
    const name = `${short.replace(/[^A-Za-z0-9]+/g, '_')}_Foundation_Relationship_Tracker_${new Date().toISOString().slice(0, 10)}.xlsx`;
    return new NextResponse(new Uint8Array(buf), { headers: { 'Content-Type': XLSX_TYPE, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Export failed' }, { status: 500 });
  }
}
