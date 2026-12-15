/**
 * Vitest global setup:
 * Ensures a working in-memory Web Storage (localStorage & sessionStorage)
 * across Node.js versions (including Node 25+/26 where experimental global
 * localStorage can shadow happy-dom's implementation without --localstorage-file).
 */
class MemoryWebStorage implements Storage {
  private store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    const k = String(key);
    return this.store.has(k) ? this.store.get(k)! : null;
  }

  key(index: number): string | null {
    const keys = Array.from(this.store.keys());
    return index >= 0 && index < keys.length ? keys[index] : null;
  }

  removeItem(key: string): void {
    this.store.delete(String(key));
  }

  setItem(key: string, value: string): void {
    this.store.set(String(key), String(value));
  }
}

function isUsableStorage(candidate: unknown): candidate is Storage {
  if (!candidate || typeof candidate !== 'object') return false;
  const s = candidate as Partial<Storage>;
  return (
    typeof s.getItem === 'function' &&
    typeof s.setItem === 'function' &&
    typeof s.removeItem === 'function' &&
    typeof s.clear === 'function'
  );
}

function ensureStorageOn(target: Record<string, unknown>, prop: 'localStorage' | 'sessionStorage'): void {
  let existing: unknown;
  try {
    existing = target[prop];
  } catch {
    existing = undefined;
  }

  if (!isUsableStorage(existing)) {
    const polyfill = new MemoryWebStorage();
    Object.defineProperty(target, prop, {
      value: polyfill,
      writable: true,
      configurable: true,
    });
  }
}

if (typeof window !== 'undefined') {
  ensureStorageOn(window as unknown as Record<string, unknown>, 'localStorage');
  ensureStorageOn(window as unknown as Record<string, unknown>, 'sessionStorage');
  ensureStorageOn(globalThis as unknown as Record<string, unknown>, 'localStorage');
  ensureStorageOn(globalThis as unknown as Record<string, unknown>, 'sessionStorage');
}
