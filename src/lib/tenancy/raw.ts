import { PrismaClient } from "@prisma/client";

/**
 * 원시 Prisma 클라이언트 — **이 파일은 `src/lib/tenancy/` 밖에서 import하지 않는다** (ESLint가 막는다, ADR-005).
 * 이 클라이언트로 직접 질의하면 테넌트 세션 변수(`app.tenant_id`·`app.role`)가 없어 RLS가 모든 행을 가리거나,
 * 잘못 쓰면 격리를 우회한다. 앱 코드는 `@/lib/tenancy`의 `db`와 `runAs`만 쓴다.
 *
 * 연결 역할은 RLS를 우회할 수 없는 앱 역할(DATABASE_URL)이다. 마이그레이션 역할(MIGRATION_DATABASE_URL)은 런타임에 쓰지 않는다.
 */
// 개발 서버 HMR에서 커넥션이 늘지 않도록 global에 보관한다.
const g = globalThis as unknown as { __rawPrisma?: PrismaClient };

export const rawPrisma =
  g.__rawPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") g.__rawPrisma = rawPrisma;
