# Test results

Results of the Playwright suite against **Trustant Desktop** at `http://trustant.127.0.0.1.nip.io:8910`,
run on macOS with Google Chrome (`PW_CHANNEL=chrome`). The default suite ran against **v1.1.0**
(build `local_26.363.1555`). The full-stack e2e last ran against **v1.0.3** (build `local_26.330.1045`)
and has not been run on v1.1.0 yet.

| Suite | Command | Tests | Result | Duration | Date |
| --- | --- | --- | --- | --- | --- |
| Default (API + UI, safe) | `npm test` | 80 | ✅ 80 passed, 0 failed, 0 flaky | 35 s | 2026-12-29 |
| Full-stack e2e | `npm run test:e2e` | 1 | ✅ 1 passed | 6.4 min | 2026-11-27 |

## How to run the tests

Trustant must already be running on port 8910.

```bash
cd trustant-testsuite
npm install

# Safe suite: read-only API checks plus UI tests with every state-changing call mocked.
# It never changes your workspace. About 1 minute.
PW_CHANNEL=chrome npm test

# Real full-stack e2e: creates a trureact app, drives the AI agent, checks
# PostgreSQL/Redis/S3/Milvus, then undeploys and deletes the app.
# Uses AI credits. About 6-30 minutes. caffeinate keeps the Mac awake.
caffeinate -i env PW_CHANNEL=chrome npm run test:e2e

# Open the HTML report of the last run
npm run report
```

Without `PW_CHANNEL=chrome` you need the bundled browser: `npx playwright install chromium`.

Run only part of the suite:

```bash
PW_CHANNEL=chrome npm run test:api                 # API smoke only
PW_CHANNEL=chrome npm run test:ui                  # UI only
PW_CHANNEL=chrome npx playwright test tests/ui/login.spec.ts
PW_CHANNEL=chrome npx playwright test -g "trureact"   # tests whose title matches
PW_CHANNEL=chrome npm run test:headed              # watch the browser
```

E2E options (environment variables):

| Variable | Default | Purpose |
| --- | --- | --- |
| `E2E_KEEP_APP=1` | off | Keep the created app afterwards, for inspection |
| `E2E_APP=<name>` | none | Reuse an existing app instead of creating one (it is kept) |
| `E2E_FOLLOW_UPS` | `3` | Times to ask the agent to continue if a service is not `OK` |
| `E2E_AGENT_TIMEOUT_MIN` | `30` | Minutes to wait for the agent in each round |
| `E2E_TIMEOUT_MIN` | `90` | Total timeout of the e2e test |
| `E2E_PROMPT` | built-in | Replace the request sent to the agent |
| `E2E_TRACE=1` | off | Record a Playwright trace (debug only, saving it can hang at the end) |
| `E2E_RETRIES` | `0` | Retries (each one is another full AI run) |

## Full-stack e2e: trureact + PostgreSQL + Redis + S3 + Milvus

[tests/e2e/trureact-fullstack.spec.ts](tests/e2e/trureact-fullstack.spec.ts): ✅ **passed in 6.4 min** (2026-11-27)

| Step | Result |
| --- | --- |
| Add App → New application → starter **trureact** (repo locked to `trustable-ai/trureact`), name `e2e<timestamp>`, Create | ✅ `POST /api/repo` payload correct, "Application Created", app listed |
| Edit → editor `app.html` with chat (`#leftFrame`) and preview (`#rightFrame`) | ✅ both frames loaded |
| Prompt sent to the TruACP agent (Service Check section on the home page) | ✅ agent finished in about 5 min, no follow-up needed |
| Live preview `vite.<domain>`: `svc-postgresql` | ✅ OK |
| Live preview: `svc-redis` | ✅ OK |
| Live preview: `svc-s3` | ✅ OK |
| Live preview: `svc-milvus` | ✅ OK |
| Same four results in the editor's preview pane | ✅ OK |
| Undeploy and Delete from the app list, app gone from `/api/repo` | ✅ workspace back to its original apps |

Log of the passing run:

```
[agent 0m] Thinking 0s
[agent 4m] Thinking 4:01
[agent 5m] idle
[round 0] services: {"postgresql":"OK","redis":"OK","s3":"OK","milvus":"OK"}
[check] editor preview pane
[cleanup] undeploy
[cleanup] delete
[cleanup] done
  1 passed (6.4m)
```

History of the e2e runs while the test was being built:

| Run | Outcome | Cause and fix |
| --- | --- | --- |
| 1 | ❌ | Chat selectors taken from the wrong UI. Switched to the TruACP web UI selectors |
| 2 | ❌ | The Mac went to sleep during the run. Runs now use `caffeinate -i` |
| 3 | ❌ | The agent stopped before finishing. Added follow-up rounds and per-round transcripts |
| 4–8 | ❌ timeout | **All four services were OK every time.** The test then hung: first on screenshots of pages embedding the Vite app, then on saving the Playwright trace (it waits on the chat's never-ending stream). Screenshots and tracing are now off for e2e, cleanup uses a fresh tab |
| 9 | ✅ | Passed in 6.4 min |

## Default suite: 80/80 passed

Run on 2026-12-29 with `PW_CHANNEL=chrome npm test` (Playwright 1.66.1, 35 s).

### [tests/api/smoke.spec.ts](tests/api/smoke.spec.ts): 14/14 passed

| Group | Test | Result | Time |
| --- | --- | --- | --- |
| API smoke (read-only) | localhost:8910 redirects to the trustant.<domain> host | ✅ passed | 0.0 s |
| API smoke (read-only) | GET / serves the Trustant splash page | ✅ passed | 5.0 s |
| API smoke (read-only) | GET /login.html is served | ✅ passed | 5.0 s |
| API smoke (read-only) | GET /configure.html is served | ✅ passed | 5.0 s |
| API smoke (read-only) | GET /applist.html is served | ✅ passed | 5.0 s |
| API smoke (read-only) | GET /app.html is served | ✅ passed | 5.0 s |
| API smoke (read-only) | GET /api/version reports version and build | ✅ passed | 5.0 s |
| API smoke (read-only) | GET /api/status exposes a consistent model catalog | ✅ passed | 5.6 s |
| API smoke (read-only) | GET /api/initstatus reports the workspace is not initializing | ✅ passed | 5.0 s |
| API smoke (read-only) | GET /api/auth/session reports whether auth is enabled | ✅ passed | 5.0 s |
| API smoke (read-only) | GET /api/starters lists the trureact starter with its templates | ✅ passed | 5.6 s |
| API smoke (read-only) | GET /api/repo lists applications as {name, repo} | ✅ passed | 5.0 s |
| API smoke (read-only) | GET /api/configuration returns a configured provider | ✅ passed | 5.0 s |
| API smoke (read-only) | unknown API path is not a 2xx | ✅ passed | 5.0 s |

### [tests/ui/applist-modals.spec.ts](tests/ui/applist-modals.spec.ts): 27/27 passed

| Group | Test | Result | Time |
| --- | --- | --- | --- |
| Add App modal (New application from a starter) | lists starters plus "My Application Starter" | ✅ passed | 1.2 s |
| Add App modal (New application from a starter) | choosing trureact locks the repository and proposes the name | ✅ passed | 1.2 s |
| Add App modal (New application from a starter) | "My Application Starter" unlocks the repository field | ✅ passed | 1.1 s |
| Add App modal (New application from a starter) | a typed name is not overwritten by a later starter choice | ✅ passed | 1.1 s |
| Add App modal (New application from a starter) | rejects invalid name "abc" | ✅ passed | 1.2 s |
| Add App modal (New application from a starter) | rejects invalid name "1startsdigit" | ✅ passed | 1.2 s |
| Add App modal (New application from a starter) | rejects invalid name "has-dash1" | ✅ passed | 1.3 s |
| Add App modal (New application from a starter) | rejects invalid name "waytoolongapplicationname1" | ✅ passed | 1.3 s |
| Add App modal (New application from a starter) | rejects a duplicate name (case-insensitive) | ✅ passed | 1.4 s |
| Add App modal (New application from a starter) | creates a trureact app with its templates repository | ✅ passed | 1.6 s |
| Add App modal (New application from a starter) | shows a server-side creation error | ✅ passed | 1.4 s |
| Add App modal (New application from a starter) | Cancel closes and resets the form | ✅ passed | 1.1 s |
| Add App modal (New application from a starter) | a click outside does not close it | ✅ passed | 1.2 s |
| Add App modal (Import from Lovable) | explains the import and swaps the starter list for a repository | ✅ passed | 1.2 s |
| Add App modal (Import from Lovable) | sends source "lovable" and shows the import report | ✅ passed | 1.4 s |
| Add App modal (Import from Lovable) | a repository that is not a Lovable project is reported | ✅ passed | 1.4 s |
| Add App modal (Import from Lovable) | switching modes keeps what was typed in each | ✅ passed | 1.5 s |
| Add App modal (From a template) | is hidden when no applications are published | ✅ passed | 1.2 s |
| Add App modal (From a template) | is offered when applications are published | ✅ passed | 1.2 s |
| Per-application modals (mocked) | Undeploy: cancel does nothing, confirm calls the API | ✅ passed | 1.4 s |
| Per-application modals (mocked) | Undeploy: failure is reported | ✅ passed | 1.4 s |
| Per-application modals (mocked) | Delete: cancel, then confirm sends DELETE /api/repo | ✅ passed | 1.5 s |
| Per-application modals (mocked) | Edit: a launch error is shown in the launch modal | ✅ passed | 1.4 s |
| Per-application modals (mocked) | Edit: streamed launch progress reaches 100% and opens the editor | ✅ passed | 1.1 s |
| Per-application modals (mocked) | Publish: Change settings after a failure reopens the stored settings | ✅ passed | 1.3 s |
| Per-application modals (mocked) | Publish: a successful publish does not offer Change settings | ✅ passed | 1.2 s |
| Per-application modals (mocked) | Env opens the per-app configuration page | ✅ passed | 1.1 s |

### [tests/ui/applist.spec.ts](tests/ui/applist.spec.ts): 13/13 passed

| Group | Test | Result | Time |
| --- | --- | --- | --- |
| Application list (live, read-only) | renders every application returned by /api/repo | ✅ passed | 6.3 s |
| Application list (live, read-only) | shows the release tag from /api/version | ✅ passed | 6.0 s |
| Application list (mocked data) | summary metrics count production, development and repos | ✅ passed | 0.9 s |
| Application list (mocked data) | list view is the default and sorts by name | ✅ passed | 1.0 s |
| Application list (mocked data) | grid view renders cards with actions | ✅ passed | 1.0 s |
| Application list (mocked data) | sort by repository | ✅ passed | 0.9 s |
| Application list (mocked data) | search filters by name and repository | ✅ passed | 1.0 s |
| Application list (mocked data) | production / development filters | ✅ passed | 1.1 s |
| Application list (mocked data) | License link opens the legal modal | ✅ passed | 1.0 s |
| Application list edge cases | empty workspace | ✅ passed | 0.9 s |
| Application list edge cases | backend failure shows an error | ✅ passed | 0.9 s |
| Application list edge cases | operator message from /api/status is shown as a banner | ✅ passed | 1.0 s |
| Application list edge cases | unconfigured workspace redirects to the splash | ✅ passed | 0.7 s |

### [tests/ui/login.spec.ts](tests/ui/login.spec.ts): 9/9 passed

| Group | Test | Result | Time |
| --- | --- | --- | --- |
| Login page | renders the sign-in form | ✅ passed | 0.9 s |
| Login page | shows the server error and clears the password on failure | ✅ passed | 1.0 s |
| Login page | redirects to the safe "next" path on success | ✅ passed | 1.0 s |
| Login page | ignores an off-site "next" and goes to / | ✅ passed | 1.0 s |
| Authentication gate | a 401 session redirects applist to login with "next" | ✅ passed | 1.0 s |
| Authentication gate | Logout is shown only when auth is enabled | ✅ passed | 1.0 s |
| Authentication gate | Logout is hidden when auth is disabled | ✅ passed | 1.0 s |
| Authentication gate | Logout posts to /api/auth/logout and returns to login | ✅ passed | 1.2 s |
| Authentication gate | effectful calls carry the CSRF header when auth is enabled | ✅ passed | 1.2 s |

### [tests/ui/provider.spec.ts](tests/ui/provider.spec.ts): 9/9 passed

| Group | Test | Result | Time |
| --- | --- | --- | --- |
| Private AI provider dialog | focuses the base URL field | ✅ passed | 0.9 s |
| Private AI provider dialog | rejects invalid endpoint "" | ✅ passed | 1.0 s |
| Private AI provider dialog | rejects invalid endpoint "not a url" | ✅ passed | 1.0 s |
| Private AI provider dialog | rejects invalid endpoint "http://host:8000" | ✅ passed | 1.2 s |
| Private AI provider dialog | rejects invalid endpoint "ftp://host/v1" | ✅ passed | 1.3 s |
| Private AI provider dialog | reports a discovery failure | ✅ passed | 1.1 s |
| Private AI provider dialog | reports an endpoint with no models | ✅ passed | 1.1 s |
| Private AI provider dialog | https endpoint without key asks for confirmation | ✅ passed | 1.8 s |
| Private AI provider dialog | Cancel returns to the provider choice | ✅ passed | 1.1 s |

### [tests/ui/splash.spec.ts](tests/ui/splash.spec.ts): 8/8 passed

| Group | Test | Result | Time |
| --- | --- | --- | --- |
| Splash / provider choice | shows logo, title and the live version | ✅ passed | 6.0 s |
| Splash / provider choice | provider modal lists Cloud AI, Private AI and MCP (live) | ✅ passed | 1.0 s |
| Splash / provider choice | Sovereign AI card is shown only when regolo is enabled | ✅ passed | 1.0 s |
| Splash / provider choice | Sovereign AI card is removed when regolo is disabled | ✅ passed | 1.0 s |
| Splash / provider choice | the MCP card explains how to connect Claude, Close returns to the choice | ✅ passed | 1.0 s |
| Splash / provider choice | an unconfigured workspace lands on the provider choice | ✅ passed | 1.0 s |
| Splash / provider choice | a provider without a default model is sent to configure setup | ✅ passed | 0.9 s |
| Splash / provider choice | waits for workspace initialization before booting | ✅ passed | 2.2 s |
