import { renderToStaticMarkup } from 'react-dom/server';
import { GearList } from '@/components/GearList';
import type { GearMileageItem } from '@/lib/rideMarts';

// Static render of the Gear page body (MZY-689). Fictional gear.

const item = (over: Partial<GearMileageItem>): GearMileageItem => ({
  gearId: 'g1',
  name: 'Test Runner',
  category: 'shoe',
  brand: null,
  retired: false,
  totalKm: 350,
  activityCount: 12,
  dueMaintenanceTasks: [],
  replaceAfterKm: 700,
  ...over,
});

const render = (gear: GearMileageItem[]) =>
  renderToStaticMarkup(<GearList gear={gear} />);

describe('GearList', () => {
  it('draws cards, not a table, with the distance as the card number', () => {
    const out = render([item({ totalKm: 487.6 })]);
    expect(out).toContain('data-testid="gear-card"');
    expect(out).toContain('gear-km-value">488<');
    expect(out).toContain('Test Runner');
    expect(out).toContain('Shoe · 12 activities');
    expect(out).not.toContain('<table');
  });

  it('groups under category headings in order', () => {
    const out = render([
      item({
        gearId: 'b',
        name: 'Test Bike',
        category: 'bike',
        replaceAfterKm: null,
      }),
      item({ gearId: 's', name: 'Test Shoe' }),
      item({
        gearId: 'h',
        name: 'Test Strap',
        category: 'hrm',
        brand: 'Acme',
        replaceAfterKm: null,
      }),
    ]);
    expect(out.indexOf('>Shoes<')).toBeLessThan(out.indexOf('>Bikes<'));
    expect(out.indexOf('>Bikes<')).toBeLessThan(out.indexOf('>Sensors<'));
    expect(out).toContain('Acme HRM · 12 activities');
  });

  it('puts a wear bar under a shoe: width and caption from the limit, accent under 90 percent', () => {
    const out = render([item({ totalKm: 350 })]);
    expect(out).toContain('data-testid="gear-wear"');
    expect(out).toContain('width:50.0%');
    expect(out).toContain('50% of 700 km');
    expect(out).toContain('gear-wear-ok');
  });

  it('turns the bar to the alert colour from 90 percent and caps its width at 100', () => {
    expect(render([item({ totalKm: 640 })])).toContain('gear-wear-soon');
    const over = render([item({ totalKm: 784 })]);
    expect(over).toContain('gear-wear-over');
    expect(over).toContain('width:100.0%');
    expect(over).toContain('112% of 700 km');
  });

  it("uses a shoe's own limit when it has one", () => {
    expect(render([item({ totalKm: 275, replaceAfterKm: 550 })])).toContain(
      '50% of 550 km',
    );
  });

  it('draws no bar for a bike or a sensor, and no due chip when nothing is due', () => {
    const out = render([
      item({ category: 'bike', replaceAfterKm: null }),
      item({ gearId: 'h', category: 'hrm', replaceAfterKm: null }),
    ]);
    expect(out).not.toContain('gear-wear');
    expect(out).not.toContain('gear-due');
  });

  it('shows due maintenance as a chip with the task names, no emoji', () => {
    const out = render([
      item({
        category: 'bike',
        replaceAfterKm: null,
        dueMaintenanceTasks: ['Chain lube', 'Brake check'],
      }),
    ]);
    expect(out).toContain('data-testid="gear-due"');
    expect(out).toContain('Due: Chain lube, Brake check');
    expect(out).not.toMatch(/[\u2600-\u27BF\u{1F300}-\u{1FAFF}]/u);
  });

  it('collapses retired gear under its own row with a count, apart from the live groups', () => {
    const out = render([
      item({ name: 'Live Shoe' }),
      item({ gearId: 'old', name: 'Old Shoe', retired: true }),
    ]);
    expect(out).toContain('data-testid="gear-retired"');
    expect(out).toContain('Retired gear (1)');
    expect(out.indexOf('Live Shoe')).toBeLessThan(out.indexOf('Retired gear'));
    expect(out.indexOf('Retired gear')).toBeLessThan(out.indexOf('Old Shoe'));
    expect(render([item({})])).not.toContain('gear-retired');
  });

  it('has no inline colours: the colours come from the stylesheet', () => {
    const out = render([item({ totalKm: 640, dueMaintenanceTasks: ['X'] })]);
    expect(out).not.toMatch(/color:|background/i);
    expect(out).not.toMatch(/#[0-9a-f]{3,6}/i);
  });

  it('says so with no gear, and shows a dash for a missing distance', () => {
    expect(render([])).toContain('No gear yet.');
    expect(render([item({ totalKm: null })])).toContain('gear-km-value">—<');
  });
});
