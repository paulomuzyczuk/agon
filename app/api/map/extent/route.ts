import { readExtent } from '@/services/mapTiles';
import { logger } from '@/services/logger';

// GET /api/map/extent: what the installed tile extract covers, from the file's own
// header. The route pages ask it before loading the map library: no file, or a
// track outside the box, keeps the flat route line. Behind the login gate.
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  try {
    return Response.json(await readExtent(), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    logger.error('map extent failed', { route: '/api/map/extent' }, err);
    return Response.json({ error: 'map extent unavailable' }, { status: 503 });
  }
}
