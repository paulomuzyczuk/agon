import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { closeReadPool } from '@/services/mcp/readonlyDb';
import { POST as push } from '@/app/api/sync/push/route';
import { mutationsForRows, type SyncRow } from '@/lib/outboxQueue';
import { manualSleepRows } from '@/lib/sync/entryRows';
import { formatHlc } from '@/lib/sync/hlc';
import { upsertSleepSession } from '@/services/wellness';
import { getHomeBrief } from '@/services/homeBrief';
import { exportToMutations, type DeviceExport } from '@/services/sync/restore';

// Integration lane (agon_test). MZY-652: a night logged by hand through the sync,
// and its rules against the device feed. Fictional: dates in August 2031.

const T = Math.floor(Date.now() / 1000) * 1000 - 3_600_000;
const NIGHT = {
  startAt: '2031-08-02T00:00:00.000Z',
  endAt: '2031-08-02T07:00:00.000Z',
  timeInBed: 420,
  minutesAsleep: 420,
  minutesAwake: 0,
};
const A = '22222222-2222-4222-8222-aaaaaaaaaaa1';
const B = '22222222-2222-4222-8222-aaaaaaaaaaa2';

const cleanup = () =>
  query(
    `DELETE FROM public.sleep_sessions WHERE date BETWEEN '2031-08-01' AND '2031-08-31'`,
  );

async function send(rows: SyncRow[], ms: number) {
  const res = await push(
    new Request('http://localhost/api/sync/push', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        mutations: mutationsForRows(
          rows,
          formatHlc({ wall: T + ms, counter: 0, node: 'zz-phone' }),
        ),
      }),
    }),
  );
  expect(res.status).toBe(200);
  return (
    (await res.json()) as { results: { status: string; error?: string }[] }
  ).results;
}

const feedNight = (date: string, minutes: number, externalId: string) =>
  upsertSleepSession({
    date,
    source: 'google_health',
    externalId,
    logId: null,
    startAt: `${date}T00:30:00.000Z`,
    endAt: `${date}T07:30:00.000Z`,
    isMainSleep: null,
    minutesAsleep: minutes,
    minutesAwake: 20,
    timeInBed: minutes + 20,
    efficiency: 90,
    deepMin: 60,
    lightMin: 250,
    remMin: 100,
    wakeMin: 20,
  });

const effective = async (date: string) =>
  (
    await query<{ source: string; minutes_asleep: number }>(
      `SELECT source, minutes_asleep FROM public.sleep_sessions_effective WHERE date = $1 ORDER BY source`,
      [date],
    )
  ).rows;

beforeAll(async () => {
  loadEnv();
  await cleanup();
});
afterAll(async () => {
  await cleanup();
  await closeReadPool();
  await closeDbPool();
});

describe('a night logged by hand', () => {
  it('arrives once through the sync, human-stamped; a replay changes nothing', async () => {
    const rows = manualSleepRows(
      { date: '2031-08-02', night: NIGHT, notes: 'zz-sleep' },
      () => A,
    );
    expect((await send(rows, 0)).every((r) => r.status === 'applied')).toBe(
      true,
    );
    expect((await send(rows, 0)).every((r) => r.status === 'skipped')).toBe(
      true,
    );
    const { rows: got } = await query<{
      n: number;
      origin: string;
      seq: string;
      mins: number;
      src: string;
    }>(
      `SELECT count(*)::int AS n, max(edit_origin) AS origin, max(sync_seq) AS seq, max(minutes_asleep) AS mins, max(source) AS src
         FROM public.sleep_sessions WHERE id = $1`,
      [A],
    );
    expect(got[0]).toMatchObject({
      n: 1,
      origin: 'human',
      mins: 420,
      src: 'manual',
    });
    expect(got[0]!.seq).not.toBeNull();
  });
  it('writing to the same id again updates the night in place', async () => {
    const rows = manualSleepRows(
      {
        date: '2031-08-02',
        night: { ...NIGHT, minutesAsleep: 400, minutesAwake: 20 },
        existingId: A,
      },
      () => 'unused',
    );
    expect(
      (await send(rows, 10_000)).every((r) => r.status === 'applied'),
    ).toBe(true);
    expect(await effective('2031-08-02')).toEqual([
      { source: 'manual', minutes_asleep: 400 },
    ]);
  });
  it('a device cannot write an ingested source or an out-of-range value', async () => {
    const bad: SyncRow[] = [
      {
        table: 'sleep_sessions',
        id: B,
        values: { date: '2031-08-03', source: 'google_health' },
      },
    ];
    const r1 = await send(bad, 20_000);
    expect(
      r1.some((r) => r.status === 'rejected' && /source/.test(r.error ?? '')),
    ).toBe(true);
    const neg: SyncRow[] = [
      {
        table: 'sleep_sessions',
        id: B,
        values: { date: '2031-08-03', source: 'manual', minutes_asleep: -5 },
      },
    ];
    const r2 = await send(neg, 21_000);
    expect(
      r2.some(
        (r) => r.status === 'rejected' && /minutes_asleep/.test(r.error ?? ''),
      ),
    ).toBe(true);
    const { rows } = await query(
      `SELECT minutes_asleep, source FROM public.sleep_sessions WHERE id = $1`,
      [B],
    );
    expect(
      rows.every((r) => r.minutes_asleep === null && r.source === 'manual'),
    ).toBe(true);
  });
});

describe('manual versus the device feed', () => {
  it('the feed wins for a date it has; the manual night counts again once the feed row is deleted', async () => {
    await feedNight('2031-08-02', 430, 'zz-sleep-feed-1');
    expect(await effective('2031-08-02')).toEqual([
      { source: 'google_health', minutes_asleep: 430 },
    ]);
    expect((await getHomeBrief('2031-08-02')).sleep).toMatchObject({
      minutes: 430,
      manual: false,
      stages: { deep: 60, light: 250, rem: 100 },
    });
    await query(
      `UPDATE public.sleep_sessions SET deleted_at = now() WHERE external_id = 'zz-sleep-feed-1'`,
    );
    expect(await effective('2031-08-02')).toEqual([
      { source: 'manual', minutes_asleep: 400 },
    ]);
    expect((await getHomeBrief('2031-08-02')).sleep).toMatchObject({
      minutes: 400,
      manual: true,
      stages: null,
    });
  });
  it('a deleted manual night counts for nothing', async () => {
    await query(
      `UPDATE public.sleep_sessions SET deleted_at = now() WHERE id = $1`,
      [A],
    );
    expect(await effective('2031-08-02')).toEqual([]);
    expect((await getHomeBrief('2031-08-02')).sleep).toBeNull();
  });
});

describe('overlap rule for naps (MZY-653)', () => {
  const feed = (
    date: string,
    from: string,
    to: string,
    ext: string,
    minutes: number,
    main: boolean | null = null,
  ) =>
    upsertSleepSession({
      date,
      source: 'google_health',
      externalId: ext,
      logId: null,
      startAt: `${date}T${from}:00.000Z`,
      endAt: `${date}T${to}:00.000Z`,
      isMainSleep: main,
      minutesAsleep: minutes,
      minutesAwake: 0,
      timeInBed: minutes,
      efficiency: null,
      deepMin: null,
      lightMin: null,
      remMin: null,
      wakeMin: null,
    });
  const manual = (
    id: string,
    date: string,
    from: string,
    to: string,
    minutes: number,
    main: boolean,
  ) =>
    query(
      `INSERT INTO public.sleep_sessions (id, date, source, start_at, end_at, is_main_sleep, minutes_asleep, time_in_bed)
       VALUES ($1,$2,'manual',$3,$4,$5,$6,$6)`,
      [
        id,
        date,
        `${date}T${from}:00.000Z`,
        `${date}T${to}:00.000Z`,
        main,
        minutes,
      ],
    );
  const N1 = '33333333-3333-4333-8333-aaaaaaaaaaa1';
  const N2 = '33333333-3333-4333-8333-aaaaaaaaaaa2';
  const N3 = '33333333-3333-4333-8333-aaaaaaaaaaa3';

  it('a manual nap counts next to a feed night; a manual night counts next to a feed nap', async () => {
    await feed('2031-08-20', '00:00', '07:00', 'zz-sleep-ov-1', 420);
    await manual(N1, '2031-08-20', '14:00', '14:30', 30, false);
    expect(await effective('2031-08-20')).toEqual([
      { source: 'google_health', minutes_asleep: 420 },
      { source: 'manual', minutes_asleep: 30 },
    ]);
    await feed('2031-08-21', '14:00', '14:20', 'zz-sleep-ov-2', 20, false); // Fitbit marks its naps
    await manual(N2, '2031-08-21', '02:00', '09:00', 420, true);
    expect(
      (await effective('2031-08-21')).map((r) => r.minutes_asleep).sort(),
    ).toEqual([20, 420]);
  });
  it('a manual session the feed also recorded (overlapping span) is dropped, a partial overlap too', async () => {
    await feed('2031-08-22', '14:00', '14:40', 'zz-sleep-ov-3', 40);
    await manual(N3, '2031-08-22', '14:30', '15:00', 30, false); // overlaps the last 10 minutes
    expect(await effective('2031-08-22')).toEqual([
      { source: 'google_health', minutes_asleep: 40 },
    ]);
  });
  it('the home brief keeps naps out of last night and reports them apart', async () => {
    const brief = await getHomeBrief('2031-08-20');
    expect(brief.sleep).toMatchObject({
      minutes: 420,
      manual: false,
      napMinutes: 30,
    });
    const night2 = await getHomeBrief('2031-08-21');
    expect(night2.sleep).toMatchObject({
      minutes: 420,
      manual: true,
      napMinutes: 20,
    }); // the feed's own nap
  });
  it('a day with only a nap has no night, so the sleep reminder still asks for it', async () => {
    await manual(
      '33333333-3333-4333-8333-aaaaaaaaaaa4',
      '2031-08-25',
      '15:00',
      '15:30',
      30,
      false,
    );
    const brief = await getHomeBrief('2031-08-25');
    expect(brief.sleep).toBeNull();
  });
});

describe('ingestion into the synced table', () => {
  const row = (ext: string) =>
    query<{ seq: string; origin: string; mins: number }>(
      `SELECT sync_seq AS seq, edit_origin AS origin, minutes_asleep AS mins FROM public.sleep_sessions WHERE external_id = $1`,
      [ext],
    );
  it('stamps the feed as machine, and an unchanged re-ingest keeps its sync_seq', async () => {
    await feedNight('2031-08-10', 380, 'zz-sleep-feed-2');
    const first = (await row('zz-sleep-feed-2')).rows[0]!;
    expect(first.origin).toBe('machine');
    await feedNight('2031-08-10', 380, 'zz-sleep-feed-2');
    expect((await row('zz-sleep-feed-2')).rows[0]!.seq).toBe(first.seq);
    await feedNight('2031-08-10', 395, 'zz-sleep-feed-2');
    const after = (await row('zz-sleep-feed-2')).rows[0]!;
    expect(after.mins).toBe(395);
    expect(Number(after.seq)).toBeGreaterThan(Number(first.seq));
  });
  it('a restore replays only manual nights (ingested ones would be duplicated by the next ingest)', () => {
    const exp: DeviceExport = {
      format: 'agon-replica-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      tables: {
        sleep_sessions: [
          {
            id: A,
            date: '2031-08-02',
            source: 'manual',
            minutes_asleep: 400,
            field_hlc: {},
          },
          {
            id: B,
            date: '2031-08-10',
            source: 'google_health',
            minutes_asleep: 395,
            field_hlc: {},
          },
        ],
      },
    };
    const ids = new Set(exportToMutations(exp).map((m) => m.id));
    expect([...ids]).toEqual([A]);
  });
});
