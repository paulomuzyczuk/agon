'use client';

import { useEffect, useState } from 'react';
import { holdScreenAwake } from '@/lib/lifting/wakeLock';

/** Keep the screen on while `active`; returns whether the browser lock is currently held. */
export function useScreenAwake(active: boolean): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!active) return;
    return holdScreenAwake(setHeld);
  }, [active]);
  return held;
}
