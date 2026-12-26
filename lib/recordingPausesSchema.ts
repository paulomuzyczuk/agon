import { z } from 'zod';

// The pause list both finish endpoints accept (MZY-515). Defaulted to [] so an
// older client, or a recording made before pausing existed, still validates.
// endMs null = the recording ended while paused (the server closes it).
export const pausesField = z
  .array(
    z.object({
      startMs: z.number().positive(),
      endMs: z.number().positive().nullable(),
    }),
  )
  .max(500)
  .default([]);
