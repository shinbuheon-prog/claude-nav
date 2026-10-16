"use client";

import { useActionState, useState, useTransition } from "react";
import { askAction, verdictAction, type ActionResult, type AskState } from "../actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const STAGE_LABEL: Record<string, string> = { cached: "캐시", faq_direct: "FAQ 직반환", generated: "AI 생성", unanswerable: "미해결", error: "오류" };

export function AskPanel({ recent }: { recent: { id: string; question: string; stage: string | null; verdict: string | null; createdAt: string }[] }) {
  const [state, act, pending] = useActionState<AskState, FormData>(askAction, null);
  const r = state?.result;
  return (
    <div className="grid gap-4 md:grid-cols-[1fr_300px]">
      <div className="space-y-4">
        <form action={act} className="space-y-2">
          <Textarea name="question" rows={3} placeholder="예: 감사 로그는 Team 플랜에도 있나요?" />
          <Button type="submit" size="sm" disabled={pending}>{pending ? "답변 중…" : "질문"}</Button>
          {state?.error && <p className="text-sm text-destructive">{state.error}</p>}
        </form>
        {r && <Result r={r} />}
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">최근 질문</CardTitle></CardHeader>
        <CardContent className="space-y-1 text-xs">
          {recent.map((x) => (
            <div key={x.id} className="flex items-start justify-between gap-2 border-b py-1 last:border-0">
              <span className="truncate">{x.question}</span>
              <span className="shrink-0 text-muted-foreground">{STAGE_LABEL[x.stage ?? ""] ?? x.stage} {x.verdict ? `· ${x.verdict}` : ""}</span>
            </div>
          ))}
          {recent.length === 0 && <p className="text-muted-foreground">아직 없음</p>}
        </CardContent>
      </Card>
    </div>
  );
}

function Result({ r }: { r: NonNullable<AskState>["result"] & object }) {
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [note, setNote] = useState("");
  const [busy, start] = useTransition();
  const ok = r.stage === "faq_direct" || r.stage === "generated" || r.stage === "cached";
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center gap-2 space-y-0 pb-2">
        <Badge variant={ok ? "default" : "destructive"}>{STAGE_LABEL[r.stage]}</Badge>
        <span className="text-xs text-muted-foreground">토큰 {r.tokensIn}/{r.tokensOut} · ${r.usd.toFixed(4)} {r.reason ? `· 사유 ${r.reason}` : ""}</span>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="whitespace-pre-wrap">{r.answer}</p>
        {r.notice && <p className="text-xs text-amber-700">{r.notice}</p>}
        {r.citations.length > 0 && (
          <div className="rounded border p-2 text-xs">
            <div className="mb-1 font-medium">출처</div>
            {r.citations.map((c) => (
              <div key={c.n} className="py-0.5">
                [{c.n}] {c.title} <span className="text-muted-foreground">· {c.filename ?? "—"} p.{c.pageNo ?? "—"} · 시효 {c.validFrom ?? "—"}</span>
                {c.officialRefs.length > 0 && (
                  <div className="ml-4 text-muted-foreground">
                    공식: {c.officialRefs.map((o) => <a key={o.code} className="underline mr-2" href={o.url} target="_blank" rel="noreferrer">{o.code} {o.title}</a>)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t pt-2">
          <span className="text-xs text-muted-foreground">사람 판정 (F1-35):</span>
          {(["correct", "incorrect", "hold"] as const).map((v) => (
            <Button key={v} size="sm" variant="outline" disabled={busy} onClick={() => start(async () => setMsg(await verdictAction(r.inquiryId, v, note)))}>
              {v === "correct" ? "O 정답" : v === "incorrect" ? "X 오답" : "보류"}
            </Button>
          ))}
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="메모" className="rounded border bg-background px-2 py-1 text-xs" />
          {msg && <span className={`text-xs ${msg.ok ? "text-green-700" : "text-destructive"}`}>{msg.message}</span>}
        </div>
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">디버그: 후보 {r.candidates.length}건 (점수 = 제목 0.5 + 토큰 0.3 + 시효 0.2)</summary>
          <table className="mt-1 w-full">
            <thead className="text-left text-muted-foreground"><tr><th>#</th><th>제목</th><th>점수</th><th>제목유사</th><th>토큰</th><th>시효</th></tr></thead>
            <tbody>
              {r.candidates.map((c, i) => (
                <tr key={c.contentId} className="border-t"><td>{i + 1}</td><td className="truncate max-w-[360px]">{c.title}</td><td>{c.score}</td><td>{c.simTitle}</td><td>{c.tokenRatio}</td><td>{c.recency}</td></tr>
              ))}
            </tbody>
          </table>
        </details>
      </CardContent>
    </Card>
  );
}
