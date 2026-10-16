"use client";

import { useActionState, useState, useTransition } from "react";
import { bulkApproveAction, decomposeAction, importOfficialAction, importQa76Action, ingestPathAction, uploadAction, type ActionResult } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const QA76_DEFAULT = "C:\\Users\\shin.buheon\\Desktop\\10_Claude영업\\02_템플릿·스킬에셋\\근거자료\\고객QA_76문항_답변매핑_2026.08.21.md";

function Msg({ r }: { r: ActionResult | null }) {
  if (!r) return null;
  return <p className={`text-sm ${r.ok ? "text-green-700" : "text-destructive"}`}>{r.message}</p>;
}

export function IngestForms() {
  const [r1, a1, p1] = useActionState(importQa76Action, null);
  const [r2, a2, p2] = useActionState(ingestPathAction, null);
  const [r3, a3, p3] = useActionState(uploadAction, null);
  const [r4, a4, p4] = useActionState(importOfficialAction, null);
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">① 76문항 매핑 직접 들여오기 (R2-15) · 공식 근거 인덱스 (F1-33)</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <form action={a1} className="space-y-2">
            <Input name="path" defaultValue={QA76_DEFAULT} />
            <Button type="submit" disabled={p1} size="sm">{p1 ? "처리 중…" : "Q&A 들여오기"}</Button>
            <Msg r={r1} />
          </form>
          <form action={a4} className="space-y-2 border-t pt-2">
            <input type="hidden" name="path" value={QA76_DEFAULT} />
            <Button type="submit" disabled={p4} size="sm" variant="secondary">{p4 ? "처리 중…" : "공식 근거 인덱스 25건 등록"}</Button>
            <Msg r={r4} />
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">② 로컬 경로 등록 (pdf·pptx·docx·md·txt)</CardTitle></CardHeader>
        <CardContent>
          <form action={a2} className="space-y-2">
            <Input name="path" placeholder="C:\\...\\파일.pdf" />
            <Button type="submit" disabled={p2} size="sm">{p2 ? "파싱 중…" : "등록·파싱"}</Button>
            <Msg r={r2} />
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">③ 파일 업로드</CardTitle></CardHeader>
        <CardContent>
          <form action={a3} className="space-y-2">
            <Input type="file" name="file" accept=".pdf,.pptx,.docx,.md,.txt" />
            <Button type="submit" disabled={p3} size="sm">{p3 ? "파싱 중…" : "업로드·파싱"}</Button>
            <Msg r={r3} />
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export function AssetRowActions({ assetId, status, pending, aiReady }: { assetId: string; status: string; pending: number; aiReady: boolean }) {
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-1">
        {status === "parsed" && (
          <Button size="sm" variant="outline" disabled={!aiReady || busy} title={aiReady ? "" : "API 키 필요"} onClick={() => start(async () => setMsg(await decomposeAction(assetId)))}>
            {busy ? "분해 중…" : "AI 분해"}
          </Button>
        )}
        {pending > 0 && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => start(async () => setMsg(await bulkApproveAction(assetId)))}>
            플래그 없는 건 일괄 승인
          </Button>
        )}
      </div>
      <Msg r={msg} />
    </div>
  );
}
