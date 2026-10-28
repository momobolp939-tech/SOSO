/**
 * Conversation Threading System
 * Allows multiple concurrent conversation topics without context bleed
 */

import { all, run, get } from './db.js';

/** Initialize thread tables */
function initThreadTables() {
  run(`
    CREATE TABLE IF NOT EXISTS threads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      archived INTEGER DEFAULT 0,
      message_count INTEGER DEFAULT 0,
      last_message_preview TEXT DEFAULT ''
    )
  `);

  run(`
    CREATE TABLE IF NOT EXISTS thread_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      thread_id INTEGER NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      mode TEXT DEFAULT 'text',
      ts INTEGER NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES threads(id) ON DELETE CASCADE
    )
  `);

  run(`CREATE INDEX IF NOT EXISTS idx_thread_messages_thread_id ON thread_messages(thread_id)`);
  run(`CREATE INDEX IF NOT EXISTS idx_thread_messages_ts ON thread_messages(ts)`);
  run(`CREATE INDEX IF NOT EXISTS idx_threads_updated_at ON threads(updated_at DESC)`);

  console.log('[Threads] Thread tables initialized');
}

/** Create a new conversation thread */
function createThread(title) {
  const now = Date.now();
  const defaultTitle = title || `Conversation ${new Date().toLocaleString()}`;
  
  run(
    `INSERT INTO threads (title, created_at, updated_at, archived, message_count, last_message_preview)
     VALUES (?, ?, ?, 0, 0, '')`,
    [defaultTitle, now, now]
  );
  
  const thread = get('SELECT last_insert_rowid() as id');
  return thread.id;
}

/** Get all active threads */
function getThreads(includeArchived = false) {
  const archivedFilter = includeArchived ? '' : 'WHERE archived = 0';
  return all(
    `SELECT * FROM threads ${archivedFilter} ORDER BY updated_at DESC`
  );
}

/** Get a thread by ID */
function getThread(id) {
  return get('SELECT * FROM threads WHERE id = ?', [id]) || null;
}

/** Archive/restore a thread */
function archiveThread(id, archived = true) {
  run('UPDATE threads SET archived = ? WHERE id = ?', [archived ? 1 : 0, id]);
}

/** Delete a thread and all its messages */
function deleteThread(id) {
  run('DELETE FROM threads WHERE id = ?', [id]);
}

/** Update thread title */
function updateThreadTitle(id, title) {
  run('UPDATE threads SET title = ?, updated_at = ? WHERE id = ?', [title, Date.now(), id]);
}

/** Add a message to a thread */
function addThreadMessage(
  threadId,
  role,
  content,
  mode = 'text'
) {
  const now = Date.now();
  
  run(
    `INSERT INTO thread_messages (thread_id, role, content, mode, ts)
     VALUES (?, ?, ?, ?, ?)`,
    [threadId, role, content, mode, now]
  );

  // Update thread metadata
  const preview = content.slice(0, 100);
  run(
    `UPDATE threads SET 
      message_count = message_count + 1,
      updated_at = ?,
      last_message_preview = ?
     WHERE id = ?`,
    [now, preview, threadId]
  );

  return get('SELECT last_insert_rowid() as id').id;
}

/** Get messages for a thread */
function getThreadMessages(threadId, limit = 100, offset = 0) {
  return all(
    `SELECT * FROM thread_messages 
     WHERE thread_id = ? 
     ORDER BY ts ASC 
     LIMIT ? OFFSET ?`,
    [threadId, limit, offset]
  );
}

/** Get thread with its messages (for context building) */
function getThreadContext(threadId, messageLimit = 50) {
  const thread = getThread(threadId);
  if (!thread) return null;
  
  const messages = getThreadMessages(threadId, messageLimit);
  return { thread, messages };
}

/** Build context string for a thread (for LLM) */
function buildThreadContext(threadId, messageLimit = 30) {
  const context = getThreadContext(threadId, messageLimit);
  if (!context) return '';
  
  const { thread, messages } = context;
  const lines = [`THREAD: ${thread.title}`, ''];
  
  for (const msg of messages) {
    const role = msg.role === 'user' ? 'USER' : msg.role === 'assistant' ? 'ASSISTANT' : 'SYSTEM';
    lines.push(`${role}: ${msg.content}`);
  }
  
  return lines.join('\n');
}

/** Search across all threads */
function searchThreads(query, limit = 20) {
  const terms = query
    .split(/\s+/)
    .map(t => t.trim())
    .filter(t => t.length > 2)
    .slice(0, 5);

  if (!terms.length) return [];

  const like = terms.map(t => `%${t.replace(/[%_]/g, '\\$&')}%`);
  const conditions = terms.map(() => 'title LIKE ? OR last_message_preview LIKE ?').join(' AND ');
  const params = like.flatMap(l => [l, l]);
  
  return all(
    `SELECT * FROM threads WHERE archived = 0 AND (${conditions}) ORDER BY updated_at DESC LIMIT ?`,
    [...params, limit]
  );
}

/** Get or create the default thread (for backward compatibility) */
function getDefaultThread() {
  const thread = get('SELECT id FROM threads WHERE title = ? LIMIT 1', ['default']);
  if (thread) return thread.id;
  
  return createThread('default');
}

/** Migrate existing chats to a thread */
function migrateChatsToThread(threadId) {
  const chats = all('SELECT * FROM chats ORDER BY ts ASC');
  let count = 0;
  
  for (const chat of chats) {
    addThreadMessage(threadId, chat.role, chat.content, chat.mode || 'text');
    count++;
  }
  
  return count;
}

initThreadTables();

export { 
  initThreadTables,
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
  migrateChatsToThread 
};