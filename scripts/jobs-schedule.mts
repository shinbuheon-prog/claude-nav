// 일 1회 스케줄 등록 (ADR-006): 공식 문서 확인 1건 + 키가 등록된 테넌트마다 수집 1건을 큐에 넣고 끝낸다.
// 오늘(KST) 이미 등록돼 있으면 건너뛰므로 여러 번 불러도 안전하다. 처리는 작업자(npm run worker)가 한다.
// 운영: EventBridge Scheduler가 하루 한 번 부른다. 로컬: 작업 스케줄러에 등록하거나 npm run docs:check로 바로 실행.
import { scheduleDaily } from "../src/lib/jobs/queue";
import { closeDb, ctxSystem, runAs } from "../src/lib/tenancy";

const r = await runAs(ctxSystem(null, "schedule"), () => scheduleDaily());
console.log(`공식 문서 확인: ${r.docs.skipped ? "오늘 이미 등록됨" : "등록"}`);
console.log(`사용량 수집: ${r.collects.length}개 테넌트 중 ${r.collects.filter((c) => !c.skipped).length}건 등록`);
console.log(`일일 요약: ${r.summary.skipped ? "오늘 이미 등록됨" : "등록"}`);
console.log(`보존 소거: ${r.purge ? (r.purge.skipped ? "오늘 이미 등록됨" : "등록") : "오늘은 실행일이 아님(주 1회, KST 일요일)"}`);
await closeDb();
