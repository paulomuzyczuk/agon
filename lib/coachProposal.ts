import { z } from 'zod';
import { askAnswerSchema, type VaultExcerpt } from './ask';
import { citedPagesSchema, unsupportedNumbers, validSources } from './coach';
import {
  goalProposalSchema,
  mealProposalSchema,
  validateGoalProposal,
  validateMealProposal,
  type DietTargets,
  type StoredGoalProposal,
  type StoredMealProposal,
} from './coachDiet';
import { raceRefusal, raceWeekNote, type RaceGuard } from './coachRace';

// Training-plan proposals from Leonidas (MZY-663). A proposal is ONLY a proposal:
// nothing here, and nothing the model says, changes the plan. The change is applied
// by services/coachProposals.ts after the athlete taps Apply, through the existing
// session_adjustments path. Pure functions, no DB, so every rule is unit-tested.
//
// What the model may ask for is deliberately narrow: move a session to another day
// in the next two weeks, lower its distance, add a note, or rest (MZY-665: move the
// session off its day, with a note the server writes). It never picks a row id
// (it names a short reference from the plan block, S1, S2, ...), never raises a load,
// and a number it names must already be in the data or the vault pages it was given.

export const PROPOSAL_WINDOW_DAYS = 14;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NOTE_CHARS = 160;

/** What the model writes. A malformed proposal is dropped (`catch(null)`), never the whole answer. */
export const planProposalSchema = z.object({
  /** Optional: a proposal without a kind is a plan change, which is what the first prompt version asked for. */
  kind: z.literal('plan_adjustment').optional(),
  session: z.string().regex(/^S\d{1,2}$/),
  date: z.string().regex(DATE).nullish(),
  targetDistanceKm: z.number().positive().max(200).nullish(),
  note: z.string().trim().max(MAX_NOTE_CHARS).nullish(),
  /** Rest (MZY-665): take the session off its day, onto `date`. The note is the server's, not the model's. */
  rest: z.literal(true).nullish(),
  reason: z.string().trim().min(3).max(300),
  sources: citedPagesSchema,
});
export type PlanProposalDraft = z.infer<typeof planProposalSchema>;

/** One proposal at most per reply: a plan change, a nutrition goal, or a meal item. Anything malformed becomes null. */
export const proposalDraftSchema = z.union([
  goalProposalSchema,
  mealProposalSchema,
  planProposalSchema,
]);
export type ProposalDraft = z.infer<typeof proposalDraftSchema>;

export const coachAnswerSchema = askAnswerSchema.extend({
  proposal: proposalDraftSchema.nullish().catch(null),
});
export type CoachAnswer = z.infer<typeof coachAnswerSchema>;

/** A session the model may propose a change to, as listed in the plan block of its input. */
export interface SessionTarget {
  ref: string;
  plannedSessionId: string;
  /** Where the session sits now (the adjustment's date when it was moved). */
  date: string;
  kind: string;
  description: string;
  targetDistanceKm: number | null;
}

/** Conditions that are still open (status active or improving). Structured fields only, no notes. */
export interface ActiveConditions {
  illnesses: {
    kind: string;
    status: string;
    onsetDate: string;
    severity: number | null;
  }[];
  injuries: {
    bodyPart: string;
    status: string;
    onsetDate: string;
    severity: number | null;
  }[];
}

/** The proposal as stored and shown: validated, with the values it changes spelled out. */
export interface StoredPlanProposal {
  kind: 'plan_adjustment';
  session: {
    ref: string;
    plannedSessionId: string;
    kind: string;
    description: string;
  };
  from: { date: string; targetDistanceKm: number | null };
  to: { date: string; targetDistanceKm: number | null };
  patch: { date?: string; targetDistanceKm?: number; note?: string };
  /** A rest proposal: the session leaves its day (no new outcome value; the note records it). */
  rest?: true;
  reason: string;
  sources: string[];
  /** Set by the server (never by the model) when an open illness or injury is in play. */
  conflict: string | null;
}

/** Everything a card can show. */
export type StoredProposal =
  StoredPlanProposal | StoredGoalProposal | StoredMealProposal;

export type ProposalVerdict =
  { ok: true; proposal: StoredProposal } | { ok: false; reason: string };

const DAY_MS = 86_400_000;
const dayNumber = (d: string) =>
  Math.floor(Date.parse(`${d}T00:00:00Z`) / DAY_MS);
const validDate = (d: string) =>
  DATE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

const label = (c: { severity: number | null }) =>
  c.severity === null ? '' : `, severity ${c.severity}`;

/** One line naming what is open, e.g. "flu since 2026-12-20 (active), left knee (improving), severity 4". */
export function describeConditions(c: ActiveConditions): string | null {
  const parts = [
    ...c.illnesses.map(
      (i) =>
        `${i.kind.replace(/_/g, ' ')} since ${i.onsetDate} (${i.status}${label(i)})`,
    ),
    ...c.injuries.map(
      (i) => `${i.bodyPart} since ${i.onsetDate} (${i.status}${label(i)})`,
    ),
  ];
  return parts.length ? parts.join('; ') : null;
}

/**
 * The note shown on the card when an illness or injury is open. Computed here from the
 * data, not written by the model: a change that does not lower the load conflicts with it.
 */
export function conflictNote(
  conditions: ActiveConditions,
  lowersLoad: boolean,
): string | null {
  const open = describeConditions(conditions);
  if (!open || lowersLoad) return null;
  return `Open: ${open}. This change does not lower the load, so it conflicts with it; check with a professional before training.`;
}

/** The server-written notes that apply, joined; null when there are none. */
function joinNotes(notes: (string | null)[]): string | null {
  const kept = notes.filter((n): n is string => n !== null);
  return kept.length ? kept.join(' ') : null;
}

export interface ValidateArgs {
  draft: PlanProposalDraft;
  /** Goal races (MZY-670): a race session is never proposed for change; a move into a race's final week is flagged. */
  races?: RaceGuard[];
  sessions: SessionTarget[];
  conditions: ActiveConditions;
  /** YYYY-MM-DD, the athlete's local date. */
  today: string;
  /** The vault excerpts that were sent: the proposal's evidence must be one of them. */
  excerptsSent: VaultExcerpt[];
  /** Everything the model was shown plus what the athlete typed: a number must be in here. */
  supportingTexts: string[];
}

const reject = (reason: string): ProposalVerdict => ({ ok: false, reason });

type Step<T> = { ok: true; value: T } | { ok: false; reason: string };

/** A move: a real date, from today to the end of the window, and not where it already is. */
function moveDate(
  draftDate: string | null | undefined,
  target: SessionTarget,
  today: string,
): Step<string | null> {
  if (!draftDate || draftDate === target.date) return { ok: true, value: null };
  if (!validDate(draftDate))
    return { ok: false, reason: `date ${draftDate} is not a date` };
  const ahead = dayNumber(draftDate) - dayNumber(today);
  if (ahead < 0 || ahead > PROPOSAL_WINDOW_DAYS)
    return {
      ok: false,
      reason: `date ${draftDate} is outside today to ${PROPOSAL_WINDOW_DAYS} days ahead`,
    };
  return { ok: true, value: draftDate };
}

/** A lighter session: only a lower distance than the one planned. */
function lowerDistance(
  km: number | null | undefined,
  target: SessionTarget,
): Step<number | null> {
  if (km == null) return { ok: true, value: null };
  if (target.targetDistanceKm === null)
    return { ok: false, reason: 'the session has no distance to lower' };
  if (km >= target.targetDistanceKm)
    return {
      ok: false,
      reason: 'a proposal may only lower a distance, never raise it',
    };
  return { ok: true, value: km };
}

/** The note a rest writes into the adjustment: the server's wording, never the model's. */
export const restNote = (fromDate: string): string =>
  `Rest: moved off ${fromDate} on a Leonidas proposal.`;

/** Rest: the session leaves its day for a later one in the window; nothing else about it changes. */
function restPatch(
  draft: PlanProposalDraft,
  target: SessionTarget,
  today: string,
): Step<StoredPlanProposal['patch']> {
  if (draft.targetDistanceKm != null)
    return {
      ok: false,
      reason: 'a rest proposal does not also change a distance',
    };
  const date = moveDate(draft.date, target, today);
  if (!date.ok) return date;
  if (!date.value)
    return {
      ok: false,
      reason: 'a rest proposal needs a new date for the session',
    };
  return { ok: true, value: { date: date.value, note: restNote(target.date) } };
}

const restMark = (d: PlanProposalDraft): { rest?: true } =>
  d.rest ? { rest: true } : {};

/** What the proposal changes, from the move, the lower distance and the note. */
function buildPatch(
  draft: PlanProposalDraft,
  target: SessionTarget,
  today: string,
): Step<StoredPlanProposal['patch']> {
  if (draft.rest) return restPatch(draft, target, today);
  const date = moveDate(draft.date, target, today);
  if (!date.ok) return date;
  const km = lowerDistance(draft.targetDistanceKm, target);
  if (!km.ok) return km;
  const patch: StoredPlanProposal['patch'] = {
    ...(date.value ? { date: date.value } : {}),
    ...(km.value !== null ? { targetDistanceKm: km.value } : {}),
    ...(draft.note ? { note: draft.note } : {}),
  };
  return Object.keys(patch).length === 0
    ? { ok: false, reason: 'it changes nothing' }
    : { ok: true, value: patch };
}

/** The evidence: a vault page that was sent, and no number the model was not given. */
function checkEvidence(
  draft: PlanProposalDraft,
  patch: StoredPlanProposal['patch'],
  a: ValidateArgs,
): Step<string[]> {
  const sources = validSources(draft.sources, a.excerptsSent);
  if (sources.length === 0)
    return { ok: false, reason: 'it cites no vault page that was sent' };
  const written = [
    draft.reason,
    draft.rest ? '' : (draft.note ?? ''),
    patch.targetDistanceKm?.toString() ?? '',
  ].join(' ');
  const bad = unsupportedNumbers(written, a.supportingTexts);
  if (bad.length > 0)
    return {
      ok: false,
      reason: `it uses numbers that are not in the data or the vault pages (${bad.join(', ')})`,
    };
  return { ok: true, value: sources };
}

/** Check a model's proposal against what it was given. Anything off drops the proposal, with the reason. */
export function validatePlanProposal(a: ValidateArgs): ProposalVerdict {
  const { draft } = a;
  const target = a.sessions.find((s) => s.ref === draft.session);
  if (!target)
    return reject(`session ${draft.session} is not in the plan it was shown`);
  const refusal = raceRefusal(target.plannedSessionId, a.races ?? []);
  if (refusal) return reject(refusal);
  const patch = buildPatch(draft, target, a.today);
  if (!patch.ok) return reject(patch.reason);
  const evidence = checkEvidence(draft, patch.value, a);
  if (!evidence.ok) return reject(evidence.reason);
  const p = patch.value;
  return {
    ok: true,
    proposal: {
      kind: 'plan_adjustment',
      session: {
        ref: target.ref,
        plannedSessionId: target.plannedSessionId,
        kind: target.kind,
        description: target.description,
      },
      from: { date: target.date, targetDistanceKm: target.targetDistanceKm },
      to: {
        date: p.date ?? target.date,
        targetDistanceKm: p.targetDistanceKm ?? target.targetDistanceKm,
      },
      patch: p,
      ...restMark(draft),
      reason: draft.reason,
      sources: evidence.value,
      conflict: joinNotes([
        conflictNote(a.conditions, p.targetDistanceKm !== undefined),
        raceWeekNote(p.date ?? target.date, a.races ?? []),
      ]),
    },
  };
}

export interface ProposalContext {
  sessions: SessionTarget[];
  races?: RaceGuard[];
  conditions: ActiveConditions;
  today: string;
  /** Only for a question about food; a diet proposal without it is refused. */
  diet: DietTargets | null;
  excerptsSent: VaultExcerpt[];
  supportingTexts: string[];
}

/** Route a model's proposal to the rules of its kind. */
export function validateProposal(
  draft: ProposalDraft,
  c: ProposalContext,
): ProposalVerdict {
  if (draft.kind !== 'nutrition_goal' && draft.kind !== 'meal_item')
    return validatePlanProposal({
      draft,
      sessions: c.sessions,
      races: c.races,
      conditions: c.conditions,
      today: c.today,
      excerptsSent: c.excerptsSent,
      supportingTexts: c.supportingTexts,
    });
  if (!c.diet) return reject('nutrition data was not part of this question');
  const a = {
    targets: c.diet,
    excerptsSent: c.excerptsSent,
    supportingTexts: c.supportingTexts,
  };
  return draft.kind === 'nutrition_goal'
    ? validateGoalProposal(draft, a)
    : validateMealProposal(draft, a);
}

/** Shown under the reply when a proposal was dropped, so the athlete knows why there is no card. */
export const proposalDroppedNote = (reason: string): string =>
  `No proposal attached: ${reason}.`;

// What the API returns for a stored proposal (services/coachProposals.ts fills it in).
export type ProposalStatus = 'pending' | 'applied' | 'dismissed' | 'stale';

export interface CoachProposalView {
  id: string;
  status: ProposalStatus;
  proposal: StoredProposal;
  decidedAt: string | null;
}

export const proposalDecisionSchema = z.object({
  action: z.enum(['apply', 'dismiss']),
});
export type ProposalDecision = z.infer<typeof proposalDecisionSchema>['action'];
