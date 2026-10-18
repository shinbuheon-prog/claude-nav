"use client";

import { useActionState, useState, useTransition } from "react";
import { approveDeletionAction, cancelOffboardingAction, confirmExportAction, startOffboardingAction, type ActionResult } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function StartOffboardingForm({ tenants, today }: { tenants: { id: string; name: string }[]; today: string }) {
  const [r, action, pending] = useActionState(startOffboardingAction, null as ActionResult | null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-sm">
      <select name="tenantId" className="rounded border bg-background px-2 py-1.5" required defaultValue="">
        <option value="" disabled>테넌트 선택</option>
        {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <label className="flex items-center gap-1 text-muted-foreground">해지 통보일 <Input type="date" name="noticeDate" defaultValue={today} className="w-40" required /></label>
      <Button type="submit" size="sm" disabled={pending}>{pending ? "접수 중…" : "해지 통보 접수"}</Button>
      {r && <span className={r.ok ? "text-green-700" : "text-destructive"}>{r.message}</span>}
    </form>
  );
}

function ActionButton({ label, confirm, run, disabled, variant }: { label: string; confirm?: string; run: () => Promise<ActionResult>; disabled?: boolean; variant?: "outline" | "destructive" }) {
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<ActionResult | null>(null);
  return (
    <span className="flex items-center gap-2">
      <Button type="button" size="sm" variant={variant ?? "outline"} disabled={busy || disabled} onClick={() => { if (confirm && !window.confirm(confirm)) return; start(async () => setMsg(await run())); }}>{busy ? "처리 중…" : label}</Button>
      {msg && <span className={msg.ok ? "text-green-700" : "text-destructive"}>{msg.message}</span>}
    </span>
  );
}

export const ConfirmExportButton = ({ id }: { id: string }) => <ActionButton label="고객 수령 확인" run={() => confirmExportAction(id)} />;
export const ApproveButton = ({ id, disabled }: { id: string; disabled: boolean }) => (
  <ActionButton label="삭제 승인" variant="destructive" disabled={disabled} confirm="이 테넌트의 모든 데이터를 삭제합니다. 되돌릴 수 없습니다. 승인할까요?" run={() => approveDeletionAction(id)} />
);
export const CancelButton = ({ tenantId }: { tenantId: string }) => <ActionButton label="오프보딩 취소" confirm="오프보딩을 취소하고 테넌트를 다시 활성화합니다." run={() => cancelOffboardingAction(tenantId)} />;
