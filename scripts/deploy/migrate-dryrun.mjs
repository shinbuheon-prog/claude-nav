// 마이그레이션 드라이런 (docs/DEPLOY.md, 게이트 G8). 빈 임시 DB에 모든 마이그레이션을 처음부터 적용하고 확인한 뒤 임시 DB를 지운다.
//   1) 마이그레이션 SQL의 호환 규칙(파괴적 변경 금지) 검사
//   2) 빈 DB에 전체 적용
//   3) 모든 테이블에 RLS(FORCE)와 정책 4개, 분류 표(src/lib/tenancy/classes.ts)와 일치, 필수 함수·트리거 존재
//   4) 스키마(prisma/schema.prisma)와 DB 사이에 차이(드리프트)가 없음
// 실행: npm run db:dryrun   (MIGRATION_DATABASE_URL: 데이터베이스를 만들 수 있는 역할. 개발·CI의 Postgres용이며 운영 DB에는 쓰지 않는다)
import { spawnSync } from "node:child_process";
process.noDeprecation = true; // Windows에서 npx 실행에 shell이 필요해 나는 DEP0190 경고를 숨긴다
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { findDestructive } from "./lib/migration-rules.mjs";

const admin = process.env.MIGRATION_DATABASE_URL;
if (!admin) {
  console.error("MIGRATION_DATABASE_URL이 없습니다(데이터베이스를 만들 수 있는 역할의 연결 문자열).");
  process.exit(1);
}
const root = process.cwd();
const fail = (m) => {
  console.error(`✗ ${m}`);
  process.exitCode = 1;
};
const ok = (m) => console.log(`✓ ${m}`);
const prisma = (args, env = {}, input) => spawnSync("npx", ["prisma", ...args], { cwd: root, shell: true, encoding: "utf8", input, env: { ...process.env, ...env } });

// 1) 호환 규칙
const migDir = path.join(root, "prisma/migrations");
const dirs = fs.readdirSync(migDir).filter((d) => fs.existsSync(path.join(migDir, d, "migration.sql"))).sort();
let rulesOk = true;
for (const d of dirs) {
  const bad = findDestructive(fs.readFileSync(path.join(migDir, d, "migration.sql"), "utf8"));
  if (bad.length) {
    rulesOk = false;
    fail(`${d}: 파괴적 변경(${bad.join(", ")}) — expand→contract 규칙 위반. 정말 필요하면 '-- contract-approved: 이유' 주석이 있어야 합니다.`);
  }
}
if (rulesOk) ok(`마이그레이션 ${dirs.length}개가 호환 규칙을 지킵니다.`);

// 임시 DB
const name = `dryrun_${randomBytes(4).toString("hex")}`;
const tmpUrl = (() => {
  const u = new URL(admin);
  u.pathname = `/${name}`;
  return u.toString();
})();
const exec = (url, sql) => prisma(["db", "execute", "--url", url, "--stdin"], {}, sql);
const created = exec(admin, `CREATE DATABASE ${name}`);
if (created.status !== 0) {
  fail(`임시 DB를 만들지 못했습니다(권한 확인): ${(created.stderr || created.stdout).split("\n")[0]}`);
  process.exit(1);
}
try {
  // 확장은 프로비저닝 몫(마이그레이션이 만들지 않는다) — 운영 프로비저닝과 같은 순서로 먼저 만든다
  const ext = exec(tmpUrl, "CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS pg_trgm;");
  if (ext.status !== 0) throw new Error(`확장 생성 실패: ${(ext.stderr || ext.stdout).split("\n")[0]}`);

  // 2) 전체 적용
  const dep = prisma(["migrate", "deploy"], { DATABASE_URL: tmpUrl });
  if (dep.status !== 0) throw new Error(`마이그레이션 적용 실패:\n${dep.stdout}\n${dep.stderr}`);
  ok(`빈 DB에 마이그레이션 ${dirs.length}개를 처음부터 적용했습니다.`);

  // 3) 정책·함수·트리거 검증 (임시 DB에 대한 마이그레이션 도구용 직접 연결 — 앱 코드가 아니다)
  const { PrismaClient } = await import("@prisma/client");
  const client = new PrismaClient({ datasourceUrl: tmpUrl });
  try {
    const rows = await client.$queryRawUnsafe(
      `SELECT c.relname AS t, c.relrowsecurity AS rls, c.relforcerowsecurity AS force,
              (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname)::int AS n
       FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace AND c.relname <> '_prisma_migrations'`,
    );
    const classes = fs.readFileSync(path.join(root, "src/lib/tenancy/classes.ts"), "utf8");
    const classified = new Set([...classes.matchAll(/^\s{2}(\w+):\s*"(?:A|B|C|D|E|child)"/gm)].map((m) => m[1]));
    const names = new Set(rows.map((r) => r.t));
    const bad = [];
    for (const r of rows) {
      if (!classified.has(r.t)) bad.push(`${r.t}: RLS 분류 표에 없음`);
      if (!r.rls || !r.force) bad.push(`${r.t}: RLS(FORCE) 꺼짐`);
      if (r.n !== 4) bad.push(`${r.t}: 정책 ${r.n}개(4개여야 함)`);
    }
    for (const t of classified) if (!names.has(t)) bad.push(`${t}: 분류 표에는 있으나 DB에 없음`);
    if (bad.length) bad.forEach(fail);
    else ok(`테이블 ${rows.length}개 모두 RLS(FORCE)·정책 4개·분류 표와 일치(정책 ${rows.length * 4}개).`);

    const fns = await client.$queryRawUnsafe(`SELECT proname FROM pg_proc WHERE proname = ANY($1)`, ["app_tenant_id", "app_role", "app_is_privileged", "app_row_visible", "app_can_write_meta", "app_set_policies", "guard_publish", "guard_delete_approval"]);
    const trg = await client.$queryRawUnsafe(`SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgname = ANY($1)`, ["contents_guard_publish", "data_exports_guard_delete_approval"]);
    if (fns.length !== 8 || trg.length !== 2) fail(`필수 함수·트리거가 모자랍니다(함수 ${fns.length}/8, 트리거 ${trg.length}/2).`);
    else ok("판정 함수 6개와 승인 트리거(게시·삭제 승인) 2개가 있습니다.");
  } finally {
    await client.$disconnect();
  }

  // 4) 드리프트
  const diff = prisma(["migrate", "diff", "--from-url", tmpUrl, "--to-schema-datamodel", "prisma/schema.prisma", "--exit-code"]);
  if (diff.status === 0) ok("스키마와 DB 사이에 차이가 없습니다(마이그레이션이 schema.prisma를 그대로 만듭니다).");
  else fail(`스키마와 DB가 다릅니다(마이그레이션 누락 가능):\n${diff.stdout}`);
} catch (e) {
  fail(e instanceof Error ? e.message : String(e));
} finally {
  const drop = exec(admin, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  if (drop.status !== 0) console.error(`임시 DB ${name}를 지우지 못했습니다. 직접 지우세요.`);
}
console.log(process.exitCode ? "\n드라이런 실패" : "\n드라이런 통과");
