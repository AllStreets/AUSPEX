import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// api/ai.mjs reads its env at import time, so each test re-imports it.
async function load(env = {}) {
  vi.resetModules();
  delete process.env.AI_DAILY_TOKEN_LIMIT;
  process.env.AUSPEX_LLM_KEY = 'test-key';
  Object.assign(process.env, env);
  return (await import('../api/ai.mjs')).default;
}

function mockRes() {
  const res = {
    headers: {},
    statusCode: undefined,
    body: undefined,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; },
  };
  return res;
}

const req = () => ({
  method: 'POST',
  headers: { 'x-real-ip': '203.0.113.9' },
  body: { system: 'sys', user: 'hi', maxTokens: 10 },
});

const jsonResponse = (data, ok = true) => ({ ok, json: async () => data });
const isUsage = (url) => String(url).includes('/rpc/ai_usage_add');

describe('api/ai.mjs daily token cap', () => {
  let fetchMock;
  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.AI_DAILY_TOKEN_LIMIT;
    delete process.env.AUSPEX_LLM_KEY;
  });

  it('serves the request when under the cap and records spend', async () => {
    fetchMock.mockImplementation(async (url, opts) => {
      if (isUsage(url)) {
        return jsonResponse(JSON.parse(opts.body).p_tokens === 0 ? 500 : 542);
      }
      return jsonResponse({ choices: [{ message: { content: 'ok' } }], usage: { total_tokens: 42 } });
    });
    const handler = await load({ AI_DAILY_TOKEN_LIMIT: '1000' });
    const res = mockRes();
    await handler(req(), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ content: 'ok' });
    expect(res.headers['X-AI-Tokens-Limit']).toBe('1000');
    expect(res.headers['X-AI-Tokens-Used']).toBe('542');
    const adds = fetchMock.mock.calls.filter(([u]) => isUsage(u)).map(([, o]) => JSON.parse(o.body).p_tokens);
    expect(adds).toEqual([0, 42]);
  });

  it('returns 429 and skips OpenAI when at or over the cap', async () => {
    fetchMock.mockImplementation(async (url) => {
      if (isUsage(url)) return jsonResponse(1000);
      throw new Error('OpenAI must not be called');
    });
    const handler = await load({ AI_DAILY_TOKEN_LIMIT: '1000' });
    const res = mockRes();
    await handler(req(), res);
    expect(res.statusCode).toBe(429);
    expect(res.headers['Retry-After']).toBe('86400');
    expect(res.body.tokensUsed).toBe(1000);
    expect(res.body.tokensLimit).toBe(1000);
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('openai.com'))).toBe(false);
  });

  it('defaults the limit to 1,000,000 when the env var is unset or invalid', async () => {
    fetchMock.mockImplementation(async (url) => jsonResponse(999_999));
    let handler = await load();
    let res = mockRes();
    await handler(req(), res);
    expect(res.headers['X-AI-Tokens-Limit']).toBe('1000000');

    fetchMock.mockImplementation(async (url) => jsonResponse(1_000_000));
    handler = await load({ AI_DAILY_TOKEN_LIMIT: 'nonsense' });
    res = mockRes();
    await handler(req(), res);
    expect(res.statusCode).toBe(429);
  });

  it('fails open when the usage store returns an error status', async () => {
    fetchMock.mockImplementation(async (url) => {
      if (isUsage(url)) return jsonResponse({ message: 'down' }, false);
      return jsonResponse({ choices: [{ message: { content: 'still works' } }], usage: { total_tokens: 5 } });
    });
    const handler = await load({ AI_DAILY_TOKEN_LIMIT: '1' });
    const res = mockRes();
    await handler(req(), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ content: 'still works' });
    expect(res.headers['X-AI-Tokens-Used']).toBeUndefined();
  });

  it('fails open when the usage store is unreachable', async () => {
    fetchMock.mockImplementation(async (url) => {
      if (isUsage(url)) throw new Error('network down');
      return jsonResponse({ choices: [{ message: { content: 'still works' } }], usage: { total_tokens: 5 } });
    });
    const handler = await load({ AI_DAILY_TOKEN_LIMIT: '1' });
    const res = mockRes();
    await handler(req(), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ content: 'still works' });
  });
});
