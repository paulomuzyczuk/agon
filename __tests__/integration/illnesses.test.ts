import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { closeReadPool } from '@/services/mcp/readonlyDb';
import {
  addIllnessUpdate,
  listIllnesses,
  logIllness,
} from '@/services/illnesses';
import { POST as healthLog } from '@/app/api/general-health/log/route';
import { POST as push } from '@/app/api/sync/push/route';
import { getHealthSummary } from '@/services/marts/health';
import { illnessContext, illnessLog } from '@/services/mcp/curatedIllness';
import { healthEntryRows, illnessUpdateRows } from '@/lib/sync/entryRows';
import { mutationsForRows } from '@/lib/outboxQueue';
import { formatHlc } from '@/lib/sync/hlc';

// Integration lane (agon_test). MZY-647: the illness log against real Postgres.
// Fictional fixtures: notes prefixed zz-, onset dates in 2031.

const TAG = 'zz-illness-test';
const A = '11111111-1111-4111-8111-aaaaaaaaaaa1';
const B = '11111111-1111-4111-8111-aaaaaaaaaaa2';
const U1 = '11111111-1111-4111-8111-bbbbbbbbbbb1';

const cleanup = () =>
  query(`DELETE FROM public.illnesses WHERE notes LIKE $1`, [`${TAG}%`]);

function post(body: object) {
  return healthLog(
    new Request('http://localhost/api/general-health/log', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

async function row(id: string) {
  const { rows } = await query<{
    status: string;
    severity: number | null;
    resolved_date: string | null;
    symptoms: string[];
    fever_c_max: string | null;
    sync_seq: string | null;
  }>(
    `SELECT status, severity, to_char(resolved_date,'YYYY-MM-DD') AS resolved_date,
            symptoms, fever_c_max, sync_seq FROM public.illnesses WHERE id = $1`,
    [id],
  );
  return rows[0];
}

beforeAll(async () => {
  loadEnv();
  await cleanup();
});
afterAll(async () => {
  await cleanup();
  await closeReadPool();
  await closeDbPool();
});

describe('logIllness / addIllnessUpdate', () => {
  it('logs a row, normalises symptoms, and a replay of the same client id is a no-op', async () => {
    const input = {
      id: A,
      onsetDate: '2031-03-10',
      kind: 'flu' as const,
      severity: 5,
      feverCMax: 38.4,
      symptoms: ['Cough', 'cough', ' Fatigue '],
      notes: `${TAG} flu`,
    };
    expect(await logIllness(input)).toBe(A);
    expect(await logIllness({ ...input, severity: 9 })).toBe(A);
    const r = (await row(A))!;
    expect(r.severity).toBe(5); // the replay did not overwrite
    expect(r.symptoms).toEqual(['cough', 'fatigue']);
    expect(Number(r.fever_c_max)).toBe(38.4);
    expect(r.sync_seq).not.toBeNull(); // the sync_stamp trigger ran
    const { rows } = await query(
      `SELECT count(*)::int AS n FROM public.illnesses WHERE id = $1`,
      [A],
    );
    expect(rows[0]!.n).toBe(1);
  });

  it('resolve stamps resolved_date, a relapse clears it, severity only raises the peak', async () => {
    await addIllnessUpdate({
      illnessId: A,
      date: '2031-03-12',
      status: 'improving',
      severity: 3,
    });
    expect(await row(A)).toMatchObject({
      status: 'improving',
      severity: 5,
      resolved_date: null,
    });
    await addIllnessUpdate({ illnessId: A, date: '2031-03-13', severity: 8 });
    expect((await row(A))!.severity).toBe(8);
    await addIllnessUpdate({
      illnessId: A,
      date: '2031-03-15',
      status: 'resolved',
    });
    expect(await row(A)).toMatchObject({
      status: 'resolved',
      resolved_date: '2031-03-15',
    });
    await addIllnessUpdate({
      illnessId: A,
      date: '2031-03-16',
      status: 'active',
    });
    expect(await row(A)).toMatchObject({
      status: 'active',
      resolved_date: null,
    });
  });

  it('a replayed update does not re-apply its status over a later one', async () => {
    await addIllnessUpdate({
      id: U1,
      illnessId: A,
      date: '2031-03-17',
      status: 'resolved',
    });
    await addIllnessUpdate({
      illnessId: A,
      date: '2031-03-18',
      status: 'active',
    });
    await addIllnessUpdate({
      id: U1,
      illnessId: A,
      date: '2031-03-17',
      status: 'resolved',
    });
    expect((await row(A))!.status).toBe('active');
  });

  it('listIllnesses and the health summary split active from resolved', async () => {
    await logIllness({
      id: B,
      onsetDate: '2031-01-02',
      kind: 'cold',
      notes: `${TAG} cold`,
    });
    await addIllnessUpdate({
      illnessId: B,
      date: '2031-01-06',
      status: 'resolved',
    });
    expect((await listIllnesses('resolved')).map((i) => i.id)).toContain(B);
    const health = await getHealthSummary();
    expect(health.activeIllnesses.map((i) => i.id)).toContain(A);
    expect(health.pastIllnesses.map((i) => i.id)).toContain(B);
    expect(health.activeIllnesses.map((i) => i.id)).not.toContain(B);
  });

  it('a tombstoned illness disappears from every reader', async () => {
    await query(
      `UPDATE public.illnesses SET deleted_at = now() WHERE id = $1`,
      [B],
    );
    expect((await listIllnesses()).map((i) => i.id)).not.toContain(B);
    expect(await illnessLog(36500)).not.toContain('2031-01-02');
    await query(`UPDATE public.illnesses SET deleted_at = NULL WHERE id = $1`, [
      B,
    ]);
  });
});

describe('POST /api/general-health/log: illness modes', () => {
  it('rejects bad input with a 400', async () => {
    for (const bad of [
      { mode: 'illness', onsetDate: '2031-03-10', kind: 'plague' },
      { mode: 'illness', onsetDate: '10/03/2031', kind: 'flu' },
      { mode: 'illness', onsetDate: '2031-03-10', kind: 'flu', feverCMax: 50 },
      { mode: 'illness', onsetDate: '2031-03-10', kind: 'flu', severity: 11 },
      { mode: 'illness_update', illnessId: 'nope', date: '2031-03-10' },
    ]) {
      const res = await post(bad);
      expect(res.status).toBe(400);
    }
  });

  it('logs through the route, idempotent on clientId', async () => {
    const id = '11111111-1111-4111-8111-aaaaaaaaaaa3';
    const body = {
      mode: 'illness',
      clientId: id,
      onsetDate: '2031-04-01',
      kind: 'stomach_bug',
      notes: `${TAG} route`,
    };
    expect((await post(body)).status).toBe(201);
    expect((await post(body)).status).toBe(201);
    const { rows } = await query(
      `SELECT count(*)::int AS n FROM public.illnesses WHERE id = $1`,
      [id],
    );
    expect(rows[0]!.n).toBe(1);
    const up = await post({
      mode: 'illness_update',
      illnessId: id,
      date: '2031-04-03',
      status: 'resolved',
    });
    expect(up.status).toBe(201);
    expect((await row(id))!.resolved_date).toBe('2031-04-03');
  });
});

describe('offline replay through /api/sync/push', () => {
  const T = Math.floor(Date.now() / 1000) * 1000 - 3_600_000;
  const send = async (rows: ReturnType<typeof healthEntryRows>, ms: number) => {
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

  it('an illness logged offline arrives once, symptoms intact, and a replay changes nothing', async () => {
    const id = '11111111-1111-4111-8111-aaaaaaaaaaa4';
    const rows = healthEntryRows(
      {
        mode: 'illness',
        onsetDate: '2031-05-01',
        kind: 'covid',
        severity: 4,
        feverCMax: 37.8,
        symptoms: ['sore throat', 'cough'],
        tested: 'positive',
        testType: 'antigen',
        notes: `${TAG} offline`,
      },
      () => id,
    );
    const first = await send(rows, 0);
    expect(first.every((r) => r.status === 'applied')).toBe(true);
    const again = await send(rows, 0);
    expect(again.every((r) => r.status === 'skipped')).toBe(true);
    const r = (await row(id))!;
    expect(r.symptoms).toEqual(['sore throat', 'cough']);
    expect(Number(r.fever_c_max)).toBe(37.8);

    // The check-in a device writes: update row + parent state, in one push.
    const uid = '11111111-1111-4111-8111-bbbbbbbbbbb2';
    const update = illnessUpdateRows(
      {
        illnessId: id,
        date: '2031-05-04',
        status: 'resolved',
        severity: 7,
        currentSeverity: 4,
      },
      () => uid,
    );
    const res = await send(update, 5000);
    expect(res.every((x) => x.status === 'applied')).toBe(true);
    expect(await row(id)).toMatchObject({
      status: 'resolved',
      severity: 7,
      resolved_date: '2031-05-04',
    });
  });
});

describe('MCP and Ask context', () => {
  it('illness_log lists the illnesses; the Ask line names onset and day count without notes', async () => {
    await query(
      `UPDATE public.illnesses SET status = 'improving', resolved_date = NULL WHERE id = $1`,
      [A],
    );
    const table = await illnessLog(36500, '2031-03-20');
    expect(table).toContain('2031-03-10');
    expect(table).toContain('flu');
    const line = await illnessContext('2031-03-20');
    expect(line).toContain('flu since 2031-03-10 (day 11, improving)');
    expect(line).not.toContain(TAG);
  });
});
