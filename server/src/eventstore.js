/**
 * Event Sourcing / Audit Trail System
 * Provides full audit trail, time-travel debugging, and replay capability
 */

import { all, run, get } from './db.js';
import { broadcast } from './events.js';

const EVENT_TYPES = [
  'user_message',
  'assistant_message',
  'command_executed',
  'memory_created',
  'memory_updated',
  'memory_archived',
  'memory_deleted',
  'idea_created',
  'idea_updated',
  'idea_archived',
  'research_created',
  'research_updated',
  'tool_executed',
  'autonomy_started',
  'autonomy_completed',
  'autonomy_failed',
  'power_changed',
  'ideas_toggled',
  'break_started',
  'break_ended',
  'thread_created',
  'thread_updated',
  'thread_archived',
  'thread_message_added',
  'alert_created',
  'alert_read',
  'proactive_check_run',
  'error_occurred',
  'config_changed',
];

/** Initialize event store tables */
function initEventStoreTables() {
  run(`
    CREATE TABLE IF NOT EXISTS event_store (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aggregate_id TEXT NOT NULL,
      aggregate_type TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload TEXT NOT NULL,
      metadata TEXT DEFAULT '{}',
      version INTEGER NOT NULL,
      timestamp INTEGER NOT NULL,
      correlation_id TEXT,
      causation_id TEXT
    )
  `);

  run(`
    CREATE TABLE IF NOT EXISTS event_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aggregate_id TEXT NOT NULL,
      aggregate_type TEXT NOT NULL,
      state TEXT NOT NULL,
      version INTEGER NOT NULL,
      timestamp INTEGER NOT NULL
    )
  `);

  run(`CREATE INDEX IF NOT EXISTS idx_event_store_aggregate ON event_store(aggregate_id, aggregate_type)`);
  run(`CREATE INDEX IF NOT EXISTS idx_event_store_type ON event_store(event_type)`);
  run(`CREATE INDEX IF NOT EXISTS idx_event_store_timestamp ON event_store(timestamp DESC)`);
  run(`CREATE INDEX IF NOT EXISTS idx_event_store_correlation ON event_store(correlation_id)`);
  run(`CREATE INDEX IF NOT EXISTS idx_event_snapshots_aggregate ON event_snapshots(aggregate_id, aggregate_type)`);

  console.log('[EventStore] Event sourcing tables initialized');
}

/** Append an event to the event store */
function appendEvent(
  aggregateId,
  aggregateType,
  eventType,
  payload,
  metadata = {},
  options = {}
) {
  const now = Date.now();
  const { correlationId, causationId } = options;

  // Get current version
  const currentVersion = get(
    `SELECT COALESCE(MAX(version), 0) as version FROM event_store WHERE aggregate_id = ? AND aggregate_type = ?`,
    [aggregateId, aggregateType]
  )?.version || 0;

  const newVersion = currentVersion + 1;

  run(
    `INSERT INTO event_store (aggregate_id, aggregate_type, event_type, payload, metadata, version, timestamp, correlation_id, causation_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      aggregateId,
      aggregateType,
      eventType,
      JSON.stringify(payload),
      JSON.stringify(metadata),
      newVersion,
      now,
      correlationId || null,
      causationId || null,
    ]
  );

  const event = {
    id: get('SELECT last_insert_rowid() as id').id,
    aggregateId,
    aggregateType,
    eventType,
    payload,
    metadata,
    version: newVersion,
    timestamp: now,
    correlationId: correlationId || null,
    causationId: causationId || null,
  };

  // Broadcast to connected clients
  broadcast('event_stored', event);

  // Create snapshot every 100 events
  if (newVersion % 100 === 0) {
    createSnapshot(aggregateId, aggregateType, newVersion).catch(console.error);
  }

  console.log(`[EventStore] ${aggregateType}/${aggregateId} v${newVersion}: ${eventType}`);
  return event;
}

/** Get events for an aggregate */
function getEvents(aggregateId, aggregateType, fromVersion = 0, limit = 1000) {
  return all(
    `SELECT * FROM event_store 
     WHERE aggregate_id = ? AND aggregate_type = ? AND version > ?
     ORDER BY version ASC LIMIT ?`,
    [aggregateId, aggregateType, fromVersion, limit]
  );
}

/** Get events by type */
function getEventsByType(eventType, limit = 100, offset = 0) {
  if (!eventType) return [];
  return all(
    `SELECT * FROM event_store WHERE event_type = ? ORDER BY timestamp DESC LIMIT ? OFFSET ?`,
    [eventType, limit, offset]
  );
}

/** Get events by correlation ID */
function getEventsByCorrelation(correlationId) {
  return all(
    `SELECT * FROM event_store WHERE correlation_id = ? ORDER BY timestamp ASC`,
    [correlationId]
  );
}

/** Create a snapshot of aggregate state */
async function createSnapshot(aggregateId, aggregateType, version) {
  // This would reconstruct state from events
  // For now, just store a marker
  const now = Date.now();
  
  run(
    `INSERT OR REPLACE INTO event_snapshots (aggregate_id, aggregate_type, state, version, timestamp)
     VALUES (?, ?, ?, ?, ?)`,
    [aggregateId, aggregateType, JSON.stringify({ version }), version, Date.now()]
  );
}

/** Get latest snapshot */
function getLatestSnapshot(aggregateId, aggregateType) {
  return get(
    `SELECT * FROM event_snapshots WHERE aggregate_id = ? AND aggregate_type = ? ORDER BY version DESC LIMIT 1`,
    [aggregateId, aggregateType]
  );
}

/** Replay events to reconstruct aggregate state */
function replayEvents(aggregateId, aggregateType, fromVersion = 0) {
  const events = getEvents(aggregateId, aggregateType, fromVersion);
  let state = {};

  for (const event of events) {
    state = applyEvent(state, event);
  }

  return { state, version: events.length > 0 ? events[events.length - 1].version : 0 };
}

/** Apply a single event to state */
function applyEvent(state, event) {
  const payload = typeof event.payload === 'string' ? JSON.parse(event.payload) : event.payload;
  
  switch (event.eventType) {
    case 'memory_created':
      return { ...state, memories: [...(state.memories || []), payload] };
    case 'memory_updated':
      return { 
        ...state, 
        memories: state.memories?.map(m => m.id === payload.id ? payload : m) || [] 
      };
    case 'memory_archived':
      return { 
        ...state, 
        memories: state.memories?.filter(m => m.id !== payload.id) || [] 
      };
    case 'idea_created':
      return { ...state, ideas: [...(state.ideas || []), payload] };
    case 'idea_updated':
      return { 
        ...state, 
        ideas: state.ideas?.map(i => i.id === payload.id ? payload : i) || [] 
      };
    case 'thread_created':
      return { ...state, threads: [...(state.threads || []), payload] };
    case 'thread_message_added':
      return { 
        ...state, 
        threads: state.threads?.map(t => 
          t.id === payload.threadId 
            ? { ...t, messages: [...(t.messages || []), payload.message] }
            : t
        ) || [] 
      };
    default:
      return state;
  }
}

/** Get audit trail for an aggregate */
function getAuditTrail(aggregateId, aggregateType, limit = 100) {
  return all(
    `SELECT * FROM event_store 
     WHERE aggregate_id = ? AND aggregate_type = ?
     ORDER BY timestamp DESC LIMIT ?`,
    [aggregateId, aggregateType, limit]
  );
}

/** Export all events for backup/migration */
function exportEvents(fromTimestamp = 0, limit = 10000) {
  return all(
    `SELECT * FROM event_store WHERE timestamp >= ? ORDER BY timestamp ASC LIMIT ?`,
    [fromTimestamp, limit]
  );
}

/** Import events (for restore/migration) */
function importEvents(events) {
  let imported = 0;
  
  for (const event of events) {
    run(
      `INSERT INTO event_store (aggregate_id, aggregate_type, event_type, payload, metadata, version, timestamp, correlation_id, causation_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      event.aggregateId,
      event.aggregateType,
      event.eventType,
      JSON.stringify(event.payload),
      JSON.stringify(event.metadata || {}),
      event.version,
      event.timestamp,
      event.correlationId || null,
      event.causationId || null,
    ]);
    imported++;
  }

  console.log(`[EventStore] Imported ${imported} events`);
  return imported;
}

/** Get event statistics */
function getEventStats() {
  const total = get('SELECT COUNT(*) as count FROM event_store')?.count || 0;
  const byType = all(
    `SELECT event_type, COUNT(*) as count FROM event_store GROUP BY event_type ORDER BY count DESC`
  );
  const byAggregate = all(
    `SELECT aggregate_type, COUNT(*) as count FROM event_store GROUP BY aggregate_type ORDER BY count DESC`
  );
  const recent = get('SELECT MAX(timestamp) as latest FROM event_store')?.latest || 0;

  return {
    totalEvents: total,
    eventsByType: byType,
    eventsByAggregate: byAggregate,
    latestEvent: recent,
  };
}

/** Time-travel query - get state at a specific point in time */
function getStateAtTime(aggregateId, aggregateType, timestamp) {
  const events = all(
    `SELECT * FROM event_store 
     WHERE aggregate_id = ? AND aggregate_type = ? AND timestamp <= ?
     ORDER BY version ASC`,
    [aggregateId, aggregateType, timestamp]
  );

  let state = {};
  for (const event of events) {
    state = applyEvent(state, event);
  }

  return { state, eventCount: events.length };
}

initEventStoreTables();

export { 
  initEventStoreTables,
  appendEvent,
  getEvents,
  getEventsByType,
  getEventsByCorrelation,
  getLatestSnapshot,
  replayEvents,
  getAuditTrail,
  exportEvents,
  importEvents,
  getEventStats,
  getStateAtTime,
};