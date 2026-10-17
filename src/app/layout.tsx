import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Claude 도입 네비게이터 · v0 운영자 콘솔",
  description: "F6 자산화 파이프라인 — 내부 PoC",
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
] as const;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body className="min-h-screen bg-background text-foreground antialiased">
        <header className="border-b">
          <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
            <span className="font-semibold">
              Claude 도입 네비게이터 <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">v0 · cm_operator</span>
            </span>
            <nav className="flex gap-4 text-sm">
              {NAV.map(([href, label]) => (
                <Link key={href} href={href} className="text-muted-foreground hover:text-foreground">
                  {label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
