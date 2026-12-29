import type { Page } from '@playwright/test';
import { test, expect } from '../../fixtures/test';
import { mockApi, mockApplistBoot, STARTERS } from '../../fixtures/api-mocks';

test.describe('Add App modal (New application from a starter)', () => {
  test.beforeEach(async ({ page }) => {
    await mockApplistBoot(page);
    await page.goto('/applist.html');
    await expect(page.locator('#appCount')).toHaveText('4 applications');
    await page.getByRole('button', { name: 'Add App' }).click();
    await expect(page.locator('#addModal')).toBeVisible();
    // The starters fill the form when they load, so wait for them first.
    await expect(page.locator('input[name="starterChoice"]')).toHaveCount(3);
  });

  test('lists starters plus "My Application Starter"', async ({ page }) => {
    const radios = page.locator('input[name="starterChoice"]');
    // 2 starters from /api/starters + own starter. Lovable is a mode, not a starter.
    await expect(radios).toHaveCount(3);
    await expect(page.locator('#starterList')).toContainText('trureact — React Generic Starter');
    await expect(page.locator('#starterList')).not.toContainText('Lovable');
    await expect(page.locator('#starterList')).toContainText('My Application Starter');
    // First starter is preselected and drives the form.
    await expect(radios.first()).toBeChecked();
    await expect(page.locator('#appName')).toHaveValue('truchat');
  });

  test('choosing trureact locks the repository and proposes the name', async ({ page }) => {
    await page.locator('input[name="starterChoice"][value="trustable-ai/trureact"]').check();
    await expect(page.locator('#appRepo')).toHaveValue('trustable-ai/trureact');
    await expect(page.locator('#appRepo')).toHaveJSProperty('readOnly', true);
    await expect(page.locator('#appName')).toHaveValue('trureact');
  });

  test('"My Application Starter" unlocks the repository field', async ({ page }) => {
    await page.locator('input[name="starterChoice"][value="__own__"]').check();
    await expect(page.locator('#ownStarterModal')).toBeVisible();
    await page.locator('#ownStarterModal').getByRole('button').last().click();
    await expect(page.locator('#appRepo')).toHaveValue('');
    await expect(page.locator('#appRepo')).toHaveJSProperty('readOnly', false);
    await expect(page.locator('#appName')).toHaveValue('myapp');
  });

  test('a typed name is not overwritten by a later starter choice', async ({ page }) => {
    await page.locator('#appName').fill('mycustomname');
    await page.locator('input[name="starterChoice"][value="trustable-ai/trureact"]').check();
    await expect(page.locator('#appName')).toHaveValue('mycustomname');
  });

  for (const bad of ['abc', '1startsdigit', 'has-dash1', 'waytoolongapplicationname1']) {
    test(`rejects invalid name "${bad}"`, async ({ page }) => {
      await page.locator('input[name="starterChoice"][value="trustable-ai/trureact"]').check();
      await page.locator('#appName').fill(bad);
      // Bypass native constraint validation to exercise the app's own check.
      await page.evaluate(() => document.getElementById('addAppForm')!.setAttribute('novalidate', ''));
      await page.locator('#addAppForm').getByRole('button', { name: 'Create' }).click();
      await expect(page.locator('#appNameError')).toHaveText(/6-20 alphanumeric characters/);
      await expect(page.locator('#addModal')).toBeVisible();
    });
  }

  test('rejects a duplicate name (case-insensitive)', async ({ page }) => {
    await page.locator('input[name="starterChoice"][value="trustable-ai/trureact"]').check();
    await page.locator('#appName').fill('BetaApp');
    await page.locator('#addAppForm').getByRole('button', { name: 'Create' }).click();
    await expect(page.locator('#appNameError')).toHaveText(/"BetaApp" already exists/);
  });

  test('creates a trureact app with its templates repository', async ({ page }) => {
    const calls = await mockApi(page, '/api/repo', { name: 'reactdemo' }, { method: 'POST' });
    await page.locator('input[name="starterChoice"][value="trustable-ai/trureact"]').check();
    await page.locator('#appName').fill('reactdemo');
    await page.locator('#addAppForm').getByRole('button', { name: 'Create' }).click();
    await expect(page.locator('#addModal')).toBeHidden();
    await expect(page.locator('#creatingTitle')).toHaveText('Application Created');
    await expect(page.locator('#creatingResultText')).toHaveText('Application "reactdemo" created successfully.');
    expect(calls).toEqual([
      { name: 'reactdemo', repo: 'trustable-ai/trureact', templates: 'trustable-ai/trureact-templates' },
    ]);
    await page.locator('#creatingResult').getByRole('button', { name: 'OK' }).click();
    await expect(page.locator('#creatingModal')).toBeHidden();
  });

  test('shows a server-side creation error', async ({ page }) => {
    await mockApi(page, '/api/repo', 'clone failed', { method: 'POST', status: 500, contentType: 'text/plain' });
    await page.locator('#appName').fill('failingapp');
    await page.locator('#addAppForm').getByRole('button', { name: 'Create' }).click();
    await expect(page.locator('#creatingTitle')).toHaveText('Error');
    await expect(page.locator('#creatingResultText')).toHaveText('Failed to add application: clone failed');
  });

  test('Cancel closes and resets the form', async ({ page }) => {
    await page.locator('#appName').fill('somethingelse');
    await page.locator('#addAppForm').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('#addModal')).toBeHidden();
    await expect(page.locator('#appName')).toHaveValue('');
  });

  test('a click outside does not close it', async ({ page }) => {
    await page.locator('#appName').fill('keepthisname');
    await page.locator('#addModal').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('#addModal')).toBeVisible();
    await expect(page.locator('#appName')).toHaveValue('keepthisname');
  });
});

test.describe('Add App modal (Import from Lovable)', () => {
  test.beforeEach(async ({ page }) => {
    await mockApplistBoot(page);
    await page.goto('/applist.html');
    await expect(page.locator('#appCount')).toHaveText('4 applications');
    await page.getByRole('button', { name: 'Add App' }).click();
    // The starters fill the form when they load, so wait for them first.
    await expect(page.locator('input[name="starterChoice"]')).toHaveCount(3);
  });

  const modeButton = (page: Page, name: string) =>
    page.locator('#addAppModeButtons').getByRole('button', { name });

  /** Switch to Lovable mode and dismiss the repository access modal. */
  async function chooseLovable(page: Page) {
    await expect(modeButton(page, 'Import from Lovable')).toBeVisible();
    await modeButton(page, 'Import from Lovable').click();
    await page.locator('#ownStarterModal').getByRole('button', { name: 'Understood' }).click();
    await expect(page.locator('#ownStarterModal')).toBeHidden();
  }

  test('explains the import and swaps the starter list for a repository', async ({ page }) => {
    await modeButton(page, 'Import from Lovable').click();
    await expect(page.locator('#lovableStarterIntro')).toBeVisible();
    await expect(page.locator('#ownStarterIntro')).toBeHidden();
    await page.locator('#ownStarterModal').getByRole('button', { name: 'Understood' }).click();
    await expect(page.locator('#addModalTitle')).toHaveText('Import from Lovable');
    await expect(page.locator('#starterChoiceBlock')).toBeHidden();
    await expect(page.locator('#appName')).toHaveValue('lovableapp');
    await expect(page.locator('#appRepo')).toHaveValue('');
    await expect(page.locator('#appRepo')).toHaveJSProperty('readOnly', false);
  });

  test('sends source "lovable" and shows the import report', async ({ page }) => {
    const calls = await mockApi(
      page,
      '/api/repo',
      { name: 'myshop', report_summary: { applied: ['Build converted to Vite'], flagged: ['Supabase auth'] } },
      { method: 'POST' },
    );
    await chooseLovable(page);
    await page.locator('#appName').fill('myshop');
    await page.locator('#appRepo').fill('https://github.com/acme/my-shop@dev');
    await page.locator('#addAppForm').getByRole('button', { name: 'Create' }).click();
    await expect(page.locator('#creatingTitle')).toHaveText('Application Created');
    const report = page.locator('#creatingResultText');
    await expect(report).toContainText('Lovable project "myshop" imported and converted.');
    await expect(report).toContainText('Build converted to Vite');
    await expect(report).toContainText('Supabase auth');
    expect(calls).toEqual([{ name: 'myshop', repo: 'https://github.com/acme/my-shop@dev', source: 'lovable' }]);
  });

  test('a repository that is not a Lovable project is reported', async ({ page }) => {
    const error = 'Not a Lovable project: no Lovable/TanStack Start markers found.';
    await mockApi(page, '/api/repo', error, { method: 'POST', status: 422, contentType: 'text/plain' });
    await chooseLovable(page);
    await page.locator('#appRepo').fill('acme/plain-app');
    await page.locator('#addAppForm').getByRole('button', { name: 'Create' }).click();
    await expect(page.locator('#creatingTitle')).toHaveText('Error');
    await expect(page.locator('#creatingResultText')).toContainText(error);
  });

  test('switching modes keeps what was typed in each', async ({ page }) => {
    await page.locator('input[name="starterChoice"][value="trustable-ai/trureact"]').check();
    await page.locator('#appName').fill('starterdraft');
    await chooseLovable(page);
    await page.locator('#appName').fill('lovabledraft');
    await page.locator('#appRepo').fill('acme/my-shop');

    await modeButton(page, 'New application').click();
    await expect(page.locator('#starterChoiceBlock')).toBeVisible();
    await expect(page.locator('#appName')).toHaveValue('starterdraft');
    await expect(page.locator('#appRepo')).toHaveValue('trustable-ai/trureact');

    await chooseLovable(page);
    await expect(page.locator('#appName')).toHaveValue('lovabledraft');
    await expect(page.locator('#appRepo')).toHaveValue('acme/my-shop');
  });
});

test.describe('Add App modal (From a template)', () => {
  const openWithCatalog = async (page: Page, applications: Record<string, unknown[]>) => {
    await mockApplistBoot(page);
    await mockApi(page, '/api/starters', { ...STARTERS, applications });
    await page.goto('/applist.html');
    await expect(page.locator('#appCount')).toHaveText('4 applications');
    await page.getByRole('button', { name: 'Add App' }).click();
    await expect(page.locator('input[name="starterChoice"]')).toHaveCount(3);
  };

  test('is hidden when no applications are published', async ({ page }) => {
    await openWithCatalog(page, {});
    await expect(page.locator('#addAppModeButtons').getByRole('button')).toHaveCount(2);
    await expect(page.locator('#addAppTemplateButton')).toBeHidden();
  });

  test('is offered when applications are published', async ({ page }) => {
    await openWithCatalog(page, { Games: [{ name: 'tetris', title: 'Tetris', repo: 'acme/tetris', description: 'Falling blocks' }] });
    await expect(page.locator('#addAppTemplateButton')).toBeVisible();
    await page.locator('#addAppTemplateButton').click();
    await expect(page.locator('#addModalTitle')).toHaveText('Application from Template');
    await expect(page.locator('#addAppForm')).toBeHidden();
    await expect(page.locator('#applicationSlide')).toContainText('Falling blocks');
  });
});

test.describe('Per-application modals (mocked)', () => {
  test.beforeEach(async ({ page }) => {
    await mockApplistBoot(page);
    await page.goto('/applist.html');
    await page.locator('#gridViewBtn').click();
  });

  const card = (page: Page, name: string) =>
    page.locator('#appList > .nu-card').filter({ hasText: name });

  test('Undeploy: cancel does nothing, confirm calls the API', async ({ page }) => {
    await card(page, 'alphaapp').getByRole('button', { name: 'Undeploy' }).click();
    await expect(page.locator('#undeployModal')).toBeVisible();
    await expect(page.locator('#undeployAppName')).toHaveText('alphaapp');
    await page.locator('#undeployConfirmButtons').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('#undeployModal')).toBeHidden();

    const calls = await mockApi(page, '/api/undeploy', { message: 'Undeploy completed', output: 'removed 3 actions' });
    await card(page, 'alphaapp').getByRole('button', { name: 'Undeploy' }).click();
    await page.locator('#undeployConfirmButtons').getByRole('button', { name: 'Undeploy' }).click();
    await expect(page.locator('#undeployResultText')).toHaveText(/Undeploy completed\s+removed 3 actions/);
    expect(calls).toEqual([{ name: 'alphaapp' }]);
  });

  test('Undeploy: failure is reported', async ({ page }) => {
    await mockApi(page, '/api/undeploy', { error: 'not deployed' }, { status: 400 });
    await card(page, 'gammaapp').getByRole('button', { name: 'Undeploy' }).click();
    await page.locator('#undeployConfirmButtons').getByRole('button', { name: 'Undeploy' }).click();
    await expect(page.locator('#undeployResultText')).toHaveText('not deployed');
  });

  test('Delete: cancel, then confirm sends DELETE /api/repo', async ({ page }) => {
    await card(page, 'deltaapp').getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('#deleteAppName')).toHaveText('deltaapp');
    await page.locator('#deleteConfirmButtons').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('#deleteModal')).toBeHidden();

    const calls = await mockApi(page, '/api/repo', { ok: true }, { method: 'DELETE' });
    await card(page, 'deltaapp').getByRole('button', { name: 'Delete' }).click();
    await page.locator('#deleteConfirmButtons').getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('#deleteResultText')).toHaveText('Application deleted successfully');
    expect(calls).toEqual([{ name: 'deltaapp' }]);
  });

  test('Edit: a launch error is shown in the launch modal', async ({ page }) => {
    await mockApi(page, '/api/launch/betaapp', { error: 'ops ide deploy failed' });
    await card(page, 'betaapp').getByRole('button', { name: 'Edit' }).click();
    await expect(page.locator('#launchModal')).toBeVisible();
    await expect(page.locator('#launchAppName')).toHaveText('betaapp');
    await expect(page.locator('#launchErrorText')).toHaveText('ops ide deploy failed');
    await page.locator('#launchError').getByRole('button', { name: 'Continue' }).click();
    await expect(page.locator('#launchModal')).toBeHidden();
  });

  test('Edit: streamed launch progress reaches 100% and opens the editor', async ({ page }) => {
    const sse = [
      'event: progress\ndata: {"stage":3,"total":8,"message":"Deploying"}\n\n',
      'event: done\ndata: {"ok":true}\n\n',
    ].join('');
    await page.route('**/api/launch/betaapp', (r) =>
      r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse }),
    );
    await page.route('**/app.html', (r) => r.fulfill({ contentType: 'text/html', body: '<title>editor stub</title>' }));
    await card(page, 'betaapp').getByRole('button', { name: 'Edit' }).click();
    await expect(page).toHaveURL(/app\.html$/);
    const cookies = Object.fromEntries((await page.context().cookies()).map((c) => [c.name, decodeURIComponent(c.value)]));
    expect(cookies.NAME).toBe('betaapp');
    expect(cookies.LEFT).toMatch(/^http:\/\/truacp\./);
    expect(cookies.RIGHT).toMatch(/^http:\/\/vite\./);
  });

  test('Publish: Change settings after a failure reopens the stored settings', async ({ page }) => {
    await mockApi(page, '/api/license', {}, { method: 'GET' });
    const calls = await mockApi(page, '/api/publish/remote', { error: 'login failed' }, { method: 'POST' });
    await card(page, 'betaapp').getByRole('button', { name: 'Publish' }).click();
    await expect(page.locator('#publishResultText')).toHaveText('login failed');
    await page.locator('#publishResult').getByRole('button', { name: 'Change settings' }).click();
    await expect(page.locator('#publishForm')).toBeVisible();
    await expect(page.locator('#publishApiHost')).toHaveValue('https://api.example.com');
    await expect(page.locator('#publishUser')).toHaveValue('beta');

    // The stored password may stay empty, but only for the stored host and user.
    const publish = page.locator('#publishConfirmBtn');
    await expect(publish).toBeEnabled();
    await page.locator('#publishApiHost').fill('https://other.example.com');
    await expect(publish).toBeDisabled();
    await page.locator('#publishApiHost').fill('https://api.example.com');
    await expect(publish).toBeEnabled();
    await page.locator('#publishUser').fill('betatwo');
    await expect(publish).toBeDisabled();
    await page.locator('#publishPassword').fill('new-password');
    await publish.click();
    // Poll: the result text still holds the first failure, so it cannot tell
    // when the second request has been sent.
    await expect.poll(() => calls).toEqual([
      { name: 'betaapp' },
      { name: 'betaapp', apihost: 'https://api.example.com', user: 'betatwo', password: 'new-password' },
    ]);
  });

  test('Publish: a successful publish does not offer Change settings', async ({ page }) => {
    await mockApi(page, '/api/publish/remote', { message: 'Published successfully' }, { method: 'POST' });
    await card(page, 'betaapp').getByRole('button', { name: 'Publish' }).click();
    await expect(page.locator('#publishResultText')).toHaveText('Published successfully');
    await expect(page.locator('#publishChangeBtn')).toBeHidden();
  });

  test('Env opens the per-app configuration page', async ({ page }) => {
    await page.route('**/appconfig.html*', (r) => r.fulfill({ contentType: 'text/html', body: 'stub' }));
    await card(page, 'alphaapp').getByRole('button', { name: 'Env' }).click();
    await expect(page).toHaveURL(/appconfig\.html\?app=alphaapp$/);
  });
});
