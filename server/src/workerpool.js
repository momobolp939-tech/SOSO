/**
 * Worker pool for offloading CPU-bound work (embedding, token counting).
 *
 * Embedding runs in the main thread here — the heavy model is loaded once and
 * cached, so there is no benefit from the complexity of a worker pool for a
 * single shared model. The API mirrors what the rest of the code expects so
 * calls stay the same if a real worker pool is added later.
 */

import os from 'node:os';
import { isMainThread, workerData, parentPort } from 'node:worker_threads';

/** Cosine similarity between two equal-length vectors. */
function cosineSimilarity(a, b) {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/* ------------------------------------------------------------------ */
/*  Embedding                                                          */
/* ------------------------------------------------------------------ */

let embedder = null;
let embedderPromise = null;

async function getEmbedder() {
  if (embedder) return embedder;
  if (embedderPromise) return embedderPromise;

  embedderPromise = (async () => {
    // Lazy import — the package is only needed when embeddings are used.
    const { pipeline } = await import('@xenova/transformers');
    embedder = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
      quantized: true,
    });
    return embedder;
  })();

  return embedderPromise;
}

/**
 * Embed a string into a vector. Runs in the main thread; the model is loaded
 * once and reused for every call.
 */
export async function embedText(text) {
  const model = await getEmbedder();
  const output = await model(text, { pooling: 'mean', normalize: true });
  return Array.from(output.data);
}

/* ------------------------------------------------------------------ */
/*  Generic task runner (placeholder — main thread)                   */
/* ------------------------------------------------------------------ */

/**
 * Run a named task. Currently everything runs in the main thread; the
 * signature is kept so callers can swap in a real worker later without
 * touching their code.
 */
export async function runInWorker(task, payload) {
  switch (task) {
    case 'embed':
      return { embedding: await embedText(payload.text) };
    case 'search': {
      const { queryEmbedding, candidates } = payload;
      return candidates
        .map((c) => ({ ...c, similarity: cosineSimilarity(queryEmbedding, c.embedding) }))
        .sort((a, b) => b.similarity - a.similarity);
    }
    case 'summarize':
      return { summary: String(payload.text || '').slice(0, 200) };
    case 'tokenize': {
      const { encoding_for_model } = await import('tiktoken');
      const enc = encoding_for_model('gpt-3.5-turbo');
      const tokens = enc.encode(payload.text);
      enc.free();
      return { tokens: tokens.length };
    }
    case 'json_parse':
      return JSON.parse(payload.text);
    default:
      throw new Error(`Unknown task: ${task}`);
  }
}

export function vectorSearch(queryEmbedding, candidates) {
  return candidates
    .map((c) => ({ ...c, similarity: cosineSimilarity(queryEmbedding, c.embedding) }))
    .sort((a, b) => b.similarity - a.similarity);
}

/* ------------------------------------------------------------------ */
/*  Worker thread entry point (used when spawned as a worker)          */
/* ------------------------------------------------------------------ */

if (!isMainThread) {
  const { task, payload } = workerData || {};
  (async () => {
    try {
      const result = await runInWorker(task, payload);
      parentPort.postMessage({ success: true, result });
    } catch (err) {
      parentPort.postMessage({ success: false, error: err.message });
    }
  })();
}

/* ------------------------------------------------------------------ */
/*  Lifecycle                                                          */
/* ------------------------------------------------------------------ */

/** No persistent workers to clean up — work runs in the main thread. */
export function shutdownWorkers() {
  return Promise.resolve();
}

export function getWorkerStats() {
  return {
    total: os.cpus().length,
    busy: 0,
    idle: os.cpus().length,
    queueLength: 0,
  };
}