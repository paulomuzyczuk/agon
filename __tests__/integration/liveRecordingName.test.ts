import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { finishLiveRecordingRide } from '@/services/liveRecordingRide';
import { finishLiveRecording } from '@/services/liveRecording';

// Integration lane (agon_test). MZY-507: the Save form's title is stored on the
// run/ride, blank means untitled, and a retried flush without a title keeps the
// one already stored (the title is the athlete's, never a source's).

const RIDE_ID = 'itest-name-ride';
const RUN_ID = 'itest-name-run';
const AUTO_ID = 'itest-name-auto';
const STARTED_AT = Date.parse('2020-04-06T09:00:00Z');

const rideInput = (name?: string, recordingId = RIDE_ID) => ({
  recordingId,
  startedAt: STARTED_AT,
  endedAt: STARTED_AT + 60_000,
  samples: {
    hr: Array.from({ length: 60 }, (_, s) => ({
      tMs: STARTED_AT + s * 1000,
      bpm: 120,
    })),
    speed: [],
    cadence: [],
    power: [],
  },
  distanceKm: 0.5,
  ...(name !== undefined ? { name } : {}),
});

beforeAll(() => loadEnv());

afterAll(async () => {
  await query(
    `DELETE FROM public.rides WHERE source = 'live_recording' AND external_id = ANY($1)`,
    [[RIDE_ID, AUTO_ID]],
  );
  await query(
    `DELETE FROM public.runs WHERE source = 'live_recording' AND external_id = $1`,
    [RUN_ID],
  );
  await closeDbPool();
});

const rideName = async (id: string) =>
  (
    await query<{ name: string | null }>(
      'SELECT name FROM public.rides WHERE id = $1',
      [id],
    )
  ).rows[0]!.name;

describe('live recording title (MZY-507)', () => {
  it('names a ride with its intensity when no title is typed', async () => {
    const { rideId } = await finishLiveRecordingRide(
      rideInput(undefined, AUTO_ID),
    );
    // 2020-04-06 was a Monday; 120 bpm is low in the reserve; 0.5 km is short.
    // (The exact intensity word and part of day follow the local profile.)
    expect(await rideName(rideId)).toMatch(
      /^(Recovery|Easy|Low Tempo) Monday (Morning|Lunch) Quick Ride$/,
    );
    // A retried flush keeps it.
    await finishLiveRecordingRide(rideInput(undefined, AUTO_ID));
    expect(await rideName(rideId)).toMatch(/Monday/);
  });

  it('stores a ride title, normalised', async () => {
    const { rideId } = await finishLiveRecordingRide(
      rideInput('  Easy   loop '),
    );
    expect(await rideName(rideId)).toBe('Easy loop');
  });

  it('keeps the stored title when a retried flush carries none or a blank one', async () => {
    const { rideId } = await finishLiveRecordingRide(rideInput());
    expect(await rideName(rideId)).toBe('Easy loop');
    await finishLiveRecordingRide(rideInput('   '));
    expect(await rideName(rideId)).toBe('Easy loop');
  });

  it('overwrites the title when a new one is sent', async () => {
    const { rideId } = await finishLiveRecordingRide(rideInput('Hill repeats'));
    expect(await rideName(rideId)).toBe('Hill repeats');
  });

  it('stores a run title', async () => {
    const { runId } = await finishLiveRecording({
      recordingId: RUN_ID,
      startedAt: STARTED_AT,
      endedAt: STARTED_AT + 60_000,
      deviceName: 'itest',
      samples: Array.from({ length: 60 }, (_, s) => ({
        tMs: STARTED_AT + s * 1000,
        bpm: 130,
        sensorContact: 'yes',
      })),
      distanceKm: 0.2,
      name: 'Tempo Tuesday',
    });
    const { rows } = await query<{ name: string | null }>(
      'SELECT name FROM public.runs WHERE id = $1',
      [runId],
    );
    expect(rows[0]!.name).toBe('Tempo Tuesday');
  });
});
