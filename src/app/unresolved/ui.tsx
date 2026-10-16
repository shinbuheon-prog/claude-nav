"use client";

import { useActionState } from "react";
import { resolveAction, type ActionResult } from "../actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

const CATEGORIES = ["계약구조", "지원", "기능", "보안", "이관", "시트", "과금", "청구"];

export function ResolveCard({ inquiry: q, faqs }: { inquiry: { id: string; question: string; stage: string | null; createdAt: string; candidates: { title: string; score: number }[] }; faqs: { id: string; title: string }[] }) {
  const [res, act, pending] = useActionState<ActionResult | null, FormData>(resolveAction, null);
  if (res?.ok) return <Card className="opacity-60"><CardContent className="py-3 text-sm">{res.message} — {q.question.slice(0, 60)}</CardContent></Card>;
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center gap-2 space-y-0 pb-2 text-xs">
        <Badge variant="outline">{q.stage ?? "—"}</Badge>
        <span className="text-muted-foreground">{q.createdAt}</span>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="font-medium">{q.question}</p>
        {q.candidates.length > 0 && <p className="text-xs text-muted-foreground">당시 후보: {q.candidates.map((c) => `${c.title.slice(0, 30)}(${c.score})`).join(" · ")}</p>}
        <div className="grid gap-3 md:grid-cols-3">
          <form action={act} className="space-y-2 rounded border p-2 text-sm">
            <input type="hidden" name="inquiryId" value={q.id} /><input type="hidden" name="action" value="to_candidate" />
            <div className="text-xs font-medium">① 답 작성 → 검수 큐</div>
            <Textarea name="answer" rows={4} placeholder="출처가 있는 답만 씁니다. 검수 단계에서 출처 파일을 붙입니다." />
            <select name="category" className="w-full rounded border bg-background px-2 py-1 text-xs">{CATEGORIES.map((k) => <option key={k}>{k}</option>)}</select>
            <Button size="sm" type="submit" disabled={pending}>보내기</Button>
          </form>
          <form action={act} className="space-y-2 rounded border p-2 text-sm">
            <input type="hidden" name="inquiryId" value={q.id} /><input type="hidden" name="action" value="link_existing" />
            <div className="text-xs font-medium">② 기존 FAQ에 연결</div>
            <select name="contentId" className="w-full rounded border bg-background px-2 py-1 text-xs" defaultValue="">
              <option value="">선택…</option>
              {faqs.map((f) => <option key={f.id} value={f.id}>{f.title.slice(0, 60)}</option>)}
            </select>
            <Button size="sm" type="submit" variant="secondary" disabled={pending}>연결</Button>
          </form>
          <form action={act} className="space-y-2 rounded border p-2 text-sm">
            <input type="hidden" name="inquiryId" value={q.id} /><input type="hidden" name="action" value="discard" />
            <div className="text-xs font-medium">③ 폐기</div>
            <input name="note" placeholder="사유 한 줄" className="w-full rounded border bg-background px-2 py-1 text-xs" />
            <Button size="sm" type="submit" variant="outline" disabled={pending}>폐기</Button>
          </form>
        </div>
        {res && !res.ok && <p className="text-xs text-destructive">{res.message}</p>}
      </CardContent>
    </Card>
  );
}
