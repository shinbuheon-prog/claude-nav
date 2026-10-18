/**
 * 객체 저장소 (ADR-008, 게이트 G4: 파일이 로컬 디스크에 의존하지 않는다).
 * 업로드 원본은 이 인터페이스로만 읽고 쓴다. 키는 `tenants/<테넌트 id 또는 shared>/…` 로 시작해 테넌트 경계가 키에 보인다.
 * 어댑터: local(개발 전용), s3(운영, 미검증 — AWS 계정 확보 전), memory(시험).
 */
export interface ObjectStore {
  readonly name: "local" | "s3" | "memory";
  put(key: string, body: Buffer, opts?: { contentType?: string }): Promise<void>;
  get(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
  /** 접두사로 시작하는 모든 키(오프보딩 내보내기·삭제용). */
  list(prefix: string): Promise<string[]>;
}

export class ObjectNotFoundError extends Error {
  constructor(key: string) {
    super(`저장소에 객체가 없습니다: ${key}`);
    this.name = "ObjectNotFoundError";
  }
}

const SHARED = "shared";

/** 파일 이름에서 경로 구분자·제어 문자·점으로만 된 이름을 없앤다. 길이는 120자까지. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "_").trim().replace(/^\.+/, "");
  const out = cleaned.slice(-120);
  return out || "file";
}

/** 에셋 원본의 저장 키. tenantId가 없으면(운영자가 올린 공용 자산) shared. */
export function assetKey(tenantId: string | null, assetId: string, filename: string): string {
  return `tenants/${tenantId ?? SHARED}/assets/${assetId}/${safeFileName(filename)}`;
}

/** 키가 그 테넌트(또는 공용)의 영역인지. 작업 핸들러가 다른 테넌트의 키를 읽지 않도록 확인한다. */
export function keyBelongsTo(key: string, tenantId: string | null): boolean {
  if (key.includes("..") || key.includes("\\") || key.startsWith("/")) return false;
  return key.startsWith(`tenants/${tenantId ?? SHARED}/`);
}

/** 접두사 아래 객체를 모두 지우고 지운 개수를 돌려준다(오프보딩 삭제). 접두사는 `tenants/<id>/` 형태만 허용한다. */
export async function deletePrefix(store: ObjectStore, prefix: string): Promise<number> {
  if (!/^tenants\/[0-9a-f-]{36}\/(.*\/)?$/.test(prefix) || prefix.includes("..")) throw new Error(`허용되지 않는 삭제 접두사: ${prefix}`);
  const keys = await store.list(prefix);
  for (const k of keys) await store.delete(k);
  return keys.length;
}

