import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** 사용량 화면 공용 위젯(F3). 운영자 /usage와 고객 관리자 /app/admin이 같이 쓴다. 순수 표시 컴포넌트라 DB를 읽지 않는다. */

export const pct = (v: number | null | undefined, pending = "집계 대기") => (v == null ? pending : `${Math.round(v * 100)}%`);
export const tok = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}K` : String(n));

export function Bar({ value }: { value: number | null }) {
  return <div className="h-2 w-full overflow-hidden rounded bg-muted"><div className="h-full bg-primary" style={{ width: `${Math.round((value ?? 0) * 100)}%` }} /></div>;
}

export function Tile({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <Card>
      <CardHeader className="pb-1"><CardTitle className="text-xs font-normal text-muted-foreground">{label}</CardTitle></CardHeader>
      <CardContent>
        <div className={`text-2xl font-semibold tabular-nums ${warn ? "text-destructive" : ""}`}>{value}</div>
        {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  );
}

export function Line({ points, label, fmt, pendingText = "집계 대기 — 2일치 이상 쌓이면 그려집니다.", provisionalText = "점선 = 잠정(수정될 수 있음)" }: { points: { v: number; provisional: boolean }[]; label: string; fmt: (n: number) => string; pendingText?: string; provisionalText?: string }) {
  if (points.length < 2) return <p className="text-xs text-muted-foreground">{pendingText}</p>;
  const w = 360, h = 64, max = Math.max(...points.map((p) => p.v), 1);
  const x = (i: number) => (i / (points.length - 1)) * (w - 8) + 4;
  const y = (v: number) => h - 6 - (v / max) * (h - 12);
  const firstProv = points.findIndex((p) => p.provisional);
  const solid = firstProv < 0 ? points : points.slice(0, firstProv + 1);
  const dashed = firstProv < 0 ? [] : points.slice(firstProv);
  const pts = (arr: typeof points, off: number) => arr.map((p, i) => `${x(i + off)},${y(p.v)}`).join(" ");
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-16 w-full max-w-lg" role="img" aria-label={label}>
        <polyline fill="none" stroke="currentColor" strokeWidth="2" points={pts(solid, 0)} />
        {dashed.length > 1 && <polyline fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" opacity="0.6" points={pts(dashed, Math.max(0, firstProv))} />}
      </svg>
      <p className="text-xs text-muted-foreground">최대 {fmt(max)}{firstProv >= 0 ? ` · ${provisionalText}` : ""}</p>
    </div>
  );
}
