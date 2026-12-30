import type { Readiness } from '@/lib/readiness';

// Shared, fictional readiness values for the home page tests (MZY-615).
export const NO_READINESS: Readiness = {
  version: 'v0',
  score: null,
  band: null,
  components: [],
  missing: ['HRV: nothing logged in the last 2 days'],
};

export const FAIR_READINESS: Readiness = {
  version: 'v0',
  score: 58,
  band: 'fair',
  components: [
    {
      key: 'rhr',
      label: 'Resting HR',
      value: 50,
      baseline: 52,
      z: 1.0,
      weight: 0.25,
    },
    {
      key: 'sleep',
      label: 'Sleep',
      value: 400,
      baseline: 450,
      z: -1.2,
      weight: 0.25,
    },
  ],
  missing: [],
};
