import { clip, type ContextBlock } from './ask';
import type { CatalogFood, GoalTarget, MealItemTarget } from './coachDiet';
import {
  describeConditions,
  type ActiveConditions,
  type SessionTarget,
} from './coachProposal';
import type { GoalRace } from './goalRace';
import { raceBlock } from './coachRace';
import type { Readiness } from './readiness';

// What Leonidas is told about the athlete (MZY-663), as labelled plain-text blocks.
// Pure formatting; services/coachContext.ts loads the data.
//
// Privacy by construction, because a remote model may receive this: structured
// fields only. No illness or injury notes or symptoms, no session detail lines, no
// lab results, no meals, no body measurements. What is left is the plan's own titles
// and targets, load totals, the readiness inputs, sleep minutes, and the kind, status,
// severity and onset date of open illnesses and injuries.

export interface SleepNight {
  date: string;
  minutes: number;
}

export interface CoachContextData {
  today: string;
  /** null when the plan could not be read: then no plan block is sent and no change can be proposed. */
  sessions: SessionTarget[] | null;
  /** The 28-day training totals, already rendered as labelled lines. */
  trainingLines: string | null;
  readiness: Readiness | null;
  sleep: SleepNight[];
  conditions: ActiveConditions;
  /** Goal races (MZY-670), soonest first; only the next two upcoming ones are shown. */
  races?: GoalRace[];
}

const weekday = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  });

export function sessionLine(s: SessionTarget): string {
  const km =
    s.targetDistanceKm === null
      ? 'no distance target'
      : `${s.targetDistanceKm} km`;
  return `${s.ref} | ${weekday(s.date)} ${s.date} | ${s.kind} | ${clip(s.description || 'untitled', 60)} | ${km}`;
}

function planBlock(d: CoachContextData): ContextBlock | null {
  if (d.sessions === null) return null;
  const lines = d.sessions.length
    ? d.sessions.map(sessionLine).join('\n')
    : 'no sessions are planned in the next 14 days';
  return {
    title:
      'training plan, next 14 days (a change may only name a ref from this list)',
    text: `Columns: ref | day | kind | title | distance target\n${lines}`,
  };
}

function recoveryBlock(d: CoachContextData): ContextBlock | null {
  const lines: string[] = [];
  const r = d.readiness;
  if (r) {
    lines.push(
      r.score === null
        ? `readiness ${r.version} (provisional, not evidence-based): not enough data (${r.missing.join('; ') || 'none'})`
        : `readiness ${r.version} (provisional, not evidence-based): ${r.score} of 100, ${r.band}`,
    );
    for (const c of r.components)
      lines.push(
        `${c.label}: ${Math.round(c.value)} now, usual ${c.baseline === null ? 'n/a' : Math.round(c.baseline)}`,
      );
  }
  for (const n of d.sleep) lines.push(`sleep ${n.date}: ${n.minutes} minutes`);
  return lines.length ? { title: 'recovery', text: lines.join('\n') } : null;
}

function conditionsBlock(d: CoachContextData): ContextBlock {
  const open = describeConditions(d.conditions);
  return {
    title: 'illness and injury (open ones only)',
    text: open ? open.split('; ').join('\n') : 'none open',
  };
}

/** The data blocks, most decision-relevant first (a tight budget clips from the end). */
export function formatCoachContext(d: CoachContextData): ContextBlock[] {
  const plan = planBlock(d);
  const races = raceBlock(d.today, d.races ?? []);
  const blocks: ContextBlock[] = [
    ...(plan ? [plan] : []),
    ...(races ? [races] : []),
    conditionsBlock(d),
  ];
  const recovery = recoveryBlock(d);
  if (recovery) blocks.push(recovery);
  if (d.trainingLines)
    blocks.push({
      title: 'training done, last 28 days',
      text: d.trainingLines,
    });
  return blocks;
}

export interface DietContextData {
  goals: GoalTarget[];
  items: MealItemTarget[];
  foods: CatalogFood[];
  /** Per day with at least one logged meal, newest first. A day with none is absent, not zero. */
  intake: {
    date: string;
    kcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
  }[];
  /** Newest first. */
  weights: { date: string; kg: number }[];
}

/**
 * The nutrition blocks (MZY-662), sent only for a question about food. Goals as key, value,
 * unit (the notes are the athlete's own and stay out); the usual meals with refs; the catalog
 * names a change may use; what was logged; the weigh-ins. No health records: those are
 * matched on the server and never shown to a model.
 */
export function formatDietContext(d: DietContextData): ContextBlock[] {
  const blocks: ContextBlock[] = [
    {
      title:
        'nutrition goals (a change may only name a goal key from this list)',
      text: d.goals.length
        ? d.goals.map((g) => `${g.goalKey} | ${g.value} ${g.unit}`).join('\n')
        : 'no goals are set',
    },
    {
      title: 'usual meals (a change names an item by its ref)',
      text: d.items.length
        ? d.items
            .map(
              (i) =>
                `${i.ref} | ${clip(i.templateName, 40)} | ${i.slot} | ${i.foodName} x ${i.quantity}`,
            )
            .join('\n')
        : 'no usual meals are set',
    },
    {
      title: 'food catalog (a food must be named exactly as written)',
      text: d.foods.map((f) => f.name).join('; '),
    },
  ];
  blocks.push({
    title: 'intake, last 7 days (newest first)',
    text: d.intake.length
      ? d.intake
          .map(
            (i) =>
              `${i.date}: ${i.kcal} kcal, protein ${i.proteinG} g, carbs ${i.carbsG} g, fat ${i.fatG} g`,
          )
          .join('\n')
      : 'nothing was logged',
  });
  if (d.weights.length)
    blocks.push({
      title: 'body weight (newest first)',
      text: d.weights.map((w) => `${w.date}: ${w.kg} kg`).join('\n'),
    });
  return blocks;
}
