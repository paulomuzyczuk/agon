import { serveTiles } from '@/services/mapTiles';
import { logger } from '@/services/logger';

// GET /api/map/basemap: the self-hosted OSM vector tiles (one PMTiles file), with
// HTTP range support. Behind the login gate (middleware.ts), same origin as the
// app, so no tile request leaves the tower. Read-only, no input but the Range header.
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    return await serveTiles(request);
  } catch (err) {
    logger.error('map tiles failed', { route: '/api/map/basemap' }, err);
    return Response.json({ error: 'map tiles unavailable' }, { status: 503 });
  }
}
