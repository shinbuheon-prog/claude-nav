import { db } from "../tenancy";
import { log } from "../log";
import { chunkDocument } from "./chunk";

/**
 * 공식 문서 인덱싱 (ADR-014 ②, Q122·Q127). 최신 스냅샷 본문을 헤딩 청크로 바꿔 `official_doc_chunks`에 넣는다.
 *  - 멱등: 문서의 indexed_hash가 content_hash와 같으면 건너뛴다. 다시 만들 때는 그 문서의 청크를 전부 지우고 새로 넣는다(한 트랜잭션).
 *  - 변경 문서만: docs.check가 기준선·변경을 남긴 뒤 `docs.index` 작업을 등록하고, 일 1회 스케줄도 밀린 것을 잡는다.
 *  - 원문 가공 없음. 노출 제한(발췌 300자)은 ③ 답변 단계에서 지킨다(RV-40).
 * 분류 C라 쓰기는 운영자·시스템 컨텍스트에서만 된다.
 */
export type IndexReport = { startedAt: string; candidates: number; indexed: { code: string | null; chunks: number }[]; skipped: number; failed: { code: string | null; error: string }[] };

export async function pendingDocIds(only?: string[]): Promise<string[]> {
  const docs = await db.officialDoc.findMany({
    where: { watch: true, contentHash: { not: null }, ...(only?.length ? { id: { in: only } } : {}) },
    select: { id: true, contentHash: true, indexedHash: true },
  });
  return docs.filter((d) => d.contentHash && d.contentHash !== d.indexedHash).map((d) => d.id);
}

/** 문서 하나를 (다시) 인덱싱한다. 본문이 없는 스냅샷뿐이면 건너뛴다. */
export async function indexDoc(docId: string): Promise<{ code: string | null; chunks: number; skipped?: string }> {
  const doc = await db.officialDoc.findUniqueOrThrow({ where: { id: docId }, select: { id: true, code: true, title: true, contentHash: true, indexedHash: true } });
  if (!doc.contentHash) return { code: doc.code, chunks: 0, skipped: "no_fetch" };
  if (doc.contentHash === doc.indexedHash) return { code: doc.code, chunks: 0, skipped: "up_to_date" };
  const snap = await db.officialDocSnapshot.findFirst({ where: { docId, contentHash: doc.contentHash, body: { not: null } }, orderBy: { fetchedAt: "desc" }, select: { body: true } });
  if (!snap?.body) return { code: doc.code, chunks: 0, skipped: "no_body" };
  const chunks = chunkDocument(snap.body, doc.title);
  await db.$transaction(async (tx) => {
    await tx.officialDocChunk.deleteMany({ where: { docId } });
    if (chunks.length) {
      await tx.officialDocChunk.createMany({ data: chunks.map((c) => ({ docId, chunkIdx: c.idx, headingPath: c.headingPath, anchor: c.anchor, text: c.text, textHash: c.textHash, sourceHash: doc.contentHash!, chars: c.chars })) });
    }
    await tx.officialDoc.update({ where: { id: docId }, data: { indexedHash: doc.contentHash, indexedAt: new Date(), chunkCount: chunks.length } });
  });
  return { code: doc.code, chunks: chunks.length };
}

/** 밀린 문서를 모두 인덱싱한다(only로 좁힐 수 있다). 실패한 문서는 건너뛰고 보고에 남긴다. */
export async function indexPending(only?: string[]): Promise<IndexReport> {
  const report: IndexReport = { startedAt: new Date().toISOString(), candidates: 0, indexed: [], skipped: 0, failed: [] };
  const ids = await pendingDocIds(only);
  report.candidates = ids.length;
  for (const id of ids) {
    try {
      const r = await indexDoc(id);
      if (r.skipped) report.skipped++;
      else report.indexed.push({ code: r.code, chunks: r.chunks });
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      report.failed.push({ code: null, error: error.slice(0, 300) });
      log.error("docs.index_failed", { errorName: e instanceof Error ? e.name : "Error" });
    }
  }
  await db.auditEvent.create({ data: { action: "docs.index", targetType: "official_docs", diff: { candidates: report.candidates, indexed: report.indexed.length, chunks: report.indexed.reduce((a, r) => a + r.chunks, 0), skipped: report.skipped, failed: report.failed.length } } });
  return report;
}

/** 화면·readyz용: 청크 현황. */
export async function indexStatus(): Promise<{ docs: number; indexed: number; pending: number; chunks: number }> {
  const docs = await db.officialDoc.findMany({ where: { watch: true }, select: { contentHash: true, indexedHash: true, chunkCount: true } });
  const fetched = docs.filter((d) => d.contentHash);
  return { docs: docs.length, indexed: fetched.filter((d) => d.contentHash === d.indexedHash).length, pending: fetched.filter((d) => d.contentHash !== d.indexedHash).length, chunks: docs.reduce((a, d) => a + d.chunkCount, 0) };
}
