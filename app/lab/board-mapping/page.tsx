// Design lab — board mapping on specimen data. Never served in production.
// ?empty=1 shows the first-run state.

import { notFound } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { LabBoardMapping } from '@/components/connections/board-mapping/lab';
import { labBoardMapping } from '@/lib/board-mapping/lab-fixture';
import { LAB_ORG } from '@/lib/lab-fixtures';

export const dynamic = 'force-dynamic';

export default async function LabBoardMappingPage({ searchParams }: { searchParams: Promise<{ empty?: string }> }) {
  if (process.env.VERCEL_ENV === 'production') notFound();
  const full = labBoardMapping();
  const data = (await searchParams).empty ? { ...full, connections: [], lists: [], suggestions: [], dismissed: 0 } : full;
  return (
    <AppShell orgName={LAB_ORG.name} orgId="lab" userEmail="morgan@example.org" userName="Morgan Reyes" userRole="member" currentOrgCode={LAB_ORG.code}>
      <LabBoardMapping data={data} />
    </AppShell>
  );
}
