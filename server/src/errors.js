/**
 * The error log.
 *
 * Nothing fails silently. Every error is written down, kept, and shown to
 * the operator with a note on what to do about it — so a problem that
 * disappears off the screen is still there afterwards to be looked at.
 */
import { addError, clearErrors, recentErrors } from './db.js';
import { broadcast } from './events.js';

/**
 * What to try when something goes wrong, based on what went wrong.
 *
 * This is the difference between "HTTP 429" and "the model has no credits
 * left — add credit at the provider's billing page".
 */
const HINTS = [
  {
    test: /no credits|insufficient_quota|billing/i,
    hint: 'The key has no credit left on the account. Add credit at the provider\'s billing page, then the brain picks it straight back up.',
  },
  {
    test: /quota|429|rate.?limit|too many requests|RESOURCE_EXHAUSTED/i,
    hint: 'The provider is rate-limiting or out of daily quota. It recovers on its own — or add another provider key to spread the load.',
  },
  {
    test: /timed out|timeout|aborted|deadline/i,
    hint: 'The provider took too long. Soso will try the next one in the chain; if it keeps happening, the free models are busy — try again in a few minutes.',
  },
  {
    test: /not allowed|permission|microphone|denied|403|401/i,
    hint: 'The browser refused access. Allow the microphone for this site, and use Chrome or Edge for voice features.',
  },
  {
    test: /no camera|not found|not found|404|camera/i,
    hint: 'No camera was found. Upload a photo instead — the vision still works without a camera.',
  },
  {
    test: /cors|blocked|network|failed to fetch|ECONNREFUSED|ENOTFOUND/i,
    hint: 'The server could not be reached. Check that it is running, and that the page is opened on localhost.',
  },
  {
    test: /budget|quota spent|daily brain/i,
    hint: 'The daily brain allowance is used up. It resets at midnight UTC, or you can raise LLM_DAILY_BUDGET in server/.env.',
  },
  {
    test: /no voice|synthesis|playback/i,
    hint: 'The voice could not be played. Switch the Voice tab to "computer" to use the voice installed in your browser instead.',
  },
  {
    test: /database|sqlite|SQLITE/i,
    hint: 'The memory bank could not be written to. Check that server/data/soso.db is writable.',
  },
];

/** A note on what to do about this error, if we recognise it. */
export function hintFor(message) {
  const text = String(message || '');
  for (const entry of HINTS) {
    if (entry.test.test(text)) return entry.hint;
  }
  return 'Look at the details below, and check the server window for the full message.';
}

/**
 * Record an error.
 *
 * @param {object} entry
 * @param {string} entry.source  where it happened — 'chat', 'vision', 'voice'…
 * @param {string|Error} entry.error  what went wrong
 * @param {string} [entry.detail]  the extra information, if there is any
 * @param {string} [entry.hint]  what to do about it
 */
export function logError({ source = 'app', error, message, detail, hint, severity = 'error' }) {
  const text = message || (error instanceof Error ? error.message : String(error || 'Unknown error'));
  const extra =
    detail ||
    (error instanceof Error && error.stack ? String(error.stack).split('\n').slice(0, 6).join('\n') : null);

  const id = addError({
    severity,
    source,
    message: text,
    detail: extra,
    hint: hint || hintFor(text),
  });

  console.error(`  [${source}] ${text}`);

  try {
    broadcast('error', {
      id,
      ts: Date.now(),
      severity,
      source,
      message: text,
      detail: extra,
      hint: hint || hintFor(text),
    });
  } catch {
    /* the event bus must never break the error report */
  }

  return id;
}

/** Everything that has gone wrong, newest first. */
export function listErrors(limit = 100) {
  return recentErrors(limit);
}

/** Forget the error history. */
export function wipeErrors() {
  return clearErrors();
}
