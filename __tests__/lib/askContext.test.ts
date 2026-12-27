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

import { catalogLines } from '@/lib/askContext';
import { SEMANTIC_CATALOG } from '@/lib/semanticCatalog.generated';

describe('semantic catalog (generated from the dbt YAML)', () => {
  it('labels every wellness column and gives units where the number has one', () => {
    const cols = SEMANTIC_CATALOG.fct_wellness_daily.columns;
    for (const [name, c] of Object.entries(cols)) {
      expect(c.label.length).toBeGreaterThan(0);
      if (name !== 'date') expect(c.description.length).toBeGreaterThan(0);
    }
    expect(cols.resting_hr.unit).toBe('bpm');
    expect(cols.minutes_asleep.unit).toBe('min');
    expect(cols.sleep_efficiency.unit).toBe('%');
  });
});

describe('catalogLines', () => {
  const row = {
    date: '2031-02-01',
    resting_hr: 58,
    steps: 9120,
    active_minutes: null,
    daily_rmssd: '70.40',
    deep_rmssd: null,
    minutes_asleep: 455,
    sleep_efficiency: '88',
    deep_min: null,
    light_min: null,
    rem_min: null,
    wake_min: null,
  };
  it('names every number with the dbt label and unit and states gaps; steps are not in the mart so not shown', () => {
    const out = catalogLines('fct_wellness_daily', [row]);
    expect(out).toContain('- 2031-02-01: resting heart rate 58 bpm;');
    expect(out).toContain('overnight HRV (RMSSD) 70.4 ms');
    expect(out).toContain('time asleep 455 min');
    expect(out).toContain('sleep efficiency 88 %');
    expect(out).toContain('active minutes not logged');
    expect(out).not.toContain('9120');
  });
  it('lists days with nothing logged once, apart from the real rows, and caps the rows', () => {
    const empty = { date: '2031-02-02' };
    expect(catalogLines('fct_wellness_daily', [empty])).toBe(
      'No data at all on: 2031-02-02.',
    );
    const mixed = catalogLines('fct_wellness_daily', [
      empty,
      row,
      { date: '2031-01-31' },
    ]).split('\n');
    expect(mixed[0]).toMatch(/^- 2031-02-01:/);
    expect(mixed[1]).toBe('No data at all on: 2031-02-02, 2031-01-31.');
    expect(
      catalogLines('fct_wellness_daily', Array(30).fill(row), 5).split('\n'),
    ).toHaveLength(5);
  });
});
