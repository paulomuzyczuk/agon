import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { closeReadPool } from '@/services/mcp/readonlyDb';
import { askLeonidas, type CoachDeps } from '@/services/coach';
import { decideProposal, ProposalError } from '@/services/coachProposals';
import { FakeCompletionClient } from '@/services/llm';
import { upsertPlannedSession } from '@/services/plannedSessions';
import { upsertAdjustment } from '@/services/sessionAdjustments';
import { logInjury } from '@/services/injuries';
import type { ModelProbes } from '@/services/coachModels';
import type { PlannedSessionSpec } from '@/lib/training/trainingProgram';
import { POST as decidePost } from '@/app/api/coach/proposals/[id]/route';

// Integration lane (agon_test). MZY-663: plan proposals from Leonidas. Every model is a
// fake; no network. Sessions sit in 2099 so they cannot collide with real program rows,
// and the request names 2099-01-04 as the athlete's "today".

const TODAY = '2099-01-04';
const RUN_KEY = 'zz-coach:2099-01-06:run';
const LIFT_KEY = 'zz-coach:2099-01-08:lift';
const LOCAL = 'ollama/zz-local';
const REMOTE = 'anthropic/zz-remote';
const probes: ModelProbes = {
  ollamaModels: async () => ['zz-local'],
  hasApiKey: () => true,
  claudeCliInstalled: async () => true,
};
const excerpts = [
  {
    page: 'zz/deload',
    text: 'In a hold-back week cut the long run to 12 km and keep the lifts.',
    sources: [
      {
        work: 'zz-book',
        authors: 'Zz & Yy',
        year: 2001,
        title: 'The Zz Book of Training',
        pages: ['12-14'],
      },
    ],
  },
];
const proposal = {
  session: 'S1',
  date: null,
  targetDistanceKm: 12,
  note: null,
  reason: 'The sources suggest a shorter long run in a hold-back week.',
  sources: ['E1'],
};
const answer = {
  answer: 'Cut the long run to 12 km. Nothing changes until you tap Apply.',
  sources: ['E1'],
  proposal,
};

const spec = (
  planKey: string,
  dateISO: string,
  kind: 'run' | 'lift',
  km: number | null,
): PlannedSessionSpec => ({
  planKey,
  dateISO,
  block: 3,
  week: 1,
  sessionKind: kind,
  description: kind === 'run' ? 'zz Long run' : 'zz Lower body',
  targetDistanceKm: km,
  targetHrCap: null,
  targetSessionType: null,
});

function deps(
  over: Partial<CoachDeps> & { client?: FakeCompletionClient } = {},
): CoachDeps & { inputs: string[]; calls: string[] } {
  const inputs: string[] = [];
  const calls: string[] = [];
  const fallback = new FakeCompletionClient((r) => {
    inputs.push(r.input);
    return answer;
  });
  return {
    env: { AGON_COACH_MODELS: `${LOCAL};${REMOTE}` },
    probes,
    loaders: { vault: async () => excerpts },
    clientFor: (e) => {
      calls.push(e.id);
      return over.client ?? fallback;
    },
    ...over,
    inputs,
    calls,
  };
}

const sessionId = async (key: string) =>
  (
    await query<{ id: string }>(
      `SELECT id FROM public.planned_sessions WHERE plan_key = $1`,
      [key],
    )
  ).rows[0]!.id;
const adjustment = async (key: string) => {
  const row = (
    await query<{
      target_distance_km: string | null;
      note: string | null;
      source: string;
      date: string | null;
    }>(
      `SELECT a.target_distance_km, a.note, a.source, to_char(a.date, 'YYYY-MM-DD') AS date FROM public.session_adjustments a
         JOIN public.planned_sessions p ON p.id = a.planned_session_id WHERE p.plan_key = $1 AND a.deleted_at IS NULL`,
      [key],
    )
  ).rows[0];
  // NUMERIC arrives as a string with its scale ('12.00'): compare numbers.
  return row
    ? {
        ...row,
        target_distance_km:
          row.target_distance_km === null
            ? null
            : Number(row.target_distance_km),
      }
    : null;
};

async function propose(
  over: Partial<CoachDeps> & { client?: FakeCompletionClient } = {},
  ask = 'zz-Should I cut my long run?',
  modelId = LOCAL,
) {
  const d = deps(over);
  const r = await askLeonidas({ question: ask, modelId, date: TODAY }, d);
  const reply = r.messages.find((m) => m.role === 'assistant')!;
  return { d, r, reply };
}

const wipe = async () => {
  await query(`DELETE FROM public.coach_threads WHERE title LIKE 'zz-%'`);
  await query(
    `DELETE FROM public.session_adjustments WHERE planned_session_id IN (SELECT id FROM public.planned_sessions WHERE plan_key LIKE 'zz-coach:%')`,
  );
  await query(
    `DELETE FROM public.planned_sessions WHERE plan_key LIKE 'zz-coach:%'`,
  );
  await query(`DELETE FROM public.illnesses WHERE notes LIKE 'zz-%'`);
  await query(`DELETE FROM public.injuries WHERE description LIKE 'zz-%'`);
};
beforeAll(async () => {
  loadEnv();
  await wipe();
});
beforeEach(async () => {
  await wipe();
  await upsertPlannedSession(spec(RUN_KEY, '2099-01-06', 'run', 20));
  await upsertPlannedSession(spec(LIFT_KEY, '2099-01-08', 'lift', null));
});
afterAll(async () => {
  await wipe();
  await closeReadPool();
  await closeDbPool();
});

describe('a proposal', () => {
  it('is stored as pending and changes nothing in the plan', async () => {
    const { reply } = await propose();
    expect(reply.proposal).toMatchObject({
      status: 'pending',
      proposal: {
        from: { targetDistanceKm: 20 },
        to: { targetDistanceKm: 12 },
        sources: ['Zz & Yy (2001), The Zz Book of Training, pp. 12-14'],
        conflict: null,
      },
    });
    expect(await adjustment(RUN_KEY)).toBeNull();
  });

  it('shows the model the plan with refs and the athlete data, and nothing that is free text', async () => {
    await query(
      `INSERT INTO public.illnesses (onset_date, kind, severity, status, symptoms, notes) VALUES ('2099-01-02', 'flu', 3, 'active', '{zz-cough}', 'zz-private illness note')`,
    );
    await logInjury({
      onsetDate: '2099-01-01',
      bodyPart: 'zz knee',
      description: 'zz-private injury text',
      severity: 2,
    });
    const { d } = await propose();
    const input = d.inputs[0]!;
    expect(input).toContain('S1 | Tue 2099-01-06 | run | zz Long run | 20 km');
    expect(input).toContain(
      'S2 | Thu 2099-01-08 | lift | zz Lower body | no distance target',
    );
    expect(input).toContain('flu since 2099-01-02 (active, severity 3)');
    expect(input).toContain('zz knee since 2099-01-01');
    expect(input).not.toContain('zz-private');
    expect(input).not.toContain('zz-cough');
  });

  it('carries the conflict note, written by the server, when an illness is open and the change does not lower the load', async () => {
    await query(
      `INSERT INTO public.illnesses (onset_date, kind, severity, status, notes) VALUES ('2099-01-02', 'flu', 3, 'active', 'zz-x')`,
    );
    const move = new FakeCompletionClient(() => ({
      ...answer,
      proposal: {
        ...proposal,
        targetDistanceKm: null,
        date: '2099-01-07',
        reason: 'Move it a day for the flu.',
      },
    }));
    const { reply } = await propose({ client: move });
    expect(reply.proposal?.proposal.conflict).toContain('flu since 2099-01-02');
    expect(reply.proposal?.proposal.conflict).toContain(
      'does not lower the load',
    );
  });

  it('is dropped, with the reason, when the model names a session it was not shown', async () => {
    const bad = new FakeCompletionClient(() => ({
      ...answer,
      proposal: { ...proposal, session: 'S7' },
    }));
    const { reply } = await propose({ client: bad });
    expect(reply.proposal).toBeNull();
    expect(reply.content).toContain(
      'No suggestion attached: session S7 is not in the plan it was shown',
    );
    const { rows } = await query(
      `SELECT 1 FROM public.coach_proposals WHERE message_id = $1`,
      [reply.id],
    );
    expect(rows).toHaveLength(0);
  });

  it('is dropped, with the answer withheld, when the answer uses a number nobody gave', async () => {
    const bad = new FakeCompletionClient(() => ({
      ...answer,
      answer: 'Cut it to 14 km.',
    }));
    const { reply } = await propose({ client: bad });
    expect(reply.outcome).toBe('withheld');
    expect(reply.proposal).toBeNull();
  });

  it('is only ever written by a remote model that was picked, and the same confirm step applies', async () => {
    const { d, reply } = await propose(
      {},
      'zz-Should I cut my long run?',
      REMOTE,
    );
    expect(d.calls).toEqual([REMOTE]);
    expect(reply).toMatchObject({
      remote: true,
      proposal: { status: 'pending' },
    });
    expect(await adjustment(RUN_KEY)).toBeNull();
  });
});

describe('Apply', () => {
  it('writes the change through session_adjustments, as a manual edit, and the plan reads it back', async () => {
    const { reply } = await propose();
    const done = await decideProposal(reply.proposal!.id, 'apply');
    expect(done.status).toBe('applied');
    expect(await adjustment(RUN_KEY)).toMatchObject({
      target_distance_km: 12,
      source: 'manual',
    });
    const { rows } = await query<{ km: string }>(
      `SELECT COALESCE(a.target_distance_km, p.target_distance_km) AS km FROM public.planned_sessions p
         LEFT JOIN public.session_adjustments a ON a.planned_session_id = p.id AND a.deleted_at IS NULL WHERE p.plan_key = $1`,
      [RUN_KEY],
    );
    expect(Number(rows[0]!.km)).toBe(12);
  });

  it('is replay-safe: a second tap, and two taps at once, write once', async () => {
    const { reply } = await propose();
    const id = reply.proposal!.id;
    const both = await Promise.all([
      decideProposal(id, 'apply'),
      decideProposal(id, 'apply'),
    ]);
    expect(both.map((b) => b.status)).toEqual(['applied', 'applied']);
    // The athlete then edits the session by hand; a late retry must not undo that.
    await upsertAdjustment(
      await sessionId(RUN_KEY),
      { targetDistanceKm: 11 },
      'manual',
    );
    expect((await decideProposal(id, 'apply')).status).toBe('applied');
    expect(await adjustment(RUN_KEY)).toMatchObject({ target_distance_km: 11 });
  });

  it("adds a note after the athlete's own note, once", async () => {
    await upsertAdjustment(
      await sessionId(RUN_KEY),
      { note: 'zz mine' },
      'manual',
    );
    const withNote = new FakeCompletionClient(() => ({
      ...answer,
      proposal: {
        ...proposal,
        targetDistanceKm: null,
        note: 'Hold-back week',
        reason: 'A hold-back week fits here.',
      },
    }));
    const { reply } = await propose({ client: withNote });
    await decideProposal(reply.proposal!.id, 'apply');
    await decideProposal(reply.proposal!.id, 'apply');
    expect((await adjustment(RUN_KEY))?.note).toBe('zz mine · Hold-back week');
  });

  it('goes stale, writing nothing, when the session changed after the card was made', async () => {
    const { reply } = await propose();
    await upsertAdjustment(
      await sessionId(RUN_KEY),
      { targetDistanceKm: 15 },
      'manual',
    );
    await expect(
      decideProposal(reply.proposal!.id, 'apply'),
    ).rejects.toMatchObject({ status: 409 });
    expect(await adjustment(RUN_KEY)).toMatchObject({ target_distance_km: 15 });
    const { rows } = await query<{ status: string }>(
      `SELECT status FROM public.coach_proposals WHERE id = $1`,
      [reply.proposal!.id],
    );
    expect(rows[0]!.status).toBe('stale');
  });
});

describe('Rest (MZY-665)', () => {
  const restAnswer = (note: string | null = 'model words') =>
    new FakeCompletionClient(() => ({
      ...answer,
      answer: 'Rest instead. Nothing changes until you tap Apply.',
      proposal: {
        ...proposal,
        targetDistanceKm: null,
        date: '2099-01-09',
        rest: true,
        note,
        reason: 'The vault suggests resting after a hold-back signal.',
      },
    }));

  it('moves the session off its day with a server-written note, once, and the plan reads it back', async () => {
    const { reply } = await propose({ client: restAnswer() });
    expect(await adjustment(RUN_KEY)).toBeNull();
    const id = reply.proposal!.id;
    await decideProposal(id, 'apply');
    await decideProposal(id, 'apply');
    const adj = await adjustment(RUN_KEY);
    expect(adj).toMatchObject({ source: 'manual' });
    expect(adj!.date).toBe('2099-01-09');
    expect(adj!.note).toBe(
      'Rest: moved off 2099-01-06 on a Leonidas proposal.',
    );
    expect(adj!.note).not.toContain('model words');
  });

  it('goes stale, writing nothing, when the session moved after the card was made', async () => {
    const { reply } = await propose({ client: restAnswer(null) });
    await upsertAdjustment(
      await sessionId(RUN_KEY),
      { date: '2099-01-07' },
      'manual',
    );
    await expect(
      decideProposal(reply.proposal!.id, 'apply'),
    ).rejects.toMatchObject({ status: 409 });
    expect((await adjustment(RUN_KEY))?.note ?? null).toBeNull();
  });
});

describe('Not now', () => {
  it('discards the proposal without writing, is repeatable, and cannot be applied afterwards', async () => {
    const { reply } = await propose();
    const id = reply.proposal!.id;
    expect((await decideProposal(id, 'dismiss')).status).toBe('dismissed');
    expect((await decideProposal(id, 'dismiss')).status).toBe('dismissed');
    await expect(decideProposal(id, 'apply')).rejects.toBeInstanceOf(
      ProposalError,
    );
    expect(await adjustment(RUN_KEY)).toBeNull();
  });
});

describe('POST /api/coach/proposals/:id', () => {
  const post = (id: string, body: unknown) =>
    decidePost(
      new Request('http://x', { method: 'POST', body: JSON.stringify(body) }),
      { params: Promise.resolve({ id }) },
    );

  it('rejects a bad id, a bad action and an unknown proposal, and applies a real one', async () => {
    expect((await post('nope', { action: 'apply' })).status).toBe(400);
    const { reply } = await propose();
    const id = reply.proposal!.id;
    expect((await post(id, { action: 'delete' })).status).toBe(400);
    expect(
      (await post('00000000-0000-4000-8000-000000000000', { action: 'apply' }))
        .status,
    ).toBe(404);
    const ok = await post(id, { action: 'apply' });
    expect(ok.status).toBe(200);
    expect((await ok.json()).proposal.status).toBe('applied');
  });
});

describe('the table', () => {
  it('is hidden from the read-only roles', async () => {
    const { rows } = await query<{ r: string }>(
      `SELECT rolname AS r FROM pg_roles WHERE rolname IN ('mcp_reader','dbt_writer','lightdash_reader')
        AND has_table_privilege(rolname, 'public.coach_proposals', 'SELECT')`,
    );
    expect(rows).toEqual([]);
  });
});
