/**
 * 24-Hour Browser Verification Cache & Controlled Batch Concurrency Runner.
 *
 * - Caches deterministic verification results in browser localStorage for 24h (LRU-capped at 300 entries)
 *   so reloading a page or re-checking a revised manuscript resolves previously verified items in <1ms.
 * - Never caches transient API failures (!exists with unavailableSources) so retries always re-query APIs.
 * - Provides a reusable controlled-concurrency pool (default 3 parallel workers) for 3x faster batch & PDF checks.
 */

import type { CheckResult } from './SearchService';

export const RESULT_CACHE_STORAGE_KEY = 'checkifexist_result_cache_v2';
export const BATCH_CONCURRENCY_STORAGE_KEY = 'checkifexist_batch_concurrency';
export const POLITE_EMAIL_STORAGE_KEY = 'checkifexist_polite_email';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_CACHE_ENTRIES = 300;
export const DEFAULT_BATCH_CONCURRENCY = 3;

interface CachedEntry {
    ts: number;
    result: CheckResult;
}

type CacheStore = Record<string, CachedEntry>;

const isBrowserStorageAvailable = (): boolean =>
    typeof window !== 'undefined' && typeof localStorage !== 'undefined';

export const getCustomPoliteEmail = (): string | undefined => {
    if (!isBrowserStorageAvailable()) return undefined;
    try {
        const email = localStorage.getItem(POLITE_EMAIL_STORAGE_KEY)?.trim();
        return email && email.includes('@') ? email : undefined;
    } catch {
        return undefined;
    }
};

export const getBatchConcurrency = (): number => {
    if (!isBrowserStorageAvailable()) return DEFAULT_BATCH_CONCURRENCY;
    try {
        const raw = localStorage.getItem(BATCH_CONCURRENCY_STORAGE_KEY);
        if (!raw) return DEFAULT_BATCH_CONCURRENCY;
        const parsed = parseInt(raw, 10);
        if (isNaN(parsed)) return DEFAULT_BATCH_CONCURRENCY;
        return Math.min(5, Math.max(1, parsed));
    } catch {
        return DEFAULT_BATCH_CONCURRENCY;
    }
};

export const setBatchConcurrency = (value: number): void => {
    if (!isBrowserStorageAvailable()) return;
    const clamped = Math.min(5, Math.max(1, Math.round(value)));
    try {
        localStorage.setItem(BATCH_CONCURRENCY_STORAGE_KEY, String(clamped));
    } catch {
        // Ignore storage errors
    }
};

export const buildResultCacheKey = (
    query: string,
    expected?: {
        title?: string;
        authors?: string;
        journal?: string;
        year?: string;
        doi?: string;
        citationKey?: string;
    },
    originalQuery?: string
): string => {
    const norm = (s?: string) => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
    return JSON.stringify([
        norm(query),
        norm(expected?.title),
        norm(expected?.authors),
        norm(expected?.journal),
        norm(expected?.year),
        norm(expected?.doi),
        norm(expected?.citationKey),
        norm(originalQuery)
    ]);
};

const readCacheStore = (): CacheStore => {
    if (!isBrowserStorageAvailable()) return {};
    try {
        const raw = localStorage.getItem(RESULT_CACHE_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as CacheStore;
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
};

const writeCacheStore = (store: CacheStore): void => {
    if (!isBrowserStorageAvailable()) return;
    try {
        localStorage.setItem(RESULT_CACHE_STORAGE_KEY, JSON.stringify(store));
    } catch {
        // If quota exceeded, evict half the oldest entries and retry once
        try {
            const entries = Object.entries(store).sort((a, b) => b[1].ts - a[1].ts);
            const trimmed = Object.fromEntries(entries.slice(0, Math.floor(entries.length / 2)));
            localStorage.setItem(RESULT_CACHE_STORAGE_KEY, JSON.stringify(trimmed));
        } catch {
            // Ignore
        }
    }
};

export const getCachedCheckResult = (cacheKey: string): CheckResult | null => {
    if (!isBrowserStorageAvailable()) return null;
    const store = readCacheStore();
    const entry = store[cacheKey];
    if (!entry) return null;

    if (Date.now() - entry.ts > CACHE_TTL_MS) {
        delete store[cacheKey];
        writeCacheStore(store);
        return null;
    }

    // Clone so UI inline edits don't mutate cached reference
    return JSON.parse(JSON.stringify(entry.result)) as CheckResult;
};

export const setCachedCheckResult = (cacheKey: string, result: CheckResult): void => {
    if (!isBrowserStorageAvailable()) return;
    // Never cache transient API failures on unfound items
    if (!result.exists && (result.unavailableSources?.length || 0) > 0) {
        return;
    }
    if (result.resolutionState === 'SOURCE_UNAVAILABLE') {
        return;
    }

    const store = readCacheStore();
    const now = Date.now();

    // Prune expired entries
    for (const [k, v] of Object.entries(store)) {
        if (now - v.ts > CACHE_TTL_MS) {
            delete store[k];
        }
    }

    store[cacheKey] = {
        ts: now,
        result: JSON.parse(JSON.stringify(result)) as CheckResult
    };

    const keys = Object.keys(store);
    if (keys.length > MAX_CACHE_ENTRIES) {
        const sorted = Object.entries(store).sort((a, b) => b[1].ts - a[1].ts);
        const capped = Object.fromEntries(sorted.slice(0, MAX_CACHE_ENTRIES));
        writeCacheStore(capped);
        return;
    }

    writeCacheStore(store);
};

export const clearResultCache = (): void => {
    if (!isBrowserStorageAvailable()) return;
    try {
        localStorage.removeItem(RESULT_CACHE_STORAGE_KEY);
    } catch {
        // Ignore
    }
};

export const getResultCacheStats = (): { count: number; ttlHours: number } => {
    if (!isBrowserStorageAvailable()) return { count: 0, ttlHours: 24 };
    const store = readCacheStore();
    const now = Date.now();
    let count = 0;
    for (const entry of Object.values(store)) {
        if (now - entry.ts <= CACHE_TTL_MS) count++;
    }
    return { count, ttlHours: 24 };
};

export interface ConcurrentBatchOptions {
    concurrency?: number;
    staggerMs?: number;
    isCancelled: () => boolean;
    onProgress?: (completedCount: number, totalCount: number) => void;
}

/**
 * Process items using a controlled worker pool (default concurrency = 3) for ~3x faster batch checks
 * while respecting cancellation and polite API pacing.
 */
export const runConcurrentBatch = async <T>(
    items: readonly T[],
    workerFn: (item: T, index: number) => Promise<boolean>, // return true if served from local cache
    options: ConcurrentBatchOptions
): Promise<void> => {
    const total = items.length;
    if (total === 0) return;

    const concurrency = Math.min(total, Math.max(1, options.concurrency ?? getBatchConcurrency()));
    const staggerMs = options.staggerMs ?? 250;
    let nextIndex = 0;
    let completed = 0;

    const runWorker = async (workerId: number): Promise<void> => {
        if (workerId > 0 && staggerMs > 0) {
            await new Promise(resolve => setTimeout(resolve, workerId * 120));
        }
        while (!options.isCancelled()) {
            const currentIdx = nextIndex++;
            if (currentIdx >= total) break;

            let wasCached = false;
            try {
                wasCached = await workerFn(items[currentIdx], currentIdx);
            } catch {
                // Individual item errors are handled inside workerFn
            }

            completed++;
            options.onProgress?.(completed, total);

            if (!wasCached && staggerMs > 0 && nextIndex < total && !options.isCancelled()) {
                await new Promise(resolve => setTimeout(resolve, staggerMs));
            }
        }
    };

    const workers: Promise<void>[] = [];
    for (let w = 0; w < concurrency; w++) {
        workers.push(runWorker(w));
    }
    await Promise.all(workers);
};
