"use client";

import { useActionState, useState, useTransition } from "react";
import { approveAction, mergeAction, rejectAction, type ActionResult } from "../actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

import { APPLIES_TO, ARTICLE_TYPES, ARTICLE_TYPE_LABEL, AUDIENCES, AUDIENCE_LABEL, PLAN_LABEL } from "@/lib/review/meta";

const CATEGORIES = ["계약구조", "지원", "기능", "보안", "이관", "시트", "과금", "청구"];

type Candidate = {
  id: string; question: string; answer: string; maskedAnswer: string; category: string; confidence: number;
  needsValidityTag: boolean; validityHints: string[]; maskHints: { type: string; value: string }[]; source: string; docDate: string;
  batch: "bulk" | "check" | "hold";
  articleType: string; audience: string; appliesTo: string[];
  meta: { qNums?: number[]; verdict?: string; draftBy?: string | null; reviewNote?: string | null; internalRefsRemoved?: string[]; auto?: { source: string; inquiryId: string; refs: { code: string | null; headingPath: string; url: string; docTitle: string }[] } } | null;
};

const BATCH_BADGE: Record<Candidate["batch"], { label: string; variant: "default" | "secondary" | "destructive" }> = {
  bulk: { label: "일괄 승인 대상", variant: "default" },
  check: { label: "개별 확인", variant: "secondary" },
  hold: { label: "보류·반려 권장", variant: "destructive" },
};

export function ReviewCard({ candidate: c, similar }: { candidate: Candidate; similar: { id: string; title: string; sim: number }[] }) {
  const [res, act, pending] = useActionState(approveAction, null);
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const [useMasked, setUseMasked] = useState(c.maskHints.length > 0);
  const done = res?.ok || msg?.ok;
  if (done) return <Card className="opacity-60"><CardContent className="py-3 text-sm">{(res ?? msg)?.message} — {c.question.slice(0, 60)}</CardContent></Card>;

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center gap-2 space-y-0 pb-2 text-xs">
        <Badge variant="outline">{c.source}</Badge>
        <Badge variant="secondary">신뢰도 {(c.confidence * 100).toFixed(0)}%</Badge>
        {c.needsValidityTag && <Badge variant="destructive">시효 정보</Badge>}
        {c.maskHints.length > 0 && <Badge variant="destructive">마스킹 후보 {c.maskHints.length}</Badge>}
        {c.docDate && <span className="text-muted-foreground">문서 날짜 {c.docDate}</span>}
        {c.meta?.qNums?.length ? <Badge variant="outline">원 문항 Q{c.meta.qNums.join(",")}{c.meta.verdict ? ` ${c.meta.verdict}` : ""}</Badge> : null}
        {c.meta?.auto ? <Badge title="문의창구가 공식 문서 발췌만 근거로 답한 질문(등급 D). 승인하면 공용 Gold가 되고 다음부터 직반환·A 등급 (ADR-014 ④)">문의창구 자동 후보 — 공식 문서 발췌</Badge> : c.meta?.draftBy && <Badge>질문 AI 초안 — 검수 필요</Badge>}
        <Badge variant={BATCH_BADGE[c.batch].variant}>{BATCH_BADGE[c.batch].label}</Badge>
      </CardHeader>
      <CardContent>
        <form action={act} className="grid gap-3 md:grid-cols-[1fr_280px]">
          <input type="hidden" name="id" value={c.id} />
          <div className="space-y-2">
            <label className="text-xs text-muted-foreground">질문 {c.question.startsWith("[질문 복원 필요]") && <span className="text-destructive">— 원문에 질문 문장이 없습니다. 답을 보고 고객 질문을 써 주세요.</span>}</label>
            <Textarea name="question" defaultValue={c.question} rows={2} />
            {c.meta?.auto?.refs?.length ? (
              <p className="text-xs text-muted-foreground">
                근거 공식 문서: {c.meta.auto.refs.map((r, i) => <a key={i} className="mr-2 underline" href={r.url} target="_blank" rel="noreferrer">{r.code ? `${r.code} ` : ""}{r.docTitle} › {r.headingPath.split(" > ").slice(-1)[0]}</a>)}
                — 승인 시 이 코드가 공식 근거 기본값이 됩니다
              </p>
            ) : null}
            {c.meta?.reviewNote && <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900">검수 메모: {c.meta.reviewNote}</p>}
            <label className="text-xs text-muted-foreground">답 {c.maskHints.length > 0 && (
              <button type="button" className="ml-2 underline" onClick={() => setUseMasked((v) => !v)}>{useMasked ? "원문 보기" : "마스킹본 보기"}</button>
            )}</label>
            <Textarea name="answer" key={useMasked ? "m" : "o"} defaultValue={useMasked ? c.maskedAnswer : c.answer} rows={7} />
            {c.maskHints.length > 0 && <p className="text-xs text-muted-foreground">마스킹 후보: {c.maskHints.map((h) => `${h.value}(${h.type})`).join(", ")}</p>}
            {c.validityHints.length > 0 && <p className="text-xs text-muted-foreground">시효 감지: {c.validityHints.join(" · ")}</p>}
            {c.meta?.internalRefsRemoved?.length ? <p className="text-xs text-muted-foreground">내부 문서 표기 정제됨: {c.meta.internalRefsRemoved.join(" · ")} (원문은 보존)</p> : null}
          </div>
          <div className="space-y-2 text-sm">
            <label className="block text-xs text-muted-foreground">카테고리</label>
            <select name="category" defaultValue={c.category} className="w-full rounded border bg-background px-2 py-1.5">
              {CATEGORIES.map((k) => <option key={k}>{k}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-muted-foreground">문서 유형</label>
                <select name="articleType" defaultValue={c.articleType} className="w-full rounded border bg-background px-2 py-1.5">
                  {ARTICLE_TYPES.map((k) => <option key={k} value={k}>{ARTICLE_TYPE_LABEL[k]}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs text-muted-foreground">대상</label>
                <select name="audience" defaultValue={c.audience} className="w-full rounded border bg-background px-2 py-1.5">
                  {AUDIENCES.map((k) => <option key={k} value={k}>{AUDIENCE_LABEL[k]}</option>)}
                </select>
              </div>
            </div>
            <fieldset>
              <legend className="text-xs text-muted-foreground">적용 플랜 {c.appliesTo.length === 0 && <span className="text-destructive">— 미지정 (제안값 없음)</span>}</legend>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {APPLIES_TO.map((p) => (
                  <label key={p} className="flex items-center gap-1"><input type="checkbox" name="appliesTo" value={p} defaultChecked={c.appliesTo.includes(p)} /> {PLAN_LABEL[p]}</label>
                ))}
              </div>
            </fieldset>
            <label className="block text-xs text-muted-foreground">valid_from {c.needsValidityTag ? "(필수)" : "(비우면 문서 날짜)"}</label>
            <Input type="date" name="validFrom" defaultValue={c.needsValidityTag ? c.docDate : ""} />
            <label className="flex items-center gap-2"><input type="checkbox" name="maskConfirmed" /> 마스킹 확인했음 (R1-5)</label>
            {c.needsValidityTag && <label className="flex items-center gap-2"><input type="checkbox" name="validityConfirmed" /> 시효 정보 확인했음 (R2-16)</label>}
            <div className="flex gap-2 pt-1">
              <Button type="submit" size="sm" disabled={pending || busy}>{pending ? "승인 중…" : "승인 → Gold"}</Button>
              <Button type="button" size="sm" variant="outline" disabled={pending || busy} onClick={() => start(async () => setMsg(await rejectAction(c.id)))}>반려</Button>
            </div>
            {similar.length > 0 && (
              <div className="rounded border p-2 text-xs">
                <div className="mb-1 text-muted-foreground">비슷한 기존 Q&A (R2-14)</div>
                {similar.map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-2 py-0.5">
                    <span className="truncate">{s.title} <span className="text-muted-foreground">({(s.sim * 100).toFixed(0)}%)</span></span>
                    <button type="button" className="shrink-0 underline" disabled={busy} onClick={() => start(async () => setMsg(await mergeAction(c.id, s.id)))}>병합</button>
                  </div>
                ))}
              </div>
            )}
            {(res && !res.ok) && <p className="text-destructive">{res.message}</p>}
            {(msg && !msg.ok) && <p className="text-destructive">{msg.message}</p>}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
