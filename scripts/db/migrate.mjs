// DB 마이그레이션 실행기 (ADR-005·009). 마이그레이션은 **마이그레이션 역할**(MIGRATION_DATABASE_URL)로만 실행한다.
// 앱 런타임의 DATABASE_URL은 RLS를 우회할 수 없는 앱 역할이라 DDL 권한이 없다.
// 실행: npm run db:migrate            (= prisma migrate deploy)
//       npm run db:migrate -- status  (prisma migrate status)
//       npm run db:migrate -- diff    (스키마와 DB의 차이를 SQL로 출력. 새 마이그레이션 작성 때 쓴다)
import { spawnSync } from "node:child_process";

const url = process.env.MIGRATION_DATABASE_URL;
if (!url) {
  console.error("MIGRATION_DATABASE_URL이 없습니다. 마이그레이션 역할의 연결 문자열을 .env에 두세요(값은 문서·로그에 적지 않습니다).");
  process.exit(1);
}
const cmd = process.argv[2] ?? "deploy";
const args =
  cmd === "diff"
    ? ["prisma", "migrate", "diff", "--from-schema-datasource", "prisma/schema.prisma", "--to-schema-datamodel", "prisma/schema.prisma", "--script"]
    : ["prisma", "migrate", cmd];
const r = spawnSync("npx", args, { stdio: "inherit", shell: true, env: { ...process.env, DATABASE_URL: url } });
process.exit(r.status ?? 1);
