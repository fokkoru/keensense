if (typeof globalThis.CSS === 'undefined') {
  (globalThis as unknown as { CSS: { escape: (s: string) => string } }).CSS = {
    escape: (value: string): string => String(value).replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`),
  };
}

// In-memory chrome.* mock for tests that exercise real storage paths.
// Tests that prefer module-level mocking (vi.mock('../shared/storage', ...))
// continue to work — those replace the storage module entirely and never reach
// this layer.

type StorageChange = { oldValue?: unknown; newValue?: unknown };
type ChangeListener = (changes: Record<string, StorageChange>, areaName: string) => void;
type Tab = { id: number; url?: string; active?: boolean };
type MessageListener = (
  msg: unknown,
  sender: { tab?: Tab },
  sendResponse: (response?: unknown) => void
) => boolean | void;

interface MockChromeState {
  storage: Map<string, unknown>;
  changeListeners: Set<ChangeListener>;
  messageListeners: Set<MessageListener>;
  alarms: Map<string, { name: string; periodInMinutes?: number; delayInMinutes?: number }>;
  tabs: Map<number, Tab>;
  nextTabId: number;
  setOverride?: (items: Record<string, unknown>) => Promise<void> | void;
}

const state: MockChromeState = {
  storage: new Map(),
  changeListeners: new Set(),
  messageListeners: new Set(),
  alarms: new Map(),
  tabs: new Map(),
  nextTabId: 1,
};

export function resetMockChrome(): void {
  state.storage.clear();
  state.changeListeners.clear();
  state.messageListeners.clear();
  state.alarms.clear();
  state.tabs.clear();
  state.nextTabId = 1;
  state.setOverride = undefined;
}

export function setChromeStorageSetOverride(
  fn: ((items: Record<string, unknown>) => Promise<void> | void) | undefined
): void {
  state.setOverride = fn;
}

function emitChange(changes: Record<string, StorageChange>): void {
  for (const listener of state.changeListeners) {
    listener(changes, 'local');
  }
}

function toKeyList(keys: string | string[] | Record<string, unknown> | null | undefined): string[] {
  if (keys == null) return Array.from(state.storage.keys());
  if (typeof keys === 'string') return [keys];
  if (Array.isArray(keys)) return keys;
  return Object.keys(keys);
}

const chromeMock = {
  storage: {
    local: {
      async get(
        keys?: string | string[] | Record<string, unknown> | null
      ): Promise<Record<string, unknown>> {
        const result: Record<string, unknown> = {};
        if (keys == null) {
          for (const [k, v] of state.storage.entries()) result[k] = v;
          return result;
        }
        if (typeof keys === 'string') {
          if (state.storage.has(keys)) result[keys] = state.storage.get(keys);
          return result;
        }
        if (Array.isArray(keys)) {
          for (const k of keys) {
            if (state.storage.has(k)) result[k] = state.storage.get(k);
          }
          return result;
        }
        for (const [k, defaultValue] of Object.entries(keys)) {
          result[k] = state.storage.has(k) ? state.storage.get(k) : defaultValue;
        }
        return result;
      },
      async set(items: Record<string, unknown>): Promise<void> {
        if (state.setOverride) {
          await state.setOverride(items);
        }
        const changes: Record<string, StorageChange> = {};
        for (const [k, v] of Object.entries(items)) {
          const oldValue = state.storage.get(k);
          state.storage.set(k, v);
          changes[k] = { oldValue, newValue: v };
        }
        emitChange(changes);
      },
      async remove(keys: string | string[]): Promise<void> {
        const list = typeof keys === 'string' ? [keys] : keys;
        const changes: Record<string, StorageChange> = {};
        for (const k of list) {
          if (state.storage.has(k)) {
            changes[k] = { oldValue: state.storage.get(k), newValue: undefined };
            state.storage.delete(k);
          }
        }
        if (Object.keys(changes).length > 0) emitChange(changes);
      },
      async clear(): Promise<void> {
        const changes: Record<string, StorageChange> = {};
        for (const [k, v] of state.storage.entries()) {
          changes[k] = { oldValue: v, newValue: undefined };
        }
        state.storage.clear();
        if (Object.keys(changes).length > 0) emitChange(changes);
      },
      async getBytesInUse(keys?: string | string[] | null): Promise<number> {
        const list = toKeyList(keys);
        let bytes = 0;
        for (const k of list) {
          if (state.storage.has(k)) {
            bytes += JSON.stringify(state.storage.get(k)).length + k.length;
          }
        }
        return bytes;
      },
    },
    onChanged: {
      addListener(listener: ChangeListener): void {
        state.changeListeners.add(listener);
      },
      removeListener(listener: ChangeListener): void {
        state.changeListeners.delete(listener);
      },
    },
  },
  runtime: {
    id: 'keensense-test',
    lastError: undefined as { message: string } | undefined,
    onMessage: {
      addListener(listener: MessageListener): void {
        state.messageListeners.add(listener);
      },
      removeListener(listener: MessageListener): void {
        state.messageListeners.delete(listener);
      },
    },
    async sendMessage(_msg: unknown): Promise<unknown> {
      return undefined;
    },
    getURL(path: string): string {
      return `chrome-extension://keensense-test/${path.replace(/^\//, '')}`;
    },
  },
  alarms: {
    async create(
      name: string,
      info: { periodInMinutes?: number; delayInMinutes?: number }
    ): Promise<void> {
      state.alarms.set(name, { name, ...info });
    },
    async get(name: string): Promise<{ name: string } | undefined> {
      return state.alarms.get(name);
    },
    async clear(name: string): Promise<boolean> {
      return state.alarms.delete(name);
    },
    onAlarm: {
      addListener(_listener: (alarm: { name: string }) => void): void {},
      removeListener(_listener: (alarm: { name: string }) => void): void {},
    },
  },
  notifications: {
    async create(_id: string, _options: Record<string, unknown>): Promise<string> {
      return _id;
    },
    async clear(_id: string): Promise<boolean> {
      return true;
    },
    onClicked: {
      addListener(_l: (id: string) => void): void {},
    },
    onButtonClicked: {
      addListener(_l: (id: string, idx: number) => void): void {},
    },
  },
  tabs: {
    async query(_info: Record<string, unknown>): Promise<Tab[]> {
      return Array.from(state.tabs.values()).filter((t) => t.active);
    },
    async create(info: { url?: string; active?: boolean }): Promise<Tab> {
      const id = state.nextTabId++;
      const tab: Tab = { id, url: info.url, active: info.active };
      state.tabs.set(id, tab);
      return tab;
    },
    async remove(id: number | number[]): Promise<void> {
      const list = Array.isArray(id) ? id : [id];
      for (const tid of list) {
        if (!state.tabs.delete(tid)) {
          throw new Error(`No tab with id: ${tid}`);
        }
      }
    },
    async get(id: number): Promise<Tab | undefined> {
      return state.tabs.get(id);
    },
  },
  action: {
    setBadgeText(_info: { text: string }): void {},
    setBadgeBackgroundColor(_info: { color: string }): void {},
  },
};

(globalThis as unknown as { chrome: typeof chromeMock }).chrome = chromeMock;

// navigator.locks: real per-name FIFO queue. Reproduces serialization AND
// non-reentrancy (a callback re-requesting the same name from within an
// active hold hangs).
const lockQueues = new Map<string, Promise<unknown>>();

const navLocks = {
  async request<T>(name: string, callback: () => Promise<T>): Promise<T> {
    const previous = lockQueues.get(name) ?? Promise.resolve();
    let release!: () => void;
    const released = new Promise<void>((r) => {
      release = r;
    });
    lockQueues.set(
      name,
      previous.then(() => released)
    );
    try {
      await previous;
      return await callback();
    } finally {
      release();
      // Clean up queue head once drained — keeps map size bounded.
      if (lockQueues.get(name) === previous.then(() => released)) {
        lockQueues.delete(name);
      }
    }
  },
};

if (typeof navigator !== 'undefined') {
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: navLocks,
  });
} else {
  (globalThis as unknown as { navigator: { locks: typeof navLocks } }).navigator = {
    locks: navLocks,
  };
}
