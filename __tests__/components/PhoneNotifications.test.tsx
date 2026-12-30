import { renderToStaticMarkup } from 'react-dom/server';
import { PhoneNotificationsView } from '@/components/PhoneNotifications';
import { ReminderForm } from '@/components/ReminderForm';
import { ReminderList } from '@/components/ReminderList';
import type { ReminderRule } from '@/lib/reminders';

// MZY-654: the permission card in each state, and the channel choice.
const view = (
  state: 'unavailable' | 'prompt' | 'granted' | 'denied',
  scheduled = 0,
) =>
  renderToStaticMarkup(
    <PhoneNotificationsView
      state={state}
      scheduled={scheduled}
      onEnable={() => {}}
    />,
  );

describe('PhoneNotificationsView', () => {
  it('in a browser it says reminders come on Telegram only, with no button', () => {
    const out = view('unavailable');
    expect(out).toContain('Telegram');
    expect(out).not.toContain('Turn on');
  });
  it('before permission it offers one button and says Android will ask', () => {
    const out = view('prompt');
    expect(out).toContain('Turn on');
    expect(out).toContain('Android will ask once');
  });
  it('when allowed it says so and how many are coming up', () => {
    expect(view('granted', 0)).toContain('Nothing is due in the next week.');
    expect(view('granted', 5)).toContain('5 coming up in the next week.');
  });
  it('when blocked it says where to allow them', () => {
    const out = view('denied');
    expect(out).toContain('Blocked');
    expect(out).toContain('Settings, Apps, Agon, Notifications');
  });
});

describe('channel choice', () => {
  const rule: ReminderRule = {
    id: 'zz-1',
    title: 'Weigh yourself',
    message: null,
    daysOfWeek: [3],
    onceDate: null,
    timeOfDay: '19:00',
    skipIf: 'none',
    link: null,
    channels: ['device'],
    enabled: true,
  };
  it('the form offers Telegram and the phone, Telegram on by default for a new reminder', () => {
    const out = renderToStaticMarkup(
      <ReminderForm editing={null} onDone={() => {}} />,
    );
    expect(out).toContain('aria-label="Notify me on"');
    expect(out).toMatch(/aria-pressed="true"[^>]*>Telegram</);
    expect(out).toMatch(/aria-pressed="false"[^>]*>This phone \(Agon app\)</);
  });
  it('editing a phone-only reminder shows the phone chosen and Telegram not', () => {
    const out = renderToStaticMarkup(
      <ReminderForm editing={rule} onDone={() => {}} />,
    );
    expect(out).toMatch(/aria-pressed="false"[^>]*>Telegram</);
    expect(out).toMatch(/aria-pressed="true"[^>]*>This phone \(Agon app\)</);
  });
  it('the list says where each reminder goes', () => {
    const out = renderToStaticMarkup(
      <ReminderList
        rules={[
          rule,
          { ...rule, id: 'zz-2', channels: ['telegram', 'device'] },
        ]}
        onEdit={() => {}}
      />,
    );
    expect(out).toContain('Wed at 19:00 · This phone (Agon app)');
    expect(out).toContain('Telegram + This phone (Agon app)');
  });
});
