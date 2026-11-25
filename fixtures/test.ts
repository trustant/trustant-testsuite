import { test as base, expect, type Request } from '@playwright/test';

/**
 * Requests that change the workspace (or start processes / spend AI credits)
 * even though they are GETs. Everything that is not a GET is treated as
 * effectful too.
 */
const EFFECTFUL_GET = [
  /^\/api\/launch(\/|$)/,
  /^\/api\/configure(\/|$)/,
  /^\/api\/redeploy(\/|$)/,
  /^\/api\/ollama-connect(\/|$)/,
  /^\/api\/testmodel(\/|$)/,
  /^\/api\/terminal(\/|$)/,
];

export function isEffectful(method: string, pathname: string): boolean {
  if (!pathname.startsWith('/api/')) return false;
  if (method !== 'GET' && method !== 'HEAD') return true;
  return EFFECTFUL_GET.some((re) => re.test(pathname));
}

type Fixtures = {
  /** Effectful requests the guard blocked during the test. */
  blockedRequests: string[];
};

/**
 * The default `test` for the non-e2e suites.
 *
 * It installs a guard route on every page: any effectful `/api/*` request that
 * was NOT mocked by the test is aborted and recorded, and the test fails at the
 * end. This keeps the live workspace untouched. Tests mock what they need with
 * `page.route` *after* the guard is installed; Playwright runs the most
 * recently registered matching route first, so mocks win over the guard.
 */
export const test = base.extend<Fixtures>({
  blockedRequests: async ({}, use) => {
    await use([]);
  },
  // The guard is installed on every `page` before the test body runs.
  page: async ({ page, blockedRequests }, use, testInfo) => {
    await page.route('**/api/**', async (route) => {
      const req: Request = route.request();
      const url = new URL(req.url());
      if (isEffectful(req.method(), url.pathname)) {
        blockedRequests.push(`${req.method()} ${url.pathname}`);
        await route.abort('blockedbyclient');
        return;
      }
      await route.fallback();
    });
    await use(page);
    if (blockedRequests.length) {
      await testInfo.attach('blocked-requests', { body: blockedRequests.join('\n'), contentType: 'text/plain' });
    }
    expect(blockedRequests, 'unmocked effectful API calls were blocked by the safety guard').toEqual([]);
  },
});

export { expect };
