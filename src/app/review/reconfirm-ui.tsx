"use client";

import { Fragment, useState, useTransition } from "react";
import { clearReconfirmAction, startRevisionAction, type ActionResult } from "../actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { kstStamp } from "@/lib/utils";

export type GroupView = {
  changeId: string; docCode: string | null; docTitle: string; docUrl: string; detectedAt: string;
  addedLines: number; removedLines: number; numberChanges: { added: string[]; removed: string[] }; diffText: string;
  contents: { reconfirmId: string; contentId: string; title: string; revisionPending: boolean }[];
};

/** diff 한 줄을 그리되, 숫자 변경으로 잡힌 토큰은 표시 강조한다 (RV-41). */
function DiffLine({ line, hot }: { line: string; hot: Set<string> }) {
  if (line === "@@") return <div className="text-center text-muted-foreground">⋯</div>;
  const op = line[0];
  const text = line.slice(2);
  const cls = op === "+" ? "bg-green-50 text-green-900" : op === "-" ? "bg-red-50 text-red-900" : "text-muted-foreground";
  const parts = text.split(/(\$?\d[\d,]*(?:\.\d+)?%?)/g);
  return (
    <div className={`whitespace-pre-wrap break-words px-2 ${cls}`}>
      <span className="mr-1 select-none">{op}</span>
      {parts.map((p, i) => (hot.has(p) && op !== " " ? <mark key={i} className="rounded bg-yellow-200 px-0.5 font-semibold text-black">{p}</mark> : <Fragment key={i}>{p}</Fragment>))}
    </div>
  );
}

export function ReconfirmGroupCard({ g }: { g: GroupView }) {
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [busy, start] = useTransition();
  const hot = new Set([...g.numberChanges.added, ...g.numberChanges.removed]);
  const open = g.contents.filter((c) => !done.has(c.reconfirmId));
  const toggle = (id: string) => setChecked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  if (open.length === 0) return <Card className="opacity-60"><CardContent className="py-3 text-sm">{g.docCode ?? g.docTitle} 변경 — 모두 처리했습니다.</CardContent></Card>;

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center gap-2 space-y-0 pb-2 text-xs">
        <Badge variant="destructive">{g.docCode ?? "—"} 원문 변경</Badge>
        <a className="underline" href={g.docUrl} target="_blank" rel="noreferrer">{g.docTitle}</a>
        <span className="text-muted-foreground">감지 {kstStamp(g.detectedAt)} · +{g.addedLines} / -{g.removedLines}줄 · 인용 FAQ {g.contents.length}건</span>
        {(g.numberChanges.added.length > 0 || g.numberChanges.removed.length > 0) && (
          <Badge variant="secondary">숫자 변경 {g.numberChanges.removed.join(", ") || "—"} → {g.numberChanges.added.join(", ") || "—"}</Badge>
        )}
      </CardHeader>
      <CardContent className="grid gap-3 md:grid-cols-[1fr_340px]">
        <div className="max-h-80 overflow-auto rounded border bg-background py-1 font-mono text-xs leading-5">
          {g.diffText ? g.diffText.split("\n").map((l, i) => <DiffLine key={i} line={l} hot={hot} />) : <p className="px-2 text-muted-foreground">줄 단위 차이를 만들지 못했습니다. 원문 링크로 직접 확인하세요.</p>}
        </div>
        <div className="space-y-2 text-sm">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>이 문서를 인용한 FAQ (체크한 것만 해소)</span>
            <button type="button" className="underline" onClick={() => setChecked(new Set(open.map((c) => c.reconfirmId)))}>전체 선택</button>
          </div>
          <div className="max-h-48 space-y-1 overflow-auto">
            {open.map((c) => (
              <div key={c.reconfirmId} className="flex items-start gap-2 text-xs">
                <input type="checkbox" className="mt-0.5" checked={checked.has(c.reconfirmId)} onChange={() => toggle(c.reconfirmId)} />
                <span className="flex-1">{c.title}</span>
                <button
                  type="button"
                  className="shrink-0 underline disabled:no-underline disabled:opacity-50"
                  disabled={busy || c.revisionPending}
                  title="본문을 덮어쓰지 않고 개정 후보를 만든 뒤 승인하면 이전 FAQ는 폐기·연결됩니다 (RV-55)"
                  onClick={() => start(async () => setMsg(await startRevisionAction(c.contentId)))}
                >
                  {c.revisionPending ? "개정 중" : "내용 수정 필요"}
                </button>
              </div>
            ))}
          </div>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="해소 메모 (선택)" className="w-full rounded border bg-background px-2 py-1 text-xs" />
          <Button
            size="sm"
            disabled={busy || checked.size === 0}
            onClick={() => start(async () => {
              const ids = [...checked];
              const r = await clearReconfirmAction(ids, note);
              setMsg(r);
              if (r.ok) { setDone((d) => new Set([...d, ...ids])); setChecked(new Set()); }
            })}
          >
            {busy ? "처리 중…" : `영향 없음으로 해소 (${checked.size}건)`}
          </Button>
          {msg && <p className={`text-xs ${msg.ok ? "text-green-700" : "text-destructive"}`}>{msg.message}</p>}
        </div>
      </CardContent>
    </Card>
  );
}
