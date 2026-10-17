import { describe, expect, it } from "vitest";
import { ctxOperator, ctxSystem, ctxTenant, currentContext, db, runAs } from "../src/lib/tenancy";

// 컨텍스트 규칙의 단위 테스트(DB 없이). 격리 자체는 tenancy.db.test.ts가 실제 DB로 검증한다.
describe("테넌트 컨텍스트 (ADR-005)", () => {
  it("컨텍스트 없이 db를 쓰면 빈 결과가 아니라 오류로 실패한다", () => {
    expect(() => db.content.findMany()).toThrow("테넌트 컨텍스트가 없습니다");
    expect(() => currentContext()).toThrow("테넌트 컨텍스트가 없습니다");
    expect(() => db.$queryRaw`SELECT 1`).toThrow("테넌트 컨텍스트가 없습니다");
  });
  it("runAs 안에서는 컨텍스트가 보이고, 중첩하면 안쪽이 이긴다", async () => {
    await runAs(ctxOperator(), async () => {
      expect(currentContext().role).toBe("cm_operator");
      await runAs(ctxTenant("11111111-1111-1111-1111-111111111111", "member", "u"), async () => {
        expect(currentContext()).toMatchObject({ role: "member", tenantId: "11111111-1111-1111-1111-111111111111" });
      });
      expect(currentContext().role).toBe("cm_operator");
    });
  });
  it("비동기 호출을 건너도 컨텍스트가 유지되고, 동시에 열린 두 컨텍스트가 섞이지 않는다", async () => {
    const seen: string[] = [];
    await Promise.all([
      runAs(ctxSystem("11111111-1111-1111-1111-111111111111"), async () => {
        await new Promise((r) => setTimeout(r, 15));
        seen.push(`a:${currentContext().tenantId}`);
      }),
      runAs(ctxSystem("22222222-2222-2222-2222-222222222222"), async () => {
        await new Promise((r) => setTimeout(r, 5));
        seen.push(`b:${currentContext().tenantId}`);
      }),
    ]);
    expect(seen.sort()).toEqual(["a:11111111-1111-1111-1111-111111111111", "b:22222222-2222-2222-2222-222222222222"]);
  });
  it("지원하지 않는 클라이언트 메서드는 거부한다", () => {
    expect(() => (db as unknown as Record<string, unknown>).$connect).toThrow("지원하지 않습니다");
  });
});
