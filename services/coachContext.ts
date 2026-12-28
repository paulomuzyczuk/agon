import { tablesToLines } from '@/lib/askContext';
import { formatCoachContext, type SleepNight } from '@/lib/coachContext';
import type { ContextBlock } from '@/lib/ask';
import {
  PROPOSAL_WINDOW_DAYS,
  type ActiveConditions,
  type SessionTarget,
} from '@/lib/coachProposal';
import { query } from '@/services/db';
import { getReadiness } from '@/services/homeReadiness';
import { listIllnesses } from '@/services/illnesses';
import { listInjuries } from '@/services/injuries';
import { logger } from '@/services/logger';
import { trainingSummary } from '@/services/mcp/curated';
import { listProposableSessions } from '@/services/coachProposals';
import { resolveSessionRow } from '@/services/plannedSessionView';

// What Leonidas may see of the athlete (MZY-663): loaded fresh for every question,
// read-only, structured fields only (see lib/coachContext.ts for what is left out and
// why). A source that fails is skipped and logged; the answer then says less, it does
// not fail. The one exception is the plan: without it no change can be proposed.

export interface CoachContext {
  today: string;
  blocks: ContextBlock[];
  /** The sessions a proposal may name by ref; empty when the plan could not be read. */
  sessions: SessionTarget[];
  conditions: ActiveConditions;
}

export type CoachContextLoader = (today: string) => Promise<CoachContext>;

const addDays = (date: string, n: number): string => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

async function attempt<T>(what: string, load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (err) {
    logger.warn('coach: context source unavailable', {
      source: what,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

async function loadSessions(today: string): Promise<SessionTarget[]> {
  const rows = await listProposableSessions(today, addDays(today, PROPOSAL_WINDOW_DAYS));
  return rows.map((row, i) => {
    const { resolved } = resolveSessionRow(row);
    return {
      ref: `S${i + 1}`,
      plannedSessionId: row.id,
      date: resolved.date,
      kind: row.session_kind,
      description: resolved.description,
      targetDistanceKm: resolved.targetDistanceKm,
    };
  });
}

async function loadSleep(today: string): Promise<SleepNight[]> {
  const { rows } = await query<{ d: string; m: string }>(
    `SELECT to_char(date, 'YYYY-MM-DD') AS d, sum(minutes_asleep) AS m
       FROM public.sleep_sessions_effective
      WHERE date BETWEEN $1::date - 2 AND $1::date
        AND minutes_asleep > 0 AND is_main_sleep IS DISTINCT FROM false
      GROUP BY date ORDER BY date DESC`,
    [today],
  );
  return rows.map((r) => ({ date: r.d, minutes: Math.round(Number(r.m)) }));
}

async function loadConditions(): Promise<ActiveConditions> {
  const [illnesses, injuries] = await Promise.all([listIllnesses(), listInjuries()]);
  return {
    illnesses: illnesses
      .filter((i) => i.status !== 'resolved')
      .map((i) => ({ kind: i.kind, status: i.status, onsetDate: i.onsetDate, severity: i.severity })),
    injuries: injuries
      .filter((i) => i.status !== 'resolved')
      .map((i) => ({ bodyPart: i.bodyPart, status: i.status, onsetDate: i.onsetDate, severity: i.severity })),
  };
}

export const loadCoachContext: CoachContextLoader = async (today) => {
  const [sessions, readiness, sleep, training, conditions] = await Promise.all([
    attempt('plan', () => loadSessions(today)),
    attempt('readiness', () => getReadiness(today)),
    attempt('sleep', () => loadSleep(today)),
    attempt('training', async () => tablesToLines(await trainingSummary(addDays(today, -28), today))),
    attempt('conditions', loadConditions),
  ]);
  const known = conditions ?? { illnesses: [], injuries: [] };
  const blocks = formatCoachContext({
    today,
    sessions,
    trainingLines: training,
    readiness,
    sleep: sleep ?? [],
    conditions: known,
  }).map((b) =>
    // Unknown is not "none": say the read failed rather than "none open".
    conditions === null && b.title.startsWith('illness and injury')
      ? { ...b, text: 'could not be read; do not assume none' }
      : b,
  );
  return { today, blocks, sessions: sessions ?? [], conditions: known };
};
