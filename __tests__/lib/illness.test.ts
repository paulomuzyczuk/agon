import {
  checkUpdateDate,
  checkUpdateInput,
  cleanSymptoms,
  illnessContextLine,
  illnessDayCount,
  illnessLengthDays,
  peakSeverity,
  type IllnessSummary,
} from '@/lib/illness';
import { illnessesView } from '@/lib/sync/illnessView';
import { applyLocal, type ReplicaTables } from '@/lib/sync/replicaState';
import { SYNC_TABLES } from '@/lib/sync/schema';

// Fictional fixtures, far-future dates (MZY-647).
const flu: IllnessSummary = {
  id: 'zz-1',
  onsetDate: '2031-03-10',
  kind: 'flu',
  severity: 6,
  status: 'improving',
  resolvedDate: null,
  feverCMax: 38.5,
  symptoms: ['cough', 'fatigue'],
  tested: 'negative',
  testType: 'antigen',
  notes: 'zz-private note that must not reach the model',
};

describe('illness day counting', () => {
  it('the onset day is day 1', () => {
    expect(illnessDayCount('2031-03-10', '2031-03-10')).toBe(1);
    expect(illnessDayCount('2031-03-10', '2031-03-12')).toBe(3);
  });
  it('never goes below day 1 for an onset dated in the future', () => {
    expect(illnessDayCount('2031-03-10', '2031-03-01')).toBe(1);
  });
  it('length is inclusive and null while ongoing', () => {
    expect(illnessLengthDays(flu)).toBeNull();
    expect(
      illnessLengthDays({
        onsetDate: '2031-03-10',
        resolvedDate: '2031-03-14',
      }),
    ).toBe(5);
  });
});

describe('cleanSymptoms', () => {
  it('trims, lowercases, drops empties and duplicates, caps at 20', () => {
    expect(cleanSymptoms([' Cough ', 'cough', '', 'Sore throat'])).toEqual([
      'cough',
      'sore throat',
    ]);
    const many = Array.from({ length: 30 }, (_, n) => `s${n}`);
    expect(cleanSymptoms(many)).toHaveLength(20);
  });
});

describe('peakSeverity', () => {
  it('keeps the worse of two, treating null as unknown', () => {
    expect(peakSeverity(4, 7)).toBe(7);
    expect(peakSeverity(7, 4)).toBe(7);
    expect(peakSeverity(null, 3)).toBe(3);
    expect(peakSeverity(3, undefined)).toBe(3);
    expect(peakSeverity(null, null)).toBeNull();
  });
});

describe('illnessContextLine (Ask Agon)', () => {
  it('states the onset, the day count and the facts, without free-text notes', () => {
    const line = illnessContextLine(flu, '2031-03-12');
    expect(line).toBe(
      'flu since 2031-03-10 (day 3, improving): worst severity 6/10; fever up to 38.5 °C; symptoms: cough, fatigue; negative test',
    );
    expect(line).not.toContain('zz-private');
  });
  it('a resolved illness reads as a closed range', () => {
    expect(
      illnessContextLine(
        { ...flu, status: 'resolved', resolvedDate: '2031-03-14' },
        '2031-03-20',
      ),
    ).toContain('2031-03-10 to 2031-03-14 (5 days)');
  });
});

describe('sync whitelist for illnesses', () => {
  const { fields } = SYNC_TABLES.illnesses;
  it('accepts a symptoms list and a decimal fever, rejects out-of-range values', () => {
    expect(fields.symptoms.safeParse(['cough']).success).toBe(true);
    expect(fields.fever_c_max.safeParse(38.5).success).toBe(true);
    expect(fields.fever_c_max.safeParse(50).success).toBe(false);
    expect(fields.severity.safeParse(11).success).toBe(false);
    expect(fields.kind.safeParse('plague').success).toBe(false);
    expect(fields.symptoms.safeParse(Array(21).fill('x')).success).toBe(false);
  });
});

describe('illnessesView (device replica)', () => {
  it('lists live rows newest onset first and hides tombstones', () => {
    const tables: ReplicaTables = {};
    const base = {
      kind: 'cold',
      status: 'active',
      tested: 'none',
      symptoms: [],
    };
    applyLocal(tables, [
      {
        table: 'illnesses',
        id: 'a',
        values: { ...base, onset_date: '2031-01-02' },
      },
      {
        table: 'illnesses',
        id: 'b',
        values: { ...base, onset_date: '2031-02-02', fever_c_max: '37.9' },
      },
      {
        table: 'illnesses',
        id: 'c',
        values: {
          ...base,
          onset_date: '2031-03-02',
          deleted_at: '2031-03-03T00:00:00Z',
        },
      },
    ]);
    const view = illnessesView(tables);
    expect(view.map((i) => i.id)).toEqual(['b', 'a']);
    expect(view[0]!.feverCMax).toBe(37.9);
  });
});

describe('checkUpdateDate (MZY-650)', () => {
  it('accepts the onset day and later days, including a past one', () => {
    expect(checkUpdateDate('2031-03-10', '2031-03-10')).toBeNull();
    expect(checkUpdateDate('2031-03-14', '2031-03-10')).toBeNull();
  });
  it('rejects a day before onset, naming both dates', () => {
    const msg = checkUpdateDate('2031-03-09', '2031-03-10');
    expect(msg).toContain('2031-03-09');
    expect(msg).toContain('2031-03-10');
  });
  it('rejects an empty or malformed date', () => {
    expect(checkUpdateDate('', '2031-03-10')).toContain('YYYY-MM-DD');
    expect(checkUpdateDate('10/03/2031', '2031-03-10')).toContain('YYYY-MM-DD');
  });
});

describe('checkUpdateInput', () => {
  it('passes a blank severity through as undefined', () => {
    expect(checkUpdateInput('', '2031-03-12', '2031-03-10')).toEqual({
      severity: undefined,
    });
  });
  it('rejects a severity outside 1-10 before looking at the date', () => {
    expect(checkUpdateInput('11', '2031-03-12', '2031-03-10').error).toContain(
      'Severity',
    );
    expect(checkUpdateInput('x', '2031-03-12', '2031-03-10').error).toContain(
      'Severity',
    );
  });
  it('rejects a date before onset', () => {
    expect(checkUpdateInput('5', '2031-03-01', '2031-03-10').error).toContain(
      'before the illness began',
    );
  });
});
