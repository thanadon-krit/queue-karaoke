export function createLruCache({ max, ttlMs }) {
  const store = new Map();

  function read(key) {
    const hit = store.get(key);
    if (!hit) return null;
    if (Date.now() - hit.at > ttlMs) {
      store.delete(key);
      return null;
    }
    store.delete(key);
    store.set(key, hit);
    return hit.value;
  }

  function write(key, value) {
    if (store.has(key)) store.delete(key);
    store.set(key, { at: Date.now(), value });
    while (store.size > max) {
      const oldest = store.keys().next().value;
      store.delete(oldest);
    }
  }

  return { read, write, size: () => store.size, clear: () => store.clear() };
}
