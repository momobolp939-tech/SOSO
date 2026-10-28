import { all, get, run, addFact, parseJson } from './db.js';
import { getProfile } from './profile.js';
import { getContextCache, getSearchCache, getOverviewCache, invalidateMemoryCaches } from './cache.js';
import { hybridSearch, buildSemanticContext, storeEmbedding, removeEmbedding, initVectorTables, backfillEmbeddings } from './rag.js';

/* ------------------------------------------------------------------ */
/*  Reading                                                            */
/* ------------------------------------------------------------------ */

export function recentObservations(limit = 8) {
  return all(`SELECT * FROM observations WHERE archived = 0 ORDER BY ts DESC LIMIT ?`, [limit]).map((row) => ({
    ...row,
    objects: parseJson(row.objects, []),
    hasImage: Boolean(row.image),
  }));
}

export function recentFacts(limit = 15) {
  return all(`SELECT * FROM facts WHERE archived = 0 ORDER BY ts DESC LIMIT ?`, [limit]);
}

export function recentIdeas(limit = 6) {
  return all(`SELECT * FROM ideas WHERE archived = 0 ORDER BY ts DESC LIMIT ?`, [limit]).map((row) => ({
    ...row,
    monetise: parseJson(row.monetise, []),
    steps: parseJson(row.steps, []),
    tags: parseJson(row.tags, []),
  }));
}

export function recentResearch(limit = 6) {
  return all(`SELECT * FROM research WHERE archived = 0 ORDER BY ts DESC LIMIT ?`, [limit]).map((row) => ({
    ...row,
    urls: parseJson(row.urls, []),
  }));
}

export function recentChats(limit = 20) {
  return all(`SELECT * FROM chats ORDER BY ts DESC LIMIT ?`, [limit]);
}

export function listIdeas() {
  return all(`SELECT * FROM ideas WHERE archived = 0 ORDER BY ts DESC`).map((row) => ({
    ...row,
    monetise: parseJson(row.monetise, []),
    steps: parseJson(row.steps, []),
    tags: parseJson(row.tags, []),
  }));
}

/* ------------------------------------------------------------------ */
/*  Writing                                                            */
/* ------------------------------------------------------------------ */

export function saveFacts(facts = [], observationId = null) {
  const saved = [];
  for (const fact of facts) {
    if (!fact || !fact.subject || !fact.predicate) continue;
    const id = addFact({
      subject: String(fact.subject).slice(0, 120),
      predicate: String(fact.predicate).slice(0, 120),
      object: String(fact.object ?? '').slice(0, 400),
      confidence: typeof fact.confidence === 'number' ? fact.confidence : 0.6,
      source: fact.source || 'soso',
      observation_id: observationId,
    });
    // Store embedding for semantic search
    const text = `${fact.subject} ${fact.predicate} ${fact.object ?? ''}`;
    storeEmbedding('facts', id, text).catch(console.error);
    saved.push(id);
  }
  invalidateMemoryCaches();
  return saved;
}

/**
 * Heuristic fact extraction — runs even with the offline brain so the memory
 * bank never stays empty.
 */
export function deriveFacts(observation) {
  const facts = [];
  const objects = observation.objects || [];
  const topic = observation.topic || 'observation';

  facts.push({
    subject: topic,
    predicate: 'was observed',
    object: (observation.observation || observation.title || '').slice(0, 300),
    confidence: observation.confidence ?? 0.6,
    source: observation.kind || 'camera',
  });

  for (const object of objects.slice(0, 6)) {
    facts.push({
      subject: topic,
      predicate: 'contains',
      object: String(object).slice(0, 120),
      confidence: observation.confidence ?? 0.6,
      source: observation.kind || 'camera',
    });
  }

  for (const text of (observation.text || []).slice(0, 4)) {
    facts.push({
      subject: topic,
      predicate: 'reads',
      object: String(text).slice(0, 200),
      confidence: observation.confidence ?? 0.6,
      source: 'ocr',
    });
  }

  return facts;
}

/* ------------------------------------------------------------------ */
/*  Recall                                                             */
/* ------------------------------------------------------------------ */

function likeTerm(term) {
  return `%${String(term).replace(/[%_]/g, (m) => `\\${m}`)}%`;
}

export function searchMemory(query, limit = 25) {
  const terms = String(query || '')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 2)
    .slice(0, 8);

  if (!terms.length) {
    return { observations: [], facts: [], ideas: [], research: [], chats: [] };
  }

  const cacheKey = `search:${terms.join('|')}:${limit}`;
  const cached = getSearchCache().get(cacheKey);
  if (cached) return cached;

  const like = terms.map(likeTerm);

  // One placeholder per (column x term) pair, in the same order as the clause.
  const buildWhere = (columns) => {
    const clause = columns
      .map((column) => like.map(() => `${column} LIKE ? ESCAPE '\\'`).join(' OR '))
      .join(' OR ');
    return { clause, params: columns.flatMap(() => like) };
  };

  const observationWhere = buildWhere(['title', 'content', 'topic']);
  const observations = all(
    `SELECT * FROM observations WHERE archived = 0 AND (${observationWhere.clause}) ORDER BY ts DESC LIMIT ?`,
    [...observationWhere.params, limit],
  ).map((row) => ({ ...row, objects: parseJson(row.objects, []), hasImage: Boolean(row.image) }));

  const factWhere = buildWhere(['subject', 'predicate', 'object']);
  const facts = all(
    `SELECT * FROM facts WHERE archived = 0 AND (${factWhere.clause}) ORDER BY ts DESC LIMIT ?`,
    [...factWhere.params, limit],
  );

  const ideaWhere = buildWhere(['title', 'thesis', 'tags']);
  const ideas = all(
    `SELECT * FROM ideas WHERE archived = 0 AND (${ideaWhere.clause}) ORDER BY ts DESC LIMIT ?`,
    [...ideaWhere.params, limit],
  ).map((row) => ({
    ...row,
    monetise: parseJson(row.monetise, []),
    steps: parseJson(row.steps, []),
    tags: parseJson(row.tags, []),
  }));

  const researchWhere = buildWhere(['topic', 'query', 'summary']);
  const research = all(
    `SELECT * FROM research WHERE archived = 0 AND (${researchWhere.clause}) ORDER BY ts DESC LIMIT ?`,
    [...researchWhere.params, limit],
  ).map((row) => ({ ...row, urls: parseJson(row.urls, []) }));

  const chatWhere = buildWhere(['content']);
  const chats = all(
    `SELECT * FROM chats WHERE (${chatWhere.clause}) ORDER BY ts DESC LIMIT ?`,
    [...chatWhere.params, limit],
  );

  const result = { observations, facts, ideas, research, chats };
  getSearchCache().set(cacheKey, result);
  return result;
}

/**
 * Compact context block handed to the brain so it can answer with what he
 * already knows instead of starting from zero every message.
 *
 * Uses hybrid search (semantic + keyword) for relevant memories.
 */
export async function buildContext({ query = '', limit = 8 } = {}) {
  const q = query.trim();
  const cacheKey = q ? `ctx:${q}:${limit}` : `ctx:recent:${limit}`;
  
  const cached = getContextCache().get(cacheKey);
  if (cached) return cached;

  const lines = [];

  let facts;
  let observations;
  let ideas;

  if (q) {
    // Use hybrid search for semantic + keyword relevance
    const hits = searchMemory(q, 24);
    facts = hits.facts.slice(0, 10);
    observations = hits.observations.slice(0, 5);
    ideas = hits.ideas.slice(0, 3);
    
    // Add semantic context at the top
    const semanticCtx = await buildSemanticContext(q, limit);
    if (semanticCtx) {
      lines.push(semanticCtx);
      lines.push('');
    }
  } else {
    facts = recentFacts(10);
    observations = recentObservations(5);
    ideas = recentIdeas(3);
  }

  if (facts.length) {
    lines.push('FACTS YOU ALREADY KNOW:');
    for (const f of facts.slice(0, 8)) {
      lines.push(`- ${f.subject} ${f.predicate} ${String(f.object).slice(0, 160)}`);
    }
  }

  if (observations.length) {
    lines.push('', 'RECENT OBSERVATIONS:');
    for (const o of observations.slice(0, 5)) {
      lines.push(
        `- [${new Date(o.ts).toLocaleDateString()}] ${o.title}: ${String(o.content).slice(0, 160)}`,
      );
    }
  }

  if (ideas.length) {

    lines.push('', 'IDEAS YOU ALREADY FILED:');
    for (const idea of ideas.slice(0, 4)) {
      lines.push(`- ${idea.title} (${idea.status}, potential ${idea.potential}/5)`);
    }
  }

  const result = lines.join('\n').trim();
  getContextCache().set(cacheKey, result);
  return result;
}

export function memorySnapshot() {
  return {
    facts: recentFacts(60),
    observations: recentObservations(30),
    ideas: listIdeas(),
    research: recentResearch(20),
    chats: recentChats(40),
  };
}

export function memorySnapshotPaged(limit = 50, offset = 0) {
  return {
    facts: all(
      'SELECT * FROM facts WHERE archived = 0 ORDER BY ts DESC LIMIT ? OFFSET ?',
      [limit, offset],
    ),
    observations: all(
      'SELECT * FROM observations WHERE archived = 0 ORDER BY ts DESC LIMIT ? OFFSET ?',
      [limit, offset],
    ).map((row) => ({ ...row, objects: parseJson(row.objects, []), hasImage: Boolean(row.image) })),
    ideas: all(
      'SELECT * FROM ideas WHERE archived = 0 ORDER BY ts DESC LIMIT ? OFFSET ?',
      [limit, offset],
    ).map((row) => ({
      ...row,
      monetise: parseJson(row.monetise, []),
      steps: parseJson(row.steps, []),
      tags: parseJson(row.tags, []),
    })),
    research: all(
      'SELECT * FROM research WHERE archived = 0 ORDER BY ts DESC LIMIT ? OFFSET ?',
      [limit, offset],
    ).map((row) => ({ ...row, urls: parseJson(row.urls, []) })),
    chats: all(
      'SELECT * FROM chats ORDER BY ts DESC LIMIT ? OFFSET ?',
      [limit, offset],
    ),
  };
}

/* ------------------------------------------------------------------ */
/*  Editing — the operator is always allowed to correct Soso           */
/* ------------------------------------------------------------------ */

export function updateFact(id, patch = {}) {
  const row = get('SELECT * FROM facts WHERE id = ?', [id]);
  if (!row) return null;

  const subject = String(patch.subject ?? row.subject).slice(0, 200);
  const predicate = String(patch.predicate ?? row.predicate).slice(0, 200);
  const object = String(patch.object ?? row.object).slice(0, 600);
  const confidence =
    typeof patch.confidence === 'number' ? patch.confidence : row.confidence;

  run(
    'UPDATE facts SET subject = ?, predicate = ?, object = ?, confidence = ? WHERE id = ?',
    [subject, predicate, object, confidence, id],
  );
  invalidateMemoryCaches();

  return get('SELECT * FROM facts WHERE id = ?', [id]);
}

export function updateIdea(id, patch = {}) {
  const row = get('SELECT * FROM ideas WHERE id = ?', [id]);
  if (!row) return null;

  const title = String(patch.title ?? row.title).slice(0, 200);
  const thesis = String(patch.thesis ?? row.thesis).slice(0, 2000);
  const effort = ['low', 'medium', 'high'].includes(patch.effort) ? patch.effort : row.effort;
  const risk = ['low', 'medium', 'high'].includes(patch.risk) ? patch.risk : row.risk;
  const potential = Math.min(5, Math.max(1, Number(patch.potential) || row.potential));
  const status = ['new', 'kept', 'dropped', 'building'].includes(patch.status)
    ? patch.status
    : row.status;

  const monetise = Array.isArray(patch.monetise)
    ? patch.monetise.slice(0, 8).map((m) => String(m).slice(0, 300))
    : parseJson(row.monetise, []);

  const steps = Array.isArray(patch.steps)
    ? patch.steps.slice(0, 10).map((s) => String(s).slice(0, 300))
    : parseJson(row.steps, []);

  run(
    `UPDATE ideas SET title = ?, thesis = ?, effort = ?, risk = ?, potential = ?, status = ?,
     monetise = ?, steps = ? WHERE id = ?`,
    [
      title,
      thesis,
      effort,
      risk,
      potential,
      status,
      JSON.stringify(monetise),
      JSON.stringify(steps),
      id,
    ],
  );
  invalidateMemoryCaches();

  return get('SELECT * FROM ideas WHERE id = ?', [id]);
}

/**
 * Hide something from Soso's working memory without destroying it.
 * The row stays and can be restored.
 */
export function archive(table, id, archived = true) {
  const allowed = ['facts', 'ideas', 'observations', 'research'];
  if (!allowed.includes(table)) throw new Error(`Cannot archive ${table}`);
  run(`UPDATE ${table} SET archived = ? WHERE id = ?`, [archived ? 1 : 0, id]);
  // Remove embedding when archived, restore when unarchived
  if (archived) {
    removeEmbedding(table, id);
  } else {
    // Re-embed when unarchiving
    const row = get(`SELECT * FROM ${table} WHERE id = ?`, [id]);
    if (row) {
      const text = table === 'facts' ? `${row.subject} ${row.predicate} ${row.object}` :
                   table === 'observations' ? `${row.title}: ${row.content}` :
                   table === 'ideas' ? `${row.title}: ${row.thesis}` :
                   table === 'research' ? `${row.topic}: ${row.summary}` :
                   row.content;
      storeEmbedding(table, id, text).catch(console.error);
    }
  }
  invalidateMemoryCaches();
  return get(`SELECT * FROM ${table} WHERE id = ?`, [id]);
}

export function archivedItems() {
  return {
    facts: all('SELECT * FROM facts WHERE archived = 1 ORDER BY ts DESC LIMIT 100'),
    ideas: all('SELECT * FROM ideas WHERE archived = 1 ORDER BY ts DESC LIMIT 100'),
    observations: all(
      'SELECT id, ts, kind, title, content FROM observations WHERE archived = 1 ORDER BY ts DESC LIMIT 100',
    ),
  };
}

export function archivedItemsPaged(limit = 100) {
  return {
    facts: all('SELECT * FROM facts WHERE archived = 1 ORDER BY ts DESC LIMIT ?', [limit]),
    ideas: all('SELECT * FROM ideas WHERE archived = 1 ORDER BY ts DESC LIMIT ?', [limit]),
    observations: all(
      'SELECT id, ts, kind, title, content FROM observations WHERE archived = 1 ORDER BY ts DESC LIMIT ?',
      [limit],
    ),
  };
}

/* ------------------------------------------------------------------ */
/*  Deleting — for real                                                 */
/* ------------------------------------------------------------------ */

/** The tables the operator is allowed to clear. */
const DELETABLE = {
  facts: 'facts',
  observations: 'observations',
  ideas: 'ideas',
  research: 'research',
  chats: 'chats',
  frames: 'frames',
  reflections: 'reflections',
};

/**
 * Delete specific memories for good.
 *
 * Archiving is the gentler option — this is the one that really removes them,
 * so the operator has to ask for it by name.
 */
export function deleteMemories(table, ids) {
  const name = DELETABLE[table];
  if (!name) throw new Error(`Cannot delete from ${table}`);

  const list = (Array.isArray(ids) ? ids : [ids])
    .map((id) => Number(id))
    .filter((id) => Number.isInteger(id) && id > 0);
  if (!list.length) return 0;

  const placeholders = list.map(() => '?').join(',');
  run(`DELETE FROM ${name} WHERE id IN (${placeholders})`, list);
  // Remove embeddings
  for (const id of list) {
    removeEmbedding(name, id);
  }
  invalidateMemoryCaches();
  return list.length;
}

/**
 * Everything Soso is holding, in one list, so the operator can see it and
 * choose what to go.
 */
export function memoryInventory(limit = 200) {
  return {
    facts: all(
      'SELECT id, ts, subject, predicate, object, source FROM facts WHERE archived = 0 ORDER BY ts DESC LIMIT ?',
      [limit],
    ),
    observations: all(
      'SELECT id, ts, kind, title, content FROM observations WHERE archived = 0 ORDER BY ts DESC LIMIT ?',
      [limit],
    ),
    ideas: all(
      'SELECT id, ts, title, thesis, status FROM ideas WHERE archived = 0 ORDER BY ts DESC LIMIT ?',
      [limit],
    ),
    research: all(
      'SELECT id, ts, topic, summary FROM research WHERE archived = 0 ORDER BY ts DESC LIMIT ?',
      [limit],
    ),
    chats: all(
      'SELECT id, ts, role, content, mode FROM chats ORDER BY ts DESC LIMIT ?',
      [limit],
    ),
  };
}

/** Clear everything, or one kind of it. */
export function clearMemories(table) {
  if (!table) {
    for (const name of Object.values(DELETABLE)) {
      run(`DELETE FROM ${name}`);
      run(`DELETE FROM ${name}_vectors`);
    }
    invalidateMemoryCaches();
    return 'everything';
  }
  const name = DELETABLE[table];
  if (!name) throw new Error(`Cannot clear ${table}`);
  run(`DELETE FROM ${name}`);
  run(`DELETE FROM ${name}_vectors`);
  invalidateMemoryCaches();
  return table;
}

/* ------------------------------------------------------------------ */
/*  Overview — what Soso thinks he knows                                */
/* ------------------------------------------------------------------ */

export function getOverview() {
  const cached = getOverviewCache().get('overview');
  if (cached) return cached;

  const facts = all(
    'SELECT * FROM facts WHERE archived = 0 ORDER BY ts DESC LIMIT 400',
  );
  const observations = all(
    'SELECT * FROM observations WHERE archived = 0 ORDER BY ts DESC LIMIT 200',
  );
  const ideas = all('SELECT * FROM ideas WHERE archived = 0 ORDER BY ts DESC LIMIT 100');
  const research = all(
    'SELECT * FROM research WHERE archived = 0 ORDER BY ts DESC LIMIT 100',
  );
  const chats = all('SELECT * FROM chats ORDER BY ts DESC LIMIT 200');

  /* group the facts into subjects so the overview reads like a mind map */
  const subjects = new Map();
  for (const fact of facts) {
    const key = fact.subject || 'general';
    if (!subjects.has(key)) subjects.set(key, []);
    subjects.get(key).push({
      id: fact.id,
      predicate: fact.predicate,
      object: fact.object,
      ts: fact.ts,
    });
  }

  const topics = new Map();
  for (const observation of observations) {
    const key = observation.topic || 'unfiled';
    topics.set(key, (topics.get(key) || 0) + 1);
  }

  const people = facts
    .filter((f) => /who|is|looks|appearance|face|name|wears/i.test(f.predicate))
    .slice(0, 40);

  /* Anything he filed that is about the operator himself. */
  const profile = getProfile();
  const operatorWords = [profile.name, 'operator', 'master', 'creator']
    .filter(Boolean)
    .map((word) => word.toLowerCase());

  const operatorFacts = facts
    .filter((f) => {
      const haystack = `${f.subject} ${f.predicate} ${f.object}`.toLowerCase();
      return operatorWords.some((word) => haystack.includes(word));
    })
    .slice(0, 25);

  const appearanceFacts = facts
    .filter((f) => /wears|wearing|shirt|pyjama|pajama|skin|hair|man|woman/i.test(`${f.predicate} ${f.object}`))
    .slice(0, 25);

  const result = {
    generatedAt: Date.now(),
    operator: {
      name: profile.name,
      title: profile.title,
      creator: profile.creator,
      appearance: profile.appearance,
    },
    totals: {
      facts: facts.length,
      observations: observations.length,
      ideas: ideas.length,
      research: research.length,
      conversations: chats.length,
    },
    subjects: [...subjects.entries()]
      .map(([subject, items]) => ({ subject, items }))
      .sort((a, b) => b.items.length - a.items.length),
    topics: [...topics.entries()]
      .map(([topic, count]) => ({ topic, count }))
      .sort((a, b) => b.count - a.count),
    people: [...operatorFacts, ...appearanceFacts].slice(0, 30),
    ideas: ideas.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      potential: row.potential,
      ts: row.ts,
    })),
    recentResearch: research.slice(0, 15).map((row) => ({
      id: row.id,
      topic: row.topic,
      summary: row.summary,
      ts: row.ts,
    })),
    recentConversations: chats.slice(0, 20).map((row) => ({
      role: row.role,
      content: row.content.slice(0, 220),
      ts: row.ts,
    })),
  };

  getOverviewCache().set('overview', result);
  return result;
}
