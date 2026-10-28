/**
 * Vector Embeddings for RAG (Retrieval-Augmented Generation)
 * Uses local Xenova/transformers for semantic memory search
 * No external API keys needed - runs entirely on-device
 * 
 * Offloads embedding generation to worker threads for non-blocking operation
 */

import { env } from 'node:process';
import { pipeline } from '@xenova/transformers';
import { all, run, get } from './db.js';
import { config } from './config.js';
import { embedText as workerEmbedText, runInWorker } from './workerpool.js';

let embedder = null;
let embedderPromise = null;
let useWorker = true;

/** Initialize the embedding model (lazy load) */
async function getEmbedder() {
  if (embedder) return embedder;
  if (embedderPromise) return embedderPromise;

  embedderPromise = (async () => {
    console.log('[RAG] Loading embedding model...');
    embedder = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
      quantized: true,
      progress_callback: (p) => {
        if (p.status === 'downloading') {
          console.log(`[RAG] Downloading model: ${(p.progress * 100).toFixed(1)}%`);
        }
      }
    });
    console.log('[RAG] Embedding model ready');
    return embedder;
  })();

  return embedderPromise;
}

/** Generate embedding for a text string - uses worker thread if available */
export async function embedText(text) {
  if (useWorker) {
    try {
      return await workerEmbedText(text);
    } catch (err) {
      console.warn('[RAG] Worker embedding failed, falling back to main thread:', err.message);
      useWorker = false;
    }
  }
  
  // Fallback to main thread
  const model = await getEmbedder();
  const output = await model(text, { pooling: 'mean', normalize: true });
  return Array.from(output.data);
}

/** Initialize vector tables in SQLite */
export async function initVectorTables() {
  // Enable WAL mode for better concurrency
  run('PRAGMA journal_mode=WAL');
  
  // Create vector tables for each memory type
  const tables = [
    'facts',
    'observations', 
    'ideas',
    'research',
    'chats'
  ];

  for (const table of tables) {
    run(`
      CREATE TABLE IF NOT EXISTS ${table}_vectors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        memory_id INTEGER NOT NULL,
        embedding BLOB NOT NULL,
        text_content TEXT NOT NULL,
        created_at INTEGER DEFAULT (strftime('%s', 'now')),
        FOREIGN KEY (memory_id) REFERENCES ${table}(id) ON DELETE CASCADE
      )
    `);
    
    run(`CREATE INDEX IF NOT EXISTS idx_${table}_vectors_memory_id ON ${table}_vectors(memory_id)`);
  }

  console.log('[RAG] Vector tables initialized');
}

/** Store embedding for a memory item */
export async function storeEmbedding(table, memoryId, text) {
  try {
    const embedding = await embedText(text);
    const buffer = Buffer.from(new Float32Array(embedding).buffer);
    
    run(`
      INSERT OR REPLACE INTO ${table}_vectors (memory_id, embedding, text_content)
      VALUES (?, ?, ?)
    `, [memoryId, buffer, text]);
    
    return true;
  } catch (err) {
    console.error(`[RAG] Failed to store embedding for ${table}/${memoryId}:`, err.message);
    return false;
  }
}

/** Remove embedding when memory is deleted */
export async function removeEmbedding(table, memoryId) {
  run(`DELETE FROM ${table}_vectors WHERE memory_id = ?`, [memoryId]);
}

/** Semantic search across all memory types */
export async function semanticSearch(query, options = {}) {
  const {
    limit = 10,
    threshold = 0.3,
    tables = ['facts', 'observations', 'ideas', 'research', 'chats']
  } = options;

  const queryEmbedding = await embedText(query);
  const results = [];

  for (const table of tables) {
    try {
      const archivedTable = ['facts', 'ideas', 'observations', 'research'].includes(table);
      const where = archivedTable ? 'WHERE m.archived = 0' : '';
      const vectors = all(`
        SELECT v.memory_id, v.embedding, v.text_content, m.*
        FROM ${table}_vectors v
        JOIN ${table} m ON m.id = v.memory_id
        ${where}
      `);

      for (const vec of vectors) {
        const storedEmbedding = new Float32Array(vec.embedding.buffer);
        const similarity = cosineSimilarity(queryEmbedding, Array.from(storedEmbedding));
        
        if (similarity >= threshold) {
          results.push({
            table,
            id: vec.memory_id,
            similarity,
            content: vec.text_content,
            ...vec
          });
        }
      }
    } catch (err) {
      console.error(`[RAG] Search error in ${table}:`, err.message);
    }
  }

  // Sort by similarity descending
  results.sort((a, b) => b.similarity - a.similarity);
  return results.slice(0, limit);
}

/** Cosine similarity between two vectors */
function cosineSimilarity(a, b) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** Hybrid search: combine keyword + semantic */
export async function hybridSearch(query, options = {}) {
  const { keywordWeight = 0.3, semanticWeight = 0.7, limit = 10 } = options;
  
  // Get semantic results
  const semanticResults = await semanticSearch(query, { limit: limit * 2 });
  
  // Get keyword results (existing searchMemory)
  const { searchMemory } = await import('./memory.js');
  const keywordResults = searchMemory(query, limit * 2);
  
  // Combine and score
  const combined = new Map();
  
  for (const r of semanticResults) {
    const key = `${r.table}:${r.id}`;
    combined.set(key, { ...r, score: r.similarity * semanticWeight });
  }
  
  const keywordTables = ['facts', 'observations', 'ideas', 'research', 'chats'];
  for (const table of keywordTables) {
    for (const item of keywordResults[table] || []) {
      const key = `${table}:${item.id}`;
      const existing = combined.get(key);
      const keywordScore = 1.0; // Could use TF-IDF or BM25 here
      if (existing) {
        existing.score += keywordScore * keywordWeight;
      } else {
        combined.set(key, { 
          table, 
          id: item.id, 
          score: keywordScore * keywordWeight,
          content: JSON.stringify(item)
        });
      }
    }
  }
  
  return Array.from(combined.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Build context for LLM using semantic search */
export async function buildSemanticContext(query, limit = 8) {
  const results = await hybridSearch(query, { limit });
  
  if (results.length === 0) return '';
  
  const lines = ['RELEVANT MEMORIES (semantic search):'];
  for (const r of results) {
    const label = r.table.charAt(0).toUpperCase() + r.table.slice(1);
    lines.push(`- [${label}] ${r.content?.slice(0, 200) || '...'} (relevance: ${(r.similarity || r.score * 100).toFixed(0)}%)`);
  }
  
  return lines.join('\n');
}

/** Batch embed all existing memories (run once on startup) */
export async function backfillEmbeddings() {
  console.log('[RAG] Starting embedding backfill...');
  
  const tables = [
    { name: 'facts', text: (r) => `${r.subject} ${r.predicate} ${r.object}`, where: 'archived = 0' },
    { name: 'observations', text: (r) => `${r.title}: ${r.content}`, where: 'archived = 0' },
    { name: 'ideas', text: (r) => `${r.title}: ${r.thesis}`, where: 'archived = 0' },
    { name: 'research', text: (r) => `${r.topic}: ${r.summary}`, where: 'archived = 0' },
    { name: 'chats', text: (r) => r.content, where: '1=1' }
  ];

  let total = 0;
  
  for (const { name, text, where } of tables) {
    const existing = all(`SELECT id FROM ${name}_vectors`);
    const existingIds = new Set(existing.map(r => r.memory_id));
    
    const memories = all(`SELECT * FROM ${name} WHERE ${where}`);
    let count = 0;
    
    for (const mem of memories) {
      if (!existingIds.has(mem.id)) {
        await storeEmbedding(name, mem.id, text(mem));
        count++;
      }
    }
    
    console.log(`[RAG] ${name}: embedded ${count} new items`);
    total += count;
  }
  
  console.log(`[RAG] Backfill complete: ${total} total embeddings`);
  return total;
}