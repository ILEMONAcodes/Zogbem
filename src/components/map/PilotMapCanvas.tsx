'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { BRAND_CONFIG } from '@/config/brand';

interface PilotMapCanvasProps {
  heightClass?: string;
}

export function PilotMapCanvas({ heightClass = 'h-72 sm:h-80' }: PilotMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) {
      return;
    }

    const map = L.map(containerRef.current, {
      center: BRAND_CONFIG.pilotArea.defaultMapViewport.center,
      zoom: BRAND_CONFIG.pilotArea.defaultMapViewport.zoom,
      zoomControl: true,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-label={`${BRAND_CONFIG.pilotArea.city} pilot area Leaflet map`}
      className={`w-full overflow-hidden rounded-lg border border-hairline bg-canvas ${heightClass}`}
    />
  );
}
