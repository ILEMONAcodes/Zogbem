'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

const PilotMapCanvas = dynamic(
  () => import('@/components/map/PilotMapCanvas').then((mod) => mod.PilotMapCanvas),
  { ssr: false }
);

interface PilotMapShellProps {
  heightClass?: string;
  caption?: string;
}

export function PilotMapShell({
  heightClass = 'h-72 sm:h-80',
  caption,
}: PilotMapShellProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div className="space-y-2.5">
      {mounted ? (
        <PilotMapCanvas heightClass={heightClass} />
      ) : (
        <div
          className={`flex w-full items-center justify-center rounded-lg border border-hairline bg-canvas text-sm text-ink-muted ${heightClass}`}
        >
          Loading Leaflet map viewport...
        </div>
      )}
      {caption && <p className="text-xs leading-relaxed text-ink-muted">{caption}</p>}
    </div>
  );
}
