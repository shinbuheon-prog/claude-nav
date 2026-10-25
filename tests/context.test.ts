import { describe, expect, it } from "vitest";
import { checkContextInput, matchGlossary, rankContext, renderContextBlock, type ContextRecord } from "../src/lib/tenant/context";

/** F11 사내 컨텍스트 — 순수 함수 (Q138 게이트, Q139 주입 선정, Q140 용어 확장). DB 흐름은 tests/context.db.test.ts */
const rec = (p: Partial<ContextRecord> & { kind: ContextRecord["kind"]; title: string; bodyMd: string }): ContextRecord => ({
  id: p.id ?? p.title, synonyms: [], english: [], status: "active", supersedes: null, sourceRefs: [], effectiveFrom: null, createdBy: "t", createdAt: new Date(), ...p,
});

describe("checkContextInput 게이트", () => {
  const ok = { kind: "rule" as const, title: "외부 공유 금지", body: "프로젝트 외부 공유 기능은 보안팀 승인 전에는 켜지 않는다.", sourceRefs: [{ kind: "admin_note" as const, value: "관리자 기록" }] };
  it("정상 입력은 통과", () => { expect(checkContextInput(ok)).toBeNull(); });
  it("길이·종류·근거를 검사한다", () => {
    expect(checkContextInput({ ...ok, title: "a" })).toContain("제목");
    expect(checkContextInput({ ...ok, body: "짧다" })).toContain("내용");
    expect(checkContextInput({ ...ok, sourceRefs: [] })).toContain("근거");
    expect(checkContextInput({ ...ok, kind: "glossary", sourceRefs: [] })).toBeNull(); // 용어는 근거 없어도 됨
  });
  it("이메일·전화·개인 연락처(담당자)는 막는다", () => {
    expect(checkContextInput({ ...ok, body: `${ok.body} 문의 help@example.com` })).toContain("이메일");
    expect(checkContextInput({ ...ok, body: `${ok.body} 02-1234-5678` })).toContain("전화");
    expect(checkContextInput({ kind: "member", title: "보안 담당", body: "보안팀 · 사내 채널 #sec · 이메일로 문의", sourceRefs: ok.sourceRefs })).toContain("개인 연락처");
  });
  it("마스킹 사전의 이름이 들어가면 막는다", () => {
    expect(checkContextInput({ ...ok, body: `${ok.body} 고객사 가나다전자와 공유` }, ["가나다전자"])).toContain("마스킹");
  });
  it("영문 검색어는 영문자만", () => {
    expect(checkContextInput({ kind: "glossary", title: "보존", body: "대화 보존 기간을 뜻한다.", english: ["retention", "보존"] })).toContain("영문");
  });
});

describe("matchGlossary 검색 확장", () => {
  const terms = [{ title: "보존 기간", synonyms: ["리텐션", "보존기간"], english: ["retention", "retention period"] }, { title: "시트", synonyms: ["좌석"], english: ["seat"] }];
  it("제목·동의어가 질문에 있으면 동의어·영문을 토큰으로 돌려준다", () => {
    expect(matchGlossary("리텐션 정책은 어디서 정하나요?", terms)).toEqual(expect.arrayContaining(["retention", "retention period", "보존 기간".toLowerCase(), "리텐션"]));
    expect(matchGlossary("좌석을 줄이면?", terms)).toEqual(expect.arrayContaining(["seat", "좌석", "시트"]));
  });
  it("안 걸리면 빈 배열, 공백 차이는 무시", () => {
    expect(matchGlossary("모바일 앱 되나요", terms)).toEqual([]);
    expect(matchGlossary("보존기간은?", terms).length).toBeGreaterThan(0);
  });
});

describe("rankContext 주입 선정 (Q139)", () => {
  const rows = [
    rec({ kind: "rule", title: "외부 공유 금지", bodyMd: "프로젝트 외부 공유는 보안팀 승인 전 금지" }),
    rec({ kind: "glossary", title: "공유", bodyMd: "프로젝트 공유는 조직 내 공유를 뜻한다" }),
    rec({ kind: "decision", title: "Cowork 범위", bodyMd: "Cowork는 마케팅팀만 먼저 쓴다" }),
    rec({ kind: "member", title: "보안 담당", bodyMd: "보안팀 · #sec" }),
  ];
  it("질문과 겹치는 것만, 규칙에 가중, 상한 N·문자 수", () => {
    const r = rankContext("프로젝트 외부 공유를 켜도 되나요?", rows, 5, 1500);
    expect(r.map((x) => x.title)).toEqual(["외부 공유 금지", "공유"]);
    expect(rankContext("프로젝트 외부 공유를 켜도 되나요?", rows, 1, 1500)).toHaveLength(1);
    expect(rankContext("프로젝트 외부 공유를 켜도 되나요?", rows, 5, 10)).toHaveLength(0);
    expect(rankContext("전혀 다른 질문", rows)).toHaveLength(0);
  });
  it("블록은 종류 라벨과 함께 렌더되고 비면 빈 문자열", () => {
    expect(renderContextBlock([])).toBe("");
    expect(renderContextBlock(rows.slice(0, 1))).toContain("[규칙] 외부 공유 금지");
  });
});
