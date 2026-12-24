import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const ENV_KEYS = ['CRON_SECRET', 'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'NEWS_API_KEY'];
const SUPA_URL = 'https://supabase.test';

// api/refresh.mjs reads the Supabase env at import time, so each test re-imports it.
async function load(env = {}) {
  vi.resetModules();
  Object.assign(process.env, { SUPABASE_URL: SUPA_URL, SUPABASE_ANON_KEY: 'anon-test' }, env);
  return (await import('../api/refresh.mjs')).default;
}

function mockRes() {
  return {
    headers: {},
    statusCode: undefined,
    body: undefined,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

const req = (authorization) => ({
  method: 'GET',
  headers: authorization === undefined ? {} : { authorization },
});

const textResponse = (text) => ({ ok: true, status: 200, text: async () => text });

const rssFeed = (publishedAt) => `<rss><channel><item>
  <title>Tokyo summit opens on global economy - BBC News</title>
  <link>https://example.com/tokyo-summit</link>
  <description>Leaders meet to discuss trade.</description>
  <pubDate>${publishedAt.toUTCString()}</pubDate>
</item></channel></rss>`;

describe('api/refresh.mjs', () => {
  let fetchMock;
  let savedEnv;
  let publishedAt;

  const archiveCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).startsWith(SUPA_URL));

  beforeEach(() => {
    savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    ENV_KEYS.forEach((k) => delete process.env[k]);
    // An hour old (inside the 48h window), whole seconds to survive RSS dates.
    publishedAt = new Date(Math.floor(Date.now() / 1000) * 1000 - 60 * 60 * 1000);
    // Every outbound call is answered here: one RSS story, everything else empty.
    fetchMock = vi.fn(async (url) => {
      const u = String(url);
      if (u.startsWith(SUPA_URL)) return { ok: true, status: 201, text: async () => '' };
      if (u.includes('gdeltproject.org')) return textResponse('{"articles":[]}');
      if (u.includes('feeds.bbci.co.uk')) return textResponse(rssFeed(publishedAt));
      return textResponse('');
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it.each([
    ['missing', undefined],
    ['wrong', 'Bearer nope'],
    ['not sent as a bearer token', 's3cret'],
  ])('returns 401 and does no work when the secret is %s', async (_label, authorization) => {
    const handler = await load({ CRON_SECRET: 's3cret' });
    const res = mockRes();
    await handler(req(authorization), res);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ ok: false, error: 'unauthorized' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('runs the refresh when the bearer secret matches', async () => {
    const handler = await load({ CRON_SECRET: 's3cret' });
    const res = mockRes();
    await handler(req('Bearer s3cret'), res);
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(archiveCalls()).toHaveLength(1);
  });

  it('is open when CRON_SECRET is unset', async () => {
    const handler = await load();
    const res = mockRes();
    await handler(req(), res);
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(archiveCalls()).toHaveLength(1);
  });

  it('archives the located stories to Supabase and reports the counts', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // zero coordinate jitter
    const handler = await load();
    const res = mockRes();
    await handler(req(), res);

    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(res.body).toEqual({
      ok: true,
      startedAt: expect.any(String),
      fetched: 1,
      located: 1,
      archived: 1,
    });

    expect(archiveCalls()).toHaveLength(1);
    const [url, opts] = archiveCalls()[0];
    expect(url).toBe(`${SUPA_URL}/rest/v1/stories?on_conflict=title_key`);
    expect(opts.method).toBe('POST');
    expect(opts.headers).toMatchObject({
      apikey: 'anon-test',
      Authorization: 'Bearer anon-test',
      Prefer: 'resolution=ignore-duplicates,return=minimal',
    });
    expect(JSON.parse(opts.body)).toEqual([
      expect.objectContaining({
        title_key: 'tokyo summit opens on global economy - bbc news',
        title: 'Tokyo summit opens on global economy',
        url: 'https://example.com/tokyo-summit',
        src: 'BBC',
        lat: 35.68,
        lng: 139.69,
        brk: false,
        pub_date: publishedAt.toISOString(),
      }),
    ]);
  });
});
