'use client';

import { useEffect, useState } from 'react';
import type { HomeBrief as Brief } from '@/lib/homeBrief';
import { HomeBriefView } from './HomeBriefView';
import { OpenStopSuggestions } from './OpenStopSuggestions';
import { UnfinishedRecordingNote } from './UnfinishedRecordingNote';
import { todayISO } from './generalHealthForm';
import { useActiveIllnesses } from './useActiveIllnesses';

// Loads the day's brief for the device's own local date and renders the home
// page. A failed fetch leaves the plain "not available" headline; the cards
// that need no brief (illness, missed stops, unfinished recordings) still show.
export function HomeBrief() {
  const [brief, setBrief] = useState<Brief | null>(null);
  const illnesses = useActiveIllnesses();

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/home?date=${todayISO()}`)
      .then((r) => (r.ok ? (r.json() as Promise<Brief>) : null))
      .then((b) => {
        if (!cancelled && b) setBrief(b);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <HomeBriefView
      brief={brief}
      illnesses={illnesses}
      hour={new Date().getHours()}
    >
      <UnfinishedRecordingNote />
      <OpenStopSuggestions />
    </HomeBriefView>
  );
}
