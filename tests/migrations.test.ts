import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findDestructive, stripComments } from "../scripts/deploy/lib/migration-rules.mjs";

describe("마이그레이션 호환 규칙 (expand → contract, DEPLOY.md)", () => {
  const bad = (sql: string): string[] => findDestructive(sql);
  it("파괴적 변경을 찾는다", () => {
    expect(bad('ALTER TABLE "a" DROP COLUMN "b";')).toContain("DROP COLUMN");
    expect(bad('DROP TABLE "a";')).toContain("DROP TABLE");
    expect(bad('ALTER TABLE "a" RENAME COLUMN "b" TO "c";')).toContain("RENAME");
    expect(bad('ALTER TABLE "a" RENAME TO "z";')).toContain("RENAME");
    expect(bad('ALTER TABLE "a" ALTER COLUMN "b" TYPE TEXT;')).toContain("ALTER COLUMN TYPE");
    expect(bad('ALTER TABLE "a" ALTER COLUMN "b" SET DATA TYPE INTEGER;')).toContain("ALTER COLUMN TYPE");
    expect(bad('ALTER TABLE "a" ALTER COLUMN "b" SET NOT NULL;').join()).toContain("SET NOT NULL");
    expect(bad('TRUNCATE "a";')).toContain("TRUNCATE");
    expect(bad('DELETE FROM "a" WHERE 1=1;')).toContain("DELETE FROM");
  });
  it("호환되는 변경(열·테이블·인덱스·정책 추가, 정책 교체)은 통과한다", () => {
    expect(bad('ALTER TABLE "a" ADD COLUMN "b" TEXT;')).toEqual([]);
    expect(bad('CREATE TABLE "x" ("id" UUID NOT NULL);')).toEqual([]);
    expect(bad('CREATE INDEX "i" ON "a"("b");')).toEqual([]);
    expect(bad("DROP TRIGGER IF EXISTS t ON a; CREATE TRIGGER t BEFORE INSERT ON a FOR EACH ROW EXECUTE FUNCTION f();")).toEqual([]);
    expect(bad("SELECT app_set_policies('a', 'true', 'true');")).toEqual([]);
  });
  it("주석 안의 단어는 무시하고, '-- contract-approved: 이유'가 있으면 허용한다(이유 필수)", () => {
    expect(stripComments('-- DROP TABLE는 하지 않는다\nSELECT 1; /* RENAME TO */')).not.toMatch(/DROP|RENAME/);
    expect(bad('-- DROP COLUMN은 쓰지 않음\nSELECT 1;')).toEqual([]);
    expect(bad('-- contract-approved: v1.3에서 쓰지 않는 열 정리 (CHANGELOG 참조)\nALTER TABLE "a" DROP COLUMN "old";')).toEqual([]);
    expect(bad('-- contract-approved:\nALTER TABLE "a" DROP COLUMN "old";')).toContain("DROP COLUMN"); // 이유 없음
  });
  it("현재 저장소의 모든 마이그레이션이 규칙을 지킨다", () => {
    const dir = path.resolve(__dirname, "../prisma/migrations");
    const dirs = fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, "migration.sql")));
    expect(dirs.length).toBeGreaterThanOrEqual(10);
    for (const d of dirs) expect(bad(fs.readFileSync(path.join(dir, d, "migration.sql"), "utf8")), d).toEqual([]);
  });
  it("모든 새 테이블은 같은 마이그레이션에서 정책을 건다 (app_set_policies)", () => {
    const dir = path.resolve(__dirname, "../prisma/migrations");
    for (const d of fs.readdirSync(dir).filter((x) => fs.existsSync(path.join(dir, x, "migration.sql"))).sort()) {
      if (d.includes("init_v0") || d.includes("f1_inquiries") || d.includes("a_bundle") || d.includes("f3_analytics") || d.includes("candidate_meta")) continue; // 정책 일괄 적용(b1) 이전 마이그레이션
      const sql = fs.readFileSync(path.join(dir, d, "migration.sql"), "utf8");
      const created = [...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]);
      for (const t of created) expect(sql, `${d}: ${t}에 정책이 없음`).toContain(`app_set_policies('${t}'`);
    }
  });
});
