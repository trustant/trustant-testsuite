import { test, expect } from '@playwright/test';
import { BASE_URL, LOCAL_URL } from '../../fixtures/env';

// Read-only checks against the live backend. Only GET endpoints that do not
// start processes or spend credits are called here.

test.describe('API smoke (read-only)', () => {
  test('localhost:8910 redirects to the trustant.<domain> host', async ({ request }) => {
    const res = await request.get(`${LOCAL_URL}/`, { maxRedirects: 0 });
    expect([301, 302, 307, 308]).toContain(res.status());
    expect(res.headers()['location']).toMatch(/^https?:\/\/trustant\./);
  });

  test('GET / serves the Trustant splash page', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/`);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/html');
    expect(await res.text()).toContain('<title>Trustant</title>');
  });

  for (const page of ['login.html', 'configure.html', 'applist.html', 'app.html']) {
    test(`GET /${page} is served`, async ({ request }) => {
      const res = await request.get(`${BASE_URL}/${page}`);
      expect(res.status()).toBe(200);
      expect(await res.text()).toMatch(/<title>[^<]*Trustant/);
    });
  }

  test('GET /api/version reports version and build', async ({ request }) => {
    const res = await request.get('/api/version');
    expect(res.ok()).toBeTruthy();
    const data = await res.json();
    expect(data.version).toMatch(/^Trustant v\d+\.\d+\.\d+/);
    expect(typeof data.build).toBe('string');
    expect(typeof data.branch).toBe('string');
    expect(typeof data.regolo).toBe('boolean');
  });

  test('GET /api/status exposes a consistent model catalog', async ({ request }) => {
    const res = await request.get('/api/status');
    expect(res.ok()).toBeTruthy();
    const data = await res.json();
    expect(data.error).toBeUndefined();
    const sections = ['ollama', 'trustant'].filter((k) => data[k]);
    expect(sections.length, 'at least one provider catalog').toBeGreaterThan(0);
    for (const key of sections) {
      const sec = data[key];
      expect(Object.keys(sec.models ?? {}).length, `${key} has models`).toBeGreaterThan(0);
      expect(sec.models, `${key} default model is in its catalog`).toHaveProperty([sec.default]);
      expect(typeof sec.modelsVersion).toBe('number');
    }
  });

  test('GET /api/initstatus reports the workspace is not initializing', async ({ request }) => {
    const data = await (await request.get('/api/initstatus')).json();
    expect(data).toHaveProperty('initializing');
    expect(data.initializing).toBe(false);
  });

  test('GET /api/auth/session reports whether auth is enabled', async ({ request }) => {
    const res = await request.get('/api/auth/session');
    expect([200, 401]).toContain(res.status());
    if (res.status() === 200) expect(typeof (await res.json()).enabled).toBe('boolean');
  });

  test('GET /api/starters lists the trureact starter with its templates', async ({ request }) => {
    const data = await (await request.get('/api/starters')).json();
    expect(Array.isArray(data.starters)).toBeTruthy();
    const trureact = data.starters.find((s: { name: string }) => s.name === 'trureact');
    expect(trureact).toMatchObject({ repo: 'trustable-ai/trureact', templates: 'trustable-ai/trureact-templates' });
    for (const s of data.starters) expect(s.repo).toMatch(/^[\w.-]+\/[\w.-]+$/);
  });

  test('GET /api/repo lists applications as {name, repo}', async ({ request }) => {
    const apps = await (await request.get('/api/repo')).json();
    expect(Array.isArray(apps)).toBeTruthy();
    for (const app of apps) {
      expect(app.name).toMatch(/^[a-zA-Z][a-zA-Z0-9]*$/);
      expect(app).toHaveProperty('repo');
    }
  });

  test('GET /api/configuration returns a configured provider', async ({ request }) => {
    // Contains secrets: assert on shape only, never log the body.
    const cfg = await (await request.get('/api/configuration')).json();
    expect(typeof cfg.provider).toBe('string');
    expect(String(cfg.pi?.default ?? '')).not.toBe('');
  });

  test('unknown API path is not a 2xx', async ({ request }) => {
    const res = await request.get('/api/this-does-not-exist');
    expect(res.ok()).toBeFalsy();
  });
});
