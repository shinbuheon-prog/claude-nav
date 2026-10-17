import { prisma } from "../db";
import { OPERATOR } from "../operator";
import { articleId, hashBody, parseLlmsSections, summarizeDiff } from "./diff";
import { fetchDocBody, userAgent, type FetchLike } from "./fetch";

/**
 * 공식 문서 변경 감시 (RV-38~42, 53, 57). 첫 수집이 기준선이고, 이후 본문 해시가 달라지면
 * 변경 이벤트와 "FAQ × 변경" 재확인 행을 만든다. 게시는 건드리지 않는다 (RV-41).
 */

export const WATCH_SECTIONS = ["Team and Enterprise plans", "Identity management", "Claude Cowork"];
export const LLMS_URL = "https://support.claude.com/llms.txt";
export const MAX_FAILS = 3;
export const KEEP_BODIES = 3;
export const R19_URL = "https://www.anthropic.com/legal/commercial-terms";

/** 변경 이벤트가 어떤 인용 코드의 FAQ에 닿는지. R-19(현행 약관)는 고정 아카이브 R-18을 인용한 FAQ에도 닿는다 (RV-57). */
export function codesAffectedBy(code: string | null): string[] {
  if (!code) return [];
  return code === "R-19" ? ["R-19", "R-18"] : [code];
}

/** R-18은 2025-02-24 발효 고정판이라 감시에서 빼고, 현행 약관 R-19를 등록한다 (RV-57). 여러 번 실행해도 안전하다. */
export async function ensureRegistry() {
  await prisma.officialDoc.updateMany({ where: { code: "R-18" }, data: { watch: false } });
  await prisma.officialDoc.upsert({
    where: { url: R19_URL },
    update: {},
    create: { code: "R-19", title: "Anthropic Commercial Terms (현행 판)", url: R19_URL, relatedQ: [], tier: "verified" },
  });
}

export type CheckReport = {
  startedAt: string;
  checked: number;
  unchanged: number;
  baselines: string[];
  changed: { code: string; addedLines: number; removedLines: number; affectedContents: number }[];
  failed: { code: string; error: string; failCount: number }[];
  skipped: string[];
  discovery?: { sections: Record<string, number>; total: number; added: number; ids: string[]; error?: string };
};

export type CheckOptions = {
  /** true면 연속 실패로 건너뛰던 문서도 다시 시도한다 ("지금 확인" 버튼) */
  force?: boolean;
  fetchImpl?: FetchLike;
  /** 같은 호스트로 가는 요청 사이 간격. 기본 1000ms (support.claude.com Crawl-delay 1) */
  minIntervalMs?: number;
  /** 특정 코드만 (테스트·재시도용) */
  only?: string[];
  skipDiscovery?: boolean;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function checkOfficialDocs(opts: CheckOptions = {}): Promise<CheckReport> {
  const fetchImpl = opts.fetchImpl ?? (fetch as unknown as FetchLike);
  const gap = opts.minIntervalMs ?? 1000;
  const report: CheckReport = { startedAt: new Date().toISOString(), checked: 0, unchanged: 0, baselines: [], changed: [], failed: [], skipped: [] };
  await ensureRegistry();

  const docs = await prisma.officialDoc.findMany({ where: { watch: true, ...(opts.only ? { code: { in: opts.only } } : {}) }, orderBy: { code: "asc" } });
  const lastByHost = new Map<string, number>();

  for (const doc of docs) {
    const label = doc.code ?? doc.url;
    if (doc.failCount >= MAX_FAILS && !opts.force) {
      report.skipped.push(label);
      continue;
    }
    const host = new URL(doc.url).hostname;
    const wait = (lastByHost.get(host) ?? 0) + gap - Date.now();
    if (wait > 0) await sleep(wait);
    lastByHost.set(host, Date.now());
    report.checked++;
    try {
      const f = await fetchDocBody(doc.url, fetchImpl);
      const hash = hashBody(f.body);
      const outcome = await recordFetch(doc.id, doc.code, f.body, hash, f.bytes, f.effectiveOn);
      if (outcome.kind === "baseline") report.baselines.push(label);
      else if (outcome.kind === "unchanged") report.unchanged++;
      else report.changed.push({ code: label, addedLines: outcome.addedLines, removedLines: outcome.removedLines, affectedContents: outcome.affected });
    } catch (e) {
      const failCount = doc.failCount + 1;
      const error = e instanceof Error ? e.message : String(e);
      await prisma.officialDoc.update({ where: { id: doc.id }, data: { failCount, lastError: error.slice(0, 300) } });
      report.failed.push({ code: label, error, failCount });
    }
  }

  if (!opts.skipDiscovery && !opts.only) report.discovery = await discoverNewDocs(fetchImpl);
  await prisma.auditEvent.create({
    data: { action: "docs.check", targetType: "official_docs", diff: { checked: report.checked, unchanged: report.unchanged, baselines: report.baselines.length, changed: report.changed.length, failed: report.failed.length, skipped: report.skipped.length } },
  });
  return report;
}

type Recorded = { kind: "baseline" } | { kind: "unchanged" } | { kind: "changed"; addedLines: number; removedLines: number; affected: number };

/** 수집한 본문 하나를 스냅샷·변경 이벤트·재확인 행으로 기록한다. 한 트랜잭션. */
export async function recordFetch(docId: string, code: string | null, body: string, hash: string, bytes: number, effectiveOn: string | null): Promise<Recorded> {
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const prev = await tx.officialDocSnapshot.findFirst({ where: { docId }, orderBy: { fetchedAt: "desc" } });
    const docUpdate = { contentHash: hash, lastFetched: now, failCount: 0, lastError: null, ...(effectiveOn ? { effectiveOn } : {}) };

    if (!prev) {
      await tx.officialDocSnapshot.create({ data: { docId, contentHash: hash, body, bytes, isBaseline: true, fetchedAt: now } });
      await tx.officialDoc.update({ where: { id: docId }, data: docUpdate });
      return { kind: "baseline" } as const;
    }
    if (prev.contentHash === hash) {
      await tx.officialDoc.update({ where: { id: docId }, data: { lastFetched: now, failCount: 0, lastError: null } });
      return { kind: "unchanged" } as const;
    }

    const sum = summarizeDiff(prev.body ?? "", body);
    await tx.officialDocSnapshot.create({ data: { docId, contentHash: hash, body, bytes, fetchedAt: now } });
    const change = await tx.officialDocChange.create({
      data: { docId, fromHash: prev.contentHash, toHash: hash, addedLines: sum.addedLines, removedLines: sum.removedLines, numberChanges: sum.numberChanges, diffText: sum.diffText, detectedAt: now },
    });
    const codes = codesAffectedBy(code);
    const affected = codes.length ? await tx.content.findMany({ where: { status: "published", officialRefs: { hasSome: codes } }, select: { id: true } }) : [];
    if (affected.length) {
      await tx.contentReconfirm.createMany({ data: affected.map((c) => ({ contentId: c.id, changeId: change.id })), skipDuplicates: true });
    }
    // 최근 KEEP_BODIES판만 본문을 남기고, 그 이전은 해시만 둔다 (RV-40)
    const old = await tx.officialDocSnapshot.findMany({ where: { docId }, orderBy: { fetchedAt: "desc" }, skip: KEEP_BODIES, select: { id: true } });
    if (old.length) await tx.officialDocSnapshot.updateMany({ where: { id: { in: old.map((o) => o.id) } }, data: { body: null } });
    await tx.officialDoc.update({ where: { id: docId }, data: docUpdate });
    await tx.auditEvent.create({ data: { action: "docs.changed", targetType: "official_doc", targetId: docId, diff: { code, changeId: change.id, added: sum.addedLines, removed: sum.removedLines, affected: affected.length } } });
    return { kind: "changed", addedLines: sum.addedLines, removedLines: sum.removedLines, affected: affected.length } as const;
  });
}

/** RV-39: llms.txt의 세 구역에서 아직 등록되지 않은 글을 "신규 공식 문서 후보"로 올린다. 자동 인용·FAQ 생성은 없다. */
export async function discoverNewDocs(fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<NonNullable<CheckReport["discovery"]>> {
  const empty = { sections: {} as Record<string, number>, total: 0, added: 0, ids: [] as string[] };
  try {
    const res = await fetchImpl(LLMS_URL, { headers: { "user-agent": userAgent() }, redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const links = parseLlmsSections(await res.text(), WATCH_SECTIONS);
    const known = new Set((await prisma.officialDoc.findMany({ select: { url: true } })).map((d) => articleId(d.url)).filter(Boolean) as string[]);
    const sections: Record<string, number> = {};
    const seen = new Set<string>();
    let added = 0;
    for (const l of links) {
      const id = articleId(l.url);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      sections[l.section] = (sections[l.section] ?? 0) + 1;
      if (known.has(id)) continue;
      const exists = await prisma.officialDocCandidate.findUnique({ where: { url: l.url } });
      if (exists) continue;
      await prisma.officialDocCandidate.create({ data: { url: l.url, title: l.title, section: l.section } });
      added++;
    }
    return { sections, total: seen.size, added, ids: [...seen] };
  } catch (e) {
    return { ...empty, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function ignoreCandidate(id: string) {
  await prisma.officialDocCandidate.update({ where: { id }, data: { status: "ignored" } });
  await prisma.auditEvent.create({ data: { action: "docs.candidate_ignore", targetType: "official_doc_candidate", targetId: id, diff: { by: OPERATOR } } });
}

/** RV-50: 세 구역의 글 중 게시된 FAQ가 공식 근거로 인용한 글의 수. 분모는 구역의 전체 글 수(discovery.total). */
export async function citedInSections(ids: string[]): Promise<number> {
  const set = new Set(ids);
  const gold = await prisma.content.findMany({ where: { status: "published" }, select: { officialRefs: true } });
  const codes = [...new Set(gold.flatMap((g) => g.officialRefs))];
  if (!codes.length) return 0;
  const docs = await prisma.officialDoc.findMany({ where: { code: { in: codes } }, select: { url: true } });
  return docs.filter((d) => { const id = articleId(d.url); return id && set.has(id); }).length;
}
