import { test, expect } from '../../fixtures/test';
import { mockApi, mockApplistBoot } from '../../fixtures/api-mocks';

test.describe('Login page', () => {
  test('renders the sign-in form', async ({ page }) => {
    await page.goto('/login.html');
    await expect(page).toHaveTitle(/Sign in - Trustant/);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.locator('#username')).toBeFocused();
    await expect(page.locator('#password')).toHaveAttribute('type', 'password');
    await expect(page.locator('#loginError')).toBeHidden();
  });

  test('shows the server error and clears the password on failure', async ({ page }) => {
    const calls = await mockApi(page, '/api/auth/login', { error: 'Invalid credentials' }, { status: 401 });
    await page.goto('/login.html');
    await page.locator('#username').fill('admin');
    await page.locator('#password').fill('wrong');
    await page.locator('#submitButton').click();
    await expect(page.locator('#loginError')).toHaveText('Invalid credentials');
    await expect(page.locator('#password')).toHaveValue('');
    await expect(page.locator('#password')).toBeFocused();
    expect(calls).toEqual([{ username: 'admin', password: 'wrong' }]);
  });

  test('redirects to the safe "next" path on success', async ({ page }) => {
    await mockApi(page, '/api/auth/login', { ok: true });
    await page.goto('/login.html?next=' + encodeURIComponent('/api/version'));
    await page.locator('#username').fill('admin');
    await page.locator('#password').fill('right');
    await page.locator('#submitButton').click();
    await expect(page).toHaveURL(/\/api\/version$/);
  });

  test('ignores an off-site "next" and goes to /', async ({ page }) => {
    await mockApi(page, '/api/auth/login', { ok: true });
    await page.route(/\/(\?.*)?$/, (r) =>
      new URL(r.request().url()).pathname === '/' ? r.fulfill({ contentType: 'text/html', body: 'home' }) : r.fallback(),
    );
    await page.goto('/login.html?next=' + encodeURIComponent('//evil.example.com/'));
    await page.locator('#username').fill('admin');
    await page.locator('#password').fill('right');
    await page.locator('#submitButton').click();
    await expect(page).toHaveURL(/nip\.io:\d+\/$|\/$/);
    expect(new URL(page.url()).hostname).not.toContain('evil');
  });
});

test.describe('Authentication gate', () => {
  test('a 401 session redirects applist to login with "next"', async ({ page }) => {
    await mockApplistBoot(page);
    await mockApi(page, '/api/auth/session', { error: 'unauthorized' }, { status: 401 });
    await page.goto('/applist.html');
    await expect(page).toHaveURL(/\/login\.html\?next=%2Fapplist\.html/);
  });

  test('Logout is shown only when auth is enabled', async ({ page }) => {
    await mockApplistBoot(page);
    await mockApi(page, '/api/auth/session', { enabled: true, csrf: 'csrf-token' });
    await page.goto('/applist.html');
    await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible();
  });

  test('Logout is hidden when auth is disabled', async ({ page }) => {
    await mockApplistBoot(page);
    await mockApi(page, '/api/auth/session', { enabled: false });
    await page.goto('/applist.html');
    await expect(page.locator('#appCount')).not.toHaveText('Loading...');
    await expect(page.getByRole('button', { name: 'Logout' })).toBeHidden();
  });

  test('Logout posts to /api/auth/logout and returns to login', async ({ page }) => {
    await mockApplistBoot(page);
    await mockApi(page, '/api/auth/session', { enabled: true, csrf: 'csrf-token' });
    const calls = await mockApi(page, '/api/auth/logout', { ok: true }, { method: 'POST' });
    await page.goto('/applist.html');
    await page.getByRole('button', { name: 'Logout' }).click();
    await expect(page).toHaveURL(/\/login\.html$/);
    expect(calls).toHaveLength(1);
  });

  test('effectful calls carry the CSRF header when auth is enabled', async ({ page }) => {
    await mockApplistBoot(page);
    await mockApi(page, '/api/auth/session', { enabled: true, csrf: 'csrf-token' });
    let csrf: string | undefined;
    await page.route('**/api/undeploy', (route) => {
      csrf = route.request().headers()['x-trustant-csrf'];
      return route.fulfill({ json: { message: 'Undeploy completed' } });
    });
    await page.goto('/applist.html');
    await page.locator('#gridViewBtn').click();
    await page.getByRole('button', { name: 'Undeploy' }).first().click();
    await page.locator('#undeployConfirmButtons').getByRole('button', { name: 'Undeploy' }).click();
    await expect(page.locator('#undeployResultText')).toHaveText('Undeploy completed');
    expect(csrf).toBe('csrf-token');
  });
});
