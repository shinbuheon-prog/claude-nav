import { ObjectNotFoundError, type ObjectStore } from "./types";

/** 시험용 메모리 저장소. 프로세스가 끝나면 사라진다. */
export function memoryStore(): ObjectStore & { keys(): string[] } {
  const m = new Map<string, Buffer>();
  return {
    name: "memory",
    async put(key, body) {
      m.set(key, Buffer.from(body));
    },
    async get(key) {
      const v = m.get(key);
      if (!v) throw new ObjectNotFoundError(key);
      return Buffer.from(v);
    },
    async exists(key) {
      return m.has(key);
    },
    async delete(key) {
      m.delete(key);
    },
    async list(prefix) {
      return [...m.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
    keys: () => [...m.keys()],
  };
}
