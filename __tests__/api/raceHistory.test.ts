import { GET } from '@/app/api/race-predictions/history/route';

jest.mock('@/services/racePredictionSnapshots', () => ({
  loadSnapshotRows: jest.fn(),
}));
jest.mock('@/services/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
import { loadSnapshotRows } from '@/services/racePredictionSnapshots';

const load = loadSnapshotRows as jest.Mock;
const get = (qs = '') =>
  GET(new Request(`http://x/api/race-predictions/history${qs}`));

beforeEach(() => jest.clearAllMocks());

describe('GET /api/race-predictions/history', () => {
  it('returns one series per distance and defaults to 26 weeks', async () => {
    load.mockResolvedValue([
      {
        snapshotDate: '2031-03-03',
        label: '10K',
        distanceM: 10000,
        predictedS: 3100,
        lowS: 3000,
        highS: 3200,
        extrapolated: false,
        reconstructed: false,
      },
    ]);
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.series).toHaveLength(1);
    expect(body.series[0].label).toBe('10K');
    expect(load).toHaveBeenCalledWith(26);
  });
  it('passes a valid weeks value through and rejects bad ones', async () => {
    load.mockResolvedValue([]);
    expect((await get('?weeks=8')).status).toBe(200);
    expect(load).toHaveBeenCalledWith(8);
    for (const bad of ['?weeks=0', '?weeks=105', '?weeks=abc', '?weeks=2.5']) {
      expect((await get(bad)).status).toBe(400);
    }
  });
  it('answers 503 without leaking the error when the database fails', async () => {
    load.mockRejectedValue(
      new Error('connection to server at /secret/path failed'),
    );
    const res = await get();
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toMatch(/secret|path/);
  });
});
