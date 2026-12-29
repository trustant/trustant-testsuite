# trustant-testsuite

Playwright test suite for **Trustant Desktop**, the private AI workbench served on port **8910**.

## How to run the tests

Trustant must already be running on port 8910. You need Node.js 20 or later.

```bash
npm install

# Safe suite (API + UI, never changes your workspace), about 1 min
PW_CHANNEL=chrome npm test

# Real full-stack e2e: trureact app with PostgreSQL, Redis, S3 and Milvus
# (creates and then deletes an app, uses AI credits), about 6-30 min
caffeinate -i env PW_CHANNEL=chrome npm run test:e2e

# HTML report of the last run
npm run report
```

`PW_CHANNEL=chrome` uses your installed Google Chrome. Without it, run `npx playwright install chromium` first.
`caffeinate -i` keeps the Mac awake during the long e2e run. See [Configuration](#configuration) for all options.

Latest results: **80/80** default tests passed on Trustant v1.1.0. The **full-stack e2e** last passed on v1.0.3.
See [Results.md](Results.md).

`http://localhost:8910` (forwarded from the Lima VM) redirects to
`http://trustant.127.0.0.1.nip.io:8910/`, and the suite talks to that host directly.
When an application is launched, Trustant also serves two more hosts on the same domain:

| Host | What it is |
| --- | --- |
| `trustant.<domain>` | Trustant UI (`index.html`, `login.html`, `configure.html`, `applist.html`, `app.html`) and the JSON API `/api/*` |
| `truacp.<domain>` | TruACP, the AI agent chat (left pane of the editor) |
| `vite.<domain>` | Vite dev preview of the launched app (right pane of the editor) |

## Quick start

```bash
npm install
npx playwright install chromium   # or skip it and use your Chrome: PW_CHANNEL=chrome

npm test            # everything that is safe on a live workspace (API + UI)
npm run test:e2e    # the real full-stack end-to-end (slow, creates an app, spends AI credits)
npm run report      # open the HTML report of the last run
```

Trustant must already be running. The global setup calls `/api/version` and stops with a
clear message if the app is not reachable.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `TRUSTANT_URL` | `http://trustant.127.0.0.1.nip.io:8910` | Base URL of the Trustant UI/API. The chat and preview hosts are derived from it |
| `TRUSTANT_LOCAL_URL` | `http://127.0.0.1:8910` | Port-forward address, used only to test the redirect |
| `PW_CHANNEL` | *(bundled Chromium)* | `chrome` uses the installed Google Chrome |
| `E2E_APP` | *(create a new one)* | Reuse an existing app in the e2e instead of creating one (it is kept) |
| `E2E_KEEP_APP` | `0` | `1` keeps the app created by the e2e, for debugging |
| `E2E_PROMPT` | see [fixtures/prompts.ts](fixtures/prompts.ts) | Override the request sent to the agent |
| `E2E_AGENT_TIMEOUT_MIN` | `30` | How long to wait for the agent to finish its work |
| `E2E_FOLLOW_UPS` | `3` | If some services are not `OK` after the agent stops, how many times to ask it to continue |
| `E2E_TIMEOUT_MIN` | `90` | Total timeout of an e2e test |
| `E2E_TRACE` | `0` | `1` records a Playwright trace of the e2e (debug only: saving it can hang at the end) |
| `E2E_RETRIES` | `0` | Retries of the e2e (each retry is another full AI run) |

## Installer test on GitHub Actions

[.github/workflows/installer.yml](.github/workflows/installer.yml) is started by hand
(**Actions → Installer test → Run workflow**, or `gh workflow run installer.yml`). On an Ubuntu runner it:

1. installs Trustant with `curl -sL get.trustant.ai | bash`
   (the optional `trustant_ref` input selects a branch or tag);
2. starts it with `./start.sh -m`, then `./run.sh` in the background;
3. waits until port 8910 serves a page titled *Trustant* and the workspace is initialized;
4. seeds a placeholder AI provider, because a fresh install has none;
5. runs the `default` project and uploads the report and the Trustant logs.

The `e2e` project does not run there.

## Projects and safety

The suite has two Playwright projects:

- **`default`** (`npm test`): read-only API checks, plus UI tests that mock every call
  that would change something. You can run it against your real workspace.
  A safety guard in [fixtures/test.ts](fixtures/test.ts) applies to every UI test.
  It aborts any `/api/*` request that changes state and that the test did not mock
  (any non-GET, plus GETs that do something: `/api/launch`, `/api/configure`, `/api/redeploy`,
  `/api/ollama-connect`, `/api/testmodel`, `/api/terminal`). It then fails the test and lists
  the blocked calls.
- **`e2e`** (`npm run test:e2e`): the real thing. It creates an app, launches the editor,
  drives the AI agent, deploys, and cleans up afterwards. It runs serially, one test at a time.

`/api/configuration` contains secrets, so tests only assert on its shape and never log it.

## What is tested

### API smoke: [tests/api/smoke.spec.ts](tests/api/smoke.spec.ts) (live, read-only)

- `127.0.0.1:8910` redirects to the `trustant.<domain>` host.
- `/` and every page (`login`, `configure`, `applist`, `app`) are served.
- `/api/version`: version (`Trustant vX.Y.Z`), build, branch and the `regolo` flag.
- `/api/status`: each provider catalog has models, a default model that is in the catalog,
  and a `modelsVersion`.
- `/api/initstatus`: the workspace is not initializing.
- `/api/auth/session`: reports whether auth is enabled.
- `/api/starters`: lists `trureact` → `trustable-ai/trureact` with `trustable-ai/trureact-templates`.
- `/api/repo`: applications have the `{name, repo}` shape.
- `/api/configuration`: a provider and a default model are configured.
- An unknown API path does not return 2xx.

### Splash and provider choice: [tests/ui/splash.spec.ts](tests/ui/splash.spec.ts)

- Logo, title and the live version.
- The provider modal shows Cloud AI, Private AI and the MCP card (live, using `?choose=1`).
- The Sovereign AI card appears only when `regolo` is enabled: 4 cards with it, 3 without.
- The MCP card opens Configure MCP with its steps, and Close returns to the provider choice.
- An unconfigured workspace lands on the provider choice.
- A provider with no default model is sent to `configure.html?setup=1`.
- The splash waits for workspace initialization and shows the file count meanwhile.

### Private AI dialog: [tests/ui/provider.spec.ts](tests/ui/provider.spec.ts)

- The base URL field gets focus.
- Invalid endpoints are rejected (empty, not a URL, missing `/v1`, `ftp://`).
- A model-discovery failure is reported, and the payload sent is checked.
- An endpoint with no models is reported.
- An `https://` endpoint without an API key asks for confirmation. Dismissing it means nothing is called.
- Cancel returns to the provider choice.

### Login and authentication: [tests/ui/login.spec.ts](tests/ui/login.spec.ts)

- The sign-in form renders.
- On a failed login, the server error is shown and the password is cleared.
- On a successful login, the user goes to `next`. An off-site `next` (`//evil…`) is ignored.
- A `401` session redirects `applist` to `login.html?next=/applist.html`.
- The Logout button appears only when auth is enabled. Clicking it posts `/api/auth/logout` and returns to login.
- Calls that change state carry the `X-Trustant-CSRF` header when auth is enabled.

### Application list: [tests/ui/applist.spec.ts](tests/ui/applist.spec.ts)

- Live, read-only:
  - every app from `/api/repo` is rendered;
  - the total and count match;
  - the release tag and build come from `/api/version`.
- With mocked data:
  - metrics: total, production, development and repositories;
  - list view (the default) and grid view, with every action on each card;
  - production and "no repository" links;
  - sorting by name and by repository;
  - search by name and by repo, including "no matching" and "N of M";
  - the production and development filters;
  - the license modal.
- Edge cases:
  - an empty workspace;
  - a `/api/repo` failure;
  - the operator banner from `/api/status`;
  - an unconfigured workspace redirects to the splash.

### Application modals: [tests/ui/applist-modals.spec.ts](tests/ui/applist-modals.spec.ts) (mocked)

- **Add App → New application:**
  - the starters are listed, plus "My Application Starter";
  - choosing **trureact** locks the repo to `trustable-ai/trureact` and proposes the name;
  - your own starter unlocks the repo field;
  - a name you typed is not overwritten by a later starter choice;
  - invalid names and duplicate names (case-insensitive) are rejected;
  - creating sends `{name, repo, templates: "trustable-ai/trureact-templates"}`;
  - server errors are shown;
  - Cancel resets the form, and a click outside does not close it.
- **Add App → Import from Lovable:**
  - it explains the import and swaps the starter list for a repository;
  - creating sends `source: "lovable"` and shows the import report;
  - a repository that is not a Lovable project is reported;
  - switching modes keeps what was typed in each.
- **Add App → From a template:** offered only when applications are published.
- **Publish:** after a failure, Change settings reopens the form with the stored host and user. The stored
  password may stay empty only for that host and user. A success does not offer it.
- **Undeploy:** cancel, confirm (payload and output shown) and failure.
- **Delete:** cancel, and confirm sends `DELETE /api/repo`.
- **Edit (launch):**
  - an error is shown in the launch modal;
  - with a streamed SSE launch, progress reaches the end, the editor opens, and the `NAME`, `LEFT` (`truacp.`) and `RIGHT` (`vite.`) cookies are set.
- **Env** opens `appconfig.html?app=<name>`.

### Full-stack e2e: [tests/e2e/trureact-fullstack.spec.ts](tests/e2e/trureact-fullstack.spec.ts)

**React + PostgreSQL + Redis + S3 + Milvus**, run with `npm run test:e2e`:

1. **Add App** → *New application* → starter **trureact**. Checks that the repo is
   `trustable-ai/trureact`, gives the app a unique name (`e2e<timestamp>`), clicks **Create**, and
   checks the `POST /api/repo` payload and the "Application Created" result.
2. **Edit**: launches the app and waits for the editor (`app.html`) to show both the chat
   pane (`#leftFrame`, TruACP) and the preview pane (`#rightFrame`, Vite).
3. Types the request from [fixtures/prompts.ts](fixtures/prompts.ts) into the TruACP chat. It asks
   the agent for a *Service Check* section on the home page that does a real write/read round-trip on
   **PostgreSQL, Redis, S3 and Milvus**, with one element per service:
   `data-testid="svc-postgresql|svc-redis|svc-s3|svc-milvus"`, showing `OK` or `FAIL: …`.
4. Waits until the agent has finished: its activity row and Stop button are gone and the chat stays
   idle for 20 s. Permission requests are approved automatically as they appear. The chat transcript
   of every round is saved as `agent-transcript-round<N>.txt` and attached to the report.
5. Opens the live preview (`vite.<domain>`) and reads the four service lines. If any line is not
   `OK`, it sends the agent a follow-up with the current results and waits again, up to
   `E2E_FOLLOW_UPS` times. Then it asserts that **all four services report `OK`**, and checks the
   same result inside the editor's preview pane. The e2e takes no screenshots, because
   `page.screenshot()` hangs on pages that embed the Vite app. Tracing is off by default,
   because saving the trace waits forever on the chat's streamed responses. Set `E2E_TRACE=1`
   to debug a run that fails before that point.
6. **Undeploy** and **Delete** the app from the list, and verifies it is gone. A best-effort API
   cleanup in `afterAll` also stops the launch and removes the app if the test failed half-way.

Prerequisites:
- an AI provider configured with credits (the agent does the work);
- the platform services (PostgreSQL, Redis, S3, Milvus) enabled for the workspace.

Expect 10–30 minutes per run. On macOS, keep the Mac awake during the run, or sleep will break it:

```bash
caffeinate -i env PW_CHANNEL=chrome npm run test:e2e
```

## Layout

```
playwright.config.ts     projects "default" and "e2e"
global-setup.ts          checks that Trustant is reachable
fixtures/
  env.ts                 URLs (trustant./truacp./vite. hosts)
  test.ts                `test` with the safety guard for effectful API calls
  api-mocks.ts           mockApi() helper, fake apps/config/status/starters, mockApplistBoot()
  prompts.ts             the agent prompt and the list of services for the e2e
tests/
  api/smoke.spec.ts
  ui/splash.spec.ts
  ui/provider.spec.ts
  ui/login.spec.ts
  ui/applist.spec.ts
  ui/applist-modals.spec.ts
  e2e/trureact-fullstack.spec.ts
```

## Writing new tests

- Import `test` and `expect` from `fixtures/test.ts` in UI tests, so the safety guard is active.
- Mock what you need with `mockApi(page, '/api/…', body, { method, status })`. Mocks registered
  in the test take priority over the guard. `mockApi` returns the parsed request bodies, so you
  can assert on the payloads.
- `mockApplistBoot(page, apps)` makes `applist.html` boot deterministically: configured provider,
  current catalog, no GitHub, and the given apps.
- Prefer the app's existing element `id`s and `getByRole` / `getByText`.
- Anything that really changes the workspace belongs in `tests/e2e/`.
