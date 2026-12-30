import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { closeReadPool } from '@/services/mcp/readonlyDb';
import { POST as push } from '@/app/api/sync/push/route';
import { GET as historyGet } from '@/app/api/reminders/history/route';
import { mutationsForRows, type SyncRow } from '@/lib/outboxQueue';
import { reminderRows } from '@/lib/sync/entryRows';
import { formatHlc } from '@/lib/sync/hlc';
import { listReminderHistory, runDueReminders } from '@/services/reminders';

// Integration lane (agon_test). MZY-649: the reminder loop against real Postgres,
// with the Telegram send injected. Fictional rules (titles prefixed zz-), 2031.

const TZ = 'Europe/Berlin';
const T = Math.floor(Date.now() / 1000) * 1000 - 3_600_000;
const NOON = (iso: string) => new Date(iso);

const cleanup = async () => {
  await query(`DELETE FROM public.notification_log WHERE title LIKE 'zz-%'`);
  await query(`DELETE FROM public.notification_rules WHERE title LIKE 'zz-%'`);
  await query(
    `DELETE FROM public.body_metrics WHERE external_id LIKE 'zz-rem%'`,
  );
  await query(
    `DELETE FROM public.sleep_sessions WHERE external_id LIKE 'zz-rem%'`,
  );
};

async function addRule(over: Record<string, unknown> = {}): Promise<string> {
  const { rows } = await query<{ id: string }>(
    `INSERT INTO public.notification_rules (title, message, days_of_week, once_date, time_of_day, skip_if, link, enabled, channels)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [
      over.title ?? 'zz-rule',
      over.message ?? null,
      over.days ?? [],
      over.once ?? null,
      over.time ?? '09:00',
      over.skip ?? 'none',
      over.link ?? null,
      over.enabled ?? true,
      over.channels ?? ['telegram'],
    ],
  );
  return rows[0]!.id;
}

const sender = () => {
  const sent: string[] = [];
  return { sent, send: async (t: string) => void sent.push(t) };
};

beforeAll(async () => {
  loadEnv();
  await cleanup();
});
afterAll(async () => {
  await cleanup();
  await closeReadPool();
  await closeDbPool();
});
beforeEach(async () => {
  await query(`DELETE FROM public.notification_log WHERE title LIKE 'zz-%'`);
  await query(`DELETE FROM public.notification_rules WHERE title LIKE 'zz-%'`);
});

describe('runDueReminders', () => {
  it('sends a due rule once: a second tick, even a second loop, does not repeat it', async () => {
    await addRule({
      title: 'zz-sleep',
      message: 'Takes a minute.',
      link: '/wellness#log-sleep',
    });
    const a = sender();
    const deps = {
      now: () => NOON('2031-01-15T08:00:30Z'),
      tz: TZ,
      appUrl: 'https://agon.example',
    };
    expect(await runDueReminders({ ...deps, send: a.send })).toEqual({
      sent: 1,
      skipped: 0,
      failed: 0,
    });
    expect(a.sent).toEqual([
      'zz-sleep\nTakes a minute.\nhttps://agon.example/wellness#log-sleep',
    ]);
    const b = sender();
    expect(
      await runDueReminders({
        ...deps,
        now: () => NOON('2031-01-15T08:01:30Z'),
        send: b.send,
      }),
    ).toEqual({ sent: 0, skipped: 0, failed: 0 });
    expect(await runDueReminders({ ...deps, send: b.send })).toEqual({
      sent: 0,
      skipped: 0,
      failed: 0,
    });
    expect(b.sent).toEqual([]);
    const { rows } = await query(
      `SELECT status FROM public.notification_log WHERE title = 'zz-sleep'`,
    );
    expect(rows).toEqual([{ status: 'sent' }]);
  });
  it('does nothing before the time, after the grace, for a paused or deleted rule, or a device-only rule', async () => {
    await addRule({ title: 'zz-early' });
    await addRule({ title: 'zz-paused', enabled: false });
    const del = await addRule({ title: 'zz-deleted' });
    await query(
      `UPDATE public.notification_rules SET deleted_at = now() WHERE id = $1`,
      [del],
    );
    await addRule({ title: 'zz-device', channels: ['device'] });
    const s = sender();
    const run = (iso: string) =>
      runDueReminders({ now: () => NOON(iso), tz: TZ, send: s.send });
    expect(await run('2031-01-15T07:59:00Z')).toEqual({
      sent: 0,
      skipped: 0,
      failed: 0,
    }); // 08:59
    expect(await run('2031-01-15T08:00:10Z')).toEqual({
      sent: 1,
      skipped: 0,
      failed: 0,
    }); // only zz-early
    expect(s.sent).toEqual(['zz-early']);
    expect(await run('2031-01-15T09:00:00Z')).toEqual({
      sent: 0,
      skipped: 0,
      failed: 0,
    }); // an hour late
  });
  it('a rule on both channels is sent once by the server (the phone side is its own), a phone-only rule never', async () => {
    await addRule({ title: 'zz-both', channels: ['telegram', 'device'] });
    await addRule({ title: 'zz-phone-only', channels: ['device'] });
    const s = sender();
    expect(
      (
        await runDueReminders({
          now: () => NOON('2031-01-15T08:00:10Z'),
          tz: TZ,
          send: s.send,
        })
      ).sent,
    ).toBe(1);
    expect(s.sent).toEqual(['zz-both']);
  });
  it('a weekly rule fires on its day only', async () => {
    await addRule({ title: 'zz-wed', days: [3], time: '19:00' });
    const s = sender();
    const at = (iso: string) =>
      runDueReminders({ now: () => NOON(iso), tz: TZ, send: s.send });
    expect((await at('2031-06-05T17:00:10Z')).sent).toBe(0); // Thursday 19:00 CEST
    expect((await at('2031-06-04T17:00:10Z')).sent).toBe(1); // Wednesday 19:00 CEST
  });
  it('skips with a reason when the thing is already done (sleep, weight)', async () => {
    await addRule({ title: 'zz-skip-sleep', skip: 'sleep_logged' });
    await addRule({
      title: 'zz-skip-weight',
      skip: 'weight_logged',
      time: '09:00',
    });
    await query(
      `INSERT INTO public.sleep_sessions (date, source, external_id, minutes_asleep, is_main_sleep) VALUES ('2031-01-15','manual','zz-rem-s',420,true)`,
    );
    await query(
      `INSERT INTO public.body_metrics (date, weight_kg, source, external_id) VALUES ('2031-01-15', 80, 'manual', 'zz-rem-w')`,
    );
    const s = sender();
    expect(
      await runDueReminders({
        now: () => NOON('2031-01-15T08:00:10Z'),
        tz: TZ,
        send: s.send,
      }),
    ).toEqual({ sent: 0, skipped: 2, failed: 0 });
    expect(s.sent).toEqual([]);
    const { rows } = await query(
      `SELECT title, status, detail FROM public.notification_log WHERE title LIKE 'zz-skip%' ORDER BY title`,
    );
    expect(rows).toEqual([
      {
        title: 'zz-skip-sleep',
        status: 'skipped',
        detail: 'sleep is already logged',
      },
      {
        title: 'zz-skip-weight',
        status: 'skipped',
        detail: 'weight is already logged',
      },
    ]);
  });
  it('sends when the skip condition is not met', async () => {
    await addRule({ title: 'zz-nosleep', skip: 'sleep_logged' });
    const s = sender();
    expect(
      (
        await runDueReminders({
          now: () => NOON('2031-02-10T08:00:10Z'),
          tz: TZ,
          send: s.send,
        })
      ).sent,
    ).toBe(1);
  });
  it('sends when only the night before last night is logged (it is dated yesterday)', async () => {
    await addRule({ title: 'zz-prevnight', skip: 'sleep_logged' });
    await query(
      `INSERT INTO public.sleep_sessions (date, source, external_id, minutes_asleep, is_main_sleep) VALUES ('2031-03-09','manual','zz-rem-prev',420,true)`,
    );
    const s = sender();
    expect(
      (
        await runDueReminders({
          now: () => NOON('2031-03-10T08:00:10Z'),
          tz: TZ,
          send: s.send,
        })
      ).sent,
    ).toBe(1);
  });
  it('a failing send is recorded as failed with its reason and does not stop the others', async () => {
    await addRule({ title: 'zz-a' });
    await addRule({ title: 'zz-b' });
    let n = 0;
    const out = await runDueReminders({
      now: () => NOON('2031-01-15T08:00:10Z'),
      tz: TZ,
      send: async () => {
        if (++n === 1) throw new Error('telegram unreachable');
      },
    });
    expect(out).toEqual({ sent: 1, skipped: 0, failed: 1 });
    const { rows } = await query(
      `SELECT detail FROM public.notification_log WHERE status = 'failed' AND title LIKE 'zz-%'`,
    );
    expect(rows).toEqual([{ detail: 'telegram unreachable' }]);
  });
  it('a one-off rule fires on its date only', async () => {
    await addRule({ title: 'zz-once', once: '2031-03-01', time: '18:00' });
    const s = sender();
    const at = (iso: string) =>
      runDueReminders({ now: () => NOON(iso), tz: TZ, send: s.send });
    expect((await at('2031-02-28T17:00:10Z')).sent).toBe(0);
    expect((await at('2031-03-01T17:00:10Z')).sent).toBe(1);
  });
});

describe('rules through the sync, and the history route', () => {
  const send = async (rows: SyncRow[], ms: number) => {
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
  };
  it('a rule built on the phone arrives, replays harmlessly, and then fires', async () => {
    const id = '44444444-4444-4444-8444-aaaaaaaaaaa1';
    const rows = reminderRows(
      {
        title: 'zz-phone',
        daysOfWeek: [3],
        timeOfDay: '19:00',
        skipIf: 'none',
        link: '/body-comp',
      },
      null,
      () => id,
    );
    expect((await send(rows, 0)).every((r) => r.status === 'applied')).toBe(
      true,
    );
    expect((await send(rows, 0)).every((r) => r.status === 'skipped')).toBe(
      true,
    );
    const s = sender();
    expect(
      (
        await runDueReminders({
          now: () => NOON('2031-06-04T17:00:10Z'),
          tz: TZ,
          send: s.send,
        })
      ).sent,
    ).toBe(1);
    // Pausing it from the phone stops it.
    await send(
      [{ table: 'notification_rules', id, values: { enabled: false } }],
      5000,
    );
    expect(
      (
        await runDueReminders({
          now: () => NOON('2031-06-11T17:00:10Z'),
          tz: TZ,
          send: s.send,
        })
      ).sent,
    ).toBe(0);
  });
  it('a rule built for the phone keeps its channel through the sync', async () => {
    const id = '44444444-4444-4444-8444-aaaaaaaaaaa5';
    const rows = reminderRows(
      {
        title: 'zz-phone-rule',
        daysOfWeek: [],
        timeOfDay: '09:00',
        skipIf: 'none',
        channels: ['device'],
      },
      null,
      () => id,
    );
    expect(
      (await send(rows, 20_000)).every((r) => r.status === 'applied'),
    ).toBe(true);
    const { rows: got } = await query(
      `SELECT channels FROM public.notification_rules WHERE id = $1`,
      [id],
    );
    expect(got).toEqual([{ channels: ['device'] }]);
    const r = await send(
      [{ table: 'notification_rules', id, values: { channels: ['sms'] } }],
      21_000,
    );
    expect(
      r.some((x) => x.status === 'rejected' && /channels/.test(x.error ?? '')),
    ).toBe(true);
  });
  it('rejects a link that leaves the app and a bad time', async () => {
    const id = '44444444-4444-4444-8444-aaaaaaaaaaa2';
    const r1 = await send(
      [
        {
          table: 'notification_rules',
          id,
          values: {
            title: 'zz-bad',
            time_of_day: '09:00',
            link: 'https://evil.example',
          },
        },
      ],
      10_000,
    );
    expect(
      r1.some((r) => r.status === 'rejected' && /link/.test(r.error ?? '')),
    ).toBe(true);
    const r2 = await send(
      [
        {
          table: 'notification_rules',
          id,
          values: { title: 'zz-bad', time_of_day: '9am' },
        },
      ],
      11_000,
    );
    expect(
      r2.some(
        (r) => r.status === 'rejected' && /time_of_day/.test(r.error ?? ''),
      ),
    ).toBe(true);
  });
  it('the history lists what happened, newest first, and the route validates its limit', async () => {
    await addRule({ title: 'zz-h' });
    await runDueReminders({
      now: () => NOON('2031-01-15T08:00:10Z'),
      tz: TZ,
      send: async () => undefined,
    });
    expect((await listReminderHistory(5))[0]).toMatchObject({
      title: 'zz-h',
      status: 'sent',
      channel: 'telegram',
    });
    const ok = await historyGet(
      new Request('http://localhost/api/reminders/history?limit=3'),
    );
    expect(ok.status).toBe(200);
    expect((await ok.json()).history.length).toBeLessThanOrEqual(3);
    expect(
      (
        await historyGet(
          new Request('http://localhost/api/reminders/history?limit=0'),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await historyGet(
          new Request('http://localhost/api/reminders/history?limit=abc'),
        )
      ).status,
    ).toBe(400);
  });
});
