"use client";

import { useActionState, useState, useTransition } from "react";
import { addMaskEntityAction, retireMaskEntityAction, type ActionResult } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function AddEntityForm() {
  const [r, action, pending] = useActionState(addMaskEntityAction, null as ActionResult | null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <Input name="name" placeholder="고객사명(2자 이상)" className="max-w-xs" required />
      <Input name="note" placeholder="메모(선택)" className="max-w-xs" />
      <Button type="submit" size="sm" disabled={pending}>{pending ? "추가 중…" : "추가"}</Button>
      {r && <span className={`text-sm ${r.ok ? "text-green-700" : "text-destructive"}`}>{r.message}</span>}
    </form>
  );
}

export function RetireButton({ id }: { id: string }) {
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => start(async () => setMsg((await retireMaskEntityAction(id)).message))}>퇴역</Button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}
