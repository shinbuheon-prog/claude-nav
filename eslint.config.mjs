import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 프로젝트 추가 (2026-10-16): 기획 덱 빌드 스크립트(CommonJS)와 Prisma 생성물은 앱 코드가 아니다
    "docs/**",
    "prisma/**",
    ".githooks/**",
    // 앱이 만든 작업 트리 복사본은 검사 대상이 아니다 (2026-10-18, 린트가 복사본까지 훑어 오류가 부풀었음)
    ".claude/**",
  ]),
  // ADR-007 (2026-10-18): 앱 코드는 console 대신 구조화 로거(src/lib/log.ts)를 쓴다 — 허용 필드만 남아 개인정보가 새지 않는다.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/log.ts"],
    rules: { "no-console": "error" },
  },
  // ADR-005 (2026-10-18): 원시 Prisma 클라이언트는 테넌트 세션 변수 없이 RLS를 우회·무력화할 수 있다.
  // 앱 코드는 `@/lib/tenancy`의 `db`·`runAs`만 쓴다. `src/lib/tenancy/` 안에서만 원시 클라이언트를 만든다.
  {
    files: ["**/*.{ts,tsx,mts,cts,js,mjs}"],
    ignores: ["src/lib/tenancy/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "@prisma/client", importNames: ["PrismaClient"], message: "PrismaClient를 직접 만들지 마세요. @/lib/tenancy의 db와 runAs를 쓰세요 (ADR-005)." }],
          patterns: [
            { group: ["**/tenancy/raw", "**/tenancy/raw.ts"], message: "원시 클라이언트(rawPrisma)는 tenancy 모듈 안에서만 쓸 수 있습니다 (ADR-005)." },
            { group: ["**/lib/db", "**/../db"], message: "src/lib/db는 tenancy로 대체되었습니다. @/lib/tenancy의 db를 쓰세요 (ADR-005)." },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
