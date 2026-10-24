import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { getSession } from "@/lib/auth";
import { logoutAction } from "./login/actions";

export const metadata: Metadata = {
  title: "Claude 도입 네비게이터",
  description: "Claude Enterprise 도입지원 — 확정 지식층 위의 문의창구·FAQ·사용량",
};

const NAV = [
  ["/", "홈"],
  ["/assets", "자산 (Bronze)"],
  ["/review", "검수 큐 (Silver)"],
  ["/contents", "공용 FAQ (Gold)"],
  ["/ask", "문의 테스트 (F1)"],
  ["/unresolved", "미해결 질문"],
  ["/insights", "지식 자산 현황"],
  ["/usage", "사용량 (F3)"],
  ["/masking", "마스킹 사전"],
  ["/offboarding", "오프보딩"],
  ["/tenants", "테넌트 설정"],
  ["/app", "고객 화면"],
] as const;

const ROLE_LABEL = { cm_operator: "CM 운영자", tenant_admin: "고객사 관리자", member: "임직원" } as const;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // 세션이 없으면(로그인 화면) 사용자 표시를 생략한다. 공급자 설정 오류도 화면을 막지 않는다
  const session = await getSession().catch(() => null);
  return (
    <html lang="ko">
      <body className="min-h-screen bg-background text-foreground antialiased">
        <header className="border-b">
          <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
            <span className="font-semibold">
              Claude 도입 네비게이터 <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">v0</span>
            </span>
            {session?.role === "cm_operator" && (
              <nav className="flex gap-4 text-sm">
                {NAV.map(([href, label]) => (
                  <Link key={href} href={href} className="text-muted-foreground hover:text-foreground">
                    {label}
                  </Link>
                ))}
              </nav>
            )}
            {session && (
              <form action={logoutAction} className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                <span title={session.email}>{ROLE_LABEL[session.role]}{session.tenantId ? ` · ${session.tenantId.slice(0, 8)}` : ""}</span>
                <button type="submit" className="rounded border px-2 py-1 hover:bg-muted">로그아웃</button>
              </form>
            )}
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
