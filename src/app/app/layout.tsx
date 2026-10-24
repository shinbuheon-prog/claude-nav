import Link from "next/link";
import { getSession } from "@/lib/auth";
import { translator } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/server";

/**
 * 고객 화면(/app) 공통 틀 (S3-3). 임직원·관리자가 쓰는 화면이라 운영 콘솔 메뉴를 보이지 않고, 역할에 따라 "관리"만 더한다.
 * DB를 읽지 않는다(레이아웃은 테넌트 컨텍스트 밖) — 테넌트 이름 같은 것은 각 페이지가 읽는다.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [session, locale] = await Promise.all([getSession().catch(() => null), getLocale()]);
  const t = translator(locale);
  const role = session?.role;
  return (
    <div className="space-y-5">
      <nav className="flex flex-wrap items-center gap-4 border-b pb-3 text-sm">
        <Link href="/app" className="font-medium hover:underline">{t("nav.ask")}</Link>
        <Link href="/app/faq" className="text-muted-foreground hover:text-foreground">{t("nav.faq")}</Link>
        {(role === "tenant_admin" || role === "cm_operator") && <Link href="/app/admin" className="text-muted-foreground hover:text-foreground">{t("nav.admin")}</Link>}
        {role === "cm_operator" && <Link href="/" className="ml-auto text-xs text-muted-foreground hover:text-foreground">← {t("nav.operator")}</Link>}
      </nav>
      {children}
    </div>
  );
}
