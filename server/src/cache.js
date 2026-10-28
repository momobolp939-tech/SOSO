/**
 * Simple in-memory cache with TTL for memory context and search results.
 * Reduces DB load by avoiding repeated queries for the same context.
 */
const caches = new Map();

export function createCache(ttlMs = 30_000) {
  const store = new Map();
  
  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (Date.now() > entry.expires) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    
    set(key, value) {
      store.set(key, { value, expires: Date.now() + ttlMs });
    },
    
    delete(key) {
      store.delete(key);
    },
    
    clear() {
      store.clear();
    },
    
    invalidatePattern(pattern) {
      const regex = new RegExp(pattern);
      for (const key of store.keys()) {
        if (regex.test(key)) store.delete(key);
      }
    },
    
    stats() {
      const now = Date.now();
      let valid = 0, expired = 0;
      for (const [, entry] of store) {
        if (entry.expires > now) valid++;
        else expired++;
      }
      return { valid, expired, total: store.size };
    }
  };
}

const contextCache = createCache(30_000);
const searchCache = createCache(15_000);
const overviewCache = createCache(60_000);

export function getContextCache() { return contextCache; }
export function getSearchCache() { return searchCache; }
export function getOverviewCache() { return overviewCache; }

export function invalidateMemoryCaches() {
  contextCache.clear();
  searchCache.clear();
  overviewCache.clear();
}