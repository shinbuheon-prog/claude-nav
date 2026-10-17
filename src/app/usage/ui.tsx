"use client";

import { useActionState, useState, useTransition } from "react";
import { collectNowAction, createTenantAction, registerKeyAction, revokeKeyAction, setGroupNameAction, type ActionResult } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function Msg({ r }: { r: ActionResult | null }) {
  if (!r) return null;
  return <p className={`text-xs ${r.ok ? "text-green-700" : "text-destructive"}`}>{r.message}</p>;
}

export function CreateTenantForm() {
  const [r, act, pending] = useActionState(createTenantAction, null);
  return (
    <form action={act} className="flex flex-wrap items-end gap-2 text-xs">
      <label>고객사(테넌트) 이름<Input name="name" placeholder="예: ○○사" className="mt-0.5 w-48" /></label>
      <label>시트 수<Input name="seats" type="number" min={1} defaultValue={50} className="mt-0.5 w-24" /></label>
      <label>플랜
        <select name="plan" defaultValue="enterprise" className="mt-0.5 block rounded border bg-background px-2 py-2">
          <option value="enterprise">Enterprise</option><option value="team">Team</option><option value="bedrock">Bedrock</option>
        </select>
      </label>
      <Button type="submit" size="sm" disabled={pending}>{pending ? "만드는 중…" : "테넌트 만들기"}</Button>
      <Msg r={r} />
    </form>
  );
}

/** 키 등록·수집·폐기. 키 본문은 서버에 보내진 뒤 화면에서 지워지고, 다시 보여 주지 않는다 (F3-68). */
export function KeyPanel({ tenantId, status, last4, hasKey }: { tenantId: string; status: string | null; last4: string | null; hasKey: boolean }) {
  const [r, act, pending] = useActionState(registerKeyAction, null);
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="space-y-2 text-xs">
      <form action={act} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tenantId" value={tenantId} />
        <label>Analytics API 키 (read:analytics){" "}
          <Input name="key" type="password" autoComplete="off" placeholder={hasKey ? `등록됨 …${last4 ?? ""} — 바꾸려면 새 키 입력` : "고객사 Primary owner가 발급한 키"} className="mt-0.5 w-72" />
        </label>
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>{pending ? "검증 중…" : "검증 후 등록"}</Button>
        {hasKey && status !== "revoked" && (
          <>
            <Button type="button" size="sm" disabled={busy} onClick={() => start(async () => setMsg(await collectNowAction(tenantId)))}>{busy ? "수집 중… (1분쯤)" : "지금 수집"}</Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => start(async () => setMsg(await revokeKeyAction(tenantId)))}>키 폐기</Button>
          </>
        )}
      </form>
      <Msg r={r} />
      <Msg r={msg} />
    </div>
  );
}

export function GroupNames({ tenantId, groups }: { tenantId: string; groups: { id: string; label: string; custom: boolean }[] }) {
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  if (!groups.length) return null;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground">부서(RBAC 그룹) 표시 이름 매핑 {groups.length}건</summary>
      <div className="mt-1 space-y-1">
        {groups.map((g) => (
          <form key={g.id} className="flex items-center gap-2" action={(fd) => start(async () => setMsg(await setGroupNameAction(tenantId, g.id, String(fd.get("name") ?? ""))))}>
            <code className="w-52 truncate text-muted-foreground" title={g.id}>{g.id}</code>
            <Input name="name" defaultValue={g.custom ? g.label : ""} placeholder="표시 이름 (비우면 지움)" className="h-7 w-48" />
            <Button type="submit" size="sm" variant="outline" disabled={busy}>저장</Button>
          </form>
        ))}
        <Msg r={msg} />
      </div>
    </details>
  );
}
