/** Backend services the full-stack e2e expects the generated app to verify. */
export const SERVICES = ['postgresql', 'redis', 's3', 'milvus'] as const;
export type Service = (typeof SERVICES)[number];

/**
 * The request sent to the Trustant agent (TruACP chat) for the full-stack
 * e2e. Kept here so it can be tuned without touching the test.
 * Override at run time with E2E_PROMPT.
 */
export const FULLSTACK_PROMPT =
  process.env.E2E_PROMPT ??
  [
    'Add a "Service Check" section at the top of the home page of this React app.',
    'It must verify, with a real round-trip through the app backend, that every service of the stack works:',
    '- PostgreSQL: create a table if missing, insert a row, read it back.',
    '- Redis: set a key with a random value, get it back.',
    '- S3: put an object with a random content, get it back.',
    '- Milvus: create a collection if missing, insert a vector, search for it.',
    'Run the checks automatically when the page loads and show one line per service.',
    'Each line must be an element with data-testid="svc-postgresql", "svc-redis", "svc-s3" and "svc-milvus"',
    'whose text is exactly "OK" when the read value matches the written one, or "FAIL: <error message>" otherwise.',
    'Do not fake results. Do not ask me questions: decide yourself, deploy the backend and finish the setup,',
    'then verify the page in the browser before telling me you are done.',
  ].join('\n');
