import {
  completionConfigFor,
  listModels,
  type ModelProbes,
} from '@/services/coachModels';
import { parseModelId } from '@/lib/coachModels';

const probes = (over: Partial<ModelProbes> = {}): ModelProbes => ({
  ollamaModels: async () => ['zz-local:7b'],
  claudeUnavailableReason: async () => null,
  ...over,
});
const env = (list: string) => ({
  AGON_COACH_MODELS: list,
  AGON_LLM_BASE_URL: 'http://zz-ollama:11434',
});

describe('listModels', () => {
  it('marks local and remote, available and the local default', async () => {
    const { models } = await listModels(
      env('ollama/zz-local:7b;claude-cli/zz-remote'),
      probes(),
    );
    expect(
      models.map((m) => [m.id, m.remote, m.available, m.isDefault]),
    ).toEqual([
      ['ollama/zz-local:7b', false, true, true],
      ['claude-cli/zz-remote', true, true, false],
    ]);
  });
  it('disables an unreachable Ollama with the reason, and so has no default', async () => {
    const { models } = await listModels(
      env('ollama/zz-local:7b'),
      probes({ ollamaModels: async () => null }),
    );
    expect(models[0]).toMatchObject({ available: false, isDefault: false });
    expect(models[0]!.reason).toBe(
      'Ollama is not reachable at http://zz-ollama:11434',
    );
  });
  it('disables a model that is not pulled, and accepts a bare name for :latest', async () => {
    const r = await listModels(
      env('ollama/zz-other;ollama/zz-bare'),
      probes({ ollamaModels: async () => ['zz-bare:latest'] }),
    );
    expect(r.models[0]!.reason).toMatch(
      /not pulled in Ollama \(ollama pull zz-other\)/,
    );
    expect(r.models[1]!.available).toBe(true);
  });
  it('lists a Claude model only when the host reports a subscription login, with the reason otherwise', async () => {
    const reasons = [
      null,
      'not signed in with a Claude subscription',
      'the Claude host service is not reachable',
    ];
    for (const reason of reasons) {
      const { models } = await listModels(
        env('claude-cli/zz-c'),
        probes({ claudeUnavailableReason: async () => reason }),
      );
      expect(models[0]).toMatchObject({
        available: reason === null,
        reason,
        remote: true,
        usesSubscription: true,
      });
    }
  });
  it('asks the host again on every listing, so a login that lapsed is caught at send time', async () => {
    const spy = jest
      .fn<Promise<string | null>, []>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('not signed in with a Claude subscription');
    const p = probes({ claudeUnavailableReason: spy });
    expect(
      (await listModels(env('claude-cli/zz-c'), p)).models[0]!.available,
    ).toBe(true);
    expect(
      (await listModels(env('claude-cli/zz-c'), p)).models[0]!.available,
    ).toBe(false);
    expect(spy).toHaveBeenCalledTimes(2);
  });
  it('does not offer the metered anthropic provider at all', async () => {
    const r = await listModels(
      env('ollama/zz-local:7b;anthropic/zz-r'),
      probes(),
    );
    expect(r.models.map((m) => m.id)).toEqual(['ollama/zz-local:7b']);
    expect(r.invalid).toEqual(['anthropic/zz-r']);
  });
  it('asks Ollama once however many local models are listed, and not at all with none', async () => {
    const spy = jest.fn(async () => ['zz-a', 'zz-b']);
    await listModels(
      env('ollama/zz-a;ollama/zz-b'),
      probes({ ollamaModels: spy }),
    );
    expect(spy).toHaveBeenCalledTimes(1);
    const none = jest.fn(async () => null);
    await listModels(env('claude-cli/zz-r'), probes({ ollamaModels: none }));
    expect(none).not.toHaveBeenCalled();
  });
  it('reports a malformed entry instead of dropping it silently', async () => {
    expect(
      (await listModels(env('ollama/zz-a;nope'), probes())).invalid,
    ).toEqual(['nope']);
  });
});

describe('completionConfigFor', () => {
  const e = {
    AGON_LLM_BASE_URL: 'http://zz-ollama:11434',
    AGON_LLM_API_KEY: 'zz-key',
    ANTHROPIC_API_KEY: 'zz-anthropic',
    AGON_CLAUDE_HOST_URL: 'http://zz-host:8787',
    AGON_CLAUDE_HOST_SECRET: 'zz-secret',
  };
  it('gives each setting only to its own provider, and no API key to any', () => {
    expect(completionConfigFor(parseModelId('ollama/zz-a')!, e)).toEqual({
      provider: 'ollama',
      model: 'zz-a',
      baseUrl: 'http://zz-ollama:11434',
    });
    // The Ollama URL never reaches the Claude host adapter; no API key reaches it either.
    expect(completionConfigFor(parseModelId('claude-cli/zz-c')!, e)).toEqual({
      provider: 'claude-cli',
      model: 'zz-c',
      claudeHostUrl: 'http://zz-host:8787',
      claudeHostSecret: 'zz-secret',
    });
  });
});
