import { ctxSystem, db, runAs } from "../tenancy";
import { ownEngine } from "./own";
import { fakeEngine } from "./fake";
import { ENGINE_NAMES, EngineUnavailableError, type AnswerEngine, type EngineName } from "./types";

/**
 * 테넌트별 엔진 선택 (Q111~Q113). `tenant_entitlements`의 키 `answer.engine`(value_text)이 own | storm. 없으면 own.
 *  - storm 어댑터는 S2에서 들어온다. 그 전에 storm으로 설정된 테넌트는 EngineUnavailableError → 캐시·"확인 필요"만 동작(폴백 없음).
 *  - fake는 시험용. 운영 빌드에서는 거부한다.
 *  - 알 수 없는 값은 설정 오류로 보고 같은 취급(own으로 조용히 넘어가지 않는다).
 */
export const ENGINE_KEY = "answer.engine";
const prod = () => process.env.NODE_ENV === "production";

export function isEngineName(v: string): v is EngineName {
  return (ENGINE_NAMES as readonly string[]).includes(v);
}

/** 설정 문자열 → 엔진 이름. 비어 있으면 own, 알 수 없으면 그대로(engineFor가 거부한다). 순수 함수. */
export function parseEngineName(v: string | null | undefined): string {
  const s = (v ?? "").trim();
  return s === "" ? "own" : s;
}

/** 테넌트 설정 읽기. 임직원 역할은 entitlements를 읽을 수 없어(분류 D) 시스템 컨텍스트로 조회한다. 테넌트가 없는(운영자) 호출은 own. */
export async function resolveEngineName(tenantId: string | null): Promise<string> {
  if (!tenantId) return "own";
  const e = await runAs(ctxSystem(tenantId, "answer-engine"), () => db.tenantEntitlement.findUnique({ where: { tenantId_key: { tenantId, key: ENGINE_KEY } }, select: { valueText: true } }));
  return parseEngineName(e?.valueText);
}

export function engineFor(name: string): AnswerEngine {
  if (name === "own") return ownEngine;
  if (name === "fake") {
    if (prod()) throw new EngineUnavailableError(name, "운영에서는 fake 답변 엔진을 쓸 수 없습니다.");
    return fakeEngine;
  }
  if (name === "storm") throw new EngineUnavailableError(name, "STORM 답변 엔진 어댑터는 아직 없습니다(S2). 이 테넌트는 캐시·직반환 없이 \"확인 필요\"로만 답합니다.");
  throw new EngineUnavailableError(name, `알 수 없는 답변 엔진 설정입니다: ${name}`);
}

/** 운영자가 테넌트의 엔진을 바꾼다(승인 행위). 허용 값만 저장하고 감사 기록을 남긴다. 호출 컨텍스트는 운영자여야 한다(분류 D 쓰기). */
export async function setTenantEngine(tenantId: string, engine: string, actor: string): Promise<void> {
  const v = parseEngineName(engine);
  if (!isEngineName(v)) throw new Error(`답변 엔진은 ${ENGINE_NAMES.join(" | ")} 중 하나입니다: ${engine}`);
  if (v === "fake" && prod()) throw new Error("운영에서는 fake 답변 엔진을 고를 수 없습니다.");
  await db.$transaction(async (tx) => {
    const prev = await tx.tenantEntitlement.findUnique({ where: { tenantId_key: { tenantId, key: ENGINE_KEY } }, select: { valueText: true } });
    await tx.tenantEntitlement.upsert({
      where: { tenantId_key: { tenantId, key: ENGINE_KEY } },
      create: { tenantId, key: ENGINE_KEY, valueText: v, note: `set by ${actor}` },
      update: { valueText: v, note: `set by ${actor}`, updatedAt: new Date() },
    });
    await tx.auditEvent.create({ data: { tenantId, action: "tenant.entitlement", targetType: "tenant_entitlement", targetId: tenantId, diff: { key: ENGINE_KEY, from: prev?.valueText ?? null, to: v, by: actor } } });
  });
}
