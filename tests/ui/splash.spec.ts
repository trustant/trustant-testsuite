import { test, expect } from '../../fixtures/test';
import { mockApi } from '../../fixtures/api-mocks';

// index.html: splash + provider choice. `?choose=1` forces the provider modal,
// so the boot never runs the configuration flow against the live workspace.

test.describe('Splash / provider choice', () => {
  test('shows logo, title and the live version', async ({ page, request }) => {
    const { version } = await (await request.get('/api/version')).json();
    await page.goto('/?choose=1');
    await expect(page.getByAltText('Trustant Logo')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Trustant Desktop' })).toBeVisible();
    await expect(page.locator('#versionText')).toHaveText(version);
  });

  test('provider modal lists Cloud AI and Private AI (live)', async ({ page }) => {
    await page.goto('/?choose=1');
    const modal = page.locator('#providerModal');
    await expect(modal).toBeVisible();
    await expect(modal.getByRole('heading', { name: 'Select your AI provider' })).toBeVisible();
    await expect(modal.getByRole('button', { name: /Cloud AI/ })).toBeVisible();
    await expect(modal.getByRole('button', { name: /Private AI/ })).toBeVisible();
  });

  test('Sovereign AI card is shown only when regolo is enabled', async ({ page }) => {
    await mockApi(page, '/api/version', { version: 'Trustant v9.9.9', regolo: true });
    await page.goto('/?choose=1');
    await expect(page.locator('#providerTrustant')).toBeVisible();
    await expect(page.locator('#providerGrid')).toHaveClass(/md:grid-cols-3/);
  });

  test('Sovereign AI card is removed when regolo is disabled', async ({ page }) => {
    await mockApi(page, '/api/version', { version: 'Trustant v9.9.9', regolo: false });
    await page.goto('/?choose=1');
    await expect(page.locator('#providerModal')).toBeVisible();
    await expect(page.locator('#providerTrustant')).toHaveCount(0);
    await expect(page.locator('#providerGrid')).toHaveClass(/md:grid-cols-2/);
  });

  test('an unconfigured workspace lands on the provider choice', async ({ page }) => {
    await mockApi(page, '/api/configuration', {}, { method: 'GET' });
    await page.goto('/');
    await expect(page.locator('#providerModal')).toBeVisible();
  });

  test('a provider without a default model is sent to configure setup', async ({ page }) => {
    await mockApi(page, '/api/configuration', { provider: 'ollama', pi: { default: '' } }, { method: 'GET' });
    await page.route('**/configure.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<title>stub</title>configure' }));
    await page.goto('/');
    await expect(page).toHaveURL(/configure\.html\?setup=1$/);
  });

  test('waits for workspace initialization before booting', async ({ page }) => {
    let polls = 0;
    await page.route('**/api/initstatus', (route) => {
      polls++;
      const body = polls < 3 ? { initializing: true, count: 42 } : { initializing: false };
      return route.fulfill({ json: body });
    });
    await page.goto('/?choose=1');
    await expect(page.locator('#initText')).toHaveText('Initializing: 42 files processed in workspace');
    await expect(page.locator('#providerModal')).toBeVisible();
    await expect(page.locator('#initText')).toBeHidden();
  });
});
