/**
 * Analytics 수집·표시용 순수 함수 (F3-67·75·76·77·80). DB·네트워크 없음.
 * 실키로 확인하지 못한 가정은 "(추정)"으로 표시했다 (P5).
 */

// ───────── 금액 (F3-75) ─────────

/**
 * 센트 단위 소수 문자열("41280.000000")을 달러 문자열("412.80")로 바꾼다. 부동소수를 쓰지 않고 BigInt로 계산한다.
 * 소수 2자리까지 반올림(절반 올림). 해석할 수 없으면 null.
 */
export function centsToUsd(cents: string | null | undefined): string | null {
  if (cents == null) return null;
  const m = String(cents).trim().match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!m) return null;
  const neg = m[1] === "-";
  const frac = (m[3] ?? "").padEnd(6, "0").slice(0, 6);
  const micro = BigInt(m[2] + frac); // 센트 × 10^6
  const scaled = (micro + BigInt(500000)) / BigInt(1000000); // 정수 센트로 절반 올림 = 달러 소수 2자리
  const whole = scaled / BigInt(100);
  const rest = (scaled % BigInt(100)).toString().padStart(2, "0");
  return `${neg && scaled !== BigInt(0) ? "-" : ""}${whole}.${rest}`;
}

/** 화면 표시용 숫자(달러). 합계·정렬에만 쓰고, 저장·합산은 문자열/Decimal로 한다. */
export function centsToUsdNumber(cents: string | number | null | undefined): number {
  if (cents == null) return 0;
  const n = Number(cents);
  return Number.isFinite(n) ? n / 100 : 0;
}

export function fmtUsd(n: number): string {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ───────── 날짜·잠정 판정 (F3-67·80) ─────────

export const DAY_MS = 86_400_000;
/** UTC 기준 YYYY-MM-DD */
export const utcDay = (d: Date) => d.toISOString().slice(0, 10);
export const monthKey = (d: Date | string) => (typeof d === "string" ? d : utcDay(d)).slice(0, 7);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);
const startOfUtcDay = (d: Date) => new Date(`${utcDay(d)}T00:00:00Z`);

/** 활동 지표(1일 지연, 이후 며칠간 몇 % 수정)는 최근 3일을 잠정으로 본다. */
export const ACTIVITY_PROVISIONAL_DAYS = 3;
export function isActivityProvisional(day: string, now: Date): boolean {
  return new Date(`${day}T00:00:00Z`).getTime() > startOfUtcDay(now).getTime() - ACTIVITY_PROVISIONAL_DAYS * DAY_MS;
}

/**
 * 비용·토큰은 (1) data_refreshed_at 이후 구간이거나 (2) 그 달이 끝난 지 7일이 안 됐으면 잠정이다.
 * 공식 문서: 값은 월 마감 후 약 7일까지 수정될 수 있다.
 */
export function isCostProvisional(day: string, refreshedAt: Date | null, now: Date): boolean {
  const d = new Date(`${day}T00:00:00Z`);
  if (refreshedAt && d.getTime() >= refreshedAt.getTime()) return true;
  const nextMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return now.getTime() < nextMonth.getTime() + 7 * DAY_MS;
}

/** [start, end) 구간을 최대 maxDays일 단위로 쪼갠다. 비용 엔드포인트는 한 번에 31일까지 (F3-67). */
export function splitWindows(start: Date, end: Date, maxDays = 31): { start: Date; end: Date }[] {
  const out: { start: Date; end: Date }[] = [];
  let s = start;
  while (s.getTime() < end.getTime()) {
    const e = new Date(Math.min(addDays(s, maxDays).getTime(), end.getTime()));
    out.push({ start: s, end: e });
    s = e;
  }
  return out;
}

/** 400 오류 메시지에서 "가장 최근 사용 가능한 날"을 뽑는다 (추정: 메시지 안의 마지막 YYYY-MM-DD). 없으면 null. */
export function parseLatestAvailable(message: string): string | null {
  const all = message.match(/\d{4}-\d{2}-\d{2}/g);
  return all ? all[all.length - 1] : null;
}

// ───────── 요청 만들기 ─────────

/** 목록 파라미터는 대괄호 표기로 값마다 반복한다 (`products[]=a&products[]=b`). 빈 값은 보내지 않는다. */
export function buildQuery(params: Record<string, string | number | boolean | string[] | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) for (const x of v) q.append(`${k}[]`, x);
    else q.set(k, String(v));
  }
  return q.toString();
}

// ───────── 개인정보 (F3-76) ─────────

/** 운영자 콘솔 기본 표시: 앞 2글자와 도메인만. 이메일이 아니면 앞 2글자만. */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return "—";
  const [local, domain] = email.split("@");
  const head = local.slice(0, 2);
  return domain ? `${head}***@${domain}` : `${head}***`;
}

/** 보존 기간(개월)을 넘긴 달(YYYY-MM)인지. 해당 달의 말일로부터 retentionMonths가 지났으면 true. */
export function isPeriodExpired(period: string, retentionMonths: number, now: Date): boolean {
  const [y, m] = period.split("-").map(Number);
  const periodEnd = new Date(Date.UTC(y, m, 1)); // 다음 달 1일 = 그 달의 끝
  const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - retentionMonths, now.getUTCDate()));
  return periodEnd.getTime() <= cutoff.getTime();
}

// ───────── 부서(RBAC 그룹) 표시 (F3-73) ─────────

export function groupLabel(id: string | null | undefined, names: Map<string, string>): string {
  if (!id) return "미분류";
  const n = names.get(id);
  return n && n.trim() ? n : `그룹 …${id.slice(-4)}`;
}

// ───────── 시트 지표 (F3-71·80) ─────────

export type SummaryLike = { assignedSeats: number | null; mau: number; monthlyAdoption: number | null; pendingInvites: number | null };

/** 시트 사용률 = 응답의 monthly_adoption_rate, 없으면 MAU ÷ 시트. 시트 수를 모르면 null (집계 대기). */
export function seatMetrics(s: SummaryLike): { utilization: number | null; unused: number | null } {
  if (s.monthlyAdoption != null) {
    return { utilization: s.monthlyAdoption, unused: s.assignedSeats != null ? Math.max(0, s.assignedSeats - s.mau) : null };
  }
  if (s.assignedSeats != null && s.assignedSeats > 0) {
    return { utilization: Math.min(1, s.mau / s.assignedSeats), unused: Math.max(0, s.assignedSeats - s.mau) };
  }
  return { utilization: null, unused: null };
}

/** 비중(0~1) 목록. 합이 0이면 빈 배열. */
export function shares<T extends { value: number }>(rows: T[]): (T & { share: number })[] {
  const total = rows.reduce((a, r) => a + r.value, 0);
  return total > 0 ? rows.map((r) => ({ ...r, share: r.value / total })) : [];
}
