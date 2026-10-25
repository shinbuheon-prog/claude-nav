import { describe, expect, it } from "vitest";
import { TIER_RANK, answerTier, contentTier, cycleDays, freshness, freshnessScore, pickDirect, type Contender } from "../src/lib/trust";
import { composeNotice } from "../src/lib/ask/notice";
import { validityNotice } from "../src/lib/ask/answer";
import { accuracy, kstDay, questionKey, ratio } from "../src/lib/insights/metrics";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("권위 등급 (RV-46·60)", () => {
  it("공식 근거가 있으면 A, 없으면 B, 운영자 작성이면 C", () => {
    expect(contentTier({ officialRefs: ["R-9"] })).toBe("A");
    expect(contentTier({ officialRefs: [], sourceKind: "md" })).toBe("B");
    expect(contentTier({ officialRefs: [], sourceKind: "operator" })).toBe("C");
  });
  it("재확인 대기 중인 A는 B로 일시 강등, C는 그대로", () => {
    expect(contentTier({ officialRefs: ["R-9"], reconfirmPending: true })).toBe("B");
    expect(contentTier({ officialRefs: [], sourceKind: "operator", reconfirmPending: true })).toBe("C");
  });
});

describe("답변 전체 등급 (RV-48)", () => {
  it("인용 중 가장 낮은 등급", () => {
    expect(answerTier(["A", "B", "A"])).toEqual({ tier: "B", onlyC: false, onlyD: false });
    expect(answerTier(["A", "C"])).toEqual({ tier: "C", onlyC: false, onlyD: false });
  });
  it("모두 C일 때만 담당자 검수 전 경고 대상", () => {
    expect(answerTier(["C", "C"])).toEqual({ tier: "C", onlyC: true, onlyD: false });
    expect(answerTier([])).toEqual({ tier: null, onlyC: false, onlyD: false });
  });
  it("D(공식 문서 발췌)는 C보다 아래이고, 모두 D일 때만 onlyD (Q125)", () => {
    expect(answerTier(["A", "D"]).tier).toBe("D");
    expect(answerTier(["C", "D"])).toEqual({ tier: "D", onlyC: false, onlyD: false });
    expect(answerTier(["D", "D"])).toEqual({ tier: "D", onlyC: false, onlyD: true });
    expect(TIER_RANK.D).toBeLessThan(TIER_RANK.C);
  });
});

describe("신선도 (RV-58·59)", () => {
  const now = d("2026-10-17");
  it("카테고리별 검토 주기 (추정값, 환경 변수로 덮어쓰기)", () => {
    expect(cycleDays("과금", undefined)).toBe(60);
    expect(cycleDays("보안", undefined)).toBe(90);
    expect(cycleDays("계약구조", undefined)).toBe(180);
    expect(cycleDays(null, undefined)).toBe(90);
    expect(cycleDays("과금", '{"과금":45}')).toBe(45);
    expect(cycleDays("과금", "not json")).toBe(60);
  });
  it("경과일÷주기로 3단계: <0.5 신선, <1 점검 시기, 그 이상 오래됨", () => {
    const f = (validFrom: string) => freshness({ validFrom: d(validFrom), category: "기능", now, cycleOverride: "" }).stage;
    expect(f("2026-09-20")).toBe("fresh"); // 27일 / 90
    expect(f("2026-07-30")).toBe("due"); // 79일 / 90
    expect(f("2026-06-01")).toBe("stale"); // 138일 / 90
  });
  it("마지막 확인일이 있으면 정보 기준일보다 우선한다", () => {
    const f = freshness({ validFrom: d("2026-01-01"), verifiedAt: d("2026-10-10"), category: "기능", now, cycleOverride: "" });
    expect(f.stage).toBe("fresh");
  });
  it("재확인 대기 중이면 날짜와 무관하게 오래됨", () => {
    expect(freshness({ validFrom: d("2026-10-16"), category: "기능", reconfirmPending: true, now, cycleOverride: "" }).stage).toBe("stale");
  });
  it("기준일이 없으면 추정하지 않고 unknown", () => {
    const f = freshness({ category: "기능", now, cycleOverride: "" });
    expect([f.stage, f.due, f.ratio]).toEqual(["unknown", "unknown", null]);
  });
  it("검토 기한 = 기준일 + 주기, 14일 이내면 임박, 지났으면 초과", () => {
    const base = { category: "기능", now, cycleOverride: "" } as const;
    expect(freshness({ ...base, validFrom: d("2026-08-01") }).due).toBe("soon"); // 기한 10-30 → 13일 남음
    expect(freshness({ ...base, validFrom: d("2026-07-01") }).due).toBe("overdue"); // 기한 09-29
    expect(freshness({ ...base, validFrom: d("2026-10-01") }).due).toBe("none");
    expect(freshness({ ...base, validFrom: d("2026-08-01") }).reviewDueAt?.toISOString().slice(0, 10)).toBe("2026-10-30");
  });
  it("정렬 가중은 연속값", () => {
    expect(freshnessScore(0.5)).toBe(0.75);
  });
});

describe("직반환 판정과 충돌 (RV-47·48)", () => {
  const c = (id: string, over: Partial<Contender> = {}): Contender => ({ contentId: id, body: `답 ${id}`, tier: "B", validFrom: "2026-09-01", appliesTo: [], ...over });
  it("후보가 없으면 건너뜀", () => {
    expect(pickDirect([])).toEqual({ kind: "skip", reason: "none" });
  });
  it("하나뿐이면 그대로 직반환, 본문이 같은 중복도 하나로 본다", () => {
    expect(pickDirect([c("a")]).kind).toBe("direct");
    expect(pickDirect([c("a", { body: "같은 답" }), c("b", { body: "같은  답" })])).toMatchObject({ kind: "direct", winner: { contentId: "a" } });
  });
  it("본문이 같은 중복 중에서는 등급이 높은 쪽을 남긴다", () => {
    expect(pickDirect([c("pending", { body: "같은 답", tier: "B" }), c("cleared", { body: "같은 답", tier: "A" })])).toMatchObject({ kind: "direct", winner: { contentId: "cleared" } });
  });
  it("C 단독 근거는 직반환하지 않는다", () => {
    expect(pickDirect([c("a", { tier: "C" })])).toEqual({ kind: "skip", reason: "only_c" });
  });
  it("충돌하면 등급이 높은 쪽", () => {
    expect(pickDirect([c("a", { tier: "B" }), c("b", { tier: "A" })])).toMatchObject({ kind: "direct", winner: { contentId: "b" } });
    expect(pickDirect([c("a", { tier: "C" }), c("b", { tier: "B" })])).toMatchObject({ kind: "direct", winner: { contentId: "b" } });
  });
  it("같은 등급이면 valid_from이 최신인 쪽", () => {
    expect(pickDirect([c("a", { validFrom: "2026-08-01" }), c("b", { validFrom: "2026-09-29" })])).toMatchObject({ kind: "direct", winner: { contentId: "b" } });
  });
  it("같은 등급·같은 시효인데 답이 다르면 답하지 않는다", () => {
    expect(pickDirect([c("a"), c("b")]).kind).toBe("conflict");
    expect(pickDirect([c("a", { validFrom: null }), c("b", { validFrom: null })]).kind).toBe("conflict");
  });
  it("플랜별로 갈리는 변형은 충돌이 아니다: 질문자 플랜을 알면 그 플랜 것, 모르면 직반환하지 않는다", () => {
    const team = c("t", { appliesTo: ["team"] });
    const ent = c("e", { appliesTo: ["enterprise"] });
    expect(pickDirect([team, ent], "enterprise")).toMatchObject({ kind: "direct", winner: { contentId: "e" } });
    expect(pickDirect([team, ent])).toEqual({ kind: "skip", reason: "plan_variants" });
  });
  it("질문자 플랜과 맞는 후보가 하나도 없으면 후보를 유지한다 (제외하지 않음)", () => {
    expect(pickDirect([c("t", { appliesTo: ["team"] })], "enterprise")).toMatchObject({ kind: "direct", winner: { contentId: "t" } });
  });
});

describe("안내 문구 (F1-28·RV-41·45·48·54)", () => {
  it("정보 기준일과 공식 문서 확인일을 함께 보인다", () => {
    expect(validityNotice([{ validFrom: "2026-09-29", verifiedAt: "2026-10-17" }], "2026-09-16")).toBe("이 답은 2026-09-29 기준 정보입니다(공식 문서 확인 2026-10-17).");
  });
  it("단가 변경일 이후에 다시 확인했다면 재확인 경고를 붙이지 않는다", () => {
    expect(validityNotice([{ validFrom: "2026-08-21", verifiedAt: "2026-10-17" }], "2026-09-16")).not.toContain("재확인이 필요");
    expect(validityNotice([{ validFrom: "2026-08-21", verifiedAt: null }], "2026-09-16")).toContain("재확인이 필요");
  });
  it("재확인 대기·C 단독·플랜 차이를 각각 안내한다", () => {
    const n = composeNotice([{ validFrom: "2026-09-29", reconfirmPending: true, tier: "B", appliesTo: ["enterprise"] }], "team");
    expect(n.notice).toContain("재확인 중");
    expect(n.notice).toContain("Enterprise 플랜 기준");
    expect(composeNotice([{ validFrom: null, tier: "C" }], null)).toMatchObject({ onlyC: true, tier: "C" });
    expect(composeNotice([{ validFrom: null, tier: "C" }], null).notice).toContain("담당자 검수 전");
    expect(composeNotice([{ validFrom: null, tier: "A" }, { validFrom: null, tier: "C" }], null).notice).not.toContain("담당자 검수 전");
  });
  it("검토 주기를 넘긴 FAQ는 별도 안내", () => {
    expect(composeNotice([{ validFrom: "2026-09-29", fresh: "stale", tier: "A" }], null).notice).toContain("검토 주기를 넘긴");
  });
});

describe("지표 계산 (RV-61·62)", () => {
  it("분모가 0이면 집계 대기(null)", () => {
    expect(ratio(0, 0)).toBeNull();
    expect(ratio(1, 4)).toBe(0.25);
  });
  it("판정 정확도: 표본이 5건 미만이면 값을 내지 않는다", () => {
    expect(accuracy(0, 0)).toEqual({ value: null, sample: 0, insufficient: true });
    expect(accuracy(3, 1)).toEqual({ value: null, sample: 4, insufficient: true });
    expect(accuracy(4, 1)).toEqual({ value: 0.8, sample: 5, insufficient: false });
  });
  it("질문 묶음 키는 플랜 접미사를 뗀다", () => {
    expect(questionKey("abc123:team", "q")).toBe("abc123");
    expect(questionKey(null, "원문")).toBe("원문");
  });
  it("스냅샷 날짜는 서울 기준", () => {
    expect(kstDay(new Date("2026-10-16T16:30:00Z"))).toBe("2026-10-17");
    expect(kstDay(new Date("2026-10-16T14:59:00Z"))).toBe("2026-10-16");
  });
});
