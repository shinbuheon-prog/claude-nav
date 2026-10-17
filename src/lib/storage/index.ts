import { localStore } from "./local";
import { memoryStore } from "./memory";
import { s3Store } from "./s3";
import type { ObjectStore } from "./types";

export * from "./types";

/**
 * 저장소 선택. STORAGE_PROVIDER = local | s3 | memory.
 *  - 개발: 비우면 local(data/uploads). 운영(NODE_ENV=production): 반드시 지정, local·memory 거부(G4: 로컬 디스크에 의존하지 않는다).
 */
let cached: { name: string; store: ObjectStore } | null = null;
let override: ObjectStore | null = null;

/** 테스트 전용: 저장소를 바꾼다. */
export function __setStore(s: ObjectStore | null) {
  if (!process.env.VITEST) throw new Error("__setStore는 테스트에서만 쓸 수 있습니다.");
  override = s;
}

export function getStore(): ObjectStore {
  if (override) return override;
  const prod = process.env.NODE_ENV === "production";
  const name = process.env.STORAGE_PROVIDER?.trim() || (prod ? undefined : "local");
  if (cached && cached.name === name) return cached.store;
  let store: ObjectStore;
  if (name === "s3") store = s3Store();
  else if (name === "local" || name === "memory") {
    if (prod) throw new Error(`운영에서는 ${name} 저장소를 쓸 수 없습니다. STORAGE_PROVIDER=s3로 설정하세요.`);
    store = name === "local" ? localStore() : memoryStore();
  } else throw new Error("STORAGE_PROVIDER가 설정되지 않았거나 알 수 없는 값입니다 (local | s3).");
  cached = { name: name!, store };
  return store;
}
