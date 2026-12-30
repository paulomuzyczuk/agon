import { renderToStaticMarkup } from 'react-dom/server';
import { ReadinessCard } from '@/components/ReadinessCard';
import { LastActivityNote, WeekNote } from '@/components/HomeNotes';
import { FAIR_READINESS, NO_READINESS } from '../fixtures/homeReadiness';

// MZY-615: the Figma home's top card, in each state, and the two notes.
const card = (
  r = FAIR_READINESS,
  sleep: Parameters<typeof ReadinessCard>[0]['sleep'] = null,
) => renderToStaticMarkup(<ReadinessCard readiness={r} sleep={sleep} />);

describe('ReadinessCard', () => {
  it('shows the score in a ring with its band, and says it is a v0', () => {
    const out = card();
    expect(out).toContain('aria-label="Readiness 58 out of 100"');
    expect(out).toContain('class="ring-score">58<');
    expect(out).toContain('Fair');
    expect(out).toMatch(/ready-tag">\s*v0/);
    expect(out).toContain('ring-arc fair');
  });
  it('colours the arc by band', () => {
    expect(card({ ...FAIR_READINESS, score: 80, band: 'good' })).toContain(
      'ring-arc good',
    );
    expect(card({ ...FAIR_READINESS, score: 20, band: 'low' })).toContain(
      'ring-arc low',
    );
  });
  it('without a score it shows a dash, no arc, and "Not enough data"', () => {
    const out = card(NO_READINESS);
    expect(out).toContain('aria-label="Readiness: not enough data"');
    expect(out).toContain('class="ring-score">—<');
    expect(out).not.toContain('ring-arc');
    expect(out).toContain('Not enough data');
  });
  it('explains itself: every input with its usual value and effect, and what was left out', () => {
    const out = card({
      ...FAIR_READINESS,
      missing: ['HRV: nothing logged in the last 2 days'],
    });
    expect(out).toContain('How this is worked out');
    expect(out).toContain('a first guess, not from research');
    expect(out).toContain('Resting HR: 50 (usually 52) → +1.0');
    expect(out).toContain('Sleep: 400 (usually 450) → -1.2');
    expect(out).toContain('Left out. HRV: nothing logged in the last 2 days');
  });
  it('the sleep side: hours, or a plain statement when there is none', () => {
    expect(card(FAIR_READINESS, null)).toContain(
      'No sleep data for last night.',
    );
    const out = card(FAIR_READINESS, {
      date: '2031-06-02',
      minutes: 452,
      startAt: null,
      endAt: null,
      stages: { deep: 60, light: 240, rem: 100 },
      manual: false,
      napMinutes: 0,
    });
    expect(out).toContain('7 h 32 min');
    expect(out).toContain('class="sleep-stages"');
    expect(out).toContain('data-testid="sleep-card"');
  });
});

describe('week and last-activity notes', () => {
  it('the week note shows km done of planned, what is left, and links to the plan', () => {
    const out = renderToStaticMarkup(
      <WeekNote
        week={{
          plannedKm: 65,
          doneKm: 42,
          next: { date: '2031-06-07', title: 'Long run', km: 23 },
        }}
        today="2031-06-04"
      />,
    );
    expect(out).toContain('42 of 65 km this week');
    expect(out).toContain('Next: Long run Saturday (23 km).');
    expect(out).toContain('href="/run-compliance"');
  });
  it('the last-activity note links to the right screen for each kind', () => {
    const a = (kind: 'run' | 'ride' | 'lift') =>
      renderToStaticMarkup(
        <LastActivityNote
          activity={{
            kind,
            title: 'X',
            date: '2031-06-01',
            distanceKm: null,
            durationMin: 30,
          }}
        />,
      );
    expect(a('run')).toContain('href="/runs"');
    expect(a('ride')).toContain('href="/rides"');
    expect(a('lift')).toContain('href="/lift"');
    expect(a('run')).toContain('Sunday 1 June');
  });
});
