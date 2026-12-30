import {
  isRemoteProvider,
  parseModelId,
  parseModelList,
  parseRemoteCap,
  withDefault,
} from '@/lib/coachModels';

describe('parseModelId', () => {
  it('splits at the first slash and keeps colons in the model name', () => {
    expect(parseModelId('ollama/qwen2.5:7b')).toEqual({
      id: 'ollama/qwen2.5:7b',
      provider: 'ollama',
      model: 'qwen2.5:7b',
      remote: false,
    });
    expect(parseModelId('ollama/library/zz-model')?.model).toBe(
      'library/zz-model',
    );
  });
  it('marks every provider except ollama as remote', () => {
    expect(isRemoteProvider('ollama')).toBe(false);
    expect(parseModelId('claude-cli/zz-model')?.remote).toBe(true);
    expect(parseModelId('claude-cli/zz-model')?.remote).toBe(true);
  });
  it('rejects an unknown provider, a missing model and a missing provider', () => {
    // The metered API provider is not a Coach entry (MZY-668).
    expect(parseModelId('anthropic/zz')).toBeNull();
    expect(parseModelId('openai/zz')).toBeNull();
    expect(parseModelId('ollama/')).toBeNull();
    expect(parseModelId('/zz')).toBeNull();
    expect(parseModelId('zz')).toBeNull();
  });
});

describe('parseModelList', () => {
  it('reads a semicolon list, drops duplicates and reports invalid entries', () => {
    const r = parseModelList({
      AGON_COACH_MODELS:
        'ollama/zz-a; claude-cli/zz-b ;ollama/zz-a;nope/zz;bad',
    });
    expect(r.entries.map((e) => e.id)).toEqual([
      'ollama/zz-a',
      'claude-cli/zz-b',
    ]);
    expect(r.invalid).toEqual(['nope/zz', 'bad']);
  });
  it('falls back to the one model of the shared LLM config', () => {
    expect(
      parseModelList({
        AGON_LLM_PROVIDER: 'ollama',
        AGON_LLM_MODEL: 'zz-a',
      }).entries.map((e) => e.id),
    ).toEqual(['ollama/zz-a']);
    expect(parseModelList({}).entries).toEqual([]);
  });
});

describe('withDefault', () => {
  const s = (id: string, remote: boolean, available: boolean) => {
    const e = parseModelId(id)!;
    return {
      ...e,
      remote,
      usesSubscription: e.provider === 'claude-cli',
      available,
      reason: available ? null : 'down',
    };
  };
  it('defaults to the first available LOCAL model', () => {
    const r = withDefault([
      s('claude-cli/zz-r', true, true),
      s('ollama/zz-down', false, false),
      s('ollama/zz-up', false, true),
    ]);
    expect(r.filter((m) => m.isDefault).map((m) => m.id)).toEqual([
      'ollama/zz-up',
    ]);
  });
  it('has no default when only remote models are usable: a remote one is never the default', () => {
    expect(
      withDefault([
        s('claude-cli/zz-r', true, true),
        s('ollama/zz', false, false),
      ]).some((m) => m.isDefault),
    ).toBe(false);
  });
});

describe('parseRemoteCap', () => {
  it('accepts a positive whole number and treats everything else as no cap', () => {
    expect(parseRemoteCap('25')).toBe(25);
    for (const bad of [undefined, '', '0', '-3', '2.5', 'many'])
      expect(parseRemoteCap(bad)).toBeNull();
  });
});
