import { freshnessNotes, tablesToLines } from '@/lib/askContext';

const WELLNESS = `| date | resting HR | steps | HRV (rmssd) | sleep (min) | sleep eff % |
| --- | --- | --- | --- | --- | --- |
| 2031-02-02 |  | 5120 |  |  |  |
| 2031-02-01 | 58 | 9120 | 70.40 | 455 | 88 |`;

describe('tablesToLines', () => {
  it('writes each row as one labelled line and states gaps', () => {
    expect(tablesToLines(WELLNESS)).toBe(
      [
        '- 2031-02-02: resting HR not logged; steps 5120; HRV (rmssd) not logged; sleep (min) not logged; sleep eff % not logged',
        '- 2031-02-01: resting HR 58; steps 9120; HRV (rmssd) 70.40; sleep (min) 455; sleep eff % 88',
      ].join('\n'),
    );
  });

  it('keeps the text around a table and handles several tables', () => {
    const md =
      '**2031-01-05 → 2031-02-02** — 4 runs\n\n| program week | run km |\n| --- | --- |\n| 5 | 9.5 |\n\nnote below';
    expect(tablesToLines(md)).toBe(
      '**2031-01-05 → 2031-02-02** — 4 runs\n\n- 5: run km 9.5\n\nnote below',
    );
  });

  it('caps the rows per table and leaves non-table pipes alone', () => {
    const rows = Array.from({ length: 30 }, (_, i) => `| d${i} | ${i} |`).join(
      '\n',
    );
    const out = tablesToLines(`| day | n |\n| --- | --- |\n${rows}`, {
      maxRows: 5,
    });
    expect(out.split('\n')).toHaveLength(5);
    expect(out).toContain('- d0: n 0');
    expect(out).not.toContain('d5');
    expect(tablesToLines('a | b | c')).toBe('a | b | c');
  });

  it('returns the "no rows" marker text untouched', () => {
    expect(
      tablesToLines(
        '**Block — · Week 5** (2031-01-27 → 2031-02-02)\n\n_no rows_',
      ),
    ).toContain('_no rows_');
  });
});

describe('freshnessNotes', () => {
  const FRESH = `| table | latest date | rows |
| --- | --- | --- |
| nutrition_days |  | 0 |
| planned_sessions | 2032-01-30 | 99 |
| runs | 2031-01-31 | 40 |
| daily_activity | 2031-02-02 | 80 |
| sleep_sessions | 2031-01-31 | 30 |`;
  it('flags quiet tables with their age and empty tables, not future or fresh ones', () => {
    const out = freshnessNotes(FRESH, '2031-02-02');
    expect(out).toContain('nutrition_days: no rows at all.');
    expect(out).toContain(
      'sleep_sessions: newest entry is 2031-01-31, 2 days old (30 rows).',
    );
    expect(out).toContain('runs: newest entry is 2031-01-31, 2 days old');
    expect(out).not.toContain('planned_sessions');
    expect(out).not.toContain('daily_activity');
  });
  it('says so when nothing is quiet', () => {
    expect(
      freshnessNotes(
        '| table | latest date | rows |\n| --- | --- | --- |\n| runs | 2031-02-02 | 1 |',
        '2031-02-02',
      ),
    ).toMatch(/^All tables/);
  });
});
