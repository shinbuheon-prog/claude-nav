"use client";

import { useActionState, useState } from "react";
import { devLoginAction, type LoginResult } from "./actions";
import { Button } from "@/components/ui/button";

/** 개발용 로그인 폼. 운영(Cognito)에서는 이 폼이 아니라 Cognito 로그인 화면을 쓴다. */
export function DevLoginForm({ tenants }: { tenants: { id: string; name: string }[] }) {
  const [state, act, pending] = useActionState<LoginResult, FormData>(devLoginAction, null);
  const [role, setRole] = useState("cm_operator");
  return (
    <form action={act} className="space-y-3 text-sm">
      <label className="block">
        <span className="text-xs text-muted-foreground">역할</span>
        <select name="role" value={role} onChange={(e) => setRole(e.target.value)} className="mt-0.5 block w-full rounded border bg-background px-2 py-2">
          <option value="cm_operator">CM 운영자</option>
          <option value="tenant_admin">고객사 관리자 (테넌트 선택)</option>
          <option value="member">임직원 (테넌트 선택)</option>
        </select>
      </label>
      {role !== "cm_operator" && (
        <label className="block">
          <span className="text-xs text-muted-foreground">테넌트</span>
          <select name="tenantId" className="mt-0.5 block w-full rounded border bg-background px-2 py-2">
            {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {tenants.length === 0 && <span className="text-xs text-destructive">테넌트가 없습니다. 먼저 운영자로 로그인해 만드세요.</span>}
        </label>
      )}
      <Button type="submit" disabled={pending} className="w-full">{pending ? "로그인 중…" : "개발용 로그인"}</Button>
      {state && !state.ok && <p className="text-xs text-destructive">{state.message}</p>}
    </form>
  );
}
