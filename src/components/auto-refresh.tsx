"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** 작업이 진행 중인 동안 서버 컴포넌트를 주기적으로 다시 읽는다. */
export function AutoRefresh({ active, everyMs = 3000 }: { active: boolean; everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), everyMs);
    return () => clearInterval(t);
  }, [active, everyMs, router]);
  return null;
}
