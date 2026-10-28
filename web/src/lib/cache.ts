/**
 * Frontend request cache and deduplication.
 * Prevents duplicate API calls and caches responses.
 */
interface CacheEntry<T> {
  data: T;
  expires: number;
  promise?: Promise<T>;
}

class RequestCache {
  private cache = new Map<string, CacheEntry<unknown>>();
  private pending = new Map<string, Promise<unknown>>();
  
  private defaultTTL = 30_000;

  generateKey(endpoint: string, params?: unknown): string {
    const canon = params == null ? '' : JSON.stringify(params, Object.keys(params as Record<string, unknown>).sort());
    return `${endpoint}:${canon}`;
  }

  async get<T>(key: string, fetcher: () => Promise<T>, ttl = this.defaultTTL): Promise<T> {
    const entry = this.cache.get(key);
    const now = Date.now();
    
    // Return cached data if valid
    if (entry && entry.expires > now) {
      return entry.data as T;
    }
    
    // If there's a pending request, wait for it
    if (this.pending.has(key)) {
      return this.pending.get(key)! as Promise<T>;
    }
    
    // Create new request
    const promise = fetcher().then(data => {
      this.cache.set(key, { data, expires: now + ttl });
      this.pending.delete(key);
      return data;
    }).catch(err => {
      this.pending.delete(key);
      throw err;
    });
    
    this.pending.set(key, promise);
    return promise;
  }

  set<T>(key: string, data: T, ttl = this.defaultTTL): void {
    this.cache.set(key, { data, expires: Date.now() + ttl });
  }

  invalidate(key: string): void {
    this.cache.delete(key);
  }

  invalidatePattern(pattern: string): void {
    const regex = new RegExp(pattern);
    for (const key of this.cache.keys()) {
      if (regex.test(key)) this.cache.delete(key);
    }
  }

  clear(): void {
    this.cache.clear();
    this.pending.clear();
  }
}

export const requestCache = new RequestCache();

/**
 * TTS audio cache - caches generated audio blobs by text hash
 */
const ttsCache = new Map<string, { blob: Blob; expires: number }>();
const TTS_CACHE_TTL = 60 * 60_000; // 1 hour

export function getTtsCache(text: string, voice: string): Blob | null {
  const key = `${voice}:${hashText(text)}`;
  const entry = ttsCache.get(key);
  if (entry && entry.expires > Date.now()) {
    return entry.blob;
  }
  return null;
}

export function setTtsCache(text: string, voice: string, blob: Blob): void {
  const key = `${voice}:${hashText(text)}`;
  ttsCache.set(key, { blob, expires: Date.now() + TTS_CACHE_TTL });
  
  // Limit cache size
  if (ttsCache.size > 50) {
    const firstKey = ttsCache.keys().next().value;
    if (firstKey) ttsCache.delete(firstKey);
  }
}

function hashText(text: string): string {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(36);
}

/**
 * Deduplicate concurrent requests for the same resource
 */
const inflightRequests = new Map<string, Promise<unknown>>();

export async function deduplicate<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inflightRequests.get(key);
  if (existing) {
    return existing as Promise<T>;
  }
  
  const promise = fetcher().finally(() => {
    inflightRequests.delete(key);
  });
  
  inflightRequests.set(key, promise);
  return promise;
}