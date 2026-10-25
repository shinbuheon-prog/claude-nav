import { humanizeAiError } from "../ai/errors";
import { AiLimitError, AiUnavailableError } from "../ai/types";
import { collectTenant } from "../analytics/collect";
import { checkOfficialDocs, citedInSections } from "../docs/check";
import { indexPending } from "../docs/index";
import { enqueue } from "./queue";
import { createDailySummary } from "../alerts/daily";
import { dispatchPending } from "../alerts";
import { decomposeAsset, parseAsset } from "../ingest/ingest";
import { runDeletion, runExport } from "../offboarding/flow";
import { purgeExpired } from "../retention/purge";
import { takeDailySnapshot } from "../insights/snapshot";
import { db } from "../tenancy";
import { NonRetryableError, type JobHandler } from "./types";

/**
 * 작업 핸들러. 작업자가 job.tenantId로 한정한 컨텍스트(없으면 전역 시스템)에서 호출한다.
 * 멱등이어야 한다(재시도·잠금 만료 후 재실행). 결과 요약에는 개인정보·질문 원문을 넣지 않는다.
 */

/** ADR-014 ②: 확인 결과에 기준선·변경이 있으면 청크 인덱싱 작업을 등록한다(변경 문서만, 멱등). 진행 중인 것이 있으면 겹치지 않는다(job_key). */
export async function enqueueIndexIfNeeded(report: { baselines: unknown[]; changed: unknown[] }): Promise<{ id: string; deduped: boolean } | null> {
  if (!report.baselines.length && !report.changed.length) return null;
  return enqueue({ type: "docs.index", key: "docs.index", actor: "docs.check" });
}

/** 공식 문서 변경 확인 + 일별 지표 스냅샷 (RV-42). 전 테넌트 대상. 문서 실패는 확인기가 연속 횟수로 관리하므로 재시도하지 않고 failed로 알린다. */
export const docsCheckHandler: JobHandler = async (job) => {
  const force = job.payload.force === true;
  // ADR-014 ①: 채택 직후 새 코드만 기준선 수집(only). only가 있으면 확인기가 신규 후보 조회를 건너뛴다
  const only = Array.isArray(job.payload.only) ? (job.payload.only as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 200) : undefined;
  const report = await checkOfficialDocs(only?.length ? { force, only } : { force });
  const ok = report.discovery && !report.discovery.error ? report.discovery : null;
  const snap = await takeDailySnapshot({ officialDenominator: ok?.total, officialCited: ok ? await citedInSections(ok.ids) : undefined });
  const parts = [`확인 ${report.checked}건`, `변경 ${report.changed.length}`, `기준선 ${report.baselines.length}`, `실패 ${report.failed.length}`, `건너뜀 ${report.skipped.length}`];
  if (report.discovery) parts.push(report.discovery.error ? `신규 후보 조회 실패(${report.discovery.error})` : `신규 후보 +${report.discovery.added}`);
  parts.push(`스냅샷 ${snap.day}`);
  const failedCodes = report.failed.map((f) => f.code);
  const idx = await enqueueIndexIfNeeded(report);
  if (idx) parts.push(idx.deduped ? "청크 인덱싱 대기 중" : "청크 인덱싱 등록");
  return {
    ok: report.failed.length === 0,
    summary: parts.join(" · ") + (failedCodes.length ? ` — 실패: ${failedCodes.join(", ")}` : ""),
    data: { checked: report.checked, changed: report.changed.map((c) => c.code), failed: failedCodes, skipped: report.skipped },
  };
};

/** 공식 문서 헤딩 청크 인덱싱 (ADR-014 ②). content_hash ≠ indexed_hash인 문서만. payload.docIds로 좁힐 수 있다. 문서 단위 실패는 보고에 남기고 작업은 성공으로 끝낸다(다음 실행이 다시 집는다). */
export const docsIndexHandler: JobHandler = async (job) => {
  const only = Array.isArray(job.payload.docIds) ? (job.payload.docIds as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 500) : undefined;
  const r = await indexPending(only);
  const chunks = r.indexed.reduce((a, x) => a + x.chunks, 0);
  return { ok: r.failed.length === 0, summary: `대상 ${r.candidates}건 · 인덱싱 ${r.indexed.length}건(청크 ${chunks}) · 건너뜀 ${r.skipped} · 실패 ${r.failed.length}`, data: { candidates: r.candidates, indexed: r.indexed.length, chunks, failed: r.failed.length } };
};

/** Analytics 수집 (F3-67). 테넌트 하나. 키 거부·연속 실패 건너뜀은 재시도해도 소용없어 failed로 알린다. */
export const analyticsCollectHandler: JobHandler = async (job) => {
  if (!job.tenantId) throw new NonRetryableError("analytics.collect에는 테넌트가 필요합니다.");
  const r = await collectTenant(job.tenantId, { force: job.payload.force === true });
  if (r.skipped) return { ok: false, summary: r.skipped };
  if (r.authFailed) return { ok: false, summary: "키가 거부되었습니다. 새 키를 등록하세요." };
  const sections = Object.entries(r.sections);
  const failed = sections.filter(([, s]) => !s.ok);
  const parts = sections.map(([n, s]) => `${n} ${s.ok ? `✓${s.rows != null ? ` ${s.rows}행` : ""}` : `✗ ${s.note ?? ""}`}`);
  return {
    ok: failed.length < sections.length, // 일부만 실패하면 성공으로 두고 요약에 남긴다(다음 수집이 재수집)
    summary: `호출 ${r.calls}회: ${parts.join(" · ")}${r.truncated ? " · 그룹 분해 일부 생략" : ""}`,
    data: { calls: r.calls, failedSections: failed.map(([n]) => n) },
  };
};

/** AI 분해 (Bronze → Silver 후보). 같은 파일을 두 번 분해하지 않는다(이미 분해됐으면 성공으로 끝낸다). */
export const aiDecomposeHandler: JobHandler = async (job) => {
  const assetId = typeof job.payload.assetId === "string" ? job.payload.assetId : "";
  if (!assetId) throw new NonRetryableError("assetId가 없습니다.");
  const asset = await db.asset.findUnique({ where: { id: assetId }, select: { status: true } });
  if (!asset) throw new NonRetryableError("파일을 찾을 수 없습니다.");
  if (asset.status === "decomposed") return { ok: true, summary: "이미 분해된 파일입니다." };
  try {
    const r = await decomposeAsset(assetId);
    return {
      ok: true,
      summary: `후보 ${r.drafts.length}건 · 페이지 ${r.pagesSent}건 전송/${r.pagesSkipped}건 건너뜀 · 토큰 ${r.tokensIn}/${r.tokensOut} · $${r.usd.toFixed(4)}`,
      data: { candidates: r.drafts.length, tokensIn: r.tokensIn, tokensOut: r.tokensOut, usd: r.usd },
    };
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e);
    // 크레딧·키·설정·한도 문제는 다시 시도해도 같다
    if (e instanceof AiLimitError || e instanceof AiUnavailableError || /credit balance is too low|invalid x-api-key|authentication_error/i.test(raw)) throw new NonRetryableError(humanizeAiError(e));
    throw e;
  }
};

/** 업로드 원본 파싱 (Bronze). 저장소에서 읽어 페이지로 저장한다. 파일 문제(형식·손상)는 재시도하지 않고 asset을 failed로 표시한다. */
export const ingestParseHandler: JobHandler = async (job) => {
  const assetId = typeof job.payload.assetId === "string" ? job.payload.assetId : "";
  if (!assetId) throw new NonRetryableError("assetId가 없습니다.");
  const r = await parseAsset(assetId);
  return { ok: true, summary: r.skipped ? "이미 파싱된 파일입니다." : `${r.pages}페이지 파싱`, data: { pages: r.pages } };
};

/** 알림 발신함의 보내지 않은 알림을 전달한다. 실패하면 예외 → 재시도(백오프). */
export const alertsDispatchHandler: JobHandler = async () => {
  const r = await dispatchPending();
  return { ok: true, summary: `알림 ${r.sent}건 전달`, data: { sent: r.sent } };
};

/** 일일 요약을 만들어 발신함에 넣는다(같은 날 한 번). 전달은 `alerts.dispatch`가 한다. */
export const alertsDailyHandler: JobHandler = async () => {
  const r = await createDailySummary();
  return { ok: true, summary: r.created ? `일일 요약 생성(확인 필요 ${r.attention}건)` : "오늘 요약은 이미 있습니다.", data: { attention: r.attention } };
};

/** 보존 만료 소거(주 1회). payload.dryRun이면 세기만 한다. */
export const retentionPurgeHandler: JobHandler = async (job) => {
  const c = await purgeExpired(new Date(), { dryRun: job.payload.dryRun === true });
  return { ok: true, summary: `${job.payload.dryRun === true ? "(미리보기) " : ""}문의 ${c.inquiries} · 개인 비용 ${c.personalUsagePeriods}개월분 · 감사 ${c.auditEvents} · 작업 ${c.jobs} · 알림 ${c.alerts}`, data: { ...c } };
};

/** 테넌트 내보내기 생성(오프보딩). */
export const tenantExportHandler: JobHandler = async (job) => {
  const exportId = typeof job.payload.exportId === "string" ? job.payload.exportId : "";
  if (!exportId) throw new NonRetryableError("exportId가 없습니다.");
  const r = await runExport(exportId);
  return { ok: true, summary: `내보내기 파일 ${r.files}개 (표 ${r.rows}행)`, data: { ...r } };
};

/** 승인된 테넌트 삭제 실행(오프보딩). 승인·유예 조건이 맞지 않으면 재시도 없이 실패. */
export const tenantDeleteHandler: JobHandler = async (job) => {
  const requestId = typeof job.payload.requestId === "string" ? job.payload.requestId : "";
  if (!requestId) throw new NonRetryableError("requestId가 없습니다.");
  try {
    const ev = await runDeletion(requestId);
    return { ok: true, summary: "삭제 완료(증빙 기록됨)", data: { evidence: ev } };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/승인되지 않은|유예 기간|찾을 수 없습니다/.test(msg)) throw new NonRetryableError(msg);
    throw e;
  }
};

