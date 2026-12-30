import { NO_READINESS } from '../fixtures/homeReadiness';
import { renderToStaticMarkup } from 'react-dom/server';
import { SleepEntryForm } from '@/components/SleepEntryForm';
import { HomeBriefView } from '@/components/HomeBriefView';
import type { HomeBrief } from '@/lib/homeBrief';

// MZY-652. Fictional fixtures; the home card is rendered from a brief.
describe('SleepEntryForm', () => {
  const html = renderToStaticMarkup(<SleepEntryForm />);
  it('is the target of the home reminder and asks for the three times', () => {
    expect(html).toContain('id="log-sleep"');
    expect(html).toContain('Woke up on');
    expect(html).toContain('Bed time');
    expect(html).toContain('Wake time');
  });
  it('offers a Night and a Nap choice, starting on Night', () => {
    expect(html).toContain('aria-label="Kind of sleep"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Night</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Nap</);
    expect(html).toContain('Woke up on');
  });
  it('previews the night it will save (default 23:00 to 07:00)', () => {
    expect(html).toContain('Asleep 8 h 00 min, 8 h 00 min in bed.');
    expect(html).toContain('Save night');
  });
});

describe('home sleep card', () => {
  const base: HomeBrief = {
    date: '2031-06-02',
    planned: [],
    sleep: null,
    lastWeightDate: '2031-06-01',
    readiness: NO_READINESS,
    week: null,
    lastActivity: null,
    hint: null,
    knee: null,
    race: null,
  };
  const render = (b: HomeBrief) =>
    renderToStaticMarkup(<HomeBriefView brief={b} illnesses={[]} hour={9} />);
  it('shows hours and a stage bar for a staged night', () => {
    const out = render({
      ...base,
      sleep: {
        date: '2031-06-02',
        minutes: 452,
        startAt: '2031-06-01T21:04:00.000Z',
        endAt: '2031-06-02T04:41:00.000Z',
        stages: { deep: 60, light: 240, rem: 100 },
        manual: false,
        napMinutes: 0,
      },
    });
    expect(out).toContain('data-testid="sleep-card"');
    expect(out).toContain('7 h 32 min');
    expect(out).toContain('class="sleep-stages"');
    expect(out).not.toContain('by hand');
  });
  it('a night logged by hand says so and has no stage bar', () => {
    const out = render({
      ...base,
      sleep: {
        date: '2031-06-02',
        minutes: 420,
        startAt: null,
        endAt: null,
        stages: null,
        manual: true,
        napMinutes: 0,
      },
    });
    expect(out).toContain('7 h 00 min');
    expect(out).toContain('by hand');
    expect(out).not.toContain('sleep-stages');
  });
  it('says so when naps were taken today, separately from the night', () => {
    const out = render({
      ...base,
      sleep: {
        date: '2031-06-02',
        minutes: 420,
        startAt: null,
        endAt: null,
        stages: null,
        manual: true,
        napMinutes: 30,
      },
    });
    expect(out).toContain('7 h 00 min');
    expect(out).toContain('+ nap 0 h 30 min');
  });
  it('no card and a reminder to the form when there is no night', () => {
    const out = render(base);
    expect(out).not.toContain('data-testid="sleep-card"');
    expect(out).toContain('href="/wellness#log-sleep"');
  });
});
