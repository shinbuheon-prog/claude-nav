export { cn } from "cn"

/** 화면 표시용 서울 시각 "YYYY-MM-DD HH:mm". 저장은 UTC, 표시만 KST로 바꾼다. */
export function kstStamp(d: Date | string): string {
  return new Date(new Date(d).getTime() + 9 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
}
