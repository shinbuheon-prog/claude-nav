import { createHash } from "node:crypto";
import { db } from "../tenancy";
import { getStore } from "../storage";

/**
 * 테넌트 내보내기 (ADR-011): 해지 통보 뒤 고객에게 돌려줄 데이터 묶음. 표마다 JSON·CSV와 원본 파일 사본, 건수·해시가 든 manifest를 저장소에 둔다.
 * 위치: `tenants/<테넌트 id>/exports/<내보내기 id>/…`. 고객 자신의 데이터라 질문·이메일이 들어 있는 것이 맞고, 로그·알림에는 건수만 남긴다.
 * 이 묶음을 고객에게 전달하는 경로(서명 URL 다운로드)는 배포 단계(B7)에서 붙인다.
 */
type Row = Record<string, unknown>;

/** JSON 직렬화: BigInt·Decimal은 문자열, Date는 ISO. */
export const toJson = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2);

/** CSV 한 셀: 객체는 JSON, 따옴표 이스케이프, 수식으로 읽힐 수 있는 시작 문자(= + - @)는 앞에 '를 붙인다(CSV 인젝션 방지). */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(rows: Row[]): string {
  if (!rows.length) return "";
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return [cols.map(csvCell).join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n";
}

type Section = { name: string; rows: () => Promise<Row[]> };
const sections = (t: string): Section[] => [
  { name: "tenant", rows: async () => db.tenant.findMany({ where: { id: t }, select: { id: true, name: true, planTier: true, seatCount: true, claudePlan: true, retentionMonths: true, status: true, createdAt: true } }) },
  { name: "users", rows: async () => db.user.findMany({ where: { tenantId: t } }) },
  { name: "inquiries", rows: async () => db.inquiry.findMany({ where: { tenantId: t }, orderBy: { createdAt: "asc" } }) },
  { name: "contents", rows: async () => db.content.findMany({ where: { tenantId: t } }) },
  { name: "assets", rows: async () => db.asset.findMany({ where: { tenantId: t } }) },
  { name: "asset_pages", rows: async () => db.assetPage.findMany({ where: { asset: { tenantId: t } } }) },
  { name: "qa_candidates", rows: async () => db.qaCandidate.findMany({ where: { tenantId: t } }) },
  { name: "analytics_daily_summary", rows: async () => db.analyticsDailySummary.findMany({ where: { tenantId: t } }) },
  { name: "analytics_user_spend", rows: async () => db.analyticsUserSpend.findMany({ where: { tenantId: t } }) },
  { name: "analytics_adoption", rows: async () => db.analyticsAdoption.findMany({ where: { tenantId: t } }) },
  { name: "analytics_group_names", rows: async () => db.analyticsGroupName.findMany({ where: { tenantId: t } }) },
  { name: "ai_usage_daily", rows: async () => db.aiUsageDaily.findMany({ where: { tenantId: t } }) },
  { name: "audit_events", rows: async () => db.auditEvent.findMany({ where: { tenantId: t } }) },
];

export type Manifest = { tenantRef: string; createdAt: string; files: { name: string; rows: number; sha256: string }[]; originals: { count: number }; };

export const exportPrefix = (tenantId: string, exportId: string) => `tenants/${tenantId}/exports/${exportId}/`;

/** 내보내기를 만들어 저장소에 올리고 manifest를 돌려준다. 같은 내보내기 id로 다시 실행하면 덮어쓴다(멱등). */
export async function buildExport(tenantId: string, exportId: string): Promise<Manifest> {
  const store = getStore();
  const prefix = exportPrefix(tenantId, exportId);
  const files: Manifest["files"] = [];
  const put = async (name: string, body: string) => {
    await store.put(prefix + name, Buffer.from(body, "utf8"));
    return createHash("sha256").update(body).digest("hex");
  };
  for (const s of sections(tenantId)) {
    const rows = (await s.rows()) as Row[];
    files.push({ name: `${s.name}.json`, rows: rows.length, sha256: await put(`${s.name}.json`, toJson(rows)) });
    if (rows.length) files.push({ name: `${s.name}.csv`, rows: rows.length, sha256: await put(`${s.name}.csv`, toCsv(rows)) });
  }
  // 업로드 원본 사본
  const assets = await db.asset.findMany({ where: { tenantId }, select: { id: true, s3Key: true, filename: true } });
  let originals = 0;
  for (const a of assets) {
    if (!a.s3Key || !(await store.exists(a.s3Key))) continue;
    await store.put(`${prefix}files/${a.id}/${a.filename}`, await store.get(a.s3Key));
    originals++;
  }
  const manifest: Manifest = { tenantRef: tenantId, createdAt: new Date().toISOString(), files, originals: { count: originals } };
  await put("manifest.json", toJson(manifest));
  return manifest;
}
