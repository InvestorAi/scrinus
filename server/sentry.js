/**
 * Env-gated Sentry wiring. No-op unless SENTRY_DSN is set in the host
 * environment. Loaded defensively: if the SDK is unavailable (for
 * example a local install without dependencies) the server still runs.
 */
let Sentry = null;
let initialised = false;

function initSentry() {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn || initialised) return initialised;
  try {
    Sentry = require('@sentry/node');
    Sentry.init({ dsn, tracesSampleRate: 0.1, environment: process.env.NODE_ENV });
    initialised = true;
  } catch {
    Sentry = null;
  }
  return initialised;
}

function captureError(err) {
  if (!process.env.SENTRY_DSN) return;
  try {
    if (!initialised) initSentry();
    if (Sentry) Sentry.captureException(err);
  } catch {
    /* monitoring must never break the app */
  }
}

module.exports = { initSentry, captureError };
