import { NAV_ITEMS, navState } from '@/lib/nav';

describe('bottom menu', () => {
  it('lists the four tabs of the mock-ups, in order', () => {
    expect(NAV_ITEMS.map((i) => [i.key, i.href])).toEqual([
      ['home', '/'],
      ['lift', '/lift'],
      ['run', '/runs'],
      ['health', '/health'],
    ]);
  });

  it('highlights the tab a page belongs to', () => {
    expect(navState('/')).toEqual({ visible: true, active: 'home' });
    expect(navState('/lift')).toEqual({ visible: true, active: 'lift' });
    expect(navState('/lift/B').active).toBe('lift');
    expect(navState('/lift/physio').active).toBe('lift');
    expect(navState('/runs/123').active).toBe('run');
    expect(navState('/training-load').active).toBe('run');
    expect(navState('/nutrition').active).toBe('health');
    expect(navState('/health').active).toBe('health');
  });

  it('keeps the bar on pages without a tab, with nothing highlighted', () => {
    expect(navState('/gear')).toEqual({ visible: true, active: null });
  });

  it('hides it during a workout, its summary, the recorder and the login', () => {
    for (const p of ['/lift/session', '/lift/summary', '/record', '/login']) {
      expect(navState(p)).toEqual({ visible: false, active: null });
    }
  });

  it('matches whole path segments, not prefixes of other names', () => {
    expect(navState('/lifting-notes').active).toBeNull();
    expect(navState('/recording').visible).toBe(true);
  });
});
