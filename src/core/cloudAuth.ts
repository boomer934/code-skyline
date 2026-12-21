export type CloudAuthProvider = 'openrouter' | 'openai';

export interface CloudSession {
  provider: CloudAuthProvider;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  accountLabel?: string;
  scopes?: string[];
  createdAt: number;
  persisted: boolean;
}

const SESSION_PREFIX = 'code-skyline:oauth-session:';
const PENDING_TX_KEY = 'code-skyline:oauth-pending-tx';

const OPENROUTER_AUTH_URL = 'https://openrouter.ai/auth';
const OPENROUTER_EXCHANGE_URL = 'https://openrouter.ai/api/v1/auth/keys';

const OPENAI_AUTH_URL = 'https://auth.openai.com/oauth/authorize';
const OPENAI_TOKEN_URL = 'https://auth.openai.com/oauth/token';

interface PendingOAuthTransaction {
  provider: CloudAuthProvider;
  codeVerifier: string;
  state: string;
  nonce?: string;
  redirectUri: string;
  clientId?: string;
  createdAt: number;
}

// In-memory session tokens (default when user does not opt into localStorage persistence)
const memorySessions = new Map<CloudAuthProvider, CloudSession>();

export function base64UrlEncode(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateRandomToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function deriveS256Challenge(codeVerifier: string): Promise<string> {
  const encoded = new TextEncoder().encode(codeVerifier);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return base64UrlEncode(digest);
}

export function getEnvOpenAIClientId(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  return env?.VITE_OPENAI_OAUTH_CLIENT_ID?.trim() ?? '';
}

export function getCurrentRedirectUri(): string {
  if (typeof window === 'undefined') return 'http://localhost:5173/';
  return `${window.location.origin}${window.location.pathname}`;
}

export function buildOpenRouterAuthUrl(params: {
  callbackUrl: string;
  codeChallenge: string;
}): string {
  const url = new URL(OPENROUTER_AUTH_URL);
  url.searchParams.set('callback_url', params.callbackUrl);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export function buildOpenAIAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  nonce: string;
  includePlanUsage?: boolean;
}): string {
  const url = new URL(OPENAI_AUTH_URL);
  const scopes = ['openid', 'profile', 'email', 'offline_access'];
  if (params.includePlanUsage !== false) {
    scopes.push('chatgpt.tokens.use.direct');
  }
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', scopes.join(' '));
  url.searchParams.set('state', params.state);
  url.searchParams.set('nonce', params.nonce);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

/**
 * Decodes non-sensitive display claims (email / name) from a JWT payload.
 * Never used for cryptographic authorization — purely for UI account labeling.
 */
export function decodeJwtDisplayLabel(jwt?: string): string | undefined {
  if (!jwt || typeof jwt !== 'string') return undefined;
  const parts = jwt.split('.');
  if (parts.length < 2) return undefined;
  try {
    const padded = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const jsonText = atob(padded.padEnd(padded.length + ((4 - (padded.length % 4)) % 4), '='));
    const payload = JSON.parse(jsonText) as {
      email?: string;
      name?: string;
      preferred_username?: string;
    };
    return payload.email || payload.name || payload.preferred_username;
  } catch {
    return undefined;
  }
}

export function saveCloudSession(session: CloudSession): void {
  memorySessions.set(session.provider, session);
  if (typeof window === 'undefined') return;
  try {
    if (session.persisted) {
      window.localStorage.setItem(`${SESSION_PREFIX}${session.provider}`, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(`${SESSION_PREFIX}${session.provider}`);
    }
  } catch {
    // Ignore storage quota or privacy restrictions
  }
}

export function loadCloudSession(provider: CloudAuthProvider): CloudSession | null {
  const mem = memorySessions.get(provider);
  if (mem) {
    if (mem.expiresAt && Date.now() >= mem.expiresAt) {
      clearCloudSession(provider);
      return null;
    }
    return mem;
  }

  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${SESSION_PREFIX}${provider}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CloudSession;
    if (!parsed?.accessToken) return null;
    if (parsed.expiresAt && Date.now() >= parsed.expiresAt) {
      window.localStorage.removeItem(`${SESSION_PREFIX}${provider}`);
      return null;
    }
    memorySessions.set(provider, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function clearCloudSession(provider: CloudAuthProvider): void {
  memorySessions.delete(provider);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${SESSION_PREFIX}${provider}`);
  } catch {
    // Ignore
  }
}

export function clearAllCloudSessions(): void {
  clearCloudSession('openrouter');
  clearCloudSession('openai');
}

function savePendingTx(tx: PendingOAuthTransaction): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(PENDING_TX_KEY, JSON.stringify(tx));
}

function consumePendingTx(): PendingOAuthTransaction | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_TX_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(PENDING_TX_KEY);
    return JSON.parse(raw) as PendingOAuthTransaction;
  } catch {
    return null;
  }
}

export async function startOpenRouterLogin(): Promise<void> {
  const codeVerifier = generateRandomToken(32);
  const codeChallenge = await deriveS256Challenge(codeVerifier);
  const redirectUri = getCurrentRedirectUri();
  const state = generateRandomToken(16);

  savePendingTx({
    provider: 'openrouter',
    codeVerifier,
    state,
    redirectUri,
    createdAt: Date.now(),
  });

  window.location.href = buildOpenRouterAuthUrl({
    callbackUrl: redirectUri,
    codeChallenge,
  });
}

export async function startOpenAILogin(options: {
  clientId: string;
  includePlanUsage?: boolean;
}): Promise<void> {
  const trimmedClientId = options.clientId.trim();
  if (!trimmedClientId) {
    throw new Error(
      'Enter your OpenAI OAuth client ID (or set VITE_OPENAI_OAUTH_CLIENT_ID) to start Sign in with ChatGPT.'
    );
  }

  const codeVerifier = generateRandomToken(32);
  const codeChallenge = await deriveS256Challenge(codeVerifier);
  const state = generateRandomToken(16);
  const nonce = generateRandomToken(16);
  const redirectUri = getCurrentRedirectUri();

  savePendingTx({
    provider: 'openai',
    codeVerifier,
    state,
    nonce,
    redirectUri,
    clientId: trimmedClientId,
    createdAt: Date.now(),
  });

  window.location.href = buildOpenAIAuthUrl({
    clientId: trimmedClientId,
    redirectUri,
    codeChallenge,
    state,
    nonce,
    includePlanUsage: options.includePlanUsage,
  });
}

async function exchangeOpenRouterCode(
  code: string,
  codeVerifier: string
): Promise<CloudSession> {
  const res = await fetch(OPENROUTER_EXCHANGE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code,
      code_verifier: codeVerifier,
      code_challenge_method: 'S256',
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`OpenRouter sign-in exchange failed (${res.status}): ${errText.slice(0, 160)}`);
  }

  const json = (await res.json()) as { key?: string; user_id?: string };
  if (!json.key) {
    throw new Error('OpenRouter did not return a user-scoped key.');
  }

  return {
    provider: 'openrouter',
    accessToken: json.key,
    accountLabel: json.user_id ? `OpenRouter (${json.user_id.slice(0, 10)})` : 'OpenRouter account',
    createdAt: Date.now(),
    persisted: false,
  };
}

async function exchangeOpenAICode(params: {
  clientId: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<CloudSession> {
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: params.clientId,
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
  });

  const res = await fetch(OPENAI_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`OpenAI sign-in exchange failed (${res.status}): ${errText.slice(0, 160)}`);
  }

  const json = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    id_token?: string;
    expires_in?: number;
    scope?: string;
  };

  if (!json.access_token) {
    throw new Error('OpenAI token endpoint did not return an access token.');
  }

  return {
    provider: 'openai',
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: json.expires_in ? Date.now() + json.expires_in * 1000 : undefined,
    accountLabel: decodeJwtDisplayLabel(json.id_token) ?? 'ChatGPT account',
    scopes: json.scope ? json.scope.split(' ') : undefined,
    createdAt: Date.now(),
    persisted: false,
  };
}

/**
 * Checks the URL for an OAuth callback (`?code=...`), exchanges the code with PKCE,
 * and immediately strips OAuth query parameters from the address bar.
 */
export async function handleOAuthCallbackFromUrl(): Promise<{
  session: CloudSession | null;
  error: string | null;
}> {
  if (typeof window === 'undefined') {
    return { session: null, error: null };
  }

  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const oauthError = url.searchParams.get('error');
  const returnedState = url.searchParams.get('state');

  if (!code && !oauthError) {
    return { session: null, error: null };
  }

  // Strip sensitive OAuth parameters from address bar immediately
  url.searchParams.delete('code');
  url.searchParams.delete('state');
  url.searchParams.delete('error');
  url.searchParams.delete('error_description');
  window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);

  const tx = consumePendingTx();

  if (oauthError) {
    return {
      session: null,
      error: `Sign-in canceled or denied (${oauthError}).`,
    };
  }

  if (!tx || !code) {
    return {
      session: null,
      error: 'OAuth callback missing local PKCE session. Please try signing in again.',
    };
  }

  if (tx.provider === 'openai' && returnedState !== tx.state) {
    return {
      session: null,
      error: 'OAuth state mismatch detected — sign-in aborted for security.',
    };
  }

  try {
    const session =
      tx.provider === 'openrouter'
        ? await exchangeOpenRouterCode(code, tx.codeVerifier)
        : await exchangeOpenAICode({
            clientId: tx.clientId ?? getEnvOpenAIClientId(),
            code,
            redirectUri: tx.redirectUri,
            codeVerifier: tx.codeVerifier,
          });
    saveCloudSession(session);
    return { session, error: null };
  } catch (err) {
    return {
      session: null,
      error: err instanceof Error ? err.message : 'OAuth sign-in failed.',
    };
  }
}
