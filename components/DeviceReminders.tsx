'use client';

import { useEffect, useRef } from 'react';
import {
  applyPlan,
  devicePermission,
  onReminderTapped,
} from '@/lib/deviceNotifications';
import { isNativeApp } from '@/lib/platform';
import { planDeviceNotifications, type PlanFacts } from '@/lib/reminderPlan';
import { sleepLoggedFor } from '@/lib/reminders';
import { rulesView } from '@/lib/reminderView';
import { useReplica } from '@/lib/sync/useReplica';
import { todayISO } from './generalHealthForm';

// Keeps the phone's scheduled notifications in step with the reminder rules
// (MZY-654). Mounted once in the layout; does nothing outside the Android app.
// Re-plans when a rule changes, when the app comes back to the foreground, and
// once on start, because a local notification cannot run code when it fires: the
// "skip if already logged" rule is applied here, at planning time, for today.

async function factsForToday(): Promise<PlanFacts> {
  try {
    const res = await fetch(`/api/home?date=${todayISO()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const brief = (await res.json()) as {
      sleep: { date: string } | null;
      lastWeightDate: string | null;
    };
    return {
      sleepLoggedToday: sleepLoggedFor(brief.sleep?.date, todayISO()),
      weightLoggedToday: brief.lastWeightDate === todayISO(),
    };
  } catch {
    // Offline: assume nothing is logged, so a reminder is never wrongly dropped.
    return { sleepLoggedToday: false, weightLoggedToday: false };
  }
}

export function DeviceReminders() {
  const { tables } = useReplica();
  const rules = tables ? rulesView(tables) : null;
  const key = rules ? JSON.stringify(rules) : null;
  const latest = useRef(rules);
  latest.current = rules;

  async function replan() {
    const current = latest.current;
    if (!current || (await devicePermission()) !== 'granted') return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    await applyPlan(
      planDeviceNotifications(current, new Date(), tz, await factsForToday()),
    );
  }

  useEffect(() => {
    if (!isNativeApp() || key === null) return;
    void replan().catch(() => undefined);
    const onVisible = () => {
      if (document.visibilityState === 'visible')
        void replan().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
    // replan reads the latest rules through a ref; the key is what should re-run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    void onReminderTapped((path) => window.location.assign(path)).then((s) => {
      stop = s;
    });
    return () => stop?.();
  }, []);

  return null;
}
