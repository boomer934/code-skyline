import { describe, expect, it } from 'vitest';
import {
  AI_PROVIDER_PRESETS,
  buildEndpointRequest,
  createDefaultAIConfig,
  isLoopbackUrl,
  parseAiVerdict,
  parseSseDelta,
} from '../aiAdapter';

describe('aiAdapter', () => {
  it('supports both Basalt (.basalt) and llama.cpp (.gguf) as first-class local presets', () => {
    expect(AI_PROVIDER_PRESETS.basalt.defaultBaseUrl).toBe('http://127.0.0.1:8080/v1');
    expect(AI_PROVIDER_PRESETS.basalt.modelFormatHint).toContain('.basalt');
    expect(AI_PROVIDER_PRESETS.basalt.quickLaunchSnippet).toContain('basalt serve');

    expect(AI_PROVIDER_PRESETS.llamacpp.defaultBaseUrl).toBe('http://127.0.0.1:8080/v1');
    expect(AI_PROVIDER_PRESETS.llamacpp.modelFormatHint).toContain('.gguf');
    expect(AI_PROVIDER_PRESETS.llamacpp.quickLaunchSnippet).toContain('llama-server');
  });

  it('routes loopback local engines through /api/local-proxy when enabled', () => {
    const cfg = createDefaultAIConfig('basalt');
    cfg.useLocalProxy = true;
    const req = buildEndpointRequest(cfg, '/chat/completions');
    expect(req.url).toBe('/api/local-proxy');
    expect(req.headers['X-Target-URL']).toBe('http://127.0.0.1:8080/v1/chat/completions');
  });

  it('never proxies non-loopback cloud URLs even if useLocalProxy is true', () => {
    const cfg = createDefaultAIConfig('openai');
    cfg.useLocalProxy = true;
    cfg.apiKey = 'sk-test-placeholder';
    const req = buildEndpointRequest(cfg, '/chat/completions');
    expect(req.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(req.headers.Authorization).toBe('Bearer sk-test-placeholder');
    expect(req.headers['X-Target-URL']).toBeUndefined();
  });

  it('formats native Anthropic Messages API headers correctly', () => {
    const cfg = createDefaultAIConfig('anthropic');
    cfg.apiKey = 'sk-ant-placeholder';
    const req = buildEndpointRequest(cfg, '/messages');
    expect(req.url).toBe('https://api.anthropic.com/v1/messages');
    expect(req.headers['x-api-key']).toBe('sk-ant-placeholder');
    expect(req.headers['anthropic-version']).toBe('2023-06-01');
  });

  it('validates loopback URLs strictly', () => {
    expect(isLoopbackUrl('http://127.0.0.1:8080/v1')).toBe(true);
    expect(isLoopbackUrl('http://localhost:11434/v1')).toBe(true);
    expect(isLoopbackUrl('https://api.deepseek.com/v1')).toBe(false);
    expect(isLoopbackUrl('not-a-url')).toBe(false);
  });

  it('parses OpenAI and Anthropic SSE streaming chunks', () => {
    expect(
      parseSseDelta('data: {"choices":[{"delta":{"content":"Sky"}}]}', 'openai')
    ).toEqual({ text: 'Sky', done: false });
    expect(parseSseDelta('data: [DONE]', 'openai')).toEqual({ text: '', done: true });
    expect(
      parseSseDelta('data: {"type":"content_block_delta","delta":{"text":"line"}}', 'anthropic')
    ).toEqual({ text: 'line', done: false });
    expect(parseSseDelta('data: {"type":"message_stop"}', 'anthropic')).toEqual({
      text: '',
      done: true,
    });
  });

  it('parses AI triage verdicts into structured labels', () => {
    expect(parseAiVerdict('Assessment: Likely benign — standard public API call.')).toBe('benign');
    expect(parseAiVerdict('Assessment: Likely malicious payload downloading binary.')).toBe(
      'malicious'
    );
    expect(parseAiVerdict('Assessment: Needs review before running.')).toBe('review');
  });
});
