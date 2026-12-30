// The models Leonidas can answer with (MZY-661). The list is server config, never
// hard-wired: AGON_COACH_MODELS names providers that already have an adapter in
// services/llm/. Pure: parsing, the local/remote split, and the rules for which
// entry is the default or may be used. The probes (is Ollama up, is there a key)
// are injected by services/coachModels.ts so this file stays testable.

/** Providers that run on this machine. Everything else sends text to a third party. */
const LOCAL_PROVIDERS: ReadonlySet<string> = new Set(['ollama']);
// The metered `anthropic` provider is not offered here (MZY-668): nothing in the
// picker can bill API credits. It stays an adapter for voice-note parsing only
// (AGON_LLM_PROVIDER), never a Coach entry; an `anthropic/...` entry in
// AGON_COACH_MODELS is reported as invalid.
export const KNOWN_PROVIDERS = ['ollama', 'claude-cli'] as const;

export interface ModelEntry {
  /** "provider/model", the stable id the client sends back. */
  id: string;
  provider: string;
  model: string;
  remote: boolean;
}

export interface ModelStatus extends ModelEntry {
  available: boolean;
  /** True for an answer that runs on the owner's Claude subscription (labelled so in the picker). */
  usesSubscription?: boolean;
  /** Why it is disabled; null when available. */
  reason: string | null;
  /** The model used when the athlete picks nothing: the first available local one. */
  isDefault: boolean;
}

export const isRemoteProvider = (provider: string): boolean =>
  !LOCAL_PROVIDERS.has(provider);

/** "ollama/qwen2.5:7b" splits at the first slash: a model name may hold colons, never the provider's slash. */
export function parseModelId(id: string): ModelEntry | null {
  const slash = id.indexOf('/');
  if (slash <= 0 || slash === id.length - 1) return null;
  const provider = id.slice(0, slash).trim();
  const model = id.slice(slash + 1).trim();
  if (
    !KNOWN_PROVIDERS.includes(provider as (typeof KNOWN_PROVIDERS)[number]) ||
    !model
  )
    return null;
  return {
    id: `${provider}/${model}`,
    provider,
    model,
    remote: isRemoteProvider(provider),
  };
}

export interface ModelEnv {
  AGON_COACH_MODELS?: string;
  AGON_LLM_PROVIDER?: string;
  AGON_LLM_MODEL?: string;
}

/**
 * AGON_COACH_MODELS is a semicolon list of "provider/model". Unset, the list is the
 * one model of the shared LLM config, so a fresh install has exactly what it already
 * runs. Entries that name an unknown provider are reported, not silently dropped.
 */
export function parseModelList(env: ModelEnv): {
  entries: ModelEntry[];
  invalid: string[];
} {
  const raw = env.AGON_COACH_MODELS?.trim()
    ? env.AGON_COACH_MODELS.split(';')
    : env.AGON_LLM_PROVIDER && env.AGON_LLM_MODEL
      ? [`${env.AGON_LLM_PROVIDER.trim()}/${env.AGON_LLM_MODEL.trim()}`]
      : [];
  const entries: ModelEntry[] = [];
  const invalid: string[] = [];
  for (const item of raw.map((r) => r.trim()).filter(Boolean)) {
    const e = parseModelId(item);
    if (!e) invalid.push(item);
    else if (!entries.some((x) => x.id === e.id)) entries.push(e);
  }
  return { entries, invalid };
}

/** The first available LOCAL model; never a remote one, so there may be no default. */
export function withDefault(
  statuses: Omit<ModelStatus, 'isDefault'>[],
): ModelStatus[] {
  const def = statuses.find((s) => !s.remote && s.available)?.id ?? null;
  return statuses.map((s) => ({ ...s, isDefault: s.id === def }));
}

export const DEFAULT_REMOTE_CAP = null;

/** AGON_COACH_REMOTE_MAX_PER_MONTH: a positive whole number, or null for no cap. */
export function parseRemoteCap(raw: string | undefined): number | null {
  const n = Number(raw);
  return raw?.trim() && Number.isInteger(n) && n > 0 ? n : DEFAULT_REMOTE_CAP;
}
