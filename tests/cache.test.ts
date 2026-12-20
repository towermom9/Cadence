import { describe, expect, test } from "bun:test";
import { TtlCache } from "../server/cache";

describe("server/cache TtlCache", () => {
  test("caches values until TTL expires and evicts least-recently-used entries", () => {
    const cache = new TtlCache<string>(1000, 2);

    cache.set("a", "alpha", 100);
    cache.set("b", "beta", 100);
    expect(cache.get("a", 200)).toBe("alpha"); // refreshes 'a' as MRU

    // Adding 'c' should evict 'b' (LRU), keeping 'a' and 'c'
    cache.set("c", "gamma", 250);
    expect(cache.size).toBe(2);
    expect(cache.get("b", 300)).toBeUndefined();
    expect(cache.get("a", 300)).toBe("alpha");
    expect(cache.get("c", 300)).toBe("gamma");

    // Expired entry is removed on read
    expect(cache.get("a", 1200)).toBeUndefined();
  });

  test("deduplicates concurrent in-flight promises and honors shouldCache + forceRefresh", async () => {
    const cache = new TtlCache<number[]>(5000, 10);
    let calls = 0;
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const fetcher = async () => {
      calls += 1;
      if (calls === 1) {
        await firstGate;
      }
      return [calls];
    };

    // Two concurrent calls share one upstream fetch
    const p1 = cache.getOrCompute("k1", fetcher);
    const p2 = cache.getOrCompute("k1", fetcher);
    expect(calls).toBe(1);
    releaseFirst();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(calls).toBe(1);
    expect(r1).toEqual([1]);
    expect(r2).toEqual([1]);

    // Subsequent call hits warm cache
    const r3 = await cache.getOrCompute("k1", fetcher);
    expect(calls).toBe(1);
    expect(r3).toEqual([1]);

    // forceRefresh bypasses cache
    const r4 = await cache.getOrCompute("k1", fetcher, { forceRefresh: true });
    expect(calls).toBe(2);
    expect(r4).toEqual([2]);

    // shouldCache returning false prevents caching empty results
    let emptyCalls = 0;
    const emptyFetcher = async () => {
      emptyCalls += 1;
      return [] as number[];
    };
    await cache.getOrCompute("empty", emptyFetcher, {
      shouldCache: (v) => v.length > 0,
    });
    await cache.getOrCompute("empty", emptyFetcher, {
      shouldCache: (v) => v.length > 0,
    });
    expect(emptyCalls).toBe(2);
  });
});
