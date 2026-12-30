import { renderToStaticMarkup } from 'react-dom/server';
import { ReminderForm } from '@/components/ReminderForm';
import { ReminderList } from '@/components/ReminderList';
import type { ReminderRule } from '@/lib/reminders';

// MZY-649. Fictional rules.
const rule = (over: Partial<ReminderRule> = {}): ReminderRule => ({
  id: 'zz-1',
  title: 'Weigh yourself',
  message: 'Before breakfast.',
  daysOfWeek: [3],
  onceDate: null,
  timeOfDay: '19:00',
  skipIf: 'weight_logged',
  link: '/body-comp',
  channels: ['telegram'],
  enabled: true,
  ...over,
});

describe('ReminderList', () => {
  it('shows an empty state', () => {
    expect(
      renderToStaticMarkup(<ReminderList rules={[]} onEdit={() => {}} />),
    ).toContain('None yet');
  });
  it('lists a rule with its schedule in words and the three actions', () => {
    const out = renderToStaticMarkup(
      <ReminderList rules={[rule()]} onEdit={() => {}} />,
    );
    expect(out).toContain('Weigh yourself');
    expect(out).toContain('Wed at 19:00');
    expect(out).toContain('Before breakfast.');
    for (const a of ['Pause', 'Edit', 'Delete']) expect(out).toContain(a);
  });
  it('a paused rule says so and offers Resume', () => {
    const out = renderToStaticMarkup(
      <ReminderList rules={[rule({ enabled: false })]} onEdit={() => {}} />,
    );
    expect(out).toContain('(paused)');
    expect(out).toContain('Resume');
  });
});

describe('ReminderForm', () => {
  it('a new reminder starts as every day at 09:00 with all choices offered', () => {
    const out = renderToStaticMarkup(
      <ReminderForm editing={null} onDone={() => {}} />,
    );
    expect(out).toContain('New reminder');
    expect(out).toContain('value="09:00"');
    for (const c of [
      'Every day',
      'Chosen days',
      'One date',
      'Always remind me',
      'Log sleep',
    ])
      expect(out).toContain(c);
    expect(out).not.toContain('aria-label="Days of the week"');
  });
  it('editing a weekly rule shows its days chosen and offers Cancel', () => {
    const out = renderToStaticMarkup(
      <ReminderForm editing={rule()} onDone={() => {}} />,
    );
    expect(out).toContain('Edit reminder');
    expect(out).toContain('aria-label="Days of the week"');
    expect(out).toMatch(/aria-pressed="true"[^>]*>Wed</);
    expect(out).toContain('value="19:00"');
    expect(out).toContain('Cancel');
  });
});
