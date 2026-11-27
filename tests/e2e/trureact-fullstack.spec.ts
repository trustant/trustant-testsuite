import { writeFileSync } from 'node:fs';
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
/** Follow-up "please continue" messages if the services are not all OK yet. */
const FOLLOW_UPS = Number(process.env.E2E_FOLLOW_UPS ?? 3);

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

    const send = async (text: string) => {
      const input = chat.locator('footer.composer textarea');
      await expect(input).toBeVisible({ timeout: 5 * 60_000 });
      // Enabled once the agent session is ready / idle.
      await expect(input).toBeEditable({ timeout: 5 * 60_000 });
      await input.fill(text);
      await chat.locator('footer.composer').getByRole('button', { name: 'Send' }).click();
    };

    await test.step('ask the agent to build the service check page', async () => {
      await send(FULLSTACK_PROMPT);
      await testInfo.attach('prompt', { body: FULLSTACK_PROMPT, contentType: 'text/plain' });
    });

    const preview = await page.context().newPage();
    const expected = Object.fromEntries(SERVICES.map((s) => [s, 'OK']));
    let results: Record<string, string> = {};

    try {
      for (let round = 0; round <= FOLLOW_UPS; round++) {
        await test.step(`round ${round}: wait for the agent, then check the preview`, async () => {
          try {
            await waitForAgent(page, chat, AGENT_TIMEOUT);
          } finally {
            await saveTranscript(chat, testInfo, round);
          }
          results = await readServices(preview);
          console.log(`[round ${round}] services: ${JSON.stringify(results)}`);
        });
        if (JSON.stringify(results) === JSON.stringify(expected)) break;
        if (round < FOLLOW_UPS) {
          await test.step(`round ${round}: ask the agent to continue`, async () => {
            await send(followUpPrompt(results));
          });
        }
      }
      await test.step('every service reports OK in the live preview', async () => {
        expect(results, 'service check results on the live preview').toEqual(expected);
      });
    } finally {
      // Screenshots/close of the standalone preview tab have hung forever in
      // practice (background tab never renders a frame), and Playwright's own
      // timeouts did not fire: bound every call with a hard deadline.
      console.log('[cleanup] closing the preview tab');
      await withTimeout(preview.close(), 15_000);
      await withTimeout(page.bringToFront(), 15_000);
    }

    await test.step('the editor preview pane shows the same results', async () => {
      console.log('[check] editor preview pane');
      const pane = page.frameLocator('#rightFrame');
      await page.locator('#reloadBtn').click();
      for (const svc of SERVICES) {
        await expect(pane.getByTestId(`svc-${svc}`)).toHaveText('OK', { timeout: 2 * 60_000 });
      }
      // No page.screenshot() here: on pages embedding the Vite app it hangs
      // inside the Playwright driver and wedges every later call on the page.
      // The trace (trace: 'on') already records the page at each step.
    });

    if (!KEEP_APP) {
      await test.step('undeploy and delete the app from the list', async () => {
        // Leave the editor first: its chat/preview frames are connected to the
        // servers that stopping the launch kills, and navigating that page away
        // has hung forever. Use a fresh tab for the list.
        console.log('[cleanup] closing the editor tab');
        await withTimeout(page.close(), 15_000);
        console.log('[cleanup] stopping the launch');
        await withTimeout(request.delete('/api/launch', { timeout: 60_000 }), 70_000);
        const list = await page.context().newPage();
        console.log('[cleanup] opening the list');
        await list.goto('/applist.html');
        await list.locator('#gridViewBtn').click();
        await list.locator('#appSearch').fill(appName);
        const card = list.locator('#appList > .nu-card').filter({ hasText: appName });

        console.log('[cleanup] undeploy');
        await card.getByRole('button', { name: 'Undeploy' }).click();
        await list.locator('#undeployConfirmButtons').getByRole('button', { name: 'Undeploy' }).click();
        await expect(list.locator('#undeployResult')).toBeVisible({ timeout: 5 * 60_000 });
        await list.locator('#undeployResult').getByRole('button', { name: 'Continue' }).click();

        console.log('[cleanup] delete');
        await card.getByRole('button', { name: 'Delete' }).click();
        await list.locator('#deleteConfirmButtons').getByRole('button', { name: 'Delete' }).click();
        await expect(list.locator('#deleteResultText')).toHaveText('Application deleted successfully', { timeout: 5 * 60_000 });
        await list.locator('#deleteResult').getByRole('button', { name: 'Continue' }).click();
        await expect.poll(() => appExists(request, appName)).toBe(false);
        console.log('[cleanup] done');
      });
    }
  });
});

/** Resolve to the promise's value, or to null after `ms` (never rejects). */
async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)));
  try {
    return await Promise.race([p.catch(() => null), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function appExists(request: APIRequestContext, name: string): Promise<boolean> {
  const res = await request.get('/api/repo');
  if (!res.ok()) return false;
  const apps: { name: string }[] = await res.json();
  return apps.some((a) => a.name.toLowerCase() === name.toLowerCase());
}

/**
 * While TruACP works it shows an `.activity` status row and the composer
 * button turns into "Stop". Finished = it was busy at least once and has then
 * been idle for IDLE_SETTLE_MS with no pending permission request.
 * Permission requests are approved as they appear (prefer "always", then
 * "allow"/"yes", else the first option).
 */
async function waitForAgent(page: Page, chat: FrameLocator, timeout: number) {
  const activity = chat.locator('.activity[role="status"]');
  const stop = chat.locator('footer.composer button.stop');
  const deadline = Date.now() + timeout;
  let sawBusy = false;
  let idleSince = 0;
  const started = Date.now();
  let lastLog = 0;

  while (Date.now() < deadline) {
    if (Date.now() - lastLog > 60_000) {
      lastLog = Date.now();
      const label = (await activity.innerText({ timeout: 1_000 }).catch(() => '')).replace(/\s+/g, ' ');
      console.log(`[agent ${Math.round((Date.now() - started) / 60_000)}m] ${label || (sawBusy ? 'idle' : 'not started')}`);
    }
    const options = chat.locator('.permission .perm-options button');
    if ((await options.count().catch(() => 0)) > 0) {
      const preferred = [/always/i, /allow|yes|approve|accept/i];
      let target = options.first();
      for (const re of preferred) {
        const m = options.filter({ hasText: re });
        if ((await m.count()) > 0) {
          target = m.first();
          break;
        }
      }
      await target.click().catch(() => undefined);
      idleSince = 0;
      continue;
    }

    const busy =
      (await activity.isVisible().catch(() => false)) || (await stop.isVisible().catch(() => false));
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

async function saveTranscript(chat: FrameLocator, testInfo: import('@playwright/test').TestInfo, round: number) {
  const text = await chat
    .locator('.messages')
    .innerText({ timeout: 10_000 })
    .catch((e) => `<transcript unavailable: ${(e as Error).message}>`);
  const path = testInfo.outputPath(`agent-transcript-round${round}.txt`);
  writeFileSync(path, text);
  await testInfo.attach(`agent-transcript-round${round}`, { path, contentType: 'text/plain' });
}

/** Load the live preview and read the four service lines (quickly). */
async function readServices(preview: Page): Promise<Record<string, string>> {
  await preview.goto(PREVIEW_URL + '/', { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
  // Wait until every line has a final result, or give up after 90s.
  await expect
    .poll(
      async () => {
        for (const svc of SERVICES) {
          const t = (await preview.getByTestId(`svc-${svc}`).textContent({ timeout: 500 }).catch(() => null)) ?? '';
          if (!/^\s*(OK|FAIL)/.test(t)) return false;
        }
        return true;
      },
      { timeout: 90_000, intervals: [2_000] },
    )
    .toBe(true)
    .catch(() => undefined);
  const results: Record<string, string> = {};
  for (const svc of SERVICES) {
    results[svc] = ((await preview.getByTestId(`svc-${svc}`).textContent({ timeout: 500 }).catch(() => null)) ?? '<missing>').trim();
  }
  return results;
}

function followUpPrompt(results: Record<string, string>): string {
  const lines = Object.entries(results).map(([k, v]) => `- ${k}: ${v}`);
  return [
    'The Service Check on the home page is not complete yet. This is what the preview shows now:',
    ...lines,
    'Please continue until all four lines (data-testid svc-postgresql, svc-redis, svc-s3, svc-milvus) show exactly "OK".',
    'Fix the backend, deploy it, run the setup, and verify in the browser. Do not ask me questions.',
  ].join('\n');
}
