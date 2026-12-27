import {
  RoutineFileSchema,
  describeRoutine,
  withPositions,
} from '@/lib/lifting/routineFile';

// Fictional routine (the real prescriptions live in a gitignored file).
const good = {
  routines: [
    {
      code: 'X',
      name: 'Test day',
      kind: 'lift',
      weekdays: [2],
      exercises: [
        {
          exercise: 'Press',
          sets: 3,
          repMin: 8,
          repMax: 10,
          restS: 90,
          incrementKg: 2,
        },
        {
          exercise: 'Hold',
          mode: 'time',
          sets: 3,
          seconds: 40,
          restS: 45,
          perSide: true,
          optional: true,
        },
      ],
    },
  ],
};

describe('routine file', () => {
  it('parses with defaults and numbers positions from 1 in array order', () => {
    const f = RoutineFileSchema.parse(good);
    const rows = withPositions(f.routines[0]!);
    expect(rows.map((r) => [r.position, r.exercise, r.mode])).toEqual([
      [1, 'Press', 'reps'],
      [2, 'Hold', 'time'],
    ]);
    expect(rows[0]).toMatchObject({
      perSide: false,
      optional: false,
      supersetGroup: null,
    });
    expect(describeRoutine(f.routines[0]!)).toBe(
      'X lift "Test day" days 2: 2 exercises (1 optional)',
    );
  });

  it('rejects a rep exercise without a valid range, naming the exercise', () => {
    const bad = structuredClone(good);
    bad.routines[0]!.exercises[0] = {
      exercise: 'Press',
      sets: 3,
      repMin: 10,
      repMax: 8,
      restS: 90,
    } as never;
    expect(() => RoutineFileSchema.parse(bad)).toThrow(
      /Press: a rep exercise needs repMin <= repMax \(got 10\.\.8\)/,
    );
  });

  it('rejects a timed exercise without seconds', () => {
    const bad = structuredClone(good);
    bad.routines[0]!.exercises[1] = {
      exercise: 'Hold',
      mode: 'time',
      sets: 3,
      restS: 45,
    } as never;
    expect(() => RoutineFileSchema.parse(bad)).toThrow(
      /Hold: a timed exercise needs/,
    );
  });

  it('rejects duplicate codes, bad weekdays and non-positive increments', () => {
    expect(() =>
      RoutineFileSchema.parse({
        routines: [good.routines[0], good.routines[0]],
      }),
    ).toThrow(/duplicate routine code/);
    const day = structuredClone(good);
    day.routines[0]!.weekdays = [8];
    expect(() => RoutineFileSchema.parse(day)).toThrow();
    const inc = structuredClone(good);
    (inc.routines[0]!.exercises[0] as { incrementKg: number }).incrementKg = 0;
    expect(() => RoutineFileSchema.parse(inc)).toThrow();
  });
});
