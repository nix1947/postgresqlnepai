/**
 * Gentle same-origin /api/* fetch scheduler to prevent reload request bursts
 * from tripping proxy HTTP 429 ("Rate exceeded") limits.
 *
 * - Caps concurrent /api/* requests to MAX_CONCURRENT = 2
 * - Spaces launches by MIN_GAP_MS = 80ms
 * - Automatically retries transient HTTP 429 responses silently with backoff
 */

const MAX_CONCURRENT = 6;
const MIN_GAP_MS = 40;
const MAX_429_RETRIES = 2;

const PRIORITY_PREFIXES = [
  '/api/analyzer/',
  '/api/symbol/',
  '/api/live/stock/',
  '/api/live/depth/',
  '/api/symbols',
];

function isPriorityApiUrl(input: RequestInfo | URL): boolean {
  try {
    const raw =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const u = raw.startsWith('/') ? raw : new URL(raw, window.location.origin).pathname;
    return PRIORITY_PREFIXES.some((p) => u.startsWith(p));
  } catch {
    return false;
  }
}

interface QueueTask {
  run: () => void;
}

let installed = false;
let activeCount = 0;
let lastLaunchAt = 0;
const queue: QueueTask[] = [];
let drainTimer: number | null = null;

function isSameOriginApiUrl(input: RequestInfo | URL): boolean {
  try {
    const raw =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (raw.startsWith('/api/')) return true;
    const u = new URL(raw, window.location.origin);
    return u.origin === window.location.origin && u.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

function scheduleDrain(): void {
  if (drainTimer !== null || activeCount >= MAX_CONCURRENT || queue.length === 0) {
    return;
  }
  const waitMs = Math.max(0, lastLaunchAt + MIN_GAP_MS - Date.now());
  drainTimer = window.setTimeout(() => {
    drainTimer = null;
    while (activeCount < MAX_CONCURRENT && queue.length > 0) {
      const elapsed = Date.now() - lastLaunchAt;
      if (elapsed < MIN_GAP_MS) {
        scheduleDrain();
        return;
      }
      const next = queue.shift();
      if (!next) return;
      activeCount++;
      lastLaunchAt = Date.now();
      next.run();
    }
  }, waitMs);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function installApiFetchPacer(): void {
  if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  installed = true;
  const nativeFetch = window.fetch.bind(window);

  const pacedFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!isSameOriginApiUrl(input)) {
      return nativeFetch(input, init);
    }

    // Priority interactive chart / analyzer requests bypass the background queue
    if (isPriorityApiUrl(input)) {
      return (async () => {
        for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt++) {
          const res = await nativeFetch(input, init);
          if (res.status === 429 && attempt < MAX_429_RETRIES) {
            await sleep(500 * 2 ** attempt + Math.floor(Math.random() * 150));
            continue;
          }
          return res;
        }
        return nativeFetch(input, init);
      })();
    }

    return new Promise<Response>((resolve, reject) => {
      const execute = async (attempt: number) => {
        try {
          const res = await nativeFetch(input, init);
          if (res.status === 429 && attempt < MAX_429_RETRIES) {
            const backoff = 600 * 2 ** attempt + Math.floor(Math.random() * 200);
            await sleep(backoff);
            await execute(attempt + 1);
            return;
          }
          resolve(res);
        } catch (err) {
          reject(err);
        } finally {
          if (attempt === 0) {
            activeCount = Math.max(0, activeCount - 1);
            scheduleDrain();
          }
        }
      };

      queue.push({
        run: () => {
          void execute(0);
        },
      });
      scheduleDrain();
    });
  };

  try {
    const desc =
      Object.getOwnPropertyDescriptor(window, 'fetch') ??
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(window) ?? {}, 'fetch');

    if (desc && typeof desc.set === 'function') {
      window.fetch = pacedFetch;
      return;
    }

    const ownDesc = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (ownDesc && ownDesc.writable) {
      window.fetch = pacedFetch;
      return;
    }

    if (!ownDesc || ownDesc.configurable) {
      Object.defineProperty(window, 'fetch', {
        value: pacedFetch,
        writable: true,
        configurable: true,
      });
    }
  } catch {
    // Some embedded runtimes lock window.fetch as a read-only getter — fall back to native fetch cleanly.
  }
}
