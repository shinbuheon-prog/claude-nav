import { db } from "../tenancy";

/**
 * 마스킹 사전 (T15, ADR-008). 고객사명 등 자동 마스킹 후보를 찾는 이름 목록을 DB(`mask_entities`)에 두고 운영자가 관리한다.
 * 지우지 않고 퇴역(retired)시켜 이력을 남긴다. 사전 자체가 민감하므로 이름을 로그·감사 기록·오류 문구에 쓰지 않는다(감사에는 id만).
 * 사전이 비어 있으면 고객사명 자동 탐지가 꺼진 것이라 검수 화면이 경고한다.
 */
const TTL_MS = 30_000;
let cache: { at: number; names: string[] } | null = null;

export const clearEntityCache = () => void (cache = null);

/** 활성 이름 목록(최소 2자). 프로세스 안에서 30초 캐시 — 변경은 같은 프로세스에서는 즉시, 다른 프로세스에서는 최대 30초 뒤 반영된다. */
export async function loadEntities(): Promise<string[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.names;
  const rows = await db.maskEntity.findMany({ where: { status: "active" }, select: { name: true } });
  const names = rows.map((r) => r.name.trim()).filter((n) => n.length >= 2);
  cache = { at: Date.now(), names };
  return names;
}

export async function entityDictionaryEmpty(): Promise<boolean> {
  return (await db.maskEntity.count({ where: { status: "active" } })) === 0;
}

export async function listEntities() {
  return db.maskEntity.findMany({ orderBy: [{ status: "asc" }, { addedAt: "desc" }] });
}

export type AddResult = { ok: true; id: string } | { ok: false; message: string };

export async function addEntity(rawName: string, actor: string, note?: string): Promise<AddResult> {
  const name = rawName.trim();
  if (name.length < 2) return { ok: false, message: "이름은 2자 이상이어야 합니다." };
  if (name.length > 100) return { ok: false, message: "이름이 너무 깁니다." };
  const dup = await db.maskEntity.findFirst({ where: { status: "active", name: { equals: name, mode: "insensitive" } }, select: { id: true } });
  if (dup) return { ok: false, message: "이미 등록된 이름입니다." };
  const row = await db.maskEntity.create({ data: { name, addedBy: actor, note: note?.trim() || null } });
  await db.auditEvent.create({ data: { action: "mask.entity_add", targetType: "mask_entity", targetId: row.id } });
  clearEntityCache();
  return { ok: true, id: row.id };
}

export async function retireEntity(id: string): Promise<boolean> {
  const r = await db.maskEntity.updateMany({ where: { id, status: "active" }, data: { status: "retired", retiredAt: new Date() } });
  if (r.count > 0) await db.auditEvent.create({ data: { action: "mask.entity_retire", targetType: "mask_entity", targetId: id } });
  clearEntityCache();
  return r.count > 0;
}

/** 파일 등 외부 목록에서 한꺼번에 들여온다. 이미 있는 이름은 건너뛴다. 이름은 돌려주지 않고 건수만. */
export async function importEntities(names: string[], actor: string): Promise<{ added: number; skipped: number }> {
  let added = 0;
  let skipped = 0;
  for (const n of names) {
    const r = await addEntity(n, actor, "파일에서 들여옴");
    if (r.ok) added++;
    else skipped++;
  }
  return { added, skipped };
}
