'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { BRAND_CONFIG } from '@/config/brand';
import {
  computeActiveZonesBounds,
  computeActiveZonesSignature,
  escapeMapHtml,
  extractServiceZoneLeafletPolygons,
  getServiceZoneVisualStyle,
  type CustomerActiveServiceZone,
} from '@/lib/marketplace/customer-coverage';

export interface PilotMapCanvasProps {
  heightClass?: string;
  interactivePickup?: boolean;
  pinPosition?: [number, number] | null;
  onPinChange?: (coords: [number, number]) => void;
  pinLabel?: string;
  activeZones?: CustomerActiveServiceZone[];
  fitActiveZones?: boolean;
}

function createPickupPinIcon(label: string): L.DivIcon {
  const safeLabel = escapeMapHtml(label);
  return L.divIcon({
    className: 'zogbem-pickup-pin-wrapper',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);pointer-events:auto;">
        <div style="background:#0F2A43;color:#FFFFFF;font-size:11px;font-weight:600;padding:4px 10px;border-radius:8px;white-space:nowrap;box-shadow:0 4px 12px rgba(15,42,67,0.28);margin-bottom:6px;border:1px solid rgba(255,255,255,0.14);">
          ${safeLabel}
        </div>
        <div style="width:20px;height:20px;border-radius:9999px;background:#F5A524;border:3px solid #0F2A43;box-shadow:0 2px 8px rgba(15,42,67,0.35);"></div>
        <div style="width:2px;height:10px;background:#0F2A43;"></div>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function createZoneLabelIcon(zoneName: string, accentStroke: string): L.DivIcon {
  const safeName = escapeMapHtml(zoneName);
  const safeStroke = escapeMapHtml(accentStroke);
  return L.divIcon({
    className: 'zogbem-zone-label-wrapper',
    html: `
      <div style="display:inline-flex;align-items:center;gap:5px;transform:translate(-50%,-50%);pointer-events:none;background:rgba(255,255,255,0.92);color:#0F2A43;font-size:11px;font-weight:600;line-height:1.2;padding:3px 8px;border-radius:9999px;border:1.5px solid ${safeStroke};box-shadow:0 2px 6px rgba(15,42,67,0.16);white-space:nowrap;max-width:210px;overflow:hidden;text-overflow:ellipsis;">
        <span style="width:7px;height:7px;border-radius:9999px;background:${safeStroke};flex-shrink:0;"></span>
        <span style="overflow:hidden;text-overflow:ellipsis;">${safeName}</span>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

export function PilotMapCanvas({
  heightClass = 'h-72 sm:h-80',
  interactivePickup = false,
  pinPosition = null,
  onPinChange,
  pinLabel = 'Pickup point',
  activeZones = [],
  fitActiveZones = true,
}: PilotMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const zoneLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const lastFittedSignatureRef = useRef<string | null>(null);
  const onPinChangeRef = useRef(onPinChange);
  onPinChangeRef.current = onPinChange;

  const zonesSignature = computeActiveZonesSignature(activeZones);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) {
      return;
    }

    const initialCenter =
      pinPosition ?? BRAND_CONFIG.pilotArea.defaultMapViewport.center;

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: BRAND_CONFIG.pilotArea.defaultMapViewport.zoom,
      zoomControl: true,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    const zoneLayerGroup = L.layerGroup().addTo(map);

    mapRef.current = map;
    zoneLayerGroupRef.current = zoneLayerGroup;
    lastFittedSignatureRef.current = null;

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.invalidateSize({ animate: false });
          })
        : null;
    resizeObserver?.observe(containerRef.current);

    return () => {
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      zoneLayerGroupRef.current = null;
      markerRef.current = null;
      lastFittedSignatureRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const zoneLayerGroup = zoneLayerGroupRef.current;
    if (!map || !zoneLayerGroup) return;

    zoneLayerGroup.clearLayers();

    activeZones.forEach((zone, index) => {
      const polygons = extractServiceZoneLeafletPolygons(zone.boundaryGeoJson);
      if (polygons.length === 0) return;

      const style = getServiceZoneVisualStyle(index);
      let firstPolygonBounds: L.LatLngBounds | null = null;

      for (const rings of polygons) {
        const polygonLayer = L.polygon(rings, {
          color: style.stroke,
          fillColor: style.fill,
          fillOpacity: 0.16,
          weight: 2.5,
          opacity: 0.9,
          interactive: false,
          bubblingMouseEvents: true,
        });
        polygonLayer.addTo(zoneLayerGroup);
        if (!firstPolygonBounds) {
          firstPolygonBounds = polygonLayer.getBounds();
        }
      }

      const labelLatLng: [number, number] | null = zone.centroid
        ? [zone.centroid.latitude, zone.centroid.longitude]
        : firstPolygonBounds
          ? [firstPolygonBounds.getCenter().lat, firstPolygonBounds.getCenter().lng]
          : null;

      if (labelLatLng) {
        L.marker(labelLatLng, {
          interactive: false,
          keyboard: false,
          zIndexOffset: -200,
          icon: createZoneLabelIcon(zone.name, style.stroke),
        }).addTo(zoneLayerGroup);
      }
    });

    if (fitActiveZones && !pinPosition) {
      if (activeZones.length > 0 && lastFittedSignatureRef.current !== zonesSignature) {
        const bounds = computeActiveZonesBounds(activeZones);
        if (bounds) {
          map.fitBounds(bounds, {
            padding: [28, 28],
            maxZoom: 15,
            animate: false,
          });
          lastFittedSignatureRef.current = zonesSignature;
        }
      } else if (activeZones.length === 0 && lastFittedSignatureRef.current !== '') {
        map.setView(
          BRAND_CONFIG.pilotArea.defaultMapViewport.center,
          BRAND_CONFIG.pilotArea.defaultMapViewport.zoom,
          { animate: false }
        );
        lastFittedSignatureRef.current = '';
      }
    }
  }, [activeZones, zonesSignature, fitActiveZones, pinPosition]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleMapClick = (event: L.LeafletMouseEvent) => {
      if (!interactivePickup) return;
      const next: [number, number] = [
        Number(event.latlng.lat.toFixed(5)),
        Number(event.latlng.lng.toFixed(5)),
      ];
      onPinChangeRef.current?.(next);
    };

    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
    };
  }, [interactivePickup]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!pinPosition) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      return;
    }

    const icon = createPickupPinIcon(pinLabel);

    if (!markerRef.current) {
      const marker = L.marker(pinPosition, {
        draggable: interactivePickup,
        icon,
      }).addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onPinChangeRef.current?.([
          Number(pos.lat.toFixed(5)),
          Number(pos.lng.toFixed(5)),
        ]);
      });

      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng(pinPosition);
      markerRef.current.setIcon(icon);
      if (markerRef.current.dragging) {
        if (interactivePickup) {
          markerRef.current.dragging.enable();
        } else {
          markerRef.current.dragging.disable();
        }
      }
    }

    map.panTo(pinPosition, { animate: true });
  }, [pinPosition, interactivePickup, pinLabel]);

  return (
    <div
      ref={containerRef}
      aria-label={`${BRAND_CONFIG.pilotArea.city} service coverage Leaflet map`}
      className={`w-full overflow-hidden rounded-xl border border-hairline bg-canvas ${heightClass}`}
    />
  );
}
