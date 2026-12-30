import { LocalNotifications } from '@capacitor/local-notifications';
import { isNativeApp } from './platform';
import type { PlannedNotification } from './reminderPlan';

// The native side of reminders on the phone (MZY-654): Android local notifications
// through Capacitor's plugin (MIT, see CREDITS.md). Only the Agon Android app has
// it; on the web/PWA every function reports "unavailable" and does nothing.
// Scheduled with the schedule maths of lib/reminderPlan.ts; the plugin keeps them
// across a reboot (its boot receiver) and fires them with the app closed.

export type DevicePermission = 'unavailable' | 'granted' | 'denied' | 'prompt';

const CHANNEL_ID = 'agon-reminders';

function toState(display: string): DevicePermission {
  if (display === 'granted') return 'granted';
  return display === 'denied' ? 'denied' : 'prompt';
}

export async function devicePermission(): Promise<DevicePermission> {
  if (!isNativeApp()) return 'unavailable';
  const status = await LocalNotifications.checkPermissions();
  return toState(status.display);
}

/** Shows Android's own permission dialog (Android 13+); returns the answer. */
export async function requestDevicePermission(): Promise<DevicePermission> {
  if (!isNativeApp()) return 'unavailable';
  const status = await LocalNotifications.requestPermissions();
  return toState(status.display);
}

/**
 * Replace everything this app has scheduled with `plan`. Every pending
 * notification of this app is a reminder, so a full replace is safe and keeps a
 * re-plan idempotent (ids are stable per rule and date).
 */
export async function applyPlan(plan: PlannedNotification[]): Promise<number> {
  if (!isNativeApp()) return 0;
  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length > 0) {
    await LocalNotifications.cancel({
      notifications: pending.notifications.map((n) => ({ id: n.id })),
    });
  }
  if (plan.length === 0) return 0;
  await LocalNotifications.createChannel({
    id: CHANNEL_ID,
    name: 'Reminders',
    description: 'The reminders you build in Agon',
    importance: 4,
  });
  await LocalNotifications.schedule({
    notifications: plan.map((p) => ({
      id: p.id,
      title: p.title,
      body: p.body,
      channelId: CHANNEL_ID,
      schedule: { at: p.at, allowWhileIdle: true },
      extra: { link: p.link },
    })),
  });
  return plan.length;
}

export async function pendingCount(): Promise<number> {
  if (!isNativeApp()) return 0;
  return (await LocalNotifications.getPending()).notifications.length;
}

/** Open the screen a tapped reminder points to (the app's own path). */
export async function onReminderTapped(
  open: (path: string) => void,
): Promise<() => void> {
  if (!isNativeApp()) return () => undefined;
  const handle = await LocalNotifications.addListener(
    'localNotificationActionPerformed',
    (event) => {
      const link = (
        event.notification.extra as { link?: string | null } | undefined
      )?.link;
      open(link && link.startsWith('/') ? link : '/reminders');
    },
  );
  return () => void handle.remove();
}
