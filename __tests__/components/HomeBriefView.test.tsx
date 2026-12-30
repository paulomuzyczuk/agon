import { NO_READINESS } from '../fixtures/homeReadiness';
import { renderToStaticMarkup } from 'react-dom/server';
import { HomeBriefView } from '@/components/HomeBriefView';
import type { HomeBrief } from '@/lib/homeBrief';
import type { IllnessSummary } from '@/lib/illness';
import { buildHomeRace } from '@/lib/homeRace';
import { JEREZ } from '../fixtures/goalRace';

// MZY-615: the home page's structure. Fictional fixtures, far-future date.
const brief: HomeBrief = {
  date: '2031-06-01',
  planned: [
    {
      kind: 'lift',
      description: 'Lift C — pull / posterior chain',
      startTime: null,
      status: 'synced',
    },
  ],
  sleep: null,
  lastWeightDate: '2031-05-31',
  readiness: NO_READINESS,
  week: null,
  lastActivity: null,
  hint: null,
  knee: null,
  race: null,
};
const flu: IllnessSummary = {
  id: 'zz-1',
  onsetDate: '2031-05-30',
  kind: 'flu',
  severity: null,
  status: 'improving',
  resolvedDate: null,
  feverCMax: null,
  symptoms: [],
  tested: 'none',
  testType: null,
  notes: null,
};
const html = (b: HomeBrief | null, ill: IllnessSummary[] = [], hour = 18) =>
  renderToStaticMarkup(<HomeBriefView brief={b} illnesses={ill} hour={hour} />);

describe('HomeBriefView', () => {
  it('leads with the date line and the verdict as the page heading', () => {
    const out = html(brief);
    expect(out).toContain('Sunday 1 June');
    expect(out).toMatch(
      /<h1 class="home-verdict"><span class="accent">Lift C<\/span><span> tonight\.<\/span><\/h1>/,
    );
  });
  it('shows a session note with its full name and a link into the app', () => {
    const out = html(brief);
    expect(out).toContain('Lift C — pull / posterior chain');
    expect(out).toContain('href="/lift"');
  });
  it('puts a small reminder where data is missing, linking to where it lives', () => {
    const out = html(brief);
    expect(out).toContain('aria-label="No sleep data for last night"');
    expect(out).toContain('href="/wellness#log-sleep"');
    expect(out).not.toContain('No weight');
  });
  it('shows the active illness in the verdict and as a note card', () => {
    const out = html(brief, [flu]);
    expect(out).toContain('Flu, day 3: check how you feel first.');
    expect(out).toContain('data-testid="active-illness"');
  });
  it('keeps the page usable when the brief could not be loaded', () => {
    const out = html(null, [flu]);
    expect(out).toContain('plan is not available');
    expect(out).toContain('data-testid="active-illness"');
    expect(out).not.toContain('data-testid="reminders"');
  });
  it('shows the progress hint in place of the lift session note, in the Figma order', () => {
    const b: HomeBrief = {
      ...brief,
      hint: {
        routine: 'C',
        title: 'Progress hint: zz raise 8 kg × 12',
        text: 'Last time 12, 11 at 8 kg.',
      },
      knee: {
        title: 'Knee: fine on the last 3 lifts',
        text: 'Home physio is on for Monday.',
        attention: false,
        physioChip: true,
      },
      week: { plannedKm: 65, doneKm: 42, next: null },
    };
    const out = html(b);
    expect(out).toContain('data-testid="hint-note"');
    expect(out).toContain('href="/lift/C"');
    expect(out).not.toContain('data-testid="planned-session"');
    expect(out).toContain('href="/lift/physio"');
    const order = ['hint-note', 'week-note', 'knee-note'].map((t) =>
      out.indexOf(`data-testid="${t}"`),
    );
    expect(order).toEqual([...order].sort((a, c) => a - c));
    expect(order.every((i) => i > 0)).toBe(true);
  });
  it('shows the knee note without the physio chip once physio is logged', () => {
    const out = html({
      ...brief,
      knee: {
        title: 'Knee: sore at the last lift',
        text: 'Home physio done today.',
        attention: true,
        physioChip: false,
      },
    });
    expect(out).toContain('Knee: sore at the last lift');
    expect(out).not.toContain('Log physio');
  });
  it('has no destination tiles any more', () => {
    expect(html(brief)).not.toContain('class="tile"');
  });
});

describe('race countdown (MZY-670)', () => {
  const render = (b: HomeBrief) =>
    renderToStaticMarkup(<HomeBriefView brief={b} illnesses={[]} hour={9} />);

  it('shows the countdown, phase and race-week rules as the first note', () => {
    const race = buildHomeRace('2027-04-17', JEREZ)!;
    const out = render({ ...brief, date: '2027-04-17', race });
    expect(out).toContain('data-testid="race-countdown"');
    expect(out).toContain('Fictional City Marathon in 1 day');
    expect(out).toContain('Race week.');
    expect(out).toContain('Race morning: 04:00 (2 g/kg)');
    expect(out.indexOf('race-countdown')).toBeLessThan(
      out.indexOf('planned-session'),
    );
  });

  it('renders nothing for the race when there is none', () => {
    expect(render(brief)).not.toContain('race-countdown');
  });
});
