import { aiStatus } from "./ai/provider";
import { alertRecipients, getNotifier } from "./alerts/notifiers";
import { getProvider } from "./auth";
import { getSecrets } from "./secrets";
import { getStore } from "./storage";
import { ctxSystem, db, pingDb, runAs } from "./tenancy";

/**
 * 헬스체크 (ADR-007, 게이트 G6). 공개 엔드포인트라 비밀·테넌트 정보·오류 문구를 내보내지 않고, 검사 이름과 통과 여부만 돌려준다.
 *  - /healthz: 프로세스가 살아 있고 DB에 연결되는가(ECS·로드밸런서 상태 확인용).
 *  - /readyz: 트래픽을 받을 준비가 됐는가 — DB + 인증·저장소·비밀·알림 설정이 이 환경에서 유효한가. AI·작업 큐는 알려만 주고 막지 않는다.
 */
export type Check = { name: string; ok: boolean; blocking: boolean };

const attempt = (fn: () => unknown): boolean => {
  try {
    fn();
    return true;
  } catch {
    return false;
  }
};

export async function healthz(): Promise<{ ok: boolean }> {
  return { ok: await pingDb() };
}

export async function readyz(): Promise<{ ready: boolean; checks: Check[] }> {
  const prod = process.env.NODE_ENV === "production";
  const db_ = await pingDb();
  const checks: Check[] = [
    { name: "db", ok: db_, blocking: true },
    { name: "auth", ok: attempt(() => getProvider()), blocking: true },
    { name: "storage", ok: attempt(() => getStore()), blocking: true },
    { name: "secrets", ok: attempt(() => getSecrets()), blocking: true },
    { name: "alerts", ok: attempt(() => getNotifier()) && (!prod || alertRecipients().length > 0), blocking: true },
    { name: "ai", ok: aiStatus().error === null, blocking: false },
  ];
  if (db_) {
    // 10분 넘게 대기 중인 작업 = 작업자가 멈췄을 가능성. 알려만 준다
    const stalled = await runAs(ctxSystem(null, "health"), () => db.job.count({ where: { status: "queued", runAt: { lt: new Date(Date.now() - 10 * 60_000) } } })).catch(() => -1);
    checks.push({ name: "queue", ok: stalled === 0, blocking: false });
  }
  return { ready: checks.every((c) => c.ok || !c.blocking), checks };
}
