import { definePublicPage } from "@/lib/auth/guard";
import { getProvider } from "@/lib/auth";
import { db } from "@/lib/tenancy";
import { DevLoginForm } from "./ui";

export const dynamic = "force-dynamic";

async function LoginPageImpl() {
  let provider: string;
  try {
    provider = getProvider().name;
  } catch {
    provider = "unconfigured";
  }
  const tenants = provider === "dev" ? await db.tenant.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true } }) : [];
  return (
    <div className="mx-auto max-w-sm space-y-4 py-12">
      <div>
        <h1 className="text-xl font-semibold">로그인</h1>
        <p className="text-sm text-muted-foreground">Claude 도입 네비게이터 운영자 콘솔</p>
      </div>
      {provider === "dev" && (
        <>
          <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">개발용 로그인입니다. 운영 환경에서는 사용할 수 없고, 세션은 서명된 쿠키로만 유지됩니다.</p>
          <DevLoginForm tenants={tenants} />
        </>
      )}
      {provider === "cognito" && <p className="text-sm text-muted-foreground">Cognito 로그인 화면으로 연결됩니다. (로그인 흐름은 Cognito 풀 구성 후 연결 — 아직 미구현)</p>}
      {provider === "unconfigured" && <p className="text-sm text-destructive">인증 공급자가 설정되지 않았습니다. 관리자에게 문의하세요.</p>}
    </div>
  );
}

export default definePublicPage("/login", LoginPageImpl);
