import { config } from './config.js';
import { all, get, addChat } from './db.js';
import { buildContext, recentObservations } from './memory.js';
import { researchTopic } from './research.js';
import { generateIdeas, isWorthIdeas } from './income.js';
import { broadcast } from './events.js';
import { quotaAvailable, quotaResetHint } from './quota.js';
import { ideasEnabled } from './commands.js';
import { startBreak } from './break.js';

/**
 * Soso's own agenda. Left alone, he picks something he noticed, goes out to
 * the internet to learn about it, works out how it could make money, files the
 * idea and pings the operator.
 * 
 * Optimized: added topic deduplication, smarter scheduling, quota awareness
 */

const ROTATION = [
  'niche ecommerce opportunities 2026',
  'AI micro SaaS ideas that pay',
  'underrated local business gaps 2026',
  'high margin digital products',
  'marketplaces with low seller fees',
  'fast growing hobby communities worth monetising',
  'B2B service businesses with low churn',
  'physical products with repeat purchase potential',
];

// Track recently researched topics to avoid duplicates
const recentTopics = new Map(); // topic -> timestamp
const TOPIC_DEDUP_TTL = 24 * 60 * 60_000; // 24 hours

export const autonomy = {
  running: false,
  lastRunAt: null,
  lastError: null,
  nextRunAt: null,
  currentTopic: null,
  runs: 0,
};

let timer = null;
const queue = [];
let draining = false;

export function autonomyStatus() {
  return {
    ...autonomy,
    enabled: config.autonomyIntervalMin > 0,
    intervalMin: config.autonomyIntervalMin,
    queued: queue.length,
  };
}

function isTopicRecent(topic) {
  const normalized = topic.toLowerCase().trim();
  const lastTime = recentTopics.get(normalized);
  if (!lastTime) return false;
  return Date.now() - lastTime < TOPIC_DEDUP_TTL;
}

function markTopicRecent(topic) {
  recentTopics.set(topic.toLowerCase().trim(), Date.now());
  // Clean up old entries
  if (recentTopics.size > 100) {
    const now = Date.now();
    for (const [key, time] of recentTopics.entries()) {
      if (now - time > TOPIC_DEDUP_TTL) recentTopics.delete(key);
    }
  }
}

function nextTopic() {
  // Prefer an observation Soso has not researched yet.
  const observations = recentObservations(25);
  for (const obs of observations) {
    const researched = get(
      'SELECT id FROM research WHERE observation_id = ? OR topic = ? LIMIT 1',
      [obs.id, obs.topic],
    );
    if (!researched && !isTopicRecent(obs.topic || obs.title)) {
      return {
        topic: obs.topic || obs.title,
        observationId: obs.id,
        note: `Observed via ${obs.kind}: ${obs.content}`.slice(0, 400),
      };
    }
  }

  // Fallback to rotation topics that haven't been done recently
  for (let i = 0; i < ROTATION.length; i++) {
    const index = (autonomy.runs + i) % ROTATION.length;
    const topic = ROTATION[index];
    if (!isTopicRecent(topic)) {
      return { topic, observationId: null, note: 'Soso went looking on his own.' };
    }
  }
  
  // All topics recent, pick oldest
  const index = autonomy.runs % ROTATION.length;
  return { topic: ROTATION[index], observationId: null, note: 'Soso went looking on his own.' };
}

export function enqueueAutonomy(job) {
  // Don't enqueue if already running or topic recently done
  if (job.topic && isTopicRecent(job.topic)) {
    console.log(`[Autonomy] Skipping duplicate topic: ${job.topic}`);
    return queue.length;
  }
  
  queue.push({
    topic: job.topic,
    observationId: job.observationId ?? null,
    note: job.note || '',
    queuedAt: Date.now(),
  });
  broadcast('status', { autonomy: autonomyStatus() });
  // Fire and forget — the queue drains itself.
  void drain();
  return queue.length;
}

async function runJob(job) {
  // His own curiosity must not eat the operator's daily API budget.
  if (!quotaAvailable()) {
    autonomy.lastError = `daily brain budget spent (${config.llmDailyBudget}/day) — resets in ${quotaResetHint()}`;
    broadcast('notification', {
      kind: 'autonomy',
      title: 'Soso is holding off',
      body: `His daily brain budget is spent (${config.llmDailyBudget}/day). He will go out again when it resets in ${quotaResetHint()}.`,
      ts: Date.now(),
    });
    broadcast('status', { autonomy: autonomyStatus(), phase: 'idle' });
    return { skipped: true };
  }

  autonomy.running = true;
  autonomy.currentTopic = job.topic;
  broadcast('status', { autonomy: autonomyStatus(), phase: 'researching' });

  try {
    const research = await researchTopic({
      topic: job.topic,
      observationId: job.observationId,
      note: job.note,
      notify: true,
    });

    // Mark topic as recently researched
    if (job.topic) markTopicRecent(job.topic);

    const context = buildContext({ query: job.topic, limit: 6 });
    const observation = job.observationId
      ? get('SELECT * FROM observations WHERE id = ?', [job.observationId])
      : null;

    let ideas = null;
    if (ideasEnabled() && isWorthIdeas(observation, research)) {
      broadcast('status', { autonomy: autonomyStatus(), phase: 'ideating' });
      ideas = await generateIdeas({
        topic: job.topic,
        context,
        observationId: job.observationId,
        researchId: research.id,
        researchSummary: `${research.summary}\n\nKey facts:\n${(research.keyFacts || [])
          .slice(0, 6)
          .map((f) => `- ${f}`)
          .join('\n')}`,
        notify: true,
      });
    } else if (!ideasEnabled()) {
      broadcast('notification', {
        kind: 'system',
        title: 'Soso researched without filing new ideas',
        body: 'You told him to stop generating ideas, so he only read and kept notes.',
        ts: Date.now(),
      });
    }

    autonomy.lastRunAt = Date.now();
    autonomy.runs += 1;
    autonomy.lastError = null;
    broadcast('status', { autonomy: autonomyStatus(), phase: 'idle' });
    broadcast('notification', {
      kind: 'research',
      title: `Soso went online about "${job.topic}"`,
      body: research.summary?.slice(0, 180) || 'Research finished.',
      ts: Date.now(),
    });

    // Then he takes his break and talks the saved ideas through with the operator.
    if (ideasEnabled()) {
      try {
        const breakTime = await startBreak({ notify: true });
        if (breakTime?.message) {
          addChat('assistant', breakTime.message, 'break');
          broadcast('chat', { role: 'assistant', content: breakTime.message, ts: Date.now() });
        }
      } catch {
        /* a break is a nicety — never let it break the run */
      }
    }

    return { research, ideas };
  } catch (err) {
    autonomy.lastError = err.message;
    broadcast('status', { autonomy: autonomyStatus(), phase: 'idle' });
    broadcast('notification', {
      kind: 'error',
      title: 'Soso hit a snag',
      body: err.message,
      ts: Date.now(),
    });
    return { error: err.message };
  } finally {
    autonomy.running = false;
    autonomy.currentTopic = null;
  }
}

async function drain() {
  if (draining) return;
  draining = true;
  try {
    while (queue.length) {
      const job = queue.shift();
      await runJob(job);
      // Small gap so we don't hammer the search APIs
      await new Promise((r) => setTimeout(r, 1200));
    }
  } finally {
    draining = false;
  }
}

export function startAutonomy() {
  stopAutonomy();
  const intervalMs = Math.max(1, config.autonomyIntervalMin) * 60_000;

  const schedule = () => {
    autonomy.nextRunAt = Date.now() + intervalMs;
    broadcast('status', { autonomy: autonomyStatus() });
  };

  schedule();

  timer = setInterval(() => {
    const job = nextTopic();
    enqueueAutonomy(job);
    schedule();
  }, intervalMs);

  // First run shortly after boot so Soso looks alive from the start.
  setTimeout(() => {
    if (!all('SELECT id FROM observations LIMIT 1').length) {
      enqueueAutonomy(nextTopic());
    }
  }, 20_000);

  return autonomyStatus();
}

export function stopAutonomy() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

export { runJob as runAutonomyJob, drain as drainAutonomyQueue };
