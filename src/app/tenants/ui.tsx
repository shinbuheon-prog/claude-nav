"use client";

import { useActionState } from "react";
import { setTenantAiLimitAction, setTenantEngineAction, type ActionResult } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const Msg = ({ r }: { r: ActionResult | null }) => (r ? <span className={r.ok ? "text-green-700" : "text-destructive"}>{r.message}</span> : null);

export function EngineForm({ tenantId, current }: { tenantId: string; current: string }) {
  const [r, act, pending] = useActionState(setTenantEngineAction, null as ActionResult | null);
  return (
    <form action={act} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="tenantId" value={tenantId} />
      <select name="engine" defaultValue={["own", "storm", "fake"].includes(current) ? current : "own"} className="rounded border bg-background px-2 py-1.5">
        <option value="own">own — 자체 엔진 (기본)</option>
        <option value="storm">storm — STORM (어댑터 전엔 확인 필요로만 답함)</option>
        {process.env.NODE_ENV !== "production" && <option value="fake">fake — 시험용</option>}
      </select>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>{pending ? "저장 중…" : "엔진 변경"}</Button>
      <Msg r={r} />
    </form>
  );
}

export function LimitForm({ tenantId, currentUsd }: { tenantId: string; currentUsd: number }) {
  const [r, act, pending] = useActionState(setTenantAiLimitAction, null as ActionResult | null);
  return (
    <form action={act} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="tenantId" value={tenantId} />
      <label className="flex items-center gap-1">USD <Input name="usd" type="number" min={1} step={1} defaultValue={Math.round(currentUsd)} className="w-28" /></label>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>{pending ? "저장 중…" : "상한 변경"}</Button>
      <Msg r={r} />
    </form>
  );
}
