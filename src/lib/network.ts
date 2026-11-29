import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';

/**
 * One app-wide "are we offline?" status, shared by every screen.
 *
 * NetInfo is only used as a hint ("something changed", "no network at all").
 * Whether the internet actually works is decided by our own probe: a tiny
 * request to a 204 endpoint (no user data). Reasons (tester reports, Samsung,
 * Oct + Nov 2026):
 * - NetInfo's change events often don't reach JS on our build (RN 0.88, new
 *   architecture), so the state is also polled.
 * - Its `isInternetReachable` (native "validated" flag, and its own JS probe)
 *   stayed false after airplane mode was turned off, so the banner got stuck,
 *   and was briefly false after Wi-Fi came back, so "no internet" showed while
 *   online.
 *
 * Rules: a successful probe = online at once. Offline only when the device has
 * no network at all and a probe fails, or when two probes in a row fail.
 * While offline the probe runs every 3 s (so the banner leaves within seconds
 * of the connection returning, even if NetInfo still says "no network").
 */

// NetInfo's own reachability probe is not used (see above).
NetInfo.configure({ reachabilityShouldRun: () => false });

const PROBE_URL = 'https://clients3.google.com/generate_204';
const PROBE_TIMEOUT_MS = 4000;
const POLL_OFFLINE_MS = 3000;
const POLL_ONLINE_MS = 15000;
const FAILS_BEFORE_OFFLINE = 2;

let noNetwork = false;
let lastType: string | undefined;
let failures = 0;
let offline = false;
let probing: Promise<void> | null = null;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function setOffline(value: boolean) {
  if (offline === value) return;
  offline = value;
  listeners.forEach((listener) => listener());
}

async function probeOnce(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(PROBE_URL, { method: 'HEAD', cache: 'no-store', signal: controller.signal });
    return res.status === 204 || res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Runs one probe (never two at once) and updates the offline status. */
function check(): Promise<void> {
  if (probing) return probing;
  probing = probeOnce()
    .then((ok) => {
      if (ok) {
        failures = 0;
        setOffline(false);
        return;
      }
      failures += 1;
      if (noNetwork || failures >= FAILS_BEFORE_OFFLINE) setOffline(true);
    })
    .finally(() => {
      probing = null;
      schedulePoll();
    });
  return probing;
}

function apply(state: NetInfoState, force = false) {
  const nextNoNetwork = state.isConnected === false;
  const changed = nextNoNetwork !== noNetwork || state.type !== lastType;
  noNetwork = nextNoNetwork;
  lastType = state.type;
  // Probe when the network changed, when we think we're offline (to notice it
  // coming back), or when asked to (app opened).
  if (changed || offline || force) {
    // A new network often needs a moment before it routes traffic: forget
    // earlier failures so one failed probe right after a switch isn't enough.
    if (changed && !noNetwork) failures = 0;
    void check();
  } else {
    schedulePoll();
  }
}

function poll(force = false) {
  NetInfo.refresh()
    .then((state) => apply(state, force))
    .catch(() => void check());
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (AppState.currentState !== 'active') return;
  pollTimer = setTimeout(poll, offline || noNetwork ? POLL_OFFLINE_MS : POLL_ONLINE_MS);
}

NetInfo.addEventListener((state) => apply(state));
AppState.addEventListener('change', (state) => {
  if (state === 'active') poll(true);
  else clearTimeout(pollTimer);
});
poll(true);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True when the device has no usable internet connection. */
export function useIsOffline(): boolean {
  return useSyncExternalStore(subscribe, () => offline, () => offline);
}

/**
 * One-off check, for code outside React (e.g. before starting a payment).
 * Only "no network at all" counts: a request that then fails still gets
 * friendly error copy (and nothing is charged).
 */
export async function isOfflineNow(): Promise<boolean> {
  const state = await NetInfo.refresh();
  return state.isConnected === false;
}

/**
 * Instant check without a new probe (the offline cache uses it to answer from
 * saved data at once): the app already shows offline, or NetInfo says there is
 * no network and a probe has already failed (NetInfo alone can be stale).
 */
export function isOfflineSync(): boolean {
  return offline || (noNetwork && failures > 0);
}

/** Calls `callback` each time the device goes from offline back to online. */
export function useOnReconnect(callback: () => void) {
  const isOffline = useIsOffline();
  const wasOffline = useRef(isOffline);
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    if (wasOffline.current && !isOffline) {
      callbackRef.current();
    }
    wasOffline.current = isOffline;
  }, [isOffline]);
}
