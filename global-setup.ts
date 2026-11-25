import { BASE_URL } from './fixtures/env';

/** Fail fast, with a useful message, when Trustant is not running. */
export default async function globalSetup() {
  try {
    const res = await fetch(`${BASE_URL}/api/version`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { version?: string; build?: string };
    console.log(`Trustant under test: ${data.version ?? '?'} (build ${data.build ?? '?'}) at ${BASE_URL}`);
  } catch (e) {
    throw new Error(
      `Trustant is not reachable at ${BASE_URL}/api/version (${(e as Error).message}).\n` +
        'Start it first (Lima VM forwarding port 8910) or set TRUSTANT_URL.',
    );
  }
}
