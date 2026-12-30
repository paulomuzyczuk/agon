import { renderToStaticMarkup } from 'react-dom/server';
import { IllnessSection, illnessDetail } from '@/components/IllnessSection';
import type { IllnessSummary } from '@/lib/illness';

// MZY-647: the Illnesses section of the Health page. Fictional fixtures.
const active: IllnessSummary = {
  id: 'zz-a',
  onsetDate: '2031-03-10',
  kind: 'flu',
  severity: 6,
  status: 'improving',
  resolvedDate: null,
  feverCMax: 38.5,
  symptoms: ['cough', 'fatigue'],
  tested: 'none',
  testType: null,
  notes: null,
};
const past: IllnessSummary = {
  ...active,
  id: 'zz-p',
  kind: 'cold',
  onsetDate: '2031-01-02',
  status: 'resolved',
  resolvedDate: '2031-01-06',
  feverCMax: null,
  symptoms: ['congestion'],
};

const html = (a: IllnessSummary[], p: IllnessSummary[]) =>
  renderToStaticMarkup(
    <IllnessSection active={a} past={p} onChanged={() => {}} />,
  );

describe('IllnessSection', () => {
  it('shows an empty state when nothing is active', () => {
    expect(html([], [])).toContain('None active.');
  });

  it('shows the active illness with kind, status, fever, symptoms and an update action', () => {
    const out = html([active], []);
    expect(out).toContain('Flu');
    expect(out).toContain('improving, since 2031-03-10');
    expect(out).toContain('worst 6/10');
    expect(out).toContain('Fever up to 38.5 °C · cough, fatigue');
    expect(out).toContain('Add update');
    expect(out).toMatch(/Day \d+/);
  });

  it('lists resolved illnesses under History with their length', () => {
    const out = html([], [past]);
    expect(out).toContain('History');
    expect(out).toContain('Cold, 2031-01-02 to 2031-01-06');
    expect(out).toContain('5 days');
  });

  it('illnessDetail leaves out what was not logged', () => {
    expect(illnessDetail({ ...active, feverCMax: null, symptoms: [] })).toBe(
      '',
    );
  });
});
