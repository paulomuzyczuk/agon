'use client';

import { useEffect, useState } from 'react';
import {
  devicePermission,
  pendingCount,
  requestDevicePermission,
  type DevicePermission,
} from '@/lib/deviceNotifications';

// The "Notifications on this phone" card on the Reminders screen (MZY-654):
// what the state is, and the one button that asks Android for permission.

export function PhoneNotificationsView({
  state,
  scheduled,
  onEnable,
}: {
  state: DevicePermission;
  scheduled: number;
  onEnable: () => void;
}) {
  return (
    <section
      className="card"
      style={{ marginTop: '1rem' }}
      data-testid="phone-notifications"
    >
      <h2 style={{ margin: '0 0 0.5rem', fontSize: '0.95rem' }}>
        Notifications on this phone
      </h2>
      {state === 'unavailable' && (
        <p className="muted small">
          Open Agon in the Android app to get reminders as phone notifications.
          In a browser, reminders can only come on Telegram.
        </p>
      )}
      {state === 'prompt' && (
        <>
          <p className="small">
            Off. Android will ask once for permission to show notifications from
            Agon.
          </p>
          <button type="button" className="nt-btn" onClick={onEnable}>
            Turn on
          </button>
        </>
      )}
      {state === 'granted' && (
        <p className="small">
          On.{' '}
          {scheduled === 0
            ? 'Nothing is due in the next week.'
            : `${scheduled} coming up in the next week.`}
        </p>
      )}
      {state === 'denied' && (
        <p className="small">
          Blocked. Allow them in Android: Settings, Apps, Agon, Notifications.
          Reminders set to &ldquo;This phone&rdquo; stay silent until you do.
        </p>
      )}
    </section>
  );
}

export function PhoneNotifications() {
  const [state, setState] = useState<DevicePermission>('unavailable');
  const [scheduled, setScheduled] = useState(0);

  const refresh = async () => {
    setState(await devicePermission());
    setScheduled(await pendingCount());
  };

  useEffect(() => {
    void refresh().catch(() => undefined);
    const t = setInterval(() => void refresh().catch(() => undefined), 5000);
    return () => clearInterval(t);
  }, []);

  return (
    <PhoneNotificationsView
      state={state}
      scheduled={scheduled}
      onEnable={() => void requestDevicePermission().then(refresh)}
    />
  );
}
