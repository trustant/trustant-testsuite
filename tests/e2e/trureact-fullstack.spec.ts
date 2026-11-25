import { test, expect, type APIRequestContext, type FrameLocator, type Page } from '@playwright/test';
import { PREVIEW_URL } from '../../fixtures/env';
import { FULLSTACK_PROMPT, SERVICES } from '../../fixtures/prompts';

/**
 * Full-stack end-to-end:
 *   Add App -> trureact starter -> launch editor -> ask the agent to build a
 *   React page that round-trips PostgreSQL, Redis, S3 and Milvus -> verify
 *   every service reports OK in the live preview -> undeploy + delete.
 *
 * This REALLY changes the workspace and spends AI credits. Run it only with
 * `npm run test:e2e`. Set E2E_KEEP_APP=1 to keep the app for debugging, or
 * E2E_APP=<existing app> to skip creation and reuse an app (it is then kept).
 */

const REUSE_APP = process.env.E2E_APP;
const KEEP_APP = process.env.E2E_KEEP_APP === '1' || !!REUSE_APP;
const AGENT_TIMEOUT = Number(process.env.E2E_AGENT_TIMEOUT_MIN ?? 30) * 60_000;
const LAUNCH_TIMEOUT = 10 * 60_000;
/** How long the agent must stay idle before we consider the turn finished. */
const IDLE_SETTLE_MS = 20_000;

const appName = REUSE_APP ?? `e2e${Date.now().toString(36)}`;

test.describe.configure({ mode: 'serial' });

test.describe('trureact full-stack app (React + PostgreSQL + Redis + S3 + Milvus)', () => {
  test.skip(!/^[a-zA-Z][a-zA-Z0-9]{5,19}$/.test(appName), `invalid app name ${appName}`);

  let created = false;

  test.afterAll(async ({ playwright }) => {
    // Best-effort API cleanup, in case the UI cleanup step did not run.
    const request = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
    try {
      await request.delete('/api/launch').catch(() => undefined);
      if (created && !KEEP_APP && (await appExists(request, appName))) {
        await request.post('/api/undeploy', { data: { name: appName } }).catch(() => undefined);
        await request.delete('/api/repo', { data: { name: appName } }).catch(() => undefined);
      }
    } finally {
      await request.dispose();
    }
  });

  test('create, build with the agent, verify every service, clean up', async ({ page, request }, testInfo) => {
    await test.step('open the application list', async () => {
      await page.goto('/applist.html');
      await expect(page).toHaveURL(/applist\.html/);
      await expect(page.locator('#appCount')).not.toHaveText('Loading...');
    });

    if (!REUSE_APP) {
      await test.step(`Add App -> trureact -> create "${appName}"`, async () => {
        await page.getByRole('button', { name: 'Add App' }).click();
        await expect(page.locator('#addModal')).toBeVisible();
        await expect(page.locator('[data-add-app-mode="new"]')).toBeVisible();
        const trureact = page.locator('input[name="starterChoice"][value="trustable-ai/trureact"]');
        await expect(trureact).toBeAttached({ timeout: 60_000 });
        await trureact.check();
        await expect(page.locator('#appRepo')).toHaveValue('trustable-ai/trureact');
        await expect(page.locator('#appName')).toHaveValue('trureact');
        await page.locator('#appName').fill(appName);

        const createResponse = page.waitForResponse(
          (r) => r.url().endsWith('/api/repo') && r.request().method() === 'POST',
          { timeout: 5 * 60_000 },
        );
        await page.locator('#addAppForm').getByRole('button', { name: 'Create' }).click();
        const res = await createResponse;
        created = res.ok();
        expect(res.ok(), `POST /api/repo failed: ${await res.text()}`).toBeTruthy();
        const body = res.request().postDataJSON();
        expect(body).toMatchObject({ name: appName, repo: 'trustable-ai/trureact', templates: 'trustable-ai/trureact-templates' });

        await expect(page.locator('#creatingTitle')).toHaveText('Application Created', { timeout: 60_000 });
        await page.locator('#creatingResult').getByRole('button', { name: 'OK' }).click();
        await expect(page.locator('#appList')).toContainText(appName);
      });
    }

    await test.step('launch the editor (Edit)', async () => {
      await page.locator('#appSearch').fill(appName);
      await page.locator('#appList').getByRole('button', { name: 'Edit' }).first().click();
      await expect(page.locator('#launchModal')).toBeVisible();
      await page.waitForURL(/\/app\.html/, { timeout: LAUNCH_TIMEOUT }).catch(async (e) => {
        const err = await page.locator('#launchErrorText').innerText().catch(() => '');
        throw new Error(`launch did not reach app.html${err ? `: ${err}` : ''} (${(e as Error).message})`);
      });
      await expect(page.locator('#leftFrame')).toBeVisible();
      await expect(page.locator('#rightFrame')).toBeVisible();
    });

    const chat = page.frameLocator('#leftFrame');

    await test.step('ask the agent to build the service check page', async () => {
      const input = chat.locator('textarea.agent-client-chat-input-textarea');
      await expect(input).toBeVisible({ timeout: 5 * 60_000 });
      await expect(input).toBeEditable();
      await input.fill(FULLSTACK_PROMPT);
      await chat.locator('.agent-client-chat-send-button').click();
      await testInfo.attach('prompt', { body: FULLSTACK_PROMPT, contentType: 'text/plain' });
    });

    await test.step('wait for the agent to finish (auto-approving permissions)', async () => {
      try {
        await waitForAgent(page, chat, AGENT_TIMEOUT);
      } finally {
        await attachTranscript(chat, testInfo);
      }
    });

    await test.step('every service reports OK in the live preview', async () => {
      const preview = await page.context().newPage();
      try {
        await expect
          .poll(
            async () => {
              await preview.goto(PREVIEW_URL + '/', { waitUntil: 'domcontentloaded' }).catch(() => undefined);
              const results: Record<string, string> = {};
              for (const svc of SERVICES) {
                const el = preview.getByTestId(`svc-${svc}`);
                // Give the in-page checks time to resolve on each attempt.
                await expect(el).toHaveText(/^(OK|FAIL)/, { timeout: 60_000 }).catch(() => undefined);
                results[svc] = ((await el.textContent({ timeout: 1_000 }).catch(() => null)) ?? '<missing>').trim();
              }
              return results;
            },
            { timeout: 10 * 60_000, intervals: [5_000, 15_000, 30_000] },
          )
          .toEqual(Object.fromEntries(SERVICES.map((s) => [s, 'OK'])));
      } finally {
        await testInfo.attach('preview', { body: await preview.screenshot({ fullPage: true }), contentType: 'image/png' });
        await preview.close();
      }

      // The same page inside the editor's preview pane.
      const pane = page.frameLocator('#rightFrame');
      await page.locator('#reloadBtn').click();
      for (const svc of SERVICES) {
        await expect(pane.getByTestId(`svc-${svc}`)).toHaveText('OK', { timeout: 2 * 60_000 });
      }
    });

    if (!KEEP_APP) {
      await test.step('undeploy and delete the app from the list', async () => {
        await request.delete('/api/launch').catch(() => undefined);
        await page.goto('/applist.html');
        await page.locator('#gridViewBtn').click();
        await page.locator('#appSearch').fill(appName);
        const card = page.locator('#appList > .nu-card').filter({ hasText: appName });

        await card.getByRole('button', { name: 'Undeploy' }).click();
        await page.locator('#undeployConfirmButtons').getByRole('button', { name: 'Undeploy' }).click();
        await expect(page.locator('#undeployResult')).toBeVisible({ timeout: 5 * 60_000 });
        await page.locator('#undeployResult').getByRole('button', { name: 'Continue' }).click();

        await card.getByRole('button', { name: 'Delete' }).click();
        await page.locator('#deleteConfirmButtons').getByRole('button', { name: 'Delete' }).click();
        await expect(page.locator('#deleteResultText')).toHaveText('Application deleted successfully', { timeout: 5 * 60_000 });
        await page.locator('#deleteResult').getByRole('button', { name: 'Continue' }).click();
        await expect.poll(() => appExists(request, appName)).toBe(false);
      });
    }
  });
});

async function appExists(request: APIRequestContext, name: string): Promise<boolean> {
  const res = await request.get('/api/repo');
  if (!res.ok()) return false;
  const apps: { name: string }[] = await res.json();
  return apps.some((a) => a.name.toLowerCase() === name.toLowerCase());
}

/**
 * The TruACP send button has the `sending` class while the agent works.
 * Finished = it was busy at least once and has then been idle for
 * IDLE_SETTLE_MS with no pending permission request. Permission requests are
 * approved as they appear; a pending question/permission that cannot be
 * approved fails the test.
 */
async function waitForAgent(page: Page, chat: FrameLocator, timeout: number) {
  const send = chat.locator('.agent-client-chat-send-button');
  const deadline = Date.now() + timeout;
  let sawBusy = false;
  let idleSince = 0;

  while (Date.now() < deadline) {
    const permission = chat.locator('.agent-client-message-permission-request').last();
    if (await permission.isVisible().catch(() => false)) {
      const allow = permission
        .locator('.agent-client-permission-kind-allow_always, .agent-client-permission-kind-allow_once')
        .first();
      if (await allow.isVisible().catch(() => false)) {
        await allow.click();
        idleSince = 0;
        continue;
      }
    }

    const busy = /\bsending\b/.test((await send.getAttribute('class').catch(() => '')) ?? '');
    if (busy) {
      sawBusy = true;
      idleSince = 0;
    } else if (sawBusy) {
      idleSince ||= Date.now();
      if (Date.now() - idleSince >= IDLE_SETTLE_MS) return;
    }
    await page.waitForTimeout(2_000);
  }
  throw new Error(`agent did not finish within ${Math.round(timeout / 60_000)} minutes`);
}

async function attachTranscript(chat: FrameLocator, testInfo: import('@playwright/test').TestInfo) {
  const text = await chat
    .locator('body')
    .innerText({ timeout: 10_000 })
    .catch((e) => `<transcript unavailable: ${(e as Error).message}>`);
  await testInfo.attach('agent-transcript', { body: text, contentType: 'text/plain' });
}
