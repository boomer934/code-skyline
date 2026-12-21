import { describe, expect, it } from 'vitest';
import {
  buildOpenAIAuthUrl,
  buildOpenRouterAuthUrl,
  clearAllCloudSessions,
  decodeJwtDisplayLabel,
  deriveS256Challenge,
  generateRandomToken,
  saveCloudSession,
} from '../cloudAuth';
import { buildEndpointRequest, createDefaultAIConfig } from '../aiAdapter';

describe('cloudAuth (OAuth 2.0 + PKCE)', () => {
  it('generates RFC 7636 base64url PKCE verifiers and deterministic S256 challenges', async () => {
    const verifier = generateRandomToken(32);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,}$/);

    // Known RFC 7636 Appendix B test vector
    const rfcVerifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const challenge = await deriveS256Challenge(rfcVerifier);
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('builds OpenRouter PKCE auth URL without requiring a client ID', () => {
    const url = new URL(
      buildOpenRouterAuthUrl({
        callbackUrl: 'http://localhost:5173/',
        codeChallenge: 'abc123challenge',
      })
    );
    expect(url.origin).toBe('https://openrouter.ai');
    expect(url.pathname).toBe('/auth');
    expect(url.searchParams.get('callback_url')).toBe('http://localhost:5173/');
    expect(url.searchParams.get('code_challenge')).toBe('abc123challenge');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('builds official OpenAI Sign in with ChatGPT OAuth URL with plan-usage scope', () => {
    const url = new URL(
      buildOpenAIAuthUrl({
        clientId: 'oaiapp_test123',
        redirectUri: 'http://localhost:5173/',
        codeChallenge: 'xyzChallenge',
        state: 'state-1',
        nonce: 'nonce-1',
        includePlanUsage: true,
      })
    );
    expect(url.origin).toBe('https://auth.openai.com');
    expect(url.pathname).toBe('/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('oaiapp_test123');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe('state-1');
    expect(url.searchParams.get('scope')).toContain('chatgpt.tokens.use.direct');
  });

  it('decodes JWT display claims safely for UI labels', () => {
    const header = btoa(JSON.stringify({ alg: 'RS256' })).replace(/=+$/, '');
    const payload = btoa(JSON.stringify({ email: 'dev@example.com', name: 'Dev' })).replace(/=+$/, '');
    expect(decodeJwtDisplayLabel(`${header}.${payload}.sig`)).toBe('dev@example.com');
    expect(decodeJwtDisplayLabel('invalid-token')).toBeUndefined();
  });

  it('injects active OAuth session token into Authorization header', () => {
    clearAllCloudSessions();
    saveCloudSession({
      provider: 'openrouter',
      accessToken: 'sk-or-v1-oauth-session-token',
      accountLabel: 'OpenRouter test',
      createdAt: Date.now(),
      persisted: false,
    });

    const cfg = createDefaultAIConfig('openrouter');
    cfg.enabled = true;
    cfg.authMode = 'oauth';
    cfg.apiKey = '';

    const req = buildEndpointRequest(cfg, '/chat/completions');
    expect(req.headers.Authorization).toBe('Bearer sk-or-v1-oauth-session-token');
    clearAllCloudSessions();
  });
});
