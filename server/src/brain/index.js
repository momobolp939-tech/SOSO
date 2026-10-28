import { config } from '../config.js';
import {
  spendQuota,
  quotaAvailable,
  quotaResetHint,
  quotaStatus,
  readProviderBlocks,
  writeProviderBlock,
} from '../quota.js';
import { anthropic, openai, openrouter, gemini, ollama } from './providers.js';
import { local } from './local.js';

const PROVIDERS = [anthropic, openai, openrouter, gemini, ollama];
const ALL = [...PROVIDERS, local];

let ollamaState = { ok: null, checkedAt: 0 };

async function ollamaReachable() {
  const now = Date.now();
  if (ollamaState.ok !== null && now - ollamaState.checkedAt < 60_000) return ollamaState.ok;
  ollamaState.checkedAt = now;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${config.ollamaUrl}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    ollamaState.ok = res.ok;
  } catch {
    ollamaState.ok = false;
  }
  return ollamaState.ok;
}

/**
 * Every provider we could use, best first. If one is busy or broken the next
 * one takes over, so Soso is never mute.
 */
async function providerChain() {
  const wanted = config.llmProvider;

  if (wanted === 'local') return [local];

  if (wanted !== 'auto') {
    const chosen = ALL.find((p) => p.id === wanted);
    if (chosen) {
      if (chosen.id === 'ollama') {
        if (!(await ollamaReachable())) {
          const fallbacks = PROVIDERS.filter(p => p.id !== 'ollama' && p.available());
          if (await ollamaReachable()) fallbacks.push(ollama);
          fallbacks.push(local);
          return fallbacks;
        }
        return [chosen, local];
      }
      // Even when a specific provider is requested, try others as fallbacks
      const fallbacks = PROVIDERS.filter(p => p.id !== chosen.id && p.available() && p.id !== 'ollama');
      if (await ollamaReachable()) fallbacks.push(ollama);
      fallbacks.push(local);
      return [chosen, ...fallbacks];
    }
  }

  const chain = [];
  for (const provider of PROVIDERS) {
    if (provider.id === 'ollama') continue;
    if (provider.available()) chain.push(provider);
  }
  if (await ollamaReachable()) chain.push(ollama);
  chain.push(local);
  return chain;
}

export async function activeProvider() {
  const chain = await providerChain();
  // A provider that is cooling down cannot answer, so it is not the active one.
  const usable = chain.filter((p) => !cooldownFor(p));
  return usable[0] ?? chain[0] ?? local;
}

export async function providerStatus() {
  const entries = await Promise.all(
    ALL.map(async (p) => {
      let available = false;
      if (p.id === 'ollama') available = await ollamaReachable();
      else if (p.id === 'local') available = true;
      else available = p.available();
      return { id: p.id, label: p.label, available, vision: p.supportsVision };
    }),
  );

  const chain = await providerChain();
  const remote = chain.filter((p) => p.id !== 'local');
  const usable = remote.filter((p) => !cooldownFor(p));

  // The brain is only really resting when *nothing* can answer — one provider
  // being on cooldown while another is ready is not a resting brain.
  const resting = remote.length > 0 && usable.length === 0;
  const active = usable[0] ?? remote[0] ?? local;
  const cooling = resting ? cooldownFor(remote[0]) : null;

  return {
    active: active.id,
    activeLabel: active.label,
    providers: entries,
    cooling: cooling ? { reason: cooling.reason, until: cooling.until } : null,
    resting,
  };
}

/* ------------------------------------------------------------------ */
/*  Completion                                                         */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/*  Cooldowns                                                          */
/* ------------------------------------------------------------------ */

/**
 * When a provider starts failing there is no point waiting on it again for
 * a while. A quota failure puts it out for a long time; a timeout only for
 * a few minutes.
 */
const cooldowns = new Map();

/** Load the cooldowns saved by an earlier run so they survive a restart. */
for (const [id, entry] of Object.entries(readProviderBlocks())) {
  cooldowns.set(id, entry);
}

function cooldownFor(provider) {
  const entry = cooldowns.get(provider.id);
  if (!entry) return null;
  if (entry.until <= Date.now()) {
    cooldowns.delete(provider.id);
    return null;
  }
  return entry;
}

function coolDown(provider, reason, ms) {
  const until = Date.now() + ms;
  cooldowns.set(provider.id, { until, reason });
  try {
    writeProviderBlock(provider.id, until, reason);
  } catch {
    /* the database is optional for this */
  }
}

function isQuotaProblem(error) {
  return /quota|too many requests|429|RESOURCE_EXHAUSTED/i.test(errorText(error));
}

function isTimeout(error) {
  return /abort|timed out|timeout|ETIMEDOUT|ENOTFOUND|ECONNREFUSED/i.test(errorText(error));
}

/** Accepts an Error or a plain string. */
function errorText(error) {
  if (error == null) return '';
  return String(error.message ?? error);
}

/**
 * Run the provider chain. Every provider that fails is recorded so the reply
 * can say *what* went wrong instead of pretending nothing happened.
 */
async function runChain(chain, invoke, deadline) {
  const failures = [];

  // Check quota ONLY in auto mode. When a specific provider is requested,
  // let it try (and fail with a clear error) rather than blocking it due to
  // global quota exhaustion.
  const inAutoMode = config.llmProvider === 'auto';
  const quotaExhausted = !quotaAvailable();
  if (inAutoMode && quotaExhausted) {
    const localProvider = chain.find((p) => p.id === 'local');
    if (localProvider) {
      return invoke(localProvider, [{
        label: 'quota',
        error: `Daily brain budget exhausted (${config.llmDailyBudget}/day) — resets in ${quotaResetHint()}`
      }]);
    }
    return { text: '', provider: 'none', failures: [{ label: 'quota', error: `Daily brain budget exhausted (${config.llmDailyBudget}/day) — resets in ${quotaResetHint()}` }] };
  }

  for (let i = 0; i < chain.length; i += 1) {
    const provider = chain[i];
    const isLast = i === chain.length - 1;

    // Out of time: skip straight to the last resort, but never skip that one.
    if (!isLast && Date.now() > deadline) {
      failures.push({ label: provider.label, error: 'out of time' });
      continue;
    }

    // Recently broken: skip without waiting on it again.
    const cooling = isLast ? null : cooldownFor(provider);
    if (cooling) {
      failures.push({ label: provider.label, error: cooling.reason });
      continue;
    }

    // Daily budget exhausted — do not spend a request we do not have.
    // Only skip in auto mode; explicit provider requests should still try.
    if (!isLast && inAutoMode && !quotaAvailable()) {
      const msg = `Daily brain budget exhausted (${config.llmDailyBudget}/day) — resets in ${quotaResetHint()}`;
      failures.push({ label: provider.label, error: msg });
      coolDown(
        chain[i - 1]?.id ?? 'quota',
        `Daily quota exhausted — resets in ${quotaResetHint()}`,
        60 * 60_000,
      );
      // Skip remaining cloud providers
      const localProvider = chain.find((p) => p.id === 'local');
      if (localProvider) {
        return invoke(localProvider, []);
      }
      return { text: '', provider: 'none', failures: [{ label: 'quota', error: `Daily brain budget exhausted (${config.llmDailyBudget}/day) — resets in ${quotaResetHint()}` }] };
    }

    try {
      const result = await invoke(provider, failures);
      const text = (result.text || '').trim();
      if (text) {
        // Only a real answer costs budget. Failed attempts are covered by the
        // provider cooldown, so one broken provider cannot drain the whole
        // day's allowance while the others are working fine.
        if (!isLast) spendQuota();
        return { text, provider: provider.id, failures };
      }
      failures.push({ label: provider.label, error: 'returned an empty reply' });
      coolDown(provider, 'stopped answering properly', 5 * 60_000);
    } catch (err) {
      const raw = err?.message || String(err);
      const message = /abort/i.test(raw) ? 'timed out' : raw;
      failures.push({ label: provider.label, error: message });

      if (isQuotaProblem(message)) {
        // An account with no credits left needs money, not time — do not keep
        // asking it for a whole day.
        const outOfCredit = /no credits remaining|insufficient_quota|billing|quota exceeded/i.test(
          message,
        );
        coolDown(
          provider,
          outOfCredit
            ? 'the account has no credits left'
            : `daily quota exhausted — resets in ${quotaResetHint()}`,
          outOfCredit ? 24 * 3600_000 : 60 * 60_000,
        );
      } else if (isTimeout(message)) {
        coolDown(provider, 'timed out', 3 * 60_000);
      } else if (/no text|empty/i.test(message)) {
        coolDown(provider, 'stopped answering properly', 5 * 60_000);
      }
    }
  }

  return { text: '', provider: 'none', failures };
}

export async function complete({
  system,
  messages,
  images = [],
  maxTokens = 2000,
  json = false,
  budgetMs = 90_000,
}) {
  const chain = await providerChain();
  const deadline = Date.now() + budgetMs;

  const { text, provider, failures } = await runChain(
    chain,
    async (p, priorFailures) =>
      p.chat({
        system,
        messages,
        images,
        maxTokens,
        json,
        failures: priorFailures,
        budgetMs: Math.max(5_000, deadline - Date.now()),
      }),
    deadline,
  );

  if (!text) {
    throw new Error(
      failures.length
        ? `${failures[0].label} failed: ${failures[0].error}`
        : 'No brain available',
    );
  }

  return { text, provider, failures };
}

/**
 * Stream a completion. Providers that cannot stream are called normally and
 * the whole reply is delivered as one chunk, so callers can always rely on
 * the same interface.
 * 
 * Improved: better error handling, faster fallback, provider-specific error messages
 */
export async function streamComplete(
  { system, messages, images = [], maxTokens = 2000, budgetMs = 90_000, tools = true },
  onDelta,
) {
  const chain = await providerChain();
  const deadline = Date.now() + budgetMs;

  const { text, provider, failures, toolCalls } = await runChain(
    chain,
    async (p, priorFailures) => {
      const remaining = Math.max(5_000, deadline - Date.now());

      if (typeof p.stream !== 'function') {
        const result = await p.chat({
          system,
          messages,
          images,
          maxTokens,
          failures: priorFailures,
          budgetMs: remaining,
          tools,
        });
        // A provider without streaming still has to reach the operator.
        const text = (result.text || '').trim();
        if (text) onDelta(text);
        return result;
      }

      try {
        return await p.stream({ system, messages, images, maxTokens, budgetMs: remaining, tools }, (delta) =>
          onDelta(delta),
        );
      } catch (streamErr) {
        // Streaming failed - log and fall back to non-streaming for this provider
        const errorMsg = streamErr?.message || String(streamErr);
        console.warn(`[${p.label}] Streaming failed, falling back to non-streaming: ${errorMsg}`);
        
        // Try non-streaming as fallback for this specific provider
        try {
          const result = await p.chat({
            system,
            messages,
            images,
            maxTokens,
            failures: priorFailures,
            budgetMs: remaining,
            tools,
          });
          const text = (result.text || '').trim();
          if (text) onDelta(text);
          return result;
        } catch (chatErr) {
          // Re-throw to let runChain handle provider fallback
          throw streamErr;
        }
      }
    },
    deadline,
  );

  if (!text) {
    throw new Error(
      failures.length
        ? `${failures[0].label} failed: ${failures[0].error}`
        : 'No brain available',
    );
  }

  return { text, provider, failures, toolCalls };
}

export function extractJson(text) {
  if (!text) throw new Error('Empty model response');
  const cleaned = text
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.search(/[[{]/);
  if (start === -1) throw new Error('No JSON found in model response');
  const candidate = cleaned.slice(start);
  try {
    return JSON.parse(candidate);
  } catch {
    const end = Math.max(candidate.lastIndexOf('}'), candidate.lastIndexOf(']'));
    if (end > 0) {
      try {
        return JSON.parse(candidate.slice(0, end + 1));
      } catch {
        /* fall through */
      }
    }
    throw new Error('Model response was not valid JSON');
  }
}

/**
 * Ask the brain for strict JSON. One repair attempt is made when the model
 * wraps the payload in prose or fences.
 */
export async function completeJSON({ system, prompt, images = [], maxTokens = 2500, budgetMs = 120_000 }) {
  const jsonSystem = `${system}\n\nRespond with JSON only. No prose, no markdown fences.`;

  const first = await complete({
    system: jsonSystem,
    messages: [{ role: 'user', content: prompt }],
    images,
    maxTokens,
    json: true,
    budgetMs,
  });

  try {
    return { data: extractJson(first.text), provider: first.provider, failures: first.failures };
  } catch (err) {
    const repaired = await complete({
      system: jsonSystem,
      messages: [
        { role: 'user', content: prompt },
        {
          role: 'assistant',
          content: first.text || '(empty)',
        },
        {
          role: 'user',
          content: `That reply could not be parsed as JSON (${err.message}). Reply with the corrected JSON payload only.`,
        },
      ],
      images,
      maxTokens,
      json: true,
      budgetMs,
    });
    return { data: extractJson(repaired.text), provider: repaired.provider, failures: repaired.failures };
  }
}
