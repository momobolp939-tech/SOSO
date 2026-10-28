/**
 * A small, honest budget for brain calls.
 *
 * Free-tier API keys allow a handful of requests per day per model. Soso runs
 * on his own, so he has to count himself — otherwise his own research loop
 * quietly eats the quota and the operator is left with a mute robot.
 *
 * The counter lives in the database so it survives restarts.
 *
 * @typedef {{ day: string, used: number, limit: number, resetAt: number }} QuotaState
 */

import { get, run } from './db.js';
import { config } from './config.js';

const KEY = 'brain_quota';

export function today() {
  return new Date().toISOString().slice(0, 10);
}

/** Midnight UTC of the next day — when a daily quota resets. */
export function nextReset() {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0),
  ).getTime();
}

export function readQuota(limit = config.llmDailyBudget) {
  const row = get('SELECT value FROM settings WHERE key = ?', [KEY]);
  const stored = row?.value ? safeParse(row.value) : null;

  if (!stored || stored.day !== today()) {
    const fresh = { day: today(), used: 0, limit, resetAt: nextReset() };
    writeQuota(fresh);
    return fresh;
  }

  return { ...stored, limit };
}

export function spendQuota(limit = config.llmDailyBudget) {
  const state = readQuota(limit);
  const next = { ...state, used: state.used + 1, resetAt: nextReset() };
  writeQuota(next);
  return next;
}

export function remainingQuota(limit = config.llmDailyBudget) {
  const state = readQuota(limit);
  return Math.max(0, state.limit - state.used);
}

export function quotaExhausted(limit = config.llmDailyBudget) {
  return remainingQuota(limit) <= 0;
}

/** Is there still budget left for one more brain call? */
export function quotaAvailable(limit = config.llmDailyBudget) {
  return remainingQuota(limit) > 0;
}

/** Human-friendly "when does it reset" hint. */
export function quotaResetHint(limit = config.llmDailyBudget) {
  const hours = hoursUntilReset(limit);
  if (hours < 1) return 'less than an hour';
  if (hours < 24) return `about ${Math.round(hours)}h`;
  return `about ${Math.round(hours / 24)} days`;
}

export function hoursUntilReset(limit = config.llmDailyBudget) {
  const state = readQuota(limit);
  return Math.max(0, (state.resetAt - Date.now()) / 3_600_000);
}

/** Full state for the status endpoint. */
export function quotaStatus(limit = config.llmDailyBudget) {
  const state = readQuota(limit);
  return {
    ...state,
    remaining: Math.max(0, state.limit - state.used),
    exhausted: state.used >= state.limit,
  };
}

function writeQuota(state) {
  run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [KEY, JSON.stringify(state)],
  );
}

function safeParse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/*  Per-model blocks                                                   */
/* ------------------------------------------------------------------ */

/**
 * Google meters each model separately, so one model running out of quota
 * says nothing about its neighbours. Remember the models that are out so
 * Soso stops asking them — otherwise every message wastes a request on a
 * model that is guaranteed to fail.
 *
 * The list lives in the database so it survives a restart; a fresh process
 * would otherwise walk straight back into the dead model.
 */
const MODEL_KEY = 'model_blocks';

/**
 * @returns {Record<string, { until: number, reason: string }>}
 */
export function readModelBlocks() {
  const row = get('SELECT value FROM settings WHERE key = ?', [MODEL_KEY]);
  const stored = row?.value ? safeParse(row.value) : null;
  if (!stored || stored.day !== today()) return {};

  const now = Date.now();
  /** @type {Record<string, { until: number, reason: string }>} */
  const live = {};
  for (const [model, entry] of Object.entries(stored.models || {})) {
    if (entry?.until > now) live[model] = entry;
  }
  return live;
}

export function writeModelBlock(model, until, reason) {
  const blocks = readModelBlocks();
  blocks[model] = { until, reason };
  run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [
      MODEL_KEY,
      JSON.stringify({
        day: today(),
        models: blocks,
      }),
    ],
  );
}

/* ------------------------------------------------------------------ */
/*  Provider cooldowns                                                 */
/* ------------------------------------------------------------------ */

const PROVIDER_KEY = 'provider_blocks';

/**
 * A provider that ran out of credits or quota should stay out of the way
 * across restarts too — otherwise every restart asks it again and waits for
 * it to fail.
 *
 * @returns {Record<string, { until: number, reason: string }>}
 */
export function readProviderBlocks() {
  const row = get('SELECT value FROM settings WHERE key = ?', [PROVIDER_KEY]);
  const stored = row?.value ? safeParse(row.value) : null;
  if (!stored || stored.day !== today()) return {};

  const now = Date.now();
  /** @type {Record<string, { until: number, reason: string }>} */
  const live = {};
  for (const [id, entry] of Object.entries(stored.providers || {})) {
    if (entry?.until > now) live[id] = entry;
  }
  return live;
}

export function writeProviderBlock(id, until, reason) {
  const blocks = readProviderBlocks();
  blocks[id] = { until, reason };
  run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [
      PROVIDER_KEY,
      JSON.stringify({
        day: today(),
        providers: blocks,
      }),
    ],
  );
}

/* ------------------------------------------------------------------ */
/*  Voice quota                                                        */
/* ------------------------------------------------------------------ */

const VOICE_KEY = 'voice_quota';

/**
 * Google's free tier gives a *separate*, much smaller allowance for speech
 * than for text — ten voices a day. Soso counts them so he does not waste
 * them and can say when they are gone.
 */
export function voiceQuotaStatus(limit = 10) {
  const row = get('SELECT value FROM settings WHERE key = ?', [VOICE_KEY]);
  const stored = row?.value ? safeParse(row.value) : null;
  const state = stored && stored.day === today() ? stored : { day: today(), used: 0 };

  const resetAt = new Date(`${today()}T00:00:00Z`).getTime() + 24 * 3600_000;
  return {
    day: state.day,
    used: state.used,
    limit,
    remaining: Math.max(0, limit - state.used),
    exhausted: state.used >= limit,
    resetAt,
  };
}

export function spendVoiceQuota(limit = 10) {
  const row = get('SELECT value FROM settings WHERE key = ?', [VOICE_KEY]);
  const stored = row?.value ? safeParse(row.value) : null;
  const state = stored && stored.day === today() ? stored : { day: today(), used: 0 };
  state.used += 1;
  run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [VOICE_KEY, JSON.stringify(state)],
  );
  return state.used;
}

/** Reset the daily quota to zero (for testing). */
export function resetAll() {
  const fresh = { day: today(), used: 0, limit: config.llmDailyBudget, resetAt: nextReset() };
  writeQuota(fresh);
  return fresh;
}

