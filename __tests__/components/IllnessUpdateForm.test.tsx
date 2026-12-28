import { renderToStaticMarkup } from 'react-dom/server';
import { IllnessUpdateForm } from '@/components/IllnessUpdateForm';
import { todayISO } from '@/components/generalHealthForm';
import type { IllnessSummary } from '@/lib/illness';

// MZY-650: the update form has a date (defaulting to today, not earlier than
// onset) and a way out. Fictional fixture.
const illness: IllnessSummary = {
  id: 'zz-a',
  onsetDate: '2031-03-10',
  kind: 'cold',
  severity: null,
  status: 'active',
  resolvedDate: null,
  feverCMax: null,
  symptoms: [],
  tested: 'none',
  testType: null,
  notes: null,
};

const html = renderToStaticMarkup(
  <IllnessUpdateForm i={illness} onDone={() => {}} onCancel={() => {}} />,
);

describe('IllnessUpdateForm', () => {
  it('has a date field defaulting to today and bounded by the onset date', () => {
    expect(html).toContain('<label>Date</label>');
    expect(html).toContain(`value="${todayISO()}"`);
    expect(html).toContain('min="2031-03-10"');
  });
  it('has a Cancel button next to Save update', () => {
    expect(html).toContain('Cancel');
    expect(html).toContain('Save update');
  });
});
