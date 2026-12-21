import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  Cpu,
  ExternalLink,
  HardDrive,
  Info,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  AI_PROVIDER_PRESETS,
  CLOUD_PRESET_IDS,
  LOCAL_PRESET_IDS,
  testConnection,
  type AIProviderCategory,
  type AIProviderConfig,
  type AIProviderPresetId,
  type ConnectionTestResult,
} from '../../core/aiAdapter';
import { clearAllStoredKeys, getSessionKey } from '../../core/aiStorage';
import {
  clearCloudSession,
  getEnvOpenAIClientId,
  loadCloudSession,
  saveCloudSession,
  startOpenAILogin,
  startOpenRouterLogin,
  type CloudAuthProvider,
} from '../../core/cloudAuth';

interface AISettingsDrawerProps {
  open: boolean;
  config: AIProviderConfig;
  onChange: (next: AIProviderConfig) => void;
  onClose: () => void;
}

export function AISettingsDrawer({
  open,
  config,
  onChange,
  onClose,
}: AISettingsDrawerProps) {
  const currentPreset = AI_PROVIDER_PRESETS[config.presetId];
  const [tab, setTab] = useState<AIProviderCategory>(currentPreset.category);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [oauthError, setOauthError] = useState<string | null>(null);
  const [oauthBusy, setOauthBusy] = useState<CloudAuthProvider | null>(null);
  const [showOpenAIClientSetup, setShowOpenAIClientSetup] = useState(false);
  const [includePlanUsage, setIncludePlanUsage] = useState(true);

  const effectiveOpenAIClientId =
    config.openaiOAuthClientId ?? getEnvOpenAIClientId();

  const openRouterSession = loadCloudSession('openrouter');
  const openAISession = loadCloudSession('openai');
  const activeOAuthSession =
    config.authMode === 'oauth' &&
    (config.presetId === 'openrouter' || config.presetId === 'openai')
      ? loadCloudSession(config.presetId)
      : null;

  const selectPreset = (presetId: AIProviderPresetId) => {
    const preset = AI_PROVIDER_PRESETS[presetId];
    const existingSession =
      presetId === 'openrouter' || presetId === 'openai'
        ? loadCloudSession(presetId)
        : null;

    setTestResult(null);
    setOauthError(null);
    setDiscoveredModels([]);
    onChange({
      ...config,
      enabled: true,
      presetId,
      authMode: existingSession ? 'oauth' : 'api-key',
      oauthAccountLabel: existingSession?.accountLabel,
      baseUrl: preset.defaultBaseUrl,
      model: preset.defaultModel,
      apiKey: preset.category === 'cloud' ? getSessionKey(presetId) : '',
      useLocalProxy: preset.supportsLocalProxy,
    });
  };

  const handleOpenRouterSignIn = async () => {
    setOauthError(null);
    setOauthBusy('openrouter');
    try {
      await startOpenRouterLogin();
    } catch (err) {
      setOauthBusy(null);
      setOauthError(
        err instanceof Error ? err.message : 'Unable to start OpenRouter sign-in.'
      );
    }
  };

  const handleOpenAISignIn = async () => {
    setOauthError(null);
    if (!effectiveOpenAIClientId.trim()) {
      setShowOpenAIClientSetup(true);
      setOauthError(
        'Enter your OpenAI OAuth Client ID below (or set VITE_OPENAI_OAUTH_CLIENT_ID) to start Sign in with ChatGPT.'
      );
      return;
    }
    setOauthBusy('openai');
    try {
      await startOpenAILogin({
        clientId: effectiveOpenAIClientId,
        includePlanUsage,
      });
    } catch (err) {
      setOauthBusy(null);
      setOauthError(
        err instanceof Error ? err.message : 'Unable to start ChatGPT sign-in.'
      );
    }
  };

  const handleSignOut = (provider: CloudAuthProvider) => {
    clearCloudSession(provider);
    if (config.presetId === provider && config.authMode === 'oauth') {
      onChange({
        ...config,
        authMode: 'api-key',
        oauthAccountLabel: undefined,
      });
    } else {
      onChange({ ...config });
    }
  };

  const handleTogglePersistSession = (persist: boolean) => {
    if (activeOAuthSession) {
      saveCloudSession({ ...activeOAuthSession, persisted: persist });
    }
    onChange({ ...config, persistKeyInBrowser: persist });
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const result = await testConnection(config);
    setTestResult(result);
    if (result.models.length > 0) {
      setDiscoveredModels(result.models);
      if (result.ok && !result.models.includes(config.model)) {
        onChange({ ...config, enabled: true, model: result.models[0]! });
      }
    }
    setTesting(false);
  };

  const copySnippet = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const presetIds = tab === 'local' ? LOCAL_PRESET_IDS : CLOUD_PRESET_IDS;
  const activeModels =
    discoveredModels.length > 0 ? discoveredModels : currentPreset.suggestedModels;

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/45"
          onClick={onClose}
        />
      )}
      <aside
        aria-label="AI Engine Settings"
        className={`drawer-surface skyline-scroll fixed bottom-0 right-0 top-[56px] z-50 flex w-full max-w-[460px] flex-col overflow-y-auto ${
          open ? 'drawer-open' : 'drawer-closed'
        }`}
      >
        <div className="flex flex-col gap-5 p-5">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[var(--ink)]">AI Engine Settings</h2>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                Optional. Run any local model (.basalt, .gguf), sign in with your cloud account, or paste an API key.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI settings"
              className="btn-press rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Enable / Static mode switch */}
          <div className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5">
            <div>
              <div className="text-xs font-semibold text-[var(--ink)]">
                {config.enabled ? 'AI assistant active' : 'Zero-AI static mode'}
              </div>
              <div className="text-[11px] text-[var(--ink-muted)]">
                {config.enabled
                  ? `${currentPreset.label}${
                      config.authMode === 'oauth' ? ' · signed in' : ''
                    }`
                  : 'Scanner and 3D Skyline work fully offline without AI.'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onChange({ ...config, enabled: !config.enabled })}
              className={`btn-press rounded-full px-3 py-1 text-xs font-semibold ${
                config.enabled
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'border border-[var(--border-strong)] bg-[var(--panel-solid)] text-[var(--ink-secondary)]'
              }`}
            >
              {config.enabled ? 'On' : 'Off'}
            </button>
          </div>

          {/* Local vs Cloud tab */}
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1">
            <button
              type="button"
              onClick={() => {
                setTab('local');
                if (currentPreset.category !== 'local') {
                  selectPreset('basalt');
                }
              }}
              className={`btn-press inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold ${
                tab === 'local'
                  ? 'bg-[var(--panel-solid)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <HardDrive className="h-3.5 w-3.5" />
              Local Engines
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('cloud');
                if (currentPreset.category !== 'cloud') {
                  selectPreset(openRouterSession ? 'openrouter' : openAISession ? 'openai' : 'anthropic');
                }
              }}
              className={`btn-press inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold ${
                tab === 'cloud'
                  ? 'bg-[var(--panel-solid)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Cloud className="h-3.5 w-3.5" />
              Cloud (Sign-In & BYOK)
            </button>
          </div>

          {/* Cloud OAuth Account Sign-In Block */}
          {tab === 'cloud' && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)]/75 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--ink)]">
                  Account Sign-In (No manual API key)
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--safe)]">
                  <ShieldCheck className="h-3 w-3" />
                  OAuth PKCE
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                Use your cloud account directly via OAuth 2.0 + PKCE. Tokens stay in your browser session by default.
              </p>

              {/* Sign in with OpenRouter (1-click, unlocks Claude/GPT/Gemini/DeepSeek) */}
              <div className="flex flex-col gap-2 pt-1">
                {openRouterSession ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--safe)]/40 bg-[var(--safe-soft)] px-3 py-2">
                    <button
                      type="button"
                      onClick={() => selectPreset('openrouter')}
                      className="min-w-0 text-left"
                    >
                      <div className="truncate text-xs font-semibold text-[var(--safe)]">
                        {openRouterSession.accountLabel ?? 'OpenRouter signed in'}
                      </div>
                      <div className="text-[10px] text-[var(--ink-secondary)]">
                        Access Claude, GPT, Gemini & DeepSeek
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSignOut('openrouter')}
                      className="btn-press inline-flex shrink-0 items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--panel-solid)] px-2 py-1 text-[10px] font-medium text-[var(--ink-secondary)] hover:text-[var(--danger)]"
                    >
                      <LogOut className="h-3 w-3" />
                      Sign out
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleOpenRouterSignIn}
                    disabled={oauthBusy !== null}
                    className="btn-press flex w-full items-center justify-between rounded-lg border border-[var(--border-strong)] bg-[var(--panel-solid)] px-3 py-2.5 text-left hover:border-[var(--accent)] disabled:opacity-55"
                  >
                    <div>
                      <div className="text-xs font-semibold text-[var(--ink)]">
                        Sign in with OpenRouter
                      </div>
                      <div className="text-[10px] text-[var(--ink-muted)]">
                        1-click PKCE · Unlocks Claude, GPT/Codex, Gemini & DeepSeek
                      </div>
                    </div>
                    {oauthBusy === 'openrouter' ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
                    ) : (
                      <LogIn className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                    )}
                  </button>
                )}

                {/* Sign in with ChatGPT (OpenAI official OAuth 2.0 PKCE) */}
                {openAISession ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--safe)]/40 bg-[var(--safe-soft)] px-3 py-2">
                    <button
                      type="button"
                      onClick={() => selectPreset('openai')}
                      className="min-w-0 text-left"
                    >
                      <div className="truncate text-xs font-semibold text-[var(--safe)]">
                        {openAISession.accountLabel ?? 'ChatGPT signed in'}
                      </div>
                      <div className="text-[10px] text-[var(--ink-secondary)]">
                        OpenAI OAuth session active
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSignOut('openai')}
                      className="btn-press inline-flex shrink-0 items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--panel-solid)] px-2 py-1 text-[10px] font-medium text-[var(--ink-secondary)] hover:text-[var(--danger)]"
                    >
                      <LogOut className="h-3 w-3" />
                      Sign out
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={handleOpenAISignIn}
                      disabled={oauthBusy !== null}
                      className="btn-press flex w-full items-center justify-between rounded-lg border border-[var(--border-strong)] bg-[var(--panel-solid)] px-3 py-2.5 text-left hover:border-[var(--cerulean)] disabled:opacity-55"
                    >
                      <div>
                        <div className="text-xs font-semibold text-[var(--ink)]">
                          Sign in with ChatGPT (OpenAI)
                        </div>
                        <div className="text-[10px] text-[var(--ink-muted)]">
                          Official auth.openai.com OAuth · Plus / Pro / Business plans
                        </div>
                      </div>
                      {oauthBusy === 'openai' ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--cerulean)]" />
                      ) : (
                        <LogIn className="h-4 w-4 shrink-0 text-[var(--cerulean)]" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowOpenAIClientSetup((v) => !v)}
                      className="btn-press inline-flex w-fit items-center gap-1 px-1 text-[10px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    >
                      {showOpenAIClientSetup ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      )}
                      {effectiveOpenAIClientId
                        ? 'OpenAI OAuth Client ID configured'
                        : 'Configure OpenAI OAuth Client ID'}
                    </button>

                    {showOpenAIClientSetup && (
                      <div className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel-solid)] p-2.5">
                        <input
                          type="text"
                          value={config.openaiOAuthClientId ?? ''}
                          onChange={(e) =>
                            onChange({
                              ...config,
                              openaiOAuthClientId: e.target.value,
                            })
                          }
                          placeholder="oaiapp_... (or set VITE_OPENAI_OAUTH_CLIENT_ID)"
                          className="rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--ink)] focus:border-[var(--cerulean)] focus:outline-none"
                        />
                        <label className="flex cursor-pointer items-center gap-2 text-[10px] text-[var(--ink-muted)]">
                          <input
                            type="checkbox"
                            checked={includePlanUsage}
                            onChange={(e) => setIncludePlanUsage(e.target.checked)}
                            className="h-3 w-3 accent-[var(--cerulean)]"
                          />
                          Request delegated plan usage (`chatgpt.tokens.use.direct`)
                        </label>
                        <p className="text-[10px] leading-relaxed text-[var(--ink-muted)]">
                          Self-hosters register their callback URL (
                          <code className="text-[var(--ink-secondary)]">
                            {typeof window !== 'undefined'
                              ? `${window.location.origin}${window.location.pathname}`
                              : 'http://localhost:5173/'}
                          </code>
                          ) in the OpenAI developer portal.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {oauthError && (
                  <div className="rounded-lg border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-2.5 py-2 text-[11px] text-[var(--danger)]">
                    {oauthError}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Preset selector */}
          <div className="grid grid-cols-2 gap-2">
            {presetIds.map((id) => {
              const p = AI_PROVIDER_PRESETS[id];
              const selected = config.presetId === id;
              const signedIn =
                (id === 'openrouter' && Boolean(openRouterSession)) ||
                (id === 'openai' && Boolean(openAISession));
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectPreset(id)}
                  className={`btn-press flex flex-col items-start rounded-lg border px-3 py-2 text-left ${
                    selected
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span className="text-xs font-semibold text-[var(--ink)]">{p.label}</span>
                  <span className="mt-0.5 text-[10px] text-[var(--ink-muted)]">
                    {signedIn
                      ? 'Signed in'
                      : p.category === 'local'
                        ? p.shortLabel
                        : p.protocol.toUpperCase()}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Selected provider form */}
          <div className="flex flex-col gap-3.5 border-t border-[var(--border)] pt-4">
            <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
              {currentPreset.description}
            </p>

            {/* Honest Anthropic Claude subscription policy note */}
            {config.presetId === 'anthropic' && (
              <div className="rounded-lg border border-[var(--cerulean)]/35 bg-[var(--cerulean-soft)] p-3 text-[11px] leading-relaxed text-[var(--ink-secondary)]">
                <div className="mb-1 flex items-center gap-1.5 font-semibold text-[var(--ink)]">
                  <Info className="h-3.5 w-3.5 text-[var(--cerulean)]" />
                  About Claude Pro / Max sign-in
                </div>
                <p>
                  Anthropic prohibits third-party apps from using <code className="font-mono">claude.ai</code> subscription OAuth tokens. To keep your account safe, use either:
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenRouterSignIn}
                    className="btn-press inline-flex items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--panel-solid)] px-2 py-1 text-[10px] font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
                  >
                    <LogIn className="h-3 w-3 text-[var(--accent)]" />
                    Claude via OpenRouter Sign-In
                  </button>
                  <a
                    href="https://console.anthropic.com/settings/keys"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--cerulean)] hover:underline"
                  >
                    Get API key (Max credits compatible)
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            )}

            {currentPreset.modelFormatHint && (
              <div className="inline-flex w-fit items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-mono text-[10px] text-[var(--cerulean)]">
                <Cpu className="h-3 w-3" />
                {currentPreset.modelFormatHint}
              </div>
            )}

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                Endpoint URL
              </span>
              <input
                type="text"
                value={config.baseUrl}
                onChange={(e) => onChange({ ...config, baseUrl: e.target.value })}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                Model ID / alias
              </span>
              <input
                type="text"
                value={config.model}
                onChange={(e) => onChange({ ...config, model: e.target.value })}
                list="skyline-model-suggestions"
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
              />
              <datalist id="skyline-model-suggestions">
                {activeModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>

            {activeModels.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {activeModels.slice(0, 6).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onChange({ ...config, model: m, enabled: true })}
                    className={`btn-press rounded border px-2 py-0.5 font-mono text-[10px] ${
                      config.model === m
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}

            {/* Localhost CORS proxy toggle */}
            {currentPreset.supportsLocalProxy && (
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                <div>
                  <div className="text-xs font-medium text-[var(--ink)]">
                    Use localhost CORS bridge
                  </div>
                  <div className="text-[10px] text-[var(--ink-muted)]">
                    Routes only to 127.0.0.1 / localhost via dev server proxy.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.useLocalProxy}
                  onChange={(e) => onChange({ ...config, useLocalProxy: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </label>
            )}

            {/* API Key input (shown when not using an active OAuth session) */}
            {(currentPreset.requiresKey || currentPreset.category === 'cloud') &&
              !activeOAuthSession && (
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                      <KeyRound className="h-3 w-3" />
                      API Key (optional if signed in above)
                    </span>
                    <input
                      type="password"
                      value={config.apiKey}
                      onChange={(e) =>
                        onChange({
                          ...config,
                          enabled: true,
                          authMode: 'api-key',
                          apiKey: e.target.value,
                        })
                      }
                      placeholder="sk-..."
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </label>

                  <div className="flex items-center justify-between">
                    <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                      <input
                        type="checkbox"
                        checked={config.persistKeyInBrowser}
                        onChange={(e) =>
                          onChange({ ...config, persistKeyInBrowser: e.target.checked })
                        }
                        className="h-3.5 w-3.5 accent-[var(--accent)]"
                      />
                      Remember key in localStorage (default: session only)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        clearAllStoredKeys();
                        onChange({
                          ...config,
                          apiKey: '',
                          authMode: 'api-key',
                          oauthAccountLabel: undefined,
                          persistKeyInBrowser: false,
                        });
                      }}
                      className="btn-press inline-flex items-center gap-1 text-[11px] text-[var(--danger)] hover:underline"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear
                    </button>
                  </div>
                </div>
              )}

            {/* Persistence control for active OAuth session */}
            {activeOAuthSession && (
              <div className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--ink-secondary)]">
                  <input
                    type="checkbox"
                    checked={config.persistKeyInBrowser}
                    onChange={(e) => handleTogglePersistSession(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--accent)]"
                  />
                  Keep signed in across browser restarts
                </label>
                <button
                  type="button"
                  onClick={() => handleSignOut(activeOAuthSession.provider)}
                  className="btn-press text-[11px] font-medium text-[var(--danger)] hover:underline"
                >
                  Sign out
                </button>
              </div>
            )}

            {/* Test connection */}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleTest}
                disabled={testing}
                className="btn-press inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-[var(--accent-ink)] disabled:opacity-50"
              >
                {testing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Testing connection...
                  </>
                ) : (
                  'Test connection & detect models'
                )}
              </button>
            </div>

            {testResult && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs ${
                  testResult.ok
                    ? 'border-[var(--safe)]/40 bg-[var(--safe-soft)] text-[var(--safe)]'
                    : 'border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger)]'
                }`}
              >
                {testResult.message}
              </div>
            )}

            {/* Quick Launch helper for Basalt / llama.cpp / Ollama */}
            {currentPreset.quickLaunchSnippet && (
              <div className="rounded-lg border border-[var(--border)] bg-[var(--code-bg)] p-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[var(--ink-secondary)]">
                    Quick launch ({currentPreset.shortLabel})
                  </span>
                  <button
                    type="button"
                    onClick={() => copySnippet('cli', currentPreset.quickLaunchSnippet!)}
                    className="btn-press inline-flex items-center gap-1 text-[10px] font-medium text-[var(--cerulean)] hover:underline"
                  >
                    {copiedId === 'cli' ? (
                      <>
                        <Check className="h-3 w-3" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="skyline-scroll overflow-x-auto font-mono text-[10px] leading-relaxed text-[var(--ink-secondary)]">
                  {currentPreset.quickLaunchSnippet}
                </pre>

                {currentPreset.configJsonTemplate && (
                  <div className="mt-3 border-t border-[var(--border)] pt-2.5">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                        basalt_config.json
                      </span>
                      <button
                        type="button"
                        onClick={() => copySnippet('cfg', currentPreset.configJsonTemplate!)}
                        className="btn-press inline-flex items-center gap-1 text-[10px] font-medium text-[var(--cerulean)] hover:underline"
                      >
                        {copiedId === 'cfg' ? (
                          <>
                            <Check className="h-3 w-3" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> Copy
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="skyline-scroll max-h-40 overflow-auto font-mono text-[10px] leading-relaxed text-[var(--ink-muted)]">
                      {currentPreset.configJsonTemplate}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
