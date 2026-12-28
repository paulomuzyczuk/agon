import { z } from 'zod';
import { ILLNESS_KINDS, MAX_SYMPTOMS } from '../illness';

// Replicated tables and their syncable fields (MZY-28 decision 1, MZY-206).
// The single whitelist both sides use: the server validates every pushed
// field value against it (anything not listed is rejected), and the client
// builds its mutations from it. Keep in step with migrations/ — the
// integration suite checks every listed field exists as a column.
//
// Not listed on purpose: `id` (the mutation's row key), `created_at` /
// `updated_at` (server-maintained), and the sync bookkeeping columns
// (`sync_seq`, `field_hlc`, `edit_origin`) — except `deleted_at`, which IS a
// field: deleting is writing it, restoring is writing null.

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const instant = z.string().datetime({ offset: true });
const text = z.string().max(10_000);
const nText = text.nullable();
const nNum = z.number().finite().nullable();
const posNum = z.number().finite().positive();
const nInt = z.number().int().nullable();

export interface SyncTable {
  /** Field -> value schema. */
  fields: Record<string, z.ZodTypeAny>;
  /** Fields a new row must have (NOT NULL without a DB default). */
  required: string[];
  /** FK fields that point at another replicated table (for id aliasing). */
  refs: Record<string, string>;
  /** A UNIQUE natural key: a second create with it merges into the first row. */
  naturalKey?: string[];
  /** Pushable from devices. False = replicated for reading only (server writes). */
  pushable: boolean;
}

const deletedAt = { deleted_at: instant.nullable() };

export const SYNC_TABLES = {
  meal_logs: {
    fields: {
      date,
      meal_slot: z.enum([
        'breakfast',
        'lunch',
        'dinner',
        'snack',
        'post_workout',
        'other',
      ]),
      meal_template_id: uuid.nullable(),
      source: z.enum(['manual', 'telegram', 'template']),
      notes: nText,
      ...deletedAt,
    },
    required: ['date', 'meal_slot'],
    refs: {},
    pushable: true,
  },
  meal_log_items: {
    fields: {
      meal_log_id: uuid,
      food_id: uuid,
      quantity: posNum,
      notes: nText,
      ...deletedAt,
    },
    required: ['meal_log_id', 'food_id', 'quantity'],
    refs: { meal_log_id: 'meal_logs' },
    pushable: true,
  },
  health_conditions: {
    fields: {
      condition_type: z.enum(['allergy', 'chronic_condition', 'other']),
      name: text.min(1),
      severity: nText,
      diagnosed_date: date.nullable(),
      status: z.enum(['active', 'resolved', 'managed']),
      notes: nText,
      ...deletedAt,
    },
    required: ['condition_type', 'name'],
    refs: {},
    naturalKey: ['condition_type', 'name'],
    pushable: true,
  },
  injuries: {
    fields: {
      onset_date: date,
      body_part: text.min(1),
      description: nText,
      severity: z.number().int().min(1).max(10).nullable(),
      status: z.enum(['active', 'improving', 'resolved']),
      resolved_date: date.nullable(),
      notes: nText,
      ...deletedAt,
    },
    required: ['onset_date', 'body_part'],
    refs: {},
    pushable: true,
  },
  injury_updates: {
    fields: {
      injury_id: uuid,
      date,
      severity: z.number().int().min(1).max(10).nullable(),
      status: z.enum(['active', 'improving', 'resolved']).nullable(),
      notes: nText,
      ...deletedAt,
    },
    required: ['injury_id', 'date'],
    refs: { injury_id: 'injuries' },
    pushable: true,
  },
  illnesses: {
    fields: {
      onset_date: date,
      kind: z.enum(ILLNESS_KINDS),
      severity: z.number().int().min(1).max(10).nullable(),
      status: z.enum(['active', 'improving', 'resolved']),
      resolved_date: date.nullable(),
      fever_c_max: z.number().min(34).max(43).nullable(),
      symptoms: z.array(z.string().min(1).max(60)).max(MAX_SYMPTOMS),
      tested: z.enum(['none', 'negative', 'positive']),
      test_type: nText,
      notes: nText,
      ...deletedAt,
    },
    required: ['onset_date'],
    refs: {},
    pushable: true,
  },
  illness_updates: {
    fields: {
      illness_id: uuid,
      date,
      severity: z.number().int().min(1).max(10).nullable(),
      status: z.enum(['active', 'improving', 'resolved']).nullable(),
      notes: nText,
      ...deletedAt,
    },
    required: ['illness_id', 'date'],
    refs: { illness_id: 'illnesses' },
    pushable: true,
  },
  sleep_sessions: {
    // Ingested nights (fitbit, google_health) are replicated for reading only: a
    // device may write nothing but source 'manual' (MZY-652), so the whitelist
    // rejects any other. The ingest-only columns (log_id, external_id, efficiency,
    // stages) are not syncable.
    fields: {
      date,
      source: z.literal('manual'),
      start_at: instant.nullable(),
      end_at: instant.nullable(),
      is_main_sleep: z.boolean().nullable(),
      minutes_asleep: z.number().int().min(0).nullable(),
      minutes_awake: z.number().int().min(0).nullable(),
      time_in_bed: z.number().int().min(0).nullable(),
      notes: nText,
      ...deletedAt,
    },
    required: ['date', 'source'],
    refs: {},
    pushable: true,
  },
  notification_rules: {
    // Reminders the athlete builds (MZY-649). The schedule is a local wall-clock
    // time; the server loop evaluates it in the athlete's time zone.
    fields: {
      title: text.min(1).max(120),
      message: z.string().max(500).nullable(),
      days_of_week: z.array(z.number().int().min(0).max(6)).max(7),
      once_date: date.nullable(),
      time_of_day: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      skip_if: z.enum(['none', 'sleep_logged', 'weight_logged']),
      // An in-app path only (never a full URL), so a rule cannot point elsewhere.
      link: z
        .string()
        .regex(/^\/[A-Za-z0-9/_#-]*$/)
        .nullable(),
      channels: z.array(z.enum(['telegram', 'device'])).min(1),
      enabled: z.boolean(),
      ...deletedAt,
    },
    required: ['title', 'time_of_day'],
    refs: {},
    pushable: true,
  },
  medications: {
    fields: {
      name: text.min(1),
      kind: z.enum(['medication', 'supplement']),
      dosage: nText,
      schedule: nText,
      active: z.boolean(),
      notes: nText,
      ...deletedAt,
    },
    required: ['name', 'kind'],
    refs: {},
    naturalKey: ['name'],
    pushable: true,
  },
  medication_logs: {
    fields: {
      medication_id: uuid,
      date,
      taken_at: instant.nullable(),
      quantity: posNum,
      notes: nText,
      ...deletedAt,
    },
    required: ['medication_id', 'date'],
    refs: { medication_id: 'medications' },
    pushable: true,
  },
  medical_visits: {
    fields: {
      date,
      visit_type: text.min(1),
      provider: nText,
      reason: nText,
      findings: nText,
      follow_up_date: date.nullable(),
      notes: nText,
      ...deletedAt,
    },
    required: ['date', 'visit_type'],
    refs: {},
    pushable: true,
  },
  vaccinations: {
    fields: {
      vaccine: text.min(1),
      date,
      dose_number: nInt,
      provider: nText,
      next_due_date: date.nullable(),
      notes: nText,
      ...deletedAt,
    },
    required: ['vaccine', 'date'],
    refs: {},
    pushable: true,
  },
  routines: {
    fields: {
      name: text.min(1),
      routine_type: z.enum(['skincare', 'dental']),
      time_of_day: z.enum(['am', 'pm', 'any']).nullable(),
      notes: nText,
      ...deletedAt,
    },
    required: ['name', 'routine_type'],
    refs: {},
    naturalKey: ['name'],
    pushable: true,
  },
  routine_steps: {
    fields: {
      routine_id: uuid,
      step_order: z.number().int().min(0),
      product: text.min(1),
      notes: nText,
      ...deletedAt,
    },
    required: ['routine_id', 'product'],
    refs: { routine_id: 'routines' },
    pushable: true,
  },
  routine_logs: {
    fields: {
      date,
      routine_id: uuid,
      completed: z.boolean(),
      notes: nText,
      ...deletedAt,
    },
    required: ['date', 'routine_id'],
    refs: { routine_id: 'routines' },
    naturalKey: ['date', 'routine_id'],
    pushable: true,
  },
  lab_panels: {
    fields: {
      date,
      panel_type: text.min(1),
      lab_name: nText,
      notes: nText,
      ...deletedAt,
    },
    required: ['date', 'panel_type'],
    refs: {},
    pushable: true,
  },
  lab_panel_results: {
    fields: {
      lab_panel_id: uuid,
      marker: text.min(1),
      value_numeric: nNum,
      value_text: nText,
      unit: nText,
      reference_low: nNum,
      reference_high: nNum,
      flag: z.enum(['low', 'normal', 'high', 'abnormal']).nullable(),
      notes: nText,
      source_file: nText,
      confidence: z.number().min(0).max(1).nullable(),
      needs_review: z.boolean(),
      model: nText,
      ...deletedAt,
    },
    required: ['lab_panel_id', 'marker'],
    refs: { lab_panel_id: 'lab_panels' },
    naturalKey: ['lab_panel_id', 'marker'],
    pushable: true,
  },
  // Replicated so devices can read hand-made plan changes, but not pushable
  // from the PWA in v1 (MZY-28 open question 2: adjustments arrive via
  // Calendar/Telegram only). Server writers use services/sync/apply.ts.
  session_adjustments: {
    fields: {
      planned_session_id: uuid,
      date: date.nullable(),
      description: nText,
      target_distance_km: z.number().min(0).nullable(),
      target_hr_cap: z.number().int().min(0).max(260).nullable(),
      target_session_type: nText,
      note: nText,
      detail: nText,
      source: z.enum(['manual', 'calendar']),
      ...deletedAt,
    },
    required: ['planned_session_id'],
    refs: {},
    naturalKey: ['planned_session_id'],
    pushable: false,
  },
  // Gym & physio companion (MZY-522). Routines are seeded server-side
  // (scripts/seed-lift-routines.ts) but pushable so a device could tweak a
  // prescription; the workout screen writes sessions/exercises/sets offline.
  lift_routines: {
    fields: {
      code: text.min(1),
      name: text.min(1),
      kind: z.enum(['lift', 'physio']),
      weekdays: z.array(z.number().int().min(1).max(7)).max(7),
      ends_on: date.nullable(),
      notes: nText,
      active: z.boolean(),
      ...deletedAt,
    },
    required: ['code', 'name', 'kind'],
    refs: {},
    naturalKey: ['code'],
    pushable: true,
  },
  lift_routine_exercises: {
    fields: {
      routine_id: uuid,
      position: z.number().int().min(1),
      exercise: text.min(1),
      mode: z.enum(['reps', 'time']),
      sets: z.number().int().min(1),
      rep_min: nInt,
      rep_max: nInt,
      seconds: nInt,
      rest_s: z.number().int().min(0),
      per_side: z.boolean(),
      superset_group: nText,
      increment_kg: nNum,
      optional: z.boolean(),
      notes: nText,
      ...deletedAt,
    },
    required: ['routine_id', 'position', 'exercise', 'sets'],
    refs: { routine_id: 'lift_routines' },
    naturalKey: ['routine_id', 'position'],
    pushable: true,
  },
  lifting_sessions: {
    fields: {
      date,
      block: nInt,
      week: nInt,
      session_type: text.min(1),
      duration_min: z.number().int().positive().nullable(),
      perceived_effort: z.number().int().min(1).max(10).nullable(),
      notes: nText,
      source: z.enum(['strava', 'polar', 'telegram', 'manual', 'app']),
      started_at: instant.nullable(),
      ended_at: instant.nullable(),
      routine_id: uuid.nullable(),
      planned_session_id: uuid.nullable(),
      knee_check: z.enum(['fine', 'sore', 'pain']).nullable(),
      ...deletedAt,
    },
    required: ['date', 'session_type'],
    refs: { routine_id: 'lift_routines' },
    pushable: true,
  },
  lifting_exercises: {
    fields: {
      session_id: uuid,
      exercise: text.min(1),
      exercise_order: z.number().int().min(0),
      notes: nText,
      routine_exercise_id: uuid.nullable(),
      skipped: z.boolean(),
      swapped_from: nText,
      ...deletedAt,
    },
    required: ['session_id', 'exercise', 'exercise_order'],
    refs: {
      session_id: 'lifting_sessions',
      routine_exercise_id: 'lift_routine_exercises',
    },
    naturalKey: ['session_id', 'exercise_order'],
    pushable: true,
  },
  lifting_sets: {
    fields: {
      exercise_id: uuid,
      set_number: z.number().int().min(1),
      reps: z.number().int().min(0).nullable(),
      weight_kg: z.number().min(0).nullable(),
      rpe: z.number().min(0).max(10).nullable(),
      // Actual rest after this set, before the next one started (not the
      // prescription); null on the last set of an exercise.
      rest_s: z.number().int().min(0).nullable(),
      is_warmup: z.boolean(),
      is_failure: z.boolean(),
      notes: nText,
      started_at: instant.nullable(),
      completed_at: instant.nullable(),
      duration_s: z.number().int().min(0).nullable(),
      duration_other_side_s: z.number().int().min(0).nullable(),
      target_reps: z.number().int().min(0).nullable(),
      target_weight_kg: z.number().min(0).nullable(),
      hint_weight_kg: z.number().min(0).nullable(),
      hint_reps: z.number().int().min(0).nullable(),
      ...deletedAt,
    },
    required: ['exercise_id', 'set_number'],
    refs: { exercise_id: 'lifting_exercises' },
    naturalKey: ['exercise_id', 'set_number'],
    pushable: true,
  },
} satisfies Record<string, SyncTable>;

export type SyncTableName = keyof typeof SYNC_TABLES;

export const SYNC_TABLE_NAMES = Object.keys(SYNC_TABLES) as SyncTableName[];

export function isSyncTable(name: string): name is SyncTableName {
  return Object.prototype.hasOwnProperty.call(SYNC_TABLES, name);
}

export function syncTable(name: SyncTableName): SyncTable {
  return SYNC_TABLES[name] as SyncTable;
}
