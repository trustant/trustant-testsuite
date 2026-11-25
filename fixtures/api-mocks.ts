import type { Page, Route } from '@playwright/test';

type MockOptions = { method?: string; status?: number; contentType?: string };

/**
 * Mock one API path (exact pathname, query ignored) with a JSON body.
 * Calls whose method does not match fall through to the next route
 * (eventually the safety guard or the real server).
 * Returns the list of request bodies received, for payload assertions.
 */
export async function mockApi(page: Page, pathname: string | RegExp, body: unknown, opts: MockOptions = {}) {
  const calls: unknown[] = [];
  const matches = (p: string) => (typeof pathname === 'string' ? p === pathname : pathname.test(p));
  await page.route(
    (url) => matches(url.pathname),
    async (route: Route) => {
      const req = route.request();
      if (opts.method && req.method() !== opts.method) return route.fallback();
      const raw = req.postData();
      try {
        calls.push(raw ? JSON.parse(raw) : null);
      } catch {
        calls.push(raw);
      }
      await route.fulfill({
        status: opts.status ?? 200,
        contentType: opts.contentType ?? 'application/json',
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
    },
  );
  return calls;
}

/** Fake applications with a deterministic mix of production / development. */
export const FAKE_APPS = [
  { name: 'alphaapp', repo: 'acme/zeta-repo' },
  { name: 'betaapp', repo: 'acme/alpha-repo', apihost: 'https://api.example.com', opsuser: 'beta' },
  { name: 'gammaapp', repo: '' },
  { name: 'deltaapp', repo: 'acme/delta-repo', apihost: 'https://api.example.com', opsuser: 'delta' },
];

/** A configured workspace: provider + model, so applist does not redirect. */
export const CONFIGURED = {
  provider: 'ollama',
  base_url: 'http://localhost:11434/v1',
  api_key: 'dummy',
  pi: { default: 'test-model' },
  models: { 'test-model': {} },
  model_versions: { ollama: 1 },
};

/** /api/status matching CONFIGURED, so no catalog-drift redirect happens. */
export const STATUS = {
  message: '',
  ollama: { modelsVersion: 1, default: 'test-model', small: 'test-model', models: { 'test-model': {} } },
};

export const STARTERS = {
  starters: [
    { name: 'truchat', repo: 'trustable-ai/truchat', templates: 'trustable-ai/truchat-templates', description: 'AI chat UI with RAG' },
    { name: 'trureact', repo: 'trustable-ai/trureact', templates: 'trustable-ai/trureact-templates', description: 'React Generic Starter' },
  ],
  applications: {},
};

/**
 * Make applist.html boot deterministically: configured provider, matching
 * catalog, no GitHub account, no SSH key, and the given apps.
 */
export async function mockApplistBoot(page: Page, apps: unknown[] = FAKE_APPS) {
  await mockApi(page, '/api/configuration', CONFIGURED, { method: 'GET' });
  await mockApi(page, '/api/status', STATUS);
  await mockApi(page, '/api/version', { version: 'Trustant v9.9.9', branch: 'main', stream: 'main', build: 'test_build', regolo: true });
  await mockApi(page, '/api/github/status', { available: false, authenticated: false });
  await mockApi(page, '/api/sshkey', { error: 'no key' }, { status: 404 });
  await mockApi(page, '/api/starters', STARTERS);
  return mockApi(page, '/api/repo', apps, { method: 'GET' });
}
