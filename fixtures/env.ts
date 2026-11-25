/**
 * Where the application under test lives.
 *
 * `localhost:8910` (forwarded by the Lima VM) redirects to
 * `trustant.127.0.0.1.nip.io:8910`. The app derives the chat (`truacp.`) and
 * preview (`vite.`) hosts from the `trustant.` prefix, so the tests talk to the
 * FQDN host directly.
 */
export const LOCAL_URL = process.env.TRUSTANT_LOCAL_URL ?? 'http://127.0.0.1:8910';
export const BASE_URL = (process.env.TRUSTANT_URL ?? 'http://trustant.127.0.0.1.nip.io:8910').replace(/\/$/, '');

const base = new URL(BASE_URL);
/** Domain after the `trustant.` prefix, e.g. `127.0.0.1.nip.io`. */
export const DOMAIN = base.hostname.replace(/^trustant\./, '');
const port = base.port ? `:${base.port}` : '';

/** Browser-visible host of the TruACP chat (left pane of app.html). */
export const CHAT_URL = `${base.protocol}//truacp.${DOMAIN}${port}`;
/** Browser-visible host of the Vite preview of the launched app (right pane). */
export const PREVIEW_URL = `${base.protocol}//vite.${DOMAIN}${port}`;
