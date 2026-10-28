import express from 'express';
import { all, get, run, stats, resetAll, now } from './db.js';
import { providerStatus } from './brain/index.js';
import { chat, chatStream, handleMessage, memoryBriefing } from './chat.js';
import { analyzeFrame, observationById } from './vision.js';
import { researchTopic } from './research.js';
import { generateIdeas } from './income.js';
import {
  memorySnapshot,
  memorySnapshotPaged,
  searchMemory,
  listIdeas,
  recentResearch,
  recentChats,
  getOverview,
  updateFact,
  updateIdea,
  archive,
  archivedItems,
  archivedItemsPaged,
  deleteMemories,
  clearMemories,
  memoryInventory,
} from './memory.js';

import {
  createThread,
  getThreads,
  getThread,
  archiveThread,
  deleteThread,
  updateThreadTitle,
  addThreadMessage,
  getThreadMessages,
  getThreadContext,
  buildThreadContext,
  searchThreads,
  getDefaultThread,
  initThreadTables,
} from './threads.js';
import { addClient, broadcast } from './events.js';
import { quotaStatus } from './quota.js';
import { autonomyStatus, enqueueAutonomy, startAutonomy } from './autonomy.js';
import { getProfile, saveProfile, buildIdentityContext } from './profile.js';
import { powerState, setPowerState, ideasEnabled, setIdeasEnabled } from './commands.js';
import { openUrl } from './knowledge.js';
import { startBreak } from './break.js';
import { speak, voiceStatus } from './voice.js';
import { reflect, listReflections } from './reflect.js';
import { socialSearch, socialSources } from './social.js';
import { listErrors, logError, wipeErrors } from './errors.js';
import {
  getUnreadAlerts,
  getAllAlerts,
  markAlertRead,
  markAllAlertsRead,
  deleteAlert,
  runProactiveChecks,
} from './alerts.js';
import {
  appendEvent,
  getEvents,
  getEventsByType,
  getEventsByCorrelation,
  getAuditTrail,
  exportEvents,
  getEventStats,
  getStateAtTime,
} from './eventstore.js';

export const router = express.Router();

/**
 * Every route goes through here, so nothing fails silently: the error is
 * written to the log, sent to the interface as a notification, and shown to
 * the operator with a note on what to do about it.
 */
const wrap = (handler) => (req, res) => {
  Promise.resolve(handler(req, res)).catch((err) => {
    const message = err?.message || 'Something went wrong';
    logError({
      source: `api ${req.method} ${req.path}`,
      error: err,
      detail: err?.stack ? String(err.stack).split('\n').slice(0, 6).join('\n') : null,
    });
    res.status(err?.status || 500).json({ error: message });
  });
};

let lastAutoTopic = '';
let lastAutoAt = 0;

function maybeAutonomous(topic, observationId) {
  const stamp = Date.now();
  const sameTopic = topic === lastAutoTopic && stamp - lastAutoAt < 3 * 60_000;
  if (sameTopic) return;
  lastAutoTopic = topic;
  lastAutoAt = stamp;
  enqueueAutonomy({ topic, observationId, note: 'Soso went to investigate on his own.' });
}

/* ------------------------------------------------------------------ */
/*  Status + live events                                               */
/* ------------------------------------------------------------------ */

router.get(
  '/status',
  wrap(async (req, res) => {
    const brain = await providerStatus();
    res.json({
      ok: true,
      brain,
      autonomy: autonomyStatus(),
      quota: quotaStatus(),
      profile: getProfile(),
      power: powerState(),
      ideasEnabled: ideasEnabled(),
      memory: stats(),
      serverTime: now(),
    });
  }),
);

/** Reset the daily brain quota (for testing only). */
router.post(
  '/quota/reset',
  wrap(async (req, res) => {
    const { resetAll } = await import('./quota.js');
    resetAll();
    res.json({ ok: true, message: 'Daily brain quota reset' });
  }),
);

router.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`retry: 3000\n\n`);
  res.write(`event: hello\ndata: ${JSON.stringify({ ts: now() })}\n\n`);

  const remove = addClient(res);
  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      /* closed */
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    remove();
  });
});

/* ------------------------------------------------------------------ */
/*  Power — the switch that stops and starts everything                */
/* ------------------------------------------------------------------ */

router.get('/power', (req, res) => {
  res.json({ power: powerState(), ideasEnabled: ideasEnabled() });
});

router.post(
  '/power',
  wrap(async (req, res) => {
    const on = req.body?.on !== false;
    setPowerState(on);

    if (!on) {
      // Powered down: stop the wandering and the research loop.
      broadcast('notification', {
        kind: 'system',
        title: 'Soso is powered off',
        body: 'He is resting until you switch him back on.',
        ts: now(),
      });
      broadcast('power', { power: false, ts: now() });
    } else {
      broadcast('notification', {
        kind: 'system',
        title: 'Soso is back on',
        body: 'He is awake and watching again.',
        ts: now(),
      });
      broadcast('power', { power: true, ts: now() });
    }

    res.json({ power: powerState() });
  }),
);

router.post(
  '/ideas/toggle',
  wrap(async (req, res) => {
    const on = req.body?.on !== false;
    setIdeasEnabled(on);
    broadcast('notification', {
      kind: 'system',
      title: on ? 'Soso will keep filing ideas' : 'Soso stopped filing new ideas',
      body: on
        ? 'He will research and file again on his own.'
        : 'The ideas he already saved are all still in his memory.',
      ts: now(),
    });
    res.json({ ideasEnabled: ideasEnabled() });
  }),
);

/* ------------------------------------------------------------------ */
/*  Profile — who Soso works for                                        */
/* ------------------------------------------------------------------ */

router.get('/profile', (req, res) => {
  res.json({ profile: getProfile(), identity: buildIdentityContext() });
});

router.patch(
  '/profile',
  wrap(async (req, res) => {
    const profile = saveProfile(req.body || {});
    broadcast('profile', { profile, ts: now() });
    res.json({ profile });
  }),
);

/* ------------------------------------------------------------------ */
/*  Conversation                                                       */
/* ------------------------------------------------------------------ */

router.post(
  '/chat',
  wrap(async (req, res) => {
    const { text, mode = 'text' } = req.body || {};

    if (!powerState()) {
      const reply = 'I am powered off, master. Switch me on and I am with you.';
      res.json({ reply, provider: 'offline', commands: [], power: false, handled: true });
      return;
    }

    const result = await handleMessage({ text, mode });

    if (result.failures?.length) {
      console.warn(
        `  brain fell back — ${result.failures.map((f) => `${f.label}: ${f.error}`).join(' | ')}`,
      );
    }

    broadcast('chat', { role: 'assistant', content: result.reply, ts: now() });
    res.json(result);
  }),
);

router.post('/chat/stream', async (req, res) => {
  const { text, mode = 'text' } = req.body || {};

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const send = (event, payload) => {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      /* client gone */
    }
  };

  if (!powerState()) {
    const reply = 'I am powered off, master. Switch me on and I am with you.';
    send('delta', { text: reply });
    send('done', { reply, provider: 'offline', commands: [], power: false });
    res.end();
    return;
  }

  try {
    const result = await handleMessage({
      text,
      mode,
      onDelta: (delta) => send('delta', { text: delta }),
    });
    broadcast('chat', { role: 'assistant', content: result.reply, ts: now() });
    send('done', {
      reply: result.reply,
      provider: result.provider,
      failures: result.failures ?? [],
      commands: result.commands ?? [],
      overview: result.overview,
      handled: result.handled,
    });
  } catch (error) {
    send('error', { error: error.message || 'Something went wrong' });
  } finally {
    res.end();
  }
});

/* ------------------------------------------------------------------ */
/*  Error log                                                          */
/* ------------------------------------------------------------------ */

/** Everything that has gone wrong, so it can be looked at later. */
router.get(
  '/errors',
  wrap(async (req, res) => {
    res.json({ errors: listErrors() });
  }),
);

/** The interface reports what went wrong on its side. */
router.post(
  '/errors',
  wrap(async (req, res) => {
    const { source, message, detail, hint, severity } = req.body || {};
    if (!message) {
      res.status(400).json({ error: 'No message was sent' });
      return;
    }
    const id = logError({ source, message, detail, hint, severity });
    res.json({ id, ok: true });
  }),
);

/** Clear the error history. */
router.delete(
  '/errors',
  wrap(async (req, res) => {
    wipeErrors();
    res.json({ ok: true });
  }),
);

/* ------------------------------------------------------------------ */
/*  Social media                                                       */
/* ------------------------------------------------------------------ */

/** Which places he can look, and which need a key. */
router.get('/social/sources', (req, res) => {
  res.json({ sources: socialSources() });
});

/** Go and look through the social places for a topic. */
router.post(
  '/social',
  wrap(async (req, res) => {
    const { topic, places, limit } = req.body || {};
    const result = await socialSearch(topic, { places, limit });
    res.json(result);
  }),
);

/* ------------------------------------------------------------------ */
/*  Reflection                                                         */
/* ------------------------------------------------------------------ */

/** What Soso has written in his reflections so far. */
router.get(
  '/reflections',
  wrap(async (req, res) => {
    res.json({ reflections: listReflections() });
  }),
);

/** Ask him to think about everything he holds and report back. */
router.post(
  '/reflect',
  wrap(async (req, res) => {
    const result = await reflect();
    res.json(result);
  }),
);

/* ------------------------------------------------------------------ */
/*  Voice                                                              */
/* ------------------------------------------------------------------ */

/** Which voice Soso is using — the server's TTS, or the browser's own. */
router.get(
  '/voice',
  wrap(async (req, res) => {
    res.json(voiceStatus());
  }),
);

/** Turn a sentence into audio so the browser can play it. */
router.post(
  '/speak',
  wrap(async (req, res) => {
    const { text, voice, instructions } = req.body || {};
    const { audio, contentType, provider } = await speak(text, { voice, instructions });
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Soso-Voice', provider);
    res.setHeader('Content-Length', String(audio.length));
    res.end(audio);
  }),
);

/* ------------------------------------------------------------------ */
/*  Camera + vision                                                    */
/* ------------------------------------------------------------------ */

router.post(
  '/vision',
  wrap(async (req, res) => {
    const { image, prompt, saveImage = true } = req.body || {};
    if (!image) {
      return res.status(400).json({ error: 'No image was sent' });
    }
    const result = await analyzeFrame({ image, prompt, saveImage });
    if (result.topic && result.confidence > 0.2) {
      maybeAutonomous(result.topic, result.id);
    }
    res.json(result);
  }),
);

router.get('/observations/:id/image', (req, res) => {
  const row = get('SELECT image FROM observations WHERE id = ?', [Number(req.params.id)]);
  if (!row?.image) return res.status(404).end();
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.end(Buffer.from(row.image));
});

router.get('/observations/:id', (req, res) => {
  const row = observationById(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'No such observation' });
  res.json(row);
});

/* ------------------------------------------------------------------ */
/*  Memory — read, overview, edit, archive                              */
/* ------------------------------------------------------------------ */

router.get('/memory', wrap(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  res.json(memorySnapshotPaged(limit, offset));
}));

router.get('/memory/overview', wrap(async (req, res) => {
  res.json(getOverview());
}));

router.get('/memory/archived', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 200);
  res.json(archivedItemsPaged(limit));
});

router.get('/memory/search', (req, res) => {
  const q = String(req.query.q || '');
  const limit = Math.min(Number(req.query.limit) || 40, 100);
  res.json({ query: q, ...searchMemory(q, limit) });
});

/** Everything Soso is holding, so the operator can see it and choose. */
router.get('/memory/inventory', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 200, 500);
  res.json(memoryInventory(limit));
});

/** Delete specific memories for good. */
router.post('/memory/delete', (req, res) => {
  const { table, ids } = req.body || {};
  const removed = deleteMemories(table, ids);
  res.json({ ok: true, removed });
});

/** Clear everything, or one kind of it. */
router.post('/memory/clear', (req, res) => {
  const { table } = req.body || {};
  const cleared = clearMemories(table);
  res.json({ ok: true, cleared });
});

router.get('/chats', (req, res) => {
  res.json({ chats: recentChats(100) });
});

/* ------------------------------------------------------------------ */
/*  Conversation Threads                                              */
/* ------------------------------------------------------------------ */

router.get('/threads', (req, res) => {
  const includeArchived = req.query.archived === 'true';
  res.json(getThreads(includeArchived));
});

router.post('/threads', (req, res) => {
  const { title } = req.body || {};
  const id = createThread(title);
  res.json({ id, ...getThread(id) });
});

router.get('/threads/:id', (req, res) => {
  const id = Number(req.params.id);
  const thread = getThread(id);
  if (!thread) return res.status(404).json({ error: 'Thread not found' });
  res.json(thread);
});

router.patch('/threads/:id', (req, res) => {
  const id = Number(req.params.id);
  const { title, archived } = req.body || {};
  if (title) updateThreadTitle(id, title);
  if (typeof archived === 'boolean') archiveThread(id, archived);
  res.json(getThread(id));
});

router.delete('/threads/:id', (req, res) => {
  const id = Number(req.params.id);
  deleteThread(id);
  res.json({ ok: true });
});

router.get('/threads/:id/messages', (req, res) => {
  const id = Number(req.params.id);
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  res.json(getThreadMessages(id, limit, offset));
});

router.post('/threads/:id/messages', (req, res) => {
  const id = Number(req.params.id);
  const { role, content, mode } = req.body || {};
  if (!role || !content) return res.status(400).json({ error: 'role and content required' });
  const msgId = addThreadMessage(id, role, content, mode);
  res.json({ id: msgId });
});

router.get('/threads/:id/context', (req, res) => {
  const id = Number(req.params.id);
  const limit = Math.min(Number(req.query.limit) || 30, 100);
  res.json({ context: buildThreadContext(id, limit) });
});

router.get('/threads/search', (req, res) => {
  const q = String(req.query.q || '');
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  if (!q.trim()) return res.json([]);
  res.json(searchThreads(q, limit));
});

router.get('/threads/default', (req, res) => {
  const id = getDefaultThread();
  res.json({ id, ...getThread(id) });
});

/* ------------------------------------------------------------------ */
/*  Proactive Alerts                                                   */
/* ------------------------------------------------------------------ */

router.get('/alerts/unread', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  res.json(getUnreadAlerts(limit));
});

router.get('/alerts', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  res.json(getAllAlerts(limit, offset));
});

router.post('/alerts/:id/read', (req, res) => {
  const id = Number(req.params.id);
  markAlertRead(id);
  res.json({ ok: true });
});

router.post('/alerts/read-all', (req, res) => {
  markAllAlertsRead();
  res.json({ ok: true });
});

router.delete('/alerts/:id', (req, res) => {
  const id = Number(req.params.id);
  deleteAlert(id);
  res.json({ ok: true });
});

router.post('/alerts/check', (req, res) => {
  runProactiveChecks().then(alerts => res.json({ ok: true, alerts }));
});

router.post('/alerts/check', (req, res) => {
  runProactiveChecks().then(alerts => res.json({ ok: true, alerts }));
});

/* ------------------------------------------------------------------ */
/*  Event Store / Audit Trail                                         */
/* ------------------------------------------------------------------ */

router.post('/events', (req, res) => {
  const { aggregateId, aggregateType, eventType, payload, metadata, correlationId, causationId } = req.body || {};
  if (!aggregateId || !aggregateType || !eventType || !payload) {
    return res.status(400).json({ error: 'aggregateId, aggregateType, eventType, payload required' });
  }
  const event = appendEvent(aggregateId, aggregateType, eventType, payload, req.body.metadata || {}, {
    correlationId: req.body.correlationId,
    causationId: req.body.causationId,
  });
  res.json(event);
});

router.get('/events', (req, res) => {
  const { aggregateId, aggregateType, eventType, correlationId, limit = 100, offset = 0 } = req.query;
  
  if (aggregateId && aggregateType) {
    const fromVersion = Math.max(Number(req.query.fromVersion) || 0, 0);
    const limit = Math.min(Number(req.query.limit) || 1000, 5000);
    res.json(getEvents(aggregateId, aggregateType, fromVersion, limit));
  } else if (eventType) {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    res.json(getEventsByType(eventType, limit, offset));
  } else if (correlationId) {
    res.json(getEventsByCorrelation(correlationId));
  } else {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    res.json(getEventsByType('', limit, offset)); // Empty string will match none, return empty
  }
});

router.get('/events/stats', (req, res) => {
  res.json(getEventStats());
});

router.get('/events/export', (req, res) => {
  const fromTimestamp = Number(req.query.from) || 0;
  const limit = Math.min(Number(req.query.limit) || 10000, 50000);
  res.json({ events: exportEvents(fromTimestamp, limit) });
});

router.post('/events/import', (req, res) => {
  const { events } = req.body || {};
  if (!Array.isArray(events)) {
    return res.status(400).json({ error: 'events array required' });
  }
  const imported = importEvents(events);
  res.json({ ok: true, imported });
});

router.get('/events/audit/:aggregateType/:aggregateId', (req, res) => {
  const { aggregateType, aggregateId } = req.params;
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  res.json(getAuditTrail(aggregateId, aggregateType, limit));
});

router.get('/events/state-at/:aggregateType/:aggregateId', (req, res) => {
  const { aggregateType, aggregateId } = req.params;
  const timestamp = Number(req.query.timestamp) || Date.now();
  res.json(getStateAtTime(aggregateId, aggregateType, timestamp));
});

router.post('/events/replay', (req, res) => {
  const { aggregateId, aggregateType, fromVersion = 0 } = req.body || {};
  if (!aggregateId || !aggregateType) {
    return res.status(400).json({ error: 'aggregateId and aggregateType required' });
  }
  res.json(replayEvents(aggregateId, aggregateType, fromVersion));
});

router.patch(
  '/memory/facts/:id',
  wrap(async (req, res) => {
    const updated = updateFact(Number(req.params.id), req.body || {});
    if (!updated) return res.status(404).json({ error: 'No such fact' });
    res.json(updated);
  }),
);

router.post(
  '/memory/archive',
  wrap(async (req, res) => {
    const { table, id, archived = true } = req.body || {};
    const updated = archive(String(table), Number(id), archived !== false);
    if (!updated) return res.status(404).json({ error: 'No such item' });
    res.json({ table, id, archived: updated.archived === 1 });
  }),
);

router.delete(
  '/memory',
  wrap(async (req, res) => {
    // Nothing is destroyed — items are archived so they can be brought back.
    for (const table of ['facts', 'ideas', 'observations', 'research']) {
      run(`UPDATE ${table} SET archived = 1`);
    }
    broadcast('status', { memory: stats(), archived: true });
    res.json({ ok: true, archived: true, memory: stats() });
  }),
);

router.post(
  '/memory/reset',
  wrap(async (req, res) => {
    resetAll();
    broadcast('status', { memory: stats(), cleared: true });
    res.json({ ok: true, memory: stats() });
  }),
);

/* ------------------------------------------------------------------ */
/*  Research                                                           */
/* ------------------------------------------------------------------ */

router.get('/research', (req, res) => {
  res.json({ research: recentResearch(40) });
});

router.post(
  '/research',
  wrap(async (req, res) => {
    const { topic, observationId = null, note = '' } = req.body || {};
    const result = await researchTopic({ topic, observationId, note });
    res.json(result);
  }),
);

/* ------------------------------------------------------------------ */
/*  Income ideas                                                       */
/* ------------------------------------------------------------------ */

router.get('/ideas', (req, res) => {
  res.json({ ideas: listIdeas() });
});

router.post(
  '/ideas/generate',
  wrap(async (req, res) => {
    const { topic, observationId = null, researchId = null, context = '' } = req.body || {};
    if (!ideasEnabled()) {
      return res.status(409).json({
        error: 'Soso was told to stop filing new ideas. Say "resume ideas" to turn it back on.',
      });
    }
    const research = researchId ? get('SELECT * FROM research WHERE id = ?', [researchId]) : null;

    // What people are saying right now, so the ideas are grounded in what is
    // actually happening rather than in the model's imagination.
    let socialSummary = '';
    try {
      const { socialSearch } = await import('./social.js');
      const social = await socialSearch(topic, { limit: 3 });
      socialSummary = social.items
        .slice(0, 10)
        .map((item) => `- [${item.source}] ${item.title} (${item.author})`)
        .join('\n');
    } catch {
      socialSummary = '';
    }

    const result = await generateIdeas({
      topic,
      context,
      observationId,
      researchId,
      researchSummary: research?.summary || '',
      socialSummary,
    });
    res.json(result);
  }),
);

router.patch(
  '/ideas/:id',
  wrap(async (req, res) => {
    const updated = updateIdea(Number(req.params.id), req.body || {});
    if (!updated) return res.status(404).json({ error: 'No such idea' });
    broadcast('idea-update', { id: updated.id, status: updated.status });
    res.json(updated);
  }),
);

/* ------------------------------------------------------------------ */
/*  Break time                                                         */
/* ------------------------------------------------------------------ */

router.post(
  '/break',
  wrap(async (req, res) => {
    if (!powerState()) {
      return res.json({
        idea: null,
        message: 'I am powered off, master. Switch me on and I will take my break.',
      });
    }
    const result = await startBreak();
    res.json(result);
  }),
);

/* ------------------------------------------------------------------ */
/*  Going online                                                       */
/* ------------------------------------------------------------------ */

router.post(
  '/open',
  wrap(async (req, res) => {
    const { url } = req.body || {};
    const result = await openUrl(url);
    res.json(result);
  }),
);

/* ------------------------------------------------------------------ */
/*  Autonomy control                                                   */
/* ------------------------------------------------------------------ */

router.get('/autonomy', (req, res) => {
  res.json(autonomyStatus());
});

router.post(
  '/autonomy/run',
  wrap(async (req, res) => {
    const { topic } = req.body || {};
    if (topic) {
      enqueueAutonomy({ topic, observationId: null, note: 'Operator asked for a run.' });
    } else {
      startAutonomy();
      const recent = all(
        'SELECT * FROM observations WHERE archived = 0 ORDER BY ts DESC LIMIT 20',
      );
      const candidate = recent.find((o) => {
        const done = get('SELECT id FROM research WHERE observation_id = ? LIMIT 1', [o.id]);
        return !done;
      });
      enqueueAutonomy({
        topic: candidate?.topic || candidate?.title || 'AI micro SaaS ideas that pay',
        observationId: candidate?.id ?? null,
        note: 'Operator asked for a run.',
      });
    }
    res.json({ ok: true, autonomy: autonomyStatus() });
  }),
);
