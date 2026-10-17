import { prisma } from "../db";
import { computeLive, kstDay, type Raw } from "./metrics";

/**
 * RV-52: 하루 1회 일별 스냅샷. 그날의 분자·분모를 굳혀 두어, 나중에 FAQ를 정정·폐기해도 과거 추이가 바뀌지 않는다.
 * 같은 날 여러 번 실행하면 마지막 값으로 덮어쓴다.
 */
export async function takeDailySnapshot(extra: { officialDenominator?: number; officialCited?: number } = {}, now = new Date()) {
  const live = await computeLive(now);
  const metrics: Raw = { ...live.raw };
  // 공식 커버리지는 docs:check가 그날 집계한 값만 담는다. 이번 실행에 값이 없으면 같은 날 앞선 실행의 값을 지우지 않고 보존한다.
  const day = new Date(`${kstDay(now)}T00:00:00Z`);
  const earlier = ((await prisma.insightSnapshot.findUnique({ where: { day } }))?.metrics ?? {}) as Partial<Raw>;
  const denominator = extra.officialDenominator ?? earlier.officialDenominator;
  const cited = extra.officialCited ?? earlier.officialCited;
  delete metrics.officialDenominator;
  delete metrics.officialCited;
  if (denominator !== undefined) metrics.officialDenominator = denominator;
  if (cited !== undefined) metrics.officialCited = cited;
  await prisma.insightSnapshot.upsert({ where: { day }, update: { metrics: metrics as object, at: now }, create: { day, metrics: metrics as object, at: now } });
  return { day: kstDay(now), metrics };
}

/** 최근 N일 스냅샷 (오래된 순). 추이 표시용. */
export async function loadSnapshots(days = 90): Promise<{ day: string; metrics: Raw }[]> {
  const rows = await prisma.insightSnapshot.findMany({ orderBy: { day: "desc" }, take: days });
  return rows.reverse().map((r) => ({ day: r.day.toISOString().slice(0, 10), metrics: r.metrics as unknown as Raw }));
}
