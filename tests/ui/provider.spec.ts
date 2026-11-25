import { test, expect } from '../../fixtures/test';
import { mockApi } from '../../fixtures/api-mocks';

// Private AI dialog. Model discovery is mocked; saving is never reached
// (the guard would fail the test if a configuration POST slipped through).

test.describe('Private AI provider dialog', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?choose=1');
    await page.locator('#providerModal').getByRole('button', { name: /Private AI/ }).click();
    await expect(page.locator('#privateModal')).toBeVisible();
    await expect(page.locator('#providerModal')).toBeHidden();
  });

  test('focuses the base URL field', async ({ page }) => {
    await expect(page.locator('#privateBaseUrl')).toBeFocused();
  });

  for (const bad of ['', 'not a url', 'http://host:8000', 'ftp://host/v1']) {
    test(`rejects invalid endpoint "${bad}"`, async ({ page }) => {
      await page.locator('#privateBaseUrl').fill(bad);
      await page.locator('#privateSaveBtn').click();
      await expect(page.locator('#privateError')).toHaveText(/does not look like a valid endpoint/);
    });
  }

  test('reports a discovery failure', async ({ page }) => {
    const calls = await mockApi(page, '/api/discover-models', { error: 'connection refused' }, { status: 502 });
    await page.locator('#privateBaseUrl').fill('http://gpu.local:8000/v1');
    await page.locator('#privateApiKey').fill('secret');
    await page.locator('#privateSaveBtn').click();
    await expect(page.locator('#privateError')).toHaveText('Could not discover models: connection refused');
    expect(calls).toEqual([{ base_url: 'http://gpu.local:8000/v1', api_key: 'secret' }]);
    await expect(page.locator('#privateSaveBtn')).toBeEnabled();
  });

  test('reports an endpoint with no models', async ({ page }) => {
    await mockApi(page, '/api/discover-models', { models: [] });
    await page.locator('#privateBaseUrl').fill('http://gpu.local:8000/v1');
    await page.locator('#privateSaveBtn').click();
    await expect(page.locator('#privateError')).toHaveText('The endpoint returned no models.');
  });

  test('https endpoint without key asks for confirmation', async ({ page }) => {
    const calls = await mockApi(page, '/api/discover-models', { models: [] });
    let dialogText = '';
    page.once('dialog', (d) => {
      dialogText = d.message();
      void d.dismiss();
    });
    await page.locator('#privateBaseUrl').fill('https://gpu.example.com/v1');
    await page.locator('#privateSaveBtn').click();
    await expect.poll(() => dialogText).toContain('no API key required');
    // Dismissed: discovery must not run.
    expect(calls).toHaveLength(0);
  });

  test('Cancel returns to the provider choice', async ({ page }) => {
    await page.locator('#privateModal').getByRole('button', { name: /Cancel/ }).click();
    await expect(page.locator('#privateModal')).toBeHidden();
    await expect(page.locator('#providerModal')).toBeVisible();
  });
});
