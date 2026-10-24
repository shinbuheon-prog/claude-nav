"use client";

import { useActionState, useState, useTransition } from "react";
import { adoptDocCandidatesAction, assignPlanAction, bulkApproveAction, checkDocsAction, ignoreDocCandidateAction, decomposeAction, importOfficialAction, importQa76Action, ingestPathAction, uploadAction, type ActionResult } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const QA76_DEFAULT = "C:\\Users\\shin.buheon\\Desktop\\10_Claude영업\\02_템플릿·스킬에셋\\근거자료\\고객QA_76문항_답변매핑_2026.08.21.md";

function Msg({ r }: { r: ActionResult | null }) {
  if (!r) return null;
  return <p className={`text-sm ${r.ok ? "text-green-700" : "text-destructive"}`}>{r.message}</p>;
}

export function IngestForms({ localIngest }: { localIngest: boolean }) {
  const [r1, a1, p1] = useActionState(importQa76Action, null);
  const [r2, a2, p2] = useActionState(ingestPathAction, null);
  const [r3, a3, p3] = useActionState(uploadAction, null);
  const [r4, a4, p4] = useActionState(importOfficialAction, null);
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {localIngest ? (
        <>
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
        </>
      ) : (
        <Card className="md:col-span-2">
        <CardHeader className="pb-2"><CardTitle className="text-sm">로컬 경로 입력은 꺼져 있습니다</CardTitle></CardHeader>
        <CardContent className="text-xs text-muted-foreground">
          서버 파일을 경로로 읽는 들여오기(76문항 매핑·공식 근거 인덱스·로컬 경로 등록)는 개발 환경에서 <code>ENABLE_LOCAL_PATH_INGEST=1</code>일 때만 켜집니다. 운영에서는 항상 꺼져 있고 업로드만 쓸 수 있습니다.
        </CardContent>
      </Card>
      )}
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

export function AssetRowActions({ assetId, status, pending, bulk, unspecified, aiReady, decomposing }: { assetId: string; status: string; pending: number; bulk: number; unspecified: number; aiReady: boolean; decomposing: boolean }) {
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const [plan, setPlan] = useState("enterprise");
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-1">
        {status === "parsed" && (
          <Button size="sm" variant="outline" disabled={!aiReady || busy || decomposing} title={aiReady ? "" : "API 키 필요"} onClick={() => start(async () => setMsg(await decomposeAction(assetId)))}>
            {busy ? "등록 중…" : decomposing ? "분해 대기·진행 중" : "AI 분해"}
          </Button>
        )}
        {bulk > 0 && (
          <Button size="sm" variant="secondary" disabled={busy} title="확정된 즉답이고 시효·마스킹 플래그, 검수 메모, 미확정 문구가 없는 건만 올립니다" onClick={() => start(async () => setMsg(await bulkApproveAction(assetId)))}>
            {busy ? "승인 중…" : `일괄 승인 (${bulk}건)`}
          </Button>
        )}
      </div>
      {unspecified > 0 && (
        <div className="flex items-center gap-1 text-xs" title="본문에 플랜이 적혀 있지 않은 대기 후보입니다. 운영자가 플랜을 정하면 일괄 승인 대상으로 넘어갈 수 있습니다 (RV-44)">
          <span className="text-muted-foreground">적용 플랜 미지정 {unspecified}건 →</span>
          <select value={plan} onChange={(e) => setPlan(e.target.value)} className="rounded border bg-background px-1 py-0.5">
            <option value="enterprise">Enterprise</option>
            <option value="team">Team</option>
            <option value="bedrock">Bedrock</option>
            <option value="all">전체 플랜</option>
          </select>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => start(async () => setMsg(await assignPlanAction(assetId, plan)))}>지정</Button>
        </div>
      )}
      {pending > 0 && (
        <a className="text-xs underline text-muted-foreground" href={`/review?asset=${assetId}${bulk > 0 && pending > bulk ? "&batch=check" : ""}`}>
          {pending > bulk ? `나머지 ${pending - bulk}건은 검수 큐에서 개별 확인` : "검수 큐에서 보기"}
        </a>
      )}
      <Msg r={msg} />
    </div>
  );
}

/** RV-42 "지금 확인": 건너뛰던 문서도 다시 시도한다. 호스트당 1초 간격이라 30초쯤 걸린다. */
export function CheckDocsButton() {
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => start(async () => setMsg(await checkDocsAction()))}>
        {busy ? "등록 중…" : "지금 확인"}
      </Button>
      <Msg r={msg} />
    </div>
  );
}

type CandRow = { id: string; title: string; url: string; section: string; suggested: boolean; reason: string };

/** 공식 문서 후보 채택(ADR-014 ①). 제안된 것은 미리 체크되어 있고, 사람이 고쳐서 일괄 채택한다. */
export function CandidateAdoption({ rows }: { rows: CandRow[] }) {
  const [sel, setSel] = useState<Set<string>>(() => new Set(rows.filter((r) => r.suggested).map((r) => r.id)));
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? rows : rows.slice(0, 20);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const run = (ids: string[]) => start(async () => setMsg(await adoptDocCandidatesAction(ids)));
  if (!rows.length) return null;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2 py-1">
        <Button type="button" size="sm" disabled={busy || sel.size === 0} onClick={() => run([...sel])}>{busy ? "채택 중…" : `선택 ${sel.size}건 채택`}</Button>
        <button type="button" className="underline text-muted-foreground" onClick={() => setSel(new Set(rows.filter((r) => r.suggested).map((r) => r.id)))}>제안만 선택</button>
        <button type="button" className="underline text-muted-foreground" onClick={() => setSel(new Set())}>선택 해제</button>
        <Msg r={msg} />
      </div>
      {shown.map((c) => (
        <div key={c.id} className="flex items-center justify-between gap-2 border-t py-0.5">
          <label className="flex min-w-0 items-center gap-2">
            <input type="checkbox" checked={sel.has(c.id)} onChange={() => toggle(c.id)} />
            <span className="truncate"><a className="underline" href={c.url} target="_blank" rel="noreferrer">{c.title}</a> <span className="text-muted-foreground">· {c.section}</span></span>
            {c.suggested ? <span className="shrink-0 rounded bg-secondary px-1 text-[10px]" title={c.reason}>제안</span> : <span className="shrink-0 text-[10px] text-muted-foreground" title={c.reason}>-</span>}
          </label>
          <span className="flex shrink-0 gap-2">
            <button type="button" className="underline" disabled={busy} onClick={() => run([c.id])}>채택</button>
            <IgnoreCandidateButton id={c.id} />
          </span>
        </div>
      ))}
      {rows.length > shown.length && <button type="button" className="underline text-muted-foreground" onClick={() => setShowAll(true)}>외 {rows.length - shown.length}건 더 보기</button>}
    </div>
  );
}

export function IgnoreCandidateButton({ id }: { id: string }) {
  const [busy, start] = useTransition();
  return (
    <button type="button" className="shrink-0 underline text-muted-foreground" disabled={busy} onClick={() => start(async () => { await ignoreDocCandidateAction(id); })}>
      무시
    </button>
  );
}
