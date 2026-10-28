import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config, ensureDataDir } from './config.js';

ensureDataDir();
const dbPath = path.join(config.dataDir, 'soso.db');

export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'camera',
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  topic TEXT,
  confidence REAL DEFAULT 0.5,
  objects TEXT DEFAULT '[]',
  image BLOB,
  source TEXT
);

CREATE TABLE IF NOT EXISTS facts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  subject TEXT NOT NULL,
  predicate TEXT NOT NULL,
  object TEXT NOT NULL,
  confidence REAL DEFAULT 0.5,
  source TEXT,
  observation_id INTEGER
);

CREATE TABLE IF NOT EXISTS ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  title TEXT NOT NULL,
  thesis TEXT NOT NULL,
  monetise TEXT DEFAULT '[]',
  steps TEXT DEFAULT '[]',
  effort TEXT DEFAULT 'medium',
  potential INTEGER DEFAULT 3,
  risk TEXT DEFAULT 'medium',
  status TEXT DEFAULT 'new',
  tags TEXT DEFAULT '[]',
  observation_id INTEGER,
  research_id INTEGER
);

CREATE TABLE IF NOT EXISTS research (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  topic TEXT NOT NULL,
  query TEXT,
  summary TEXT,
  urls TEXT DEFAULT '[]',
  observation_id INTEGER
);

CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  mode TEXT DEFAULT 'text'
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  type TEXT NOT NULL,
  payload TEXT DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS frames (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  mime TEXT,
  data BLOB
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reflections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  headline TEXT NOT NULL,
  learned TEXT DEFAULT '[]',
  patterns TEXT DEFAULT '[]',
  gaps TEXT DEFAULT '[]',
  questions TEXT DEFAULT '[]',
  report TEXT,
  provider TEXT
);

CREATE TABLE IF NOT EXISTS error_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  severity TEXT NOT NULL DEFAULT 'error',
  source TEXT NOT NULL,
  message TEXT NOT NULL,
  detail TEXT,
  hint TEXT
);

CREATE INDEX IF NOT EXISTS idx_obs_ts ON observations(ts DESC);
CREATE INDEX IF NOT EXISTS idx_ideas_ts ON ideas(ts DESC);
CREATE INDEX IF NOT EXISTS idx_research_ts ON research(ts DESC);
CREATE INDEX IF NOT EXISTS idx_chats_ts ON chats(ts DESC);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts DESC);
CREATE INDEX IF NOT EXISTS idx_facts_subject ON facts(subject);
CREATE INDEX IF NOT EXISTS idx_facts_predicate ON facts(predicate);
CREATE INDEX IF NOT EXISTS idx_obs_topic ON observations(topic);
CREATE INDEX IF NOT EXISTS idx_obs_kind ON observations(kind);
CREATE INDEX IF NOT EXISTS idx_ideas_status ON ideas(status);
CREATE INDEX IF NOT EXISTS idx_research_topic ON research(topic);
`);

/* ------------------------------------------------------------------ */
/*  Soft archive                                                       */
/* ------------------------------------------------------------------ */

/*
 * Nothing Soso learns is ever destroyed. Items can be hidden from his
 * working memory but the row stays, so an accidental delete can always be
 * undone and the history of what he once believed is never lost.
 */
for (const table of ['facts', 'ideas', 'observations', 'research']) {
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN archived INTEGER NOT NULL DEFAULT 0`);
  } catch {
    /* column already exists */
  }
}

/* When Soso last talked an idea through with the operator. */
try {
  db.exec('ALTER TABLE ideas ADD COLUMN discussed_at INTEGER NOT NULL DEFAULT 0');
} catch {
  /* column already exists */
}

/* ------------------------------------------------------------------ */
/*  Small helpers                                                      */
/* ------------------------------------------------------------------ */

export const now = () => Date.now();

export function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function insert(sql, params = []) {
  const stmt = db.prepare(sql);
  const result = stmt.run(...params);
  return Number(result.lastInsertRowid ?? 0);
}

export function all(sql, params = []) {
  return db.prepare(sql).all(...params);
}

export function get(sql, params = []) {
  return db.prepare(sql).get(...params);
}

export function run(sql, params = []) {
  return db.prepare(sql).run(...params);
}

/* ------------------------------------------------------------------ */
/*  Domain helpers                                                     */
/* ------------------------------------------------------------------ */

export function addObservation(obs) {
  const id = insert(
    `INSERT INTO observations (ts, kind, title, content, topic, confidence, objects, image, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      obs.ts ?? now(),
      obs.kind || 'camera',
      obs.title || 'Untitled observation',
      obs.content || '',
      obs.topic || null,
      obs.confidence ?? 0.6,
      JSON.stringify(obs.objects || []),
      obs.image || null,
      obs.source || null,
    ],
  );
  addEvent('observation', { id, title: obs.title, topic: obs.topic || null });
  return id;
}

export function addFact(fact) {
  const id = insert(
    `INSERT INTO facts (ts, subject, predicate, object, confidence, source, observation_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      fact.ts ?? now(),
      fact.subject || 'soso',
      fact.predicate || 'knows',
      fact.object || '',
      fact.confidence ?? 0.6,
      fact.source || null,
      fact.observation_id ?? null,
    ],
  );
  return id;
}

export function addIdea(idea) {
  const id = insert(
    `INSERT INTO ideas (ts, title, thesis, monetise, steps, effort, potential, risk, status, tags, observation_id, research_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      idea.ts ?? now(),
      idea.title || 'Untitled idea',
      idea.thesis || '',
      JSON.stringify(idea.monetise || []),
      JSON.stringify(idea.steps || []),
      idea.effort || 'medium',
      idea.potential ?? 3,
      idea.risk || 'medium',
      idea.status || 'new',
      JSON.stringify(idea.tags || []),
      idea.observation_id ?? null,
      idea.research_id ?? null,
    ],
  );
  addEvent('idea', { id, title: idea.title, potential: idea.potential ?? 3 });
  return id;
}

export function addResearch(entry) {
  const id = insert(
    `INSERT INTO research (ts, topic, query, summary, urls, observation_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      entry.ts ?? now(),
      entry.topic || 'general',
      entry.query || '',
      entry.summary || '',
      JSON.stringify(entry.urls || []),
      entry.observation_id ?? null,
    ],
  );
  addEvent('research', { id, topic: entry.topic });
  return id;
}

export function addChat(role, content, mode = 'text') {
  return insert(`INSERT INTO chats (ts, role, content, mode) VALUES (?, ?, ?, ?)`, [
    now(),
    role,
    content,
    mode,
  ]);
}

export function addEvent(type, payload = {}) {
  return insert(`INSERT INTO events (ts, type, payload) VALUES (?, ?, ?)`, [
    now(),
    type,
    JSON.stringify(payload),
  ]);
}

/**
 * Something went wrong. It is written down so it can be looked at later, even
 * after the notification that mentioned it has gone.
 */
export function addError(entry) {
  const id = insert(
    `INSERT INTO error_log (ts, severity, source, message, detail, hint) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      entry.ts ?? now(),
      entry.severity || 'error',
      String(entry.source || 'app').slice(0, 80),
      String(entry.message || 'Something went wrong').slice(0, 600),
      entry.detail ? String(entry.detail).slice(0, 2000) : null,
      entry.hint ? String(entry.hint).slice(0, 600) : null,
    ],
  );
  return id;
}

/** The error history, newest first. */
export function recentErrors(limit = 100) {
  return all(`SELECT * FROM error_log ORDER BY ts DESC LIMIT ?`, [limit]);
}

export function clearErrors() {
  return run('DELETE FROM error_log');
}

/** A reflection — what Soso thinks he has learned, and what he still does not know. */export function addReflection(entry) {
  const id = insert(
    `INSERT INTO reflections (ts, headline, learned, patterns, gaps, questions, report, provider)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.ts ?? now(),
      entry.headline || 'What I have learned so far',
      JSON.stringify(entry.learned || []),
      JSON.stringify(entry.patterns || []),
      JSON.stringify(entry.gaps || []),
      JSON.stringify(entry.questions || []),
      entry.report || '',
      entry.provider || null,
    ],
  );
  addEvent('reflection', { id, headline: entry.headline });
  return id;
}

export function addFrame(mime, data) {
  const id = insert(`INSERT INTO frames (ts, mime, data) VALUES (?, ?, ?)`, [now(), mime, data]);
  // keep only the 12 most recent frames
  db.exec(`DELETE FROM frames WHERE id NOT IN (SELECT id FROM frames ORDER BY ts DESC LIMIT 12)`);
  return id;
}

export function stats() {
  const count = (table) => Number(get(`SELECT COUNT(*) AS c FROM ${table}`)?.c || 0);
  return {
    observations: count('observations'),
    facts: count('facts'),
    ideas: count('ideas'),
    research: count('research'),
    chats: count('chats'),
    events: count('events'),
    frames: count('frames'),
    reflections: count('reflections'),
  };
}

export function resetAll() {
  db.exec(`
    DELETE FROM observations;
    DELETE FROM facts;
    DELETE FROM ideas;
    DELETE FROM research;
    DELETE FROM chats;
    DELETE FROM events;
    DELETE FROM frames;
  `);
  addEvent('reset', { at: now() });
}

export function dbFilePath() {
  return dbPath;
}
