import { describe, expect, it } from "vitest";
import { fmtDate, fmtUsd, isLocale, t, translator } from "../src/lib/i18n";
import { ja } from "../src/lib/i18n/ja";
import { ko } from "../src/lib/i18n/ko";

describe("고객 화면 i18n 기반 (S3-4, Q107)", () => {
  it("ja 사전의 키는 모두 ko에 있는 키다 (오타·고아 키 방지)", () => {
    for (const k of Object.keys(ja)) expect(k in ko, k).toBe(true);
  });
  it("ko 사전의 값은 비어 있지 않고, 자리표시자는 중괄호 한 쌍 형식이다", () => {
    for (const [k, v] of Object.entries(ko)) {
      expect(v.trim().length, k).toBeGreaterThan(0);
      expect(v, k).not.toMatch(/\{[^}]*\{|\}[^{]*\}\}/);
    }
  });
  it("t()는 자리표시자를 채우고, 없는 번역은 ko로, 없는 키는 키 문자열로 대체한다", () => {
    expect(t("ko", "stat.ai.limit", { limit: "$50.00" })).toBe("월 상한 $50.00");
    expect(t("ja", "nav.ask")).toBe("問い合わせ");
    expect(t("ja", "ask.submit")).toBe(ko["ask.submit"]); // 아직 번역 없음 → ko
    expect(t("ko", "faq.count", {})).toBe("{n}건"); // params가 없으면 자리 그대로(누락이 보이게)
    expect(t("ko", "nope.key" as never)).toBe("nope.key");
    const tr = translator("ko");
    expect(tr("faq.count", { n: 9 })).toBe("9건");
  });
  it("로케일 판정과 포맷", () => {
    expect(isLocale("ko") && isLocale("ja")).toBe(true);
    expect(isLocale("en")).toBe(false);
    expect(fmtDate("2026-10-17T15:00:00Z")).toBe("2026-10-18"); // KST
    expect(fmtDate(null)).toBe("—");
    expect(fmtUsd(1234.5)).toBe("$1,234.50");
  });
});
