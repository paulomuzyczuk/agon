'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import { RunRoute } from './RunRoute';
import { chooseRouteView, validPoints, type Bounds } from '@/lib/mapGeometry';

// The route of a run or ride over the self-hosted map (MZY-629). This file is the
// light part: it asks the server what the installed extract covers and decides
// map or flat line (lib/mapGeometry.ts chooseRouteView). The map library, the
// tile reader and the style are in RouteMapCanvas, loaded with a dynamic import
// only when the decision is "map", so no other page pays for them.
//
// Deliberate exception to the "stay dependency-light, inline SVG" call in RunRoute.tsx
// (decided by the owner, MZY-629): the flat line remains the fallback for a track
// outside the extract, with no tiles installed, without WebGL or if the map fails.

const RouteMapCanvas = dynamic(() => import('./RouteMapCanvas'), {
  ssr: false,
  loading: () => <div className="route-map" aria-busy="true" />,
});

interface Extent {
  available: boolean;
  bounds?: Bounds;
}

// One request per page load, shared by every route on the page.
let extentRequest: Promise<Extent> | null = null;
function loadExtent(): Promise<Extent> {
  extentRequest ??= fetch('/api/map/extent')
    .then((r) => (r.ok ? (r.json() as Promise<Extent>) : { available: false }))
    .catch(() => ({ available: false }));
  return extentRequest;
}

type View = 'checking' | 'map' | 'flat';

export function RouteMap({ lat, lng }: { lat: (number | null)[]; lng: (number | null)[] }) {
  const points = useMemo(() => validPoints(lat, lng), [lat, lng]);
  const [view, setView] = useState<View>('checking');
  const [extent, setExtent] = useState<Extent | null>(null);

  useEffect(() => {
    let live = true;
    loadExtent().then((e) => {
      if (!live) return;
      setExtent(e);
      setView(chooseRouteView(points, e));
    });
    return () => {
      live = false;
    };
  }, [points]);

  if (view === 'flat') return <RunRoute lat={lat} lng={lng} />;
  if (view === 'checking' || !extent?.bounds) return <div className="route-map" aria-busy="true" />;
  return <RouteMapCanvas points={points} extent={extent.bounds} onFail={() => setView('flat')} />;
}
