interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Bounded LRU-ish TTL cache with in-flight promise deduplication so concurrent
 * requests for the same key share a single upstream Lavalink/HTTP fetch.
 */
export class TtlCache<T> {
  private entries = new Map<string, CacheEntry<T>>();
  private inflight = new Map<string, Promise<T>>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number
  ) {}

  get(key: string, now = Date.now()): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (now >= entry.expiresAt) {
      this.entries.delete(key);
      return undefined;
    }
    // Refresh insertion order for LRU eviction
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, now = Date.now()): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) {
        this.entries.delete(oldest);
      }
    }
    this.entries.set(key, { value, expiresAt: now + this.ttlMs });
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
    this.inflight.clear();
  }

  get size(): number {
    return this.entries.size;
  }

  async getOrCompute(
    key: string,
    compute: () => Promise<T>,
    options?: {
      forceRefresh?: boolean;
      shouldCache?: (value: T) => boolean;
    }
  ): Promise<T> {
    if (!options?.forceRefresh) {
      const cached = this.get(key);
      if (cached !== undefined) {
        return cached;
      }
      const pending = this.inflight.get(key);
      if (pending) {
        return pending;
      }
    }

    let promise!: Promise<T>;
    promise = (async () => {
      try {
        const result = await compute();
        if (!options?.shouldCache || options.shouldCache(result)) {
          this.set(key, result);
        }
        return result;
      } finally {
        if (this.inflight.get(key) === promise) {
          this.inflight.delete(key);
        }
      }
    })();

    this.inflight.set(key, promise);
    return promise;
  }
}
