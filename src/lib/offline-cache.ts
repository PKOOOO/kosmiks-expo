import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { apiFetch, ApiError, classifyError } from '@/lib/api';
import { isOfflineSync, useOnReconnect } from '@/lib/network';

/**
 * Offline copies of what the app has loaded (Nov 2026).
 *
 * `cachedJson(url)` is used instead of `apiFetch` + `res.json()` for every
 * read-only list a customer looks at (categories, services, salons, their own
 * bookings). Each successful response is also saved on the phone. When the
 * phone is offline — or the request fails because of the connection or our
 * server — the saved copy is returned instead of an error, and the screen
 * renders it normally. The banner then says the info is saved, not live.
 *
 * NEVER use it for anything that must be live: available time slots,
 * checkout, payment status. A stale slot could be double-booked.
 *
 * Personal data (`userId` given) is stored under that user and wiped on
 * sign-out (`clearUserCache`, called from the root layout).
 */

const PREFIX = '@kosmiks_cache:';
const INDEX_KEY = `${PREFIX}index`;
const MAX_ENTRIES = 80;
// Android's AsyncStorage can't read back a single value much over 2 MB.
const MAX_ENTRY_CHARS = 1_500_000;
// Older copies are not shown: prices and salons change.
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

type Entry<T> = { savedAt: number; data: T };

// --- Which screens are showing saved data right now --------------------------

type CacheState = {
  /** key → when the copy being shown was saved */
  stale: Record<string, number>;
  markStale: (key: string, savedAt: number) => void;
  markFresh: (key: string) => void;
  reset: () => void;
};

const useCacheState = create<CacheState>((set) => ({
  stale: {},
  markStale: (key, savedAt) => set((s) => ({ stale: { ...s.stale, [key]: savedAt } })),
  markFresh: (key) =>
    set((s) => {
      if (!(key in s.stale)) return s;
      const { [key]: _removed, ...rest } = s.stale;
      return { stale: rest };
    }),
  reset: () => set({ stale: {} }),
}));

/** Drop the "showing saved info" notice (after a reconnect). */
export function forgetSavedNotice() {
  useCacheState.getState().reset();
}

/** True while any screen is showing a saved (not live) copy. */
export function useShowingSavedData(): boolean {
  return useCacheState((s) => Object.keys(s.stale).length > 0);
}

/**
 * Re-run a screen's loader when the connection comes back, if what is on
 * screen came from the saved copies. (Error states already retry themselves.)
 */
export function useRefreshOnReconnect(reload: () => void) {
  useOnReconnect(() => {
    if (Object.keys(useCacheState.getState().stale).length > 0) reload();
  });
}

// --- Storage -------------------------------------------------------------------

let index: Record<string, number> | null = null;

async function loadIndex(): Promise<Record<string, number>> {
  if (index) return index;
  try {
    const raw = await AsyncStorage.getItem(INDEX_KEY);
    index = raw ? JSON.parse(raw) : {};
  } catch {
    index = {};
  }
  return index!;
}

async function saveIndex() {
  try {
    await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(index ?? {}));
  } catch { /* best effort */ }
}

async function write(key: string, data: unknown) {
  try {
    const text = JSON.stringify({ savedAt: Date.now(), data } satisfies Entry<unknown>);
    if (text.length > MAX_ENTRY_CHARS) return;
    const idx = await loadIndex();
    await AsyncStorage.setItem(PREFIX + key, text);
    idx[key] = Date.now();
    const keys = Object.keys(idx);
    if (keys.length > MAX_ENTRIES) {
      const oldest = keys.sort((a, b) => idx[a] - idx[b]).slice(0, keys.length - MAX_ENTRIES);
      await AsyncStorage.multiRemove(oldest.map((k) => PREFIX + k));
      oldest.forEach((k) => delete idx[k]);
    }
    await saveIndex();
  } catch { /* the cache must never break a screen */ }
}

async function read<T>(key: string): Promise<Entry<T> | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const entry = JSON.parse(raw) as Entry<T>;
    if (!entry || typeof entry.savedAt !== 'number') return null;
    if (Date.now() - entry.savedAt > MAX_AGE_MS) return null;
    return entry;
  } catch {
    return null;
  }
}

/** Wipe every user's saved personal data (bookings). Public lists stay. */
export async function clearUserCache() {
  try {
    const idx = await loadIndex();
    const userKeys = Object.keys(idx).filter((k) => k.startsWith('u:'));
    if (userKeys.length === 0) return;
    await AsyncStorage.multiRemove(userKeys.map((k) => PREFIX + k));
    userKeys.forEach((k) => delete idx[k]);
    await saveIndex();
    useCacheState.setState((s) => {
      const stale = { ...s.stale };
      userKeys.forEach((k) => delete stale[k]);
      return { stale };
    });
  } catch { /* best effort */ }
}

// --- The fetch -----------------------------------------------------------------

/** Failures where showing yesterday's list beats showing an error. */
function isConnectionProblem(error: unknown) {
  const kind = classifyError(error);
  return kind === 'offline' || kind === 'timeout' || kind === 'server';
}

/**
 * GET `url` and parse the JSON, falling back to the last saved copy when the
 * phone is offline or can't reach us. Pass `userId` for personal data.
 */
export async function cachedJson<T = any>(
  url: string,
  init: RequestInit = {},
  { userId }: { userId?: string } = {},
): Promise<T> {
  const key = (userId ? `u:${userId}:` : 'p:') + url;
  const { markStale, markFresh } = useCacheState.getState();

  const fromCache = async (error: unknown): Promise<T> => {
    const entry = await read<T>(key);
    if (!entry) throw error;
    markStale(key, entry.savedAt);
    return entry.data;
  };

  // Known offline: answer at once instead of waiting for the request to fail.
  if (isOfflineSync()) return fromCache(new ApiError('offline'));

  try {
    const res = await apiFetch(url, { method: 'GET', ...init });
    if (!res.ok) throw ApiError.http(res.status);
    const data = (await res.json()) as T;
    markFresh(key);
    void write(key, data);
    return data;
  } catch (error) {
    if (isConnectionProblem(error)) return fromCache(error);
    throw error;
  }
}
