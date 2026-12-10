'use client';

// The board mapping tab on specimen data, for the design lab.

import { useState } from 'react';
import type { BoardMappingState } from '@/lib/board-mapping/store';
import { CSS } from '@/components/connections/intel/shared';
import { BoardMappingView, type MappingView } from './board-mapping-view';

export function LabBoardMapping({ data }: { data: BoardMappingState }) {
  const [view, setView] = useState<MappingView | null>(null);
  return (
    <div style={{ background: 'var(--bg-page)' }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <BoardMappingView view={view} onView={setView} team={['Morgan Reyes', 'Dana Whitfield']} initial={data} />
    </div>
  );
}
