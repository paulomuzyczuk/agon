import {
  completionConfigFor,
  listModels,
  type ModelProbes,
} from '@/services/coachModels';
import { parseModelId } from '@/lib/coachModels';

const probes = (over: Partial<ModelProbes> = {}): ModelProbes => ({
  ollamaModels: async () => ['zz-local:7b'],
  hasApiKey: () => true,
  claudeCliInstalled: async () => true,
  ...over,
});
const env = (list: string) => ({
  AGON_COACH_MODELS: list,
  AGON_LLM_BASE_URL: 'http://zz-ollama:11434',
});

describe('listModels', () => {
  it('marks local and remote, available and the local default', async () => {
    const { models } = await listModels(
      env('ollama/zz-local:7b;anthropic/zz-remote'),
      probes(),
    );
    expect(
      models.map((m) => [m.id, m.remote, m.available, m.isDefault]),
    ).toEqual([
      ['ollama/zz-local:7b', false, true, true],
      ['anthropic/zz-remote', true, true, false],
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
  it('disables a hosted model without a key, and the CLI when it is not installed', async () => {
    const { models } = await listModels(
      env('anthropic/zz-r;claude-cli/zz-c'),
      probes({ hasApiKey: () => false, claudeCliInstalled: async () => false }),
    );
    expect(models.map((m) => m.reason)).toEqual([
      'no API key configured on the server',
      'the claude CLI is not installed on the server',
    ]);
  });
  it('asks Ollama once however many local models are listed, and not at all with none', async () => {
    const spy = jest.fn(async () => ['zz-a', 'zz-b']);
    await listModels(
      env('ollama/zz-a;ollama/zz-b'),
      probes({ ollamaModels: spy }),
    );
    expect(spy).toHaveBeenCalledTimes(1);
    const none = jest.fn(async () => null);
    await listModels(env('anthropic/zz-r'), probes({ ollamaModels: none }));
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
    AGON_LLM_CLAUDE_BIN: 'zz-claude',
  };
  it('gives each credential only to its own provider', () => {
    expect(completionConfigFor(parseModelId('ollama/zz-a')!, e)).toEqual({
      provider: 'ollama',
      model: 'zz-a',
      baseUrl: 'http://zz-ollama:11434',
    });
    // The Ollama URL must never reach the hosted adapter, where baseUrl means a gateway.
    expect(completionConfigFor(parseModelId('anthropic/zz-r')!, e)).toEqual({
      provider: 'anthropic',
      model: 'zz-r',
      apiKey: 'zz-key',
    });
    expect(completionConfigFor(parseModelId('claude-cli/zz-c')!, e)).toEqual({
      provider: 'claude-cli',
      model: 'zz-c',
      claudeBin: 'zz-claude',
    });
  });
});
