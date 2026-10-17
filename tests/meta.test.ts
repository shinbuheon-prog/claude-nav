import { describe, expect, it } from "vitest";
import { normalizeMeta, planFit, planNotice, suggestMeta } from "../src/lib/review/meta";

describe("FAQ 메타 제안 (RV-44)", () => {
  it("플랜이 본문에 나오면 그 플랜을 제안한다", () => {
    expect(suggestMeta("감사 로그는 어떤 플랜?", "감사 로그는 Enterprise 플랜에서만 제공됩니다.").appliesTo).toEqual(["enterprise"]);
    expect(suggestMeta("Bedrock에서도 되나요?", "Bedrock 경유는 Analytics API에 잡히지 않습니다.").appliesTo).toEqual(["bedrock"]);
    expect(suggestMeta("플랜 차이", "Team 플랜과 Enterprise 플랜의 차이는 통제 기능입니다.").appliesTo.sort()).toEqual(["enterprise", "team"]);
  });
  it("모든 플랜이라고 적혀 있으면 all", () => {
    expect(suggestMeta("저장은?", "모든 플랜에서 동일합니다.").appliesTo).toEqual(["all"]);
  });
  it("플랜 단서가 없으면 미지정(빈 배열)으로 둔다 — 추측하지 않는다", () => {
    expect(suggestMeta("대화 내용을 학습에 쓰나요?", "학습에 사용하지 않습니다.").appliesTo).toEqual([]);
  });
  it("질문 형태로 문서 유형을 제안한다", () => {
    expect(suggestMeta("SSO는 어떻게 설정하나요?", "관리자 콘솔에서 …").articleType).toBe("how_to");
    expect(suggestMeta("로그인 오류가 납니다", "캐시를 지우세요").articleType).toBe("troubleshooting");
    expect(suggestMeta("지원되는 모델은?", "아직 지원되지 않는 기능입니다.").articleType).toBe("known_issue");
    expect(suggestMeta("월 한도는 얼마인가요?", "한도는 …").articleType).toBe("reference");
    expect(suggestMeta("무엇인가요?", "설명").articleType).toBe("faq");
  });
  it("대상은 관리자 단서만 있으면 admin, 사용자 단서만 있으면 member, 섞이면 both", () => {
    expect(suggestMeta("SSO 설정", "관리자가 도메인을 인증합니다.").audience).toBe("admin");
    expect(suggestMeta("내 대화는 누가 보나요?", "내 대화는 본인만 봅니다.").audience).toBe("member");
    expect(suggestMeta("공유", "관리자가 정하고 개인 프로젝트에도 적용됩니다.").audience).toBe("both");
  });
  it("과금·청구 카테고리는 관리자 대상으로 기운다", () => {
    expect(suggestMeta("단가는?", "토큰당 …", "과금").audience).toBe("admin");
  });
});

describe("메타 정규화 (RV-43)", () => {
  it("중복을 없애고 정렬한다", () => {
    const r = normalizeMeta({ articleType: "faq", audience: "both", appliesTo: ["team", "enterprise", "team"] });
    expect(r.ok && r.value.appliesTo).toEqual(["enterprise", "team"]);
  });
  it("all이 섞이면 all 하나로 접는다", () => {
    const r = normalizeMeta({ articleType: "faq", audience: "both", appliesTo: ["all", "team"] });
    expect(r.ok && r.value.appliesTo).toEqual(["all"]);
  });
  it("허용 목록 밖의 값은 거부한다", () => {
    expect(normalizeMeta({ articleType: "x", audience: "both", appliesTo: [] }).ok).toBe(false);
    expect(normalizeMeta({ articleType: "faq", audience: "x", appliesTo: [] }).ok).toBe(false);
    expect(normalizeMeta({ articleType: "faq", audience: "both", appliesTo: ["pro"] }).ok).toBe(false);
  });
});

describe("플랜 적용 (RV-45): 제외하지 않고 표기와 가중으로만", () => {
  it("플랜이 다르면 안내 문구, 같거나 판단 불가면 빈 문구", () => {
    expect(planNotice("team", ["enterprise"])).toContain("Enterprise 플랜 기준");
    expect(planNotice("enterprise", ["enterprise", "team"])).toBe("");
    expect(planNotice("enterprise", ["all"])).toBe("");
    expect(planNotice(null, ["enterprise"])).toBe("");
    expect(planNotice("team", [])).toBe("");
  });
  it("정렬 가중: 맞으면 1, 다르면 0, 모르면 0.5", () => {
    expect(planFit("team", ["team"])).toBe(1);
    expect(planFit("team", ["enterprise"])).toBe(0);
    expect(planFit("team", [])).toBe(0.5);
    expect(planFit(undefined, ["team"])).toBe(0.5);
  });
});
