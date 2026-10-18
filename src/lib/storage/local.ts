import fs from "node:fs/promises";
import path from "node:path";
import { ObjectNotFoundError, type ObjectStore } from "./types";

/**
 * 로컬 디스크 저장소 — **개발 전용**(운영 선택 불가, provider.ts). 기본 위치는 data/uploads(gitignore),
 * STORAGE_LOCAL_DIR로 바꾼다. 키가 저장소 밖으로 나가는 경로(.., 절대 경로)는 거부한다.
 */
export function localStore(root: string = process.env.STORAGE_LOCAL_DIR ?? path.resolve(/*turbopackIgnore: true*/ process.cwd(), "data/uploads")): ObjectStore {
  const base = path.resolve(root);
  const resolve = (key: string) => {
    const p = path.resolve(base, ...key.split("/"));
    if (key.startsWith("/") || key.includes("\\") || (p !== base && !p.startsWith(base + path.sep))) throw new Error(`허용되지 않는 저장소 키: ${key}`);
    return p;
  };
  return {
    name: "local",
    async put(key, body) {
      const p = resolve(key);
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, body);
    },
    async get(key) {
      try {
        return await fs.readFile(resolve(key));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new ObjectNotFoundError(key);
        throw e;
      }
    },
    async exists(key) {
      try {
        await fs.access(resolve(key));
        return true;
      } catch {
        return false;
      }
    },
    async delete(key) {
      await fs.rm(resolve(key), { force: true });
    },
    async list(prefix) {
      const start = resolve(prefix.replace(/\/$/, "") || ".");
      const out: string[] = [];
      const walk = async (dir: string) => {
        let entries: import("node:fs").Dirent[];
        try {
          entries = await fs.readdir(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of entries) {
          const p = path.join(dir, e.name);
          if (e.isDirectory()) await walk(p);
          else out.push(path.relative(base, p).split(path.sep).join("/"));
        }
      };
      await walk(start);
      return out.filter((k) => k.startsWith(prefix)).sort();
    },
  };
}
