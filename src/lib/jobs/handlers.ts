import { humanizeAiError } from "../ai/errors";
import { AiLimitError, AiUnavailableError } from "../ai/types";
import { collectTenant } from "../analytics/collect";
import { checkOfficialDocs, citedInSections } from "../docs/check";
import { decomposeAsset, parseAsset } from "../ingest/ingest";
import { takeDailySnapshot } from "../insights/snapshot";
import { db } from "../tenancy";
import { NonRetryableError, type JobHandler } from "./types";

/**
 * 작업 핸들러. 작업자가 job.tenantId로 한정한 컨텍스트(없으면 전역 시스템)에서 호출한다.
 * 멱등이어야 한다(재시도·잠금 만료 후 재실행). 결과 요약에는 개인정보·질문 원문을 넣지 않는다.
 */

/** 공식 문서 변경 확인 + 일별 지표 스냅샷 (RV-42). 전 테넌트 대상. 문서 실패는 확인기가 연속 횟수로 관리하므로 재시도하지 않고 failed로 알린다. */
export const docsCheckHandler: JobHandler = async (job) => {
  const force = job.payload.force === true;
  const report = await checkOfficialDocs({ force });
  const ok = report.discovery && !report.discovery.error ? report.discovery : null;
  const snap = await takeDailySnapshot({ officialDenominator: ok?.total, officialCited: ok ? await citedInSections(ok.ids) : undefined });
  const parts = [`확인 ${report.checked}건`, `변경 ${report.changed.length}`, `기준선 ${report.baselines.length}`, `실패 ${report.failed.length}`, `건너뜀 ${report.skipped.length}`];
  if (report.discovery) parts.push(report.discovery.error ? `신규 후보 조회 실패(${report.discovery.error})` : `신규 후보 +${report.discovery.added}`);
  parts.push(`스냅샷 ${snap.day}`);
  const failedCodes = report.failed.map((f) => f.code);
  return {
    ok: report.failed.length === 0,
    summary: parts.join(" · ") + (failedCodes.length ? ` — 실패: ${failedCodes.join(", ")}` : ""),
    data: { checked: report.checked, changed: report.changed.map((c) => c.code), failed: failedCodes, skipped: report.skipped },
  };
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

