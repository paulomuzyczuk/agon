import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import {
  applyNames,
  applyRefreshes,
  listRefreshable,
  listUnnamed,
} from '@/services/activityNameBackfill';

// Integration lane (agon_test). MZY-509: the backfill proposes names for rows
// with name IS NULL, writes only where still NULL (never overwriting a title the
// athlete typed), and a second pass changes nothing.

const ID_PREFIX = 'itest-backfill';

async function insertRide(ext: string, name: string | null): Promise<string> {
  const { rows } = await query<{ id: string }>(
    `INSERT INTO public.rides
       (date, started_at, distance_km, duration_s, external_id, source, name)
     VALUES ('2020-06-02', '2020-06-02T08:00:00Z', 6.5, 1500, $1, 'manual', $2)
     RETURNING id::text`,
    [`${ID_PREFIX}-${ext}`, name],
  );
  return rows[0]!.id;
}

beforeAll(() => loadEnv());
afterAll(async () => {
  await query(`DELETE FROM public.rides WHERE external_id LIKE $1`, [
    `${ID_PREFIX}-%`,
  ]);
  await closeDbPool();
});

const nameOf = async (id: string) =>
  (
    await query<{ name: string | null }>(
      'SELECT name FROM public.rides WHERE id = $1::uuid',
      [id],
    )
  ).rows[0]!.name;

describe('activity name backfill (MZY-509)', () => {
  it('names only unnamed rows, never overwrites, and is idempotent', async () => {
    const unnamed = await insertRide('a', null);
    const named = await insertRide('b', 'My own title');

    const proposals = (await listUnnamed('ride')).filter((p) =>
      [unnamed, named].includes(p.id),
    );
    expect(proposals.map((p) => p.id)).toEqual([unnamed]); // named row not proposed
    expect(proposals[0]!.name).toBe('Easy Tuesday Morning Ride');

    // Even if a stale list still contains the named row, it is left alone.
    const stale = [
      { type: 'ride' as const, id: unnamed, name: proposals[0]!.name },
      { type: 'ride' as const, id: named, name: 'Overwrite attempt' },
    ];
    expect(await applyNames(stale)).toBe(1);
    expect(await nameOf(unnamed)).toBe('Easy Tuesday Morning Ride');
    expect(await nameOf(named)).toBe('My own title');

    expect(await applyNames(stale)).toBe(0); // second pass changes nothing
  });

  it('refresh adds the intensity only to untouched generated titles (MZY-516)', async () => {
    const generated = await insertRide('c', 'Tuesday Morning Ride · 6.5 km');
    const edited = await insertRide('d', 'Tuesday Morning Ride · my edit');
    const withIntensity = await insertRide(
      'f',
      'Tuesday Morning Ride · Easy · 6.5 km',
    );
    const saveForm = await insertRide('g', 'Morning Ride');
    const already = await insertRide('e', 'Easy Tuesday Morning Ride');

    const all = (await listRefreshable('ride')).filter((i) =>
      [generated, edited, already, withIntensity, saveForm].includes(i.id),
    );
    // every earlier generated form is recognised; edited and current ones are not
    expect(all.map((i) => i.id).sort()).toEqual(
      [generated, withIntensity, saveForm].sort(),
    );
    const items = all.filter((i) => i.id === generated);
    expect(items[0]!.name).toBe('Easy Tuesday Morning Ride');

    // Compare-and-set: a title edited after the list was read is not clobbered.
    await query('UPDATE public.rides SET name = $2 WHERE id = $1::uuid', [
      generated,
      'Edited in the meantime',
    ]);
    expect(await applyRefreshes(items)).toBe(0);
    expect(await nameOf(generated)).toBe('Edited in the meantime');

    await query('UPDATE public.rides SET name = $2 WHERE id = $1::uuid', [
      generated,
      items[0]!.from,
    ]);
    expect(await applyRefreshes(items)).toBe(1);
    expect(await nameOf(generated)).toBe('Easy Tuesday Morning Ride');
    expect(await nameOf(edited)).toBe('Tuesday Morning Ride · my edit');
    expect(
      (await listRefreshable('ride')).filter((i) => i.id === generated),
    ).toEqual([]); // idempotent
  });
});
