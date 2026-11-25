import { test, expect } from '../../fixtures/test';
import { FAKE_APPS, mockApi, mockApplistBoot } from '../../fixtures/api-mocks';

const appNames = (page: import('@playwright/test').Page) =>
  page.locator('#appList > .nu-card h3, #appList .nu-app-table div.min-w-0 > div.font-semibold.truncate').allTextContents();

test.describe('Application list (live, read-only)', () => {
  test('renders every application returned by /api/repo', async ({ page, request }) => {
    const apps: { name: string }[] = await (await request.get('/api/repo')).json();
    await page.goto('/applist.html');
    // A catalog-version drift would redirect to configure; that is an
    // environment problem, not a UI one, so make it explicit.
    await expect(page, 'applist did not redirect (provider configured, catalog current)').toHaveURL(/applist\.html/);
    await expect(page.locator('#totalAppsMetric')).toHaveText(String(apps.length));
    const expected = apps.length === 1 ? '1 application' : apps.length ? `${apps.length} applications` : 'No applications';
    await expect(page.locator('#appCount')).toHaveText(expected);
    for (const app of apps) await expect(page.locator('#appList')).toContainText(app.name);
  });

  test('shows the release tag from /api/version', async ({ page, request }) => {
    const v = await (await request.get('/api/version')).json();
    await page.goto('/applist.html');
    await expect(page.locator('#releaseTag')).toContainText(String(v.version).replace(/^Trustant\s+/, ''));
    await expect(page.locator('#buildText')).toHaveText(`Build: ${v.build}`);
  });
});

test.describe('Application list (mocked data)', () => {
  test.beforeEach(async ({ page }) => {
    await mockApplistBoot(page);
    await page.goto('/applist.html');
    await expect(page.locator('#appCount')).toHaveText('4 applications');
  });

  test('summary metrics count production, development and repos', async ({ page }) => {
    await expect(page.locator('#totalAppsMetric')).toHaveText('4');
    await expect(page.locator('#productionAppsMetric')).toHaveText('2');
    await expect(page.locator('#developmentAppsMetric')).toHaveText('2');
    await expect(page.locator('#repoAppsMetric')).toHaveText('3');
    await expect(page.locator('#releaseTag')).toHaveText('v9.9.9 · main');
  });

  test('list view is the default and sorts by name', async ({ page }) => {
    await expect(page.locator('#listViewBtn')).toHaveClass(/nu-segment-btn-active/);
    await expect(page.locator('#appList .nu-app-table')).toBeVisible();
    expect(await appNames(page)).toEqual(['alphaapp', 'betaapp', 'deltaapp', 'gammaapp']);
  });

  test('grid view renders cards with actions', async ({ page }) => {
    await page.locator('#gridViewBtn').click();
    await expect(page.locator('#gridViewBtn')).toHaveClass(/nu-segment-btn-active/);
    const cards = page.locator('#appList > .nu-card');
    await expect(cards).toHaveCount(FAKE_APPS.length);
    const beta = cards.filter({ hasText: 'betaapp' });
    for (const action of ['Edit', 'Env', 'Share', 'Git Pull', 'Git Push', 'Publish', 'Undeploy', 'Delete']) {
      await expect(beta.getByRole('button', { name: action, exact: true })).toBeVisible();
    }
    await expect(beta.getByRole('link', { name: 'Production' })).toHaveAttribute('href', 'https://beta.api.example.com');
    await expect(cards.filter({ hasText: 'gammaapp' })).toContainText('No repository');
    await expect(cards.filter({ hasText: 'alphaapp' })).toContainText('No production');
  });

  test('sort by repository', async ({ page }) => {
    await page.locator('#appSort').selectOption('repo');
    // '' (gamma) < acme/alpha-repo (beta) < acme/delta-repo < acme/zeta-repo (alpha)
    expect(await appNames(page)).toEqual(['gammaapp', 'betaapp', 'deltaapp', 'alphaapp']);
  });

  test('search filters by name and repository', async ({ page }) => {
    await page.locator('#appSearch').fill('delta');
    expect(await appNames(page)).toEqual(['deltaapp']);
    await expect(page.locator('#appCount')).toHaveText('1 of 4 applications');

    await page.locator('#appSearch').fill('zeta-repo');
    expect(await appNames(page)).toEqual(['alphaapp']);

    await page.locator('#appSearch').fill('nothing-matches');
    await expect(page.locator('#appList')).toContainText('No matching applications');
    await expect(page.locator('#appCount')).toHaveText('0 of 4 applications');
  });

  test('production / development filters', async ({ page }) => {
    await page.locator('#filterProductionBtn').click();
    await expect(page.locator('#filterProductionBtn')).toHaveClass(/nu-chip-active/);
    expect(await appNames(page)).toEqual(['betaapp', 'deltaapp']);

    await page.locator('#filterDevelopmentBtn').click();
    expect(await appNames(page)).toEqual(['alphaapp', 'gammaapp']);

    await page.locator('#filterAllBtn').click();
    expect(await appNames(page)).toHaveLength(4);
  });

  test('License link opens the legal modal', async ({ page }) => {
    await mockApi(page, /^\/api\/legal\//, 'DEPS TEXT', { contentType: 'text/plain' });
    await page.locator('#legalLink').click();
    await expect(page.locator('#legalModal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#legalModal')).toBeHidden();
  });
});

test.describe('Application list edge cases', () => {
  test('empty workspace', async ({ page }) => {
    await mockApplistBoot(page, []);
    await page.goto('/applist.html');
    await expect(page.locator('#appCount')).toHaveText('No applications');
    await expect(page.locator('#appList')).toContainText('No applications yet');
    await expect(page.locator('#totalAppsMetric')).toHaveText('0');
  });

  test('backend failure shows an error', async ({ page }) => {
    await mockApplistBoot(page);
    await mockApi(page, '/api/repo', 'boom', { status: 500, contentType: 'text/plain' });
    await page.goto('/applist.html');
    await expect(page.locator('#appList')).toContainText('Failed to load applications');
  });

  test('operator message from /api/status is shown as a banner', async ({ page }) => {
    await mockApplistBoot(page);
    await mockApi(page, '/api/status', {
      message: 'Maintenance tonight',
      ollama: { modelsVersion: 1, default: 'test-model', models: { 'test-model': {} } },
    });
    await page.goto('/applist.html');
    await expect(page.locator('#statusMessage')).toHaveText('Maintenance tonight');
  });

  test('unconfigured workspace redirects to the splash', async ({ page }) => {
    await mockApplistBoot(page);
    await mockApi(page, '/api/configuration', {}, { method: 'GET' });
    await page.route('**/index.html', (r) => r.fulfill({ contentType: 'text/html', body: 'splash stub' }));
    await page.goto('/applist.html');
    await expect(page).toHaveURL(/index\.html$/);
  });
});
