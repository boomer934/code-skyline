import {
  AI_PROVIDER_PRESETS,
  createDefaultAIConfig,
  type AIAuthMode,
  type AIProviderConfig,
} from './aiAdapter';
import { clearAllCloudSessions, getEnvOpenAIClientId, loadCloudSession } from './cloudAuth';

const STORAGE_KEY = 'code-skyline:ai-config:v1';

// In-memory session keys (never written to disk unless user opts in)
const sessionKeys = new Map<string, string>();

export function setSessionKey(presetId: string, apiKey: string): void {
  if (apiKey) {
    sessionKeys.set(presetId, apiKey);
  } else {
    sessionKeys.delete(presetId);
  }
}

export function getSessionKey(presetId: string): string {
  return sessionKeys.get(presetId) ?? '';
}

export function loadAIConfig(): AIProviderConfig {
  const fallback = createDefaultAIConfig('basalt');
  if (typeof window === 'undefined') return fallback;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AIProviderConfig>;
    const presetId =
      parsed.presetId && parsed.presetId in AI_PROVIDER_PRESETS
        ? parsed.presetId
        : 'basalt';
    const preset = AI_PROVIDER_PRESETS[presetId];
    const authMode: AIAuthMode = parsed.authMode === 'oauth' ? 'oauth' : 'api-key';
    const oauthSession =
      authMode === 'oauth' && (presetId === 'openai' || presetId === 'openrouter')
        ? loadCloudSession(presetId)
        : null;
    const apiKey = parsed.persistKeyInBrowser
      ? parsed.apiKey ?? ''
      : getSessionKey(presetId);

    return {
      enabled: Boolean(parsed.enabled),
      presetId,
      authMode: oauthSession ? 'oauth' : 'api-key',
      oauthAccountLabel: oauthSession?.accountLabel ?? parsed.oauthAccountLabel,
      openaiOAuthClientId:
        parsed.openaiOAuthClientId ?? (getEnvOpenAIClientId() || undefined),
      baseUrl: parsed.baseUrl ?? preset.defaultBaseUrl,
      model: parsed.model ?? preset.defaultModel,
      apiKey,
      useLocalProxy: parsed.useLocalProxy ?? preset.supportsLocalProxy,
      persistKeyInBrowser: Boolean(parsed.persistKeyInBrowser),
      temperature: typeof parsed.temperature === 'number' ? parsed.temperature : 0.2,
      maxTokens: typeof parsed.maxTokens === 'number' ? parsed.maxTokens : 700,
    };
  } catch {
    return fallback;
  }
}

export function saveAIConfig(config: AIProviderConfig): void {
  setSessionKey(config.presetId, config.apiKey);
  if (typeof window === 'undefined') return;

  try {
    const sanitized: AIProviderConfig = {
      ...config,
      apiKey: config.persistKeyInBrowser ? config.apiKey : '',
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearAllStoredKeys(): void {
  sessionKeys.clear();
  clearAllCloudSessions();
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as AIProviderConfig;
    parsed.apiKey = '';
    parsed.authMode = 'api-key';
    parsed.oauthAccountLabel = undefined;
    parsed.persistKeyInBrowser = false;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    window.localStorage.removeItem(STORAGE_KEY);
  }
}
