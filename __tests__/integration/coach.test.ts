import { loadEnv } from '@/scripts/loadEnv';
import { query, closeDbPool } from '@/services/db';
import { closeReadPool } from '@/services/mcp/readonlyDb';
import { askLeonidas, CoachError, type CoachDeps } from '@/services/coach';
import {
  deleteThread,
  getMessages,
  listThreads,
  remoteAnswersThisMonth,
} from '@/services/coachStore';
import { FakeCompletionClient } from '@/services/llm';
import { usageThisMonth } from '@/services/coachUsage';
import {
  ClaudeHostError,
  ClaudeUsageLimitError,
} from '@/services/llm/adapters/claudeCliCompletion';
import type { ModelProbes } from '@/services/coachModels';
import {
  GET as threadGet,
  DELETE as threadDelete,
} from '@/app/api/coach/threads/[id]/route';
import { POST as messagePost } from '@/app/api/coach/messages/route';

// Integration lane (agon_test). MZY-661: the coaching chat. Every model is a fake;
// no network, no Ollama, no remote call. Fictional vault excerpts and models (zz-).

const LOCAL = 'ollama/zz-local';
const REMOTE = 'claude-cli/zz-remote';
const probes: ModelProbes = {
  ollamaModels: async () => ['zz-local'],
  claudeUnavailableReason: async () => null,
};
const excerpts = [
  {
    page: 'zz/pacing',
    text: 'Easy runs stay below 80 percent of the cap.',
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
const good = {
  answer: 'Keep easy runs below 80 percent of the cap.',
  sources: ['E1', 'E9'],
};

function deps(
  over: Partial<CoachDeps> & {
    responses?: Record<string, FakeCompletionClient>;
  } = {},
): CoachDeps & { calls: string[] } {
  const calls: string[] = [];
  const clients: Record<string, FakeCompletionClient> = over.responses ?? {};
  return {
    env: { AGON_COACH_MODELS: `${LOCAL};${REMOTE}` },
    probes,
    loaders: { vault: async () => excerpts },
    clientFor: (e) => {
      calls.push(e.id);
      return clients[e.id] ?? new FakeCompletionClient(() => good);
    },
    ...over,
    calls,
  };
}

const wipe = async () => {
  await query(`DELETE FROM public.coach_threads WHERE title LIKE 'zz-%'`);
};
beforeAll(async () => {
  loadEnv();
  await wipe();
});
afterAll(async () => {
  await wipe();
  await closeReadPool();
  await closeDbPool();
});

const ask = (
  question: string,
  modelId: string,
  d: CoachDeps,
  threadId?: string,
) => askLeonidas({ question, modelId, threadId }, d);

describe('askLeonidas', () => {
  it('answers with the picked local model, records who wrote it and keeps only sent pages as citations', async () => {
    const d = deps();
    const r = await ask('zz-How hard should easy runs be?', LOCAL, d);
    expect(d.calls).toEqual([LOCAL]);
    const [q, a] = r.messages;
    expect(q).toMatchObject({
      role: 'user',
      content: 'zz-How hard should easy runs be?',
    });
    expect(a).toMatchObject({
      role: 'assistant',
      outcome: 'answered',
      modelProvider: 'ollama',
      modelId: 'zz-local',
      remote: false,
      content: good.answer,
      sources: ['Zz & Yy (2001), The Zz Book of Training, pp. 12-14'], // the invented id is dropped
    });
    expect((await listThreads()).some((t) => t.id === r.threadId)).toBe(true);
  });

  it('continues a thread and sends the earlier turns to the model', async () => {
    const first = await ask('zz-First question here', LOCAL, deps());
    const client = new FakeCompletionClient(() => good);
    const second = await ask(
      'zz-And on a bike?',
      LOCAL,
      deps({ responses: { [LOCAL]: client } }),
      first.threadId,
    );
    expect(second.messages).toHaveLength(4);
    expect(client.calls[0]!.input).toContain('Athlete: zz-First question here');
  });

  it('never falls back to a remote model when the local one fails', async () => {
    const failing = new FakeCompletionClient(() => {
      throw new Error('ollama completion: request failed (500)');
    });
    const remote = new FakeCompletionClient(() => good);
    const d = deps({ responses: { [LOCAL]: failing, [REMOTE]: remote } });
    const err = await ask('zz-Will it fall back?', LOCAL, d).catch((e) => e);
    expect(err).toBeInstanceOf(CoachError);
    expect(err.status).toBe(503);
    expect(d.calls).toEqual([LOCAL]);
    expect(remote.calls).toHaveLength(0);
    const msgs = await getMessages(err.threadId);
    expect(msgs.at(-1)).toMatchObject({
      outcome: 'failed',
      modelId: 'zz-local',
      remote: false,
    });
  });

  it('calls a remote model only when it is named, and counts the attempt even when it fails', async () => {
    const before = await remoteAnswersThisMonth();
    const failing = new FakeCompletionClient(() => {
      throw new Error('fetch failed');
    });
    const d = deps({ responses: { [REMOTE]: failing } });
    await expect(ask('zz-Remote on purpose', REMOTE, d)).rejects.toMatchObject({
      status: 503,
    });
    expect(d.calls).toEqual([REMOTE]);
    expect(await remoteAnswersThisMonth()).toBe(before + 1);
    const ok = await ask('zz-Remote answer', REMOTE, deps());
    expect(ok.messages.at(-1)).toMatchObject({
      remote: true,
      modelProvider: 'claude-cli',
      outcome: 'answered',
    });
    expect(await remoteAnswersThisMonth()).toBe(before + 2);
  });

  it('stops a remote model at the monthly cap, but not a local one', async () => {
    const used = await remoteAnswersThisMonth();
    const d = deps({ remoteCap: used });
    await expect(ask('zz-Over the cap', REMOTE, d)).rejects.toMatchObject({
      status: 429,
    });
    expect(d.calls).toEqual([]);
    await expect(ask('zz-Local is free', LOCAL, d)).resolves.toBeDefined();
  });

  it('shows the Claude usage limit as a 429, calls the model once, and never reroutes or retries', async () => {
    const limited = new FakeCompletionClient(() => {
      throw new ClaudeUsageLimitError(1798804800);
    });
    const local = new FakeCompletionClient(() => good);
    const d = deps({ responses: { [REMOTE]: limited, [LOCAL]: local } });
    const err = await ask('zz-Past the limit', REMOTE, d).catch((e) => e);
    expect(err).toMatchObject({
      status: 429,
      message: 'Claude usage limit reached until 2027-01-01 12:00 UTC',
    });
    expect(limited.calls).toHaveLength(1);
    expect(local.calls).toHaveLength(0);
    expect(d.calls).toEqual([REMOTE]);
    expect((await getMessages(err.threadId)).at(-1)).toMatchObject({
      outcome: 'failed',
      remote: true,
    });
  });

  it('refuses at send time when the login lapsed after the picker loaded, without calling the model', async () => {
    const d = deps();
    await expect(
      ask('zz-Listed while signed in', REMOTE, d),
    ).resolves.toBeDefined();
    let signedIn = true;
    const lapsing = deps({
      probes: {
        ...probes,
        claudeUnavailableReason: async () =>
          signedIn ? null : 'not signed in with a Claude subscription',
      },
    });
    signedIn = false; // the listing is read again inside the send
    await expect(ask('zz-Lapsed', REMOTE, lapsing)).rejects.toMatchObject({
      status: 409,
    });
    expect(lapsing.calls).toEqual([]);
  });

  it('reports a host that signed out mid-call as not signed in, still without a retry', async () => {
    const out = new FakeCompletionClient(() => {
      throw new ClaudeHostError('not_subscription', 'not_subscription');
    });
    const d = deps({ responses: { [REMOTE]: out } });
    await expect(ask('zz-Mid call', REMOTE, d)).rejects.toMatchObject({
      status: 409,
      message: 'not signed in with a Claude subscription',
    });
    expect(out.calls).toHaveLength(1);
  });

  it('never calls a Claude model unless it is the one picked', async () => {
    const remote = new FakeCompletionClient(() => good);
    const d = deps({ responses: { [REMOTE]: remote } });
    await ask('zz-Local only', LOCAL, d);
    await ask('zz-Local again', LOCAL, d);
    expect(remote.calls).toHaveLength(0);
    expect(d.calls).toEqual([LOCAL, LOCAL]);
  });

  it('refuses a model that is unavailable or unknown without calling anything', async () => {
    const d = deps({
      probes: {
        ...probes,
        claudeUnavailableReason: async () =>
          'not signed in with a Claude subscription',
      },
    });
    await expect(ask('zz-Logged out', REMOTE, d)).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining(
        'not signed in with a Claude subscription',
      ),
    });
    await expect(
      ask('zz-Unknown model', 'ollama/zz-other', d),
    ).rejects.toMatchObject({ status: 400 });
    expect(d.calls).toEqual([]);
  });

  it('says it has no reliable source, and calls no model, when no excerpt matches', async () => {
    const before = await remoteAnswersThisMonth();
    const d = deps({ loaders: { vault: async () => [] } });
    const r = await ask('zz-Something nobody wrote about', REMOTE, d);
    expect(d.calls).toEqual([]);
    expect(r.messages.at(-1)).toMatchObject({
      outcome: 'vault_empty',
      modelId: null,
      remote: null,
      content: expect.stringContaining(
        "I can't find a reliable source for this",
      ),
    });
    expect(await remoteAnswersThisMonth()).toBe(before); // asking for a remote model with nothing to say costs nothing
  });

  it('treats an excerpt with no recorded source as no excerpt: no model is called (strict)', async () => {
    const before = await remoteAnswersThisMonth();
    const d = deps({
      loaders: {
        vault: async () => [
          {
            page: 'zz/own-note',
            text: 'A claim the athlete wrote themselves.',
            sources: [],
          },
          { page: 'zz/old', text: 'A claim with no source field at all.' },
        ],
      },
    });
    const r = await ask('zz-Something only an own note covers', REMOTE, d);
    expect(d.calls).toEqual([]);
    expect(r.messages.at(-1)).toMatchObject({
      outcome: 'vault_empty',
      modelId: null,
    });
    expect(await remoteAnswersThisMonth()).toBe(before);
  });

  it('sends the excerpt by id and never the page name or a bibliographic detail', async () => {
    const inputs: string[] = [];
    const spy = new FakeCompletionClient((r) => {
      inputs.push(r.input);
      return good;
    });
    await ask(
      'zz-How hard are easy runs?',
      LOCAL,
      deps({ responses: { [LOCAL]: spy } }),
    );
    expect(inputs[0]).toContain('[E1] Easy runs stay below 80 percent');
    expect(inputs[0]).not.toContain('zz/pacing');
    expect(inputs[0]).not.toContain('Zz Book');
    expect(inputs[0]).not.toContain('Zz & Yy');
  });

  it('withholds an answer whose numbers are not in your data, what you wrote or the sources', async () => {
    const invented = new FakeCompletionClient(() => ({
      answer: 'Run 12 times at 77 percent.',
      sources: ['E1'],
    }));
    const r = await ask(
      'zz-Give me numbers',
      LOCAL,
      deps({ responses: { [LOCAL]: invented } }),
    );
    expect(r.messages.at(-1)).toMatchObject({
      outcome: 'withheld',
      sources: [],
    });
    expect(r.messages.at(-1)!.content).toContain('(12, 77)');
    expect(r.messages.at(-1)!.content).toContain(
      'not in your data, what you wrote or the sources',
    );
    expect(r.messages.at(-1)!.content).not.toContain('Run 12 times');
  });

  it('rejects an answer that is not the agreed JSON as a 502, stored as failed', async () => {
    const bad = new FakeCompletionClient(() => ({ nope: true }));
    const err = await ask(
      'zz-Bad output',
      LOCAL,
      deps({ responses: { [LOCAL]: bad } }),
    ).catch((e) => e);
    expect(err.status).toBe(502);
  });

  it('answers 404 for a thread that does not exist', async () => {
    await expect(
      ask(
        'zz-Ghost thread',
        LOCAL,
        deps(),
        '6f1c1a8e-1f3c-4a0e-9b8e-2d0d6f0f0a11',
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('token usage log (MZY-764)', () => {
  const counts = (n: number) => ({
    inputTokens: n,
    outputTokens: n * 2,
    cacheReadTokens: n * 100,
    cacheCreationTokens: n * 10,
  });
  const usageRows = (threadId: string) =>
    query<Record<string, unknown>>(
      `SELECT u.* FROM public.coach_usage u
         JOIN public.coach_messages m ON m.id = u.message_id
        WHERE m.thread_id = $1 ORDER BY u.created_at`,
      [threadId],
    );
  const total = async (model: string) =>
    (await usageThisMonth()).models.find((m) => m.model === model);
  // The totals are the month's, shared with whatever else is in agon_test: compare before and after.
  const clear = () =>
    query(`DELETE FROM public.coach_usage WHERE model_id LIKE 'zz-%'`);
  beforeEach(clear);
  afterAll(clear);

  it('stores the reported counts, the model and the outcome of an answer, and nothing from the text', async () => {
    const client = new FakeCompletionClient(() => good, counts(3));
    const r = await ask(
      'zz-Usage stored?',
      REMOTE,
      deps({ responses: { [REMOTE]: client } }),
    );
    const { rows } = await usageRows(r.threadId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      model_provider: 'claude-cli',
      model_id: 'zz-remote',
      remote: true,
      outcome: 'answered',
      input_tokens: '3',
      output_tokens: '6',
      cache_read_tokens: '300',
      cache_creation_tokens: '30',
    });
    // Numbers, ids and the outcome: no column can hold the question, an excerpt or the answer.
    expect(JSON.stringify(rows[0])).not.toMatch(/zz-Usage|easy runs|zz-book/i);
    expect(Object.keys(rows[0]!).sort()).toEqual(
      [
        'cache_creation_tokens',
        'cache_read_tokens',
        'created_at',
        'duration_ms',
        'id',
        'input_tokens',
        'message_id',
        'model_id',
        'model_provider',
        'outcome',
        'output_tokens',
        'remote',
      ].sort(),
    );
  });

  it('stores a local answer flagged local, with the counts the local model reported', async () => {
    const r = await ask(
      'zz-Local usage',
      LOCAL,
      deps({
        responses: { [LOCAL]: new FakeCompletionClient(() => good, counts(1)) },
      }),
    );
    expect((await usageRows(r.threadId)).rows[0]).toMatchObject({
      remote: false,
      model_provider: 'ollama',
      outcome: 'answered',
    });
  });

  it('stores unknown (NULL), not zero, when the model reported nothing', async () => {
    const r = await ask('zz-No counts', REMOTE, deps());
    const row = (await usageRows(r.threadId)).rows[0]!;
    expect(row).toMatchObject({ outcome: 'answered', input_tokens: null });
    expect(row.output_tokens).toBeNull();
  });

  it('stores no counts for a failed answer, and does not count it as reported', async () => {
    const failing = new FakeCompletionClient(() => {
      throw new ClaudeUsageLimitError();
    });
    const err = await ask(
      'zz-Fails',
      REMOTE,
      deps({ responses: { [REMOTE]: failing } }),
    ).catch((e) => e);
    const row = (await usageRows(err.threadId)).rows[0]!;
    expect(row).toMatchObject({ outcome: 'failed', input_tokens: null });
    const t = await total('zz-remote');
    expect(t).toMatchObject({ answers: 1, counted: 0, inputTokens: 0 });
  });

  it('keeps the tokens of a reply our schema rejected: they were used', async () => {
    const bad = new FakeCompletionClient(() => ({ nope: true }), counts(2));
    const err = await ask(
      'zz-Rejected shape',
      REMOTE,
      deps({ responses: { [REMOTE]: bad } }),
    ).catch((e) => e);
    expect(err.status).toBe(502);
    expect((await usageRows(err.threadId)).rows[0]).toMatchObject({
      outcome: 'failed',
      input_tokens: '2',
    });
  });

  it('records no usage when no model was called (nothing sourced)', async () => {
    const r = await ask(
      'zz-Nothing sourced',
      REMOTE,
      deps({ loaders: { vault: async () => [] } }),
    );
    expect((await usageRows(r.threadId)).rows).toHaveLength(0);
  });

  it('sums the month by model and keeps local apart from remote', async () => {
    const run = (model: string, n: number | null, q: string) =>
      ask(
        q,
        model,
        deps({
          responses: {
            [model]: new FakeCompletionClient(
              () => good,
              n === null ? undefined : counts(n),
            ),
          },
        }),
      );
    await run(REMOTE, 1, 'zz-Sum one');
    await run(REMOTE, 4, 'zz-Sum two');
    await run(REMOTE, null, 'zz-Sum three, nothing reported');
    await run(LOCAL, 5, 'zz-Sum local');
    expect(await total('zz-remote')).toMatchObject({
      remote: true,
      answers: 3,
      counted: 2,
      inputTokens: 5,
      outputTokens: 10,
      cacheReadTokens: 500,
      cacheCreationTokens: 50,
    });
    expect(await total('zz-local')).toMatchObject({
      remote: false,
      answers: 1,
      counted: 1,
      inputTokens: 5,
    });
  });

  it('counts only this month', async () => {
    const r = await ask(
      'zz-Last month',
      REMOTE,
      deps({
        responses: {
          [REMOTE]: new FakeCompletionClient(() => good, counts(9)),
        },
      }),
    );
    await query(
      `UPDATE public.coach_usage SET created_at = date_trunc('month', now()) - interval '1 day'
        WHERE message_id IN (SELECT id FROM public.coach_messages WHERE thread_id = $1)`,
      [r.threadId],
    );
    expect(await total('zz-remote')).toBeUndefined();
  });

  it('keeps the numbers when the thread is deleted', async () => {
    const r = await ask(
      'zz-Delete me',
      REMOTE,
      deps({
        responses: {
          [REMOTE]: new FakeCompletionClient(() => good, counts(7)),
        },
      }),
    );
    await deleteThread(r.threadId);
    expect(await total('zz-remote')).toMatchObject({
      answers: 1,
      inputTokens: 7,
    });
  });

  it('does not let a usage-write failure lose the answer', async () => {
    // A model id longer than nothing is fine; force the failure with a rejecting outcome-less check instead:
    // drop the constraint's column by renaming it for the duration of the call.
    await query(
      `ALTER TABLE public.coach_usage RENAME COLUMN input_tokens TO input_tokens_x`,
    );
    try {
      const r = await ask(
        'zz-Usage write fails',
        REMOTE,
        deps({
          responses: {
            [REMOTE]: new FakeCompletionClient(() => good, counts(1)),
          },
        }),
      );
      expect(r.messages.at(-1)).toMatchObject({ outcome: 'answered' });
    } finally {
      await query(
        `ALTER TABLE public.coach_usage RENAME COLUMN input_tokens_x TO input_tokens`,
      );
    }
  });
});

describe('thread storage', () => {
  it('closes a reply that stayed pending past the limit as failed', async () => {
    const r = await ask('zz-Stale pending', LOCAL, deps());
    await query(
      `INSERT INTO public.coach_messages (thread_id, role, outcome, model_provider, model_id, remote, created_at)
       VALUES ($1, 'assistant', 'pending', 'ollama', 'zz-local', false, now() - interval '10 minutes')`,
      [r.threadId],
    );
    const stale = (await getMessages(r.threadId)).filter((m) =>
      m.error?.includes('no reply'),
    );
    expect(stale).toHaveLength(1);
    expect(stale[0]).toMatchObject({ outcome: 'failed', modelId: 'zz-local' });
  });

  it('deletes the thread with its messages', async () => {
    const r = await ask('zz-To delete', LOCAL, deps());
    expect(await deleteThread(r.threadId)).toBe(true);
    const n = await query(
      `SELECT 1 FROM public.coach_messages WHERE thread_id = $1`,
      [r.threadId],
    );
    expect(n.rowCount).toBe(0);
    expect(await deleteThread(r.threadId)).toBe(false);
  });

  it('is invisible to the read-only roles', async () => {
    const { rows } = await query<{ role: string; t: string; ok: boolean }>(
      `SELECT r.rolname AS role, t.name AS t, has_table_privilege(r.rolname, 'public.' || t.name, 'SELECT') AS ok
         FROM pg_roles r CROSS JOIN (VALUES ('coach_threads'), ('coach_messages'), ('coach_usage')) AS t(name)
        WHERE r.rolname IN ('mcp_reader', 'dbt_writer', 'lightdash_reader')`,
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => r.ok)).toEqual([]);
  });
});

describe('/api/coach routes', () => {
  const post = (body: unknown) =>
    messagePost(
      new Request('http://localhost/api/coach/messages', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    );
  it('rejects bad bodies with 400 before touching a model', async () => {
    expect((await post({ question: 'zz-no model' })).status).toBe(400);
    expect((await post({ question: 'x', modelId: LOCAL })).status).toBe(400);
    expect(
      (
        await messagePost(
          new Request('http://localhost/x', {
            method: 'POST',
            body: 'not json',
          }),
        )
      ).status,
    ).toBe(400);
  });
  it('rejects a thread id that is not a UUID, and a missing thread, on GET and DELETE', async () => {
    const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
    const req = new Request('http://localhost/x');
    expect((await threadGet(req, ctx("1'; DROP TABLE x"))).status).toBe(400);
    expect((await threadDelete(req, ctx('abc'))).status).toBe(400);
    expect(
      (await threadGet(req, ctx('6f1c1a8e-1f3c-4a0e-9b8e-2d0d6f0f0a11')))
        .status,
    ).toBe(404);
    expect(
      (await threadDelete(req, ctx('6f1c1a8e-1f3c-4a0e-9b8e-2d0d6f0f0a11')))
        .status,
    ).toBe(404);
  });
  it('returns a stored thread', async () => {
    const r = await ask('zz-Route read', LOCAL, deps());
    const res = await threadGet(new Request('http://localhost/x'), {
      params: Promise.resolve({ id: r.threadId }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).messages).toHaveLength(2);
  });
});
