import { describe, expect, it } from "vitest";
import { stripInternalRefs } from "../src/lib/internalRefs";

// 입력은 76문항 매핑에서 실제로 나온 문장이다. 기대값은 정제 후 사람이 읽어도 의미가 같은 문장.
const CASES: { name: string; input: string; text: string; removed: string[] }[] = [
  {
    name: "괄호 속 덱 표기와 문장 중간의 + 연결",
    input: "직군별 활용 시나리오 표(덱 05장) + 정착 가이드 「활용 팁 6가지」로 제안",
    text: "직군별 활용 시나리오 표 + 정착 가이드 「활용 팁 6가지」로 제안",
    removed: ["덱 05장"],
  },
  {
    name: "문장 끝 덱·비교 표기가 · 로 이어진 경우",
    input: "활용 기능은 거의 동일, 차이는 통제 기능(감사 로그 · SCIM · IP · 역할 · 상한). 비교 4~8쪽 · 덱 04/06장",
    text: "활용 기능은 거의 동일, 차이는 통제 기능(감사 로그 · SCIM · IP · 역할 · 상한).",
    removed: ["비교 4~8쪽", "덱 04/06장"],
  },
  {
    name: "운영 페이지 범위가 · 로 이어진 경우",
    input: "최소 20시트(1유닛) · 이후 1시트 단위 · 연간 계약(선불). 운영 p8 · p10~11",
    text: "최소 20시트(1유닛) · 이후 1시트 단위 · 연간 계약(선불).",
    removed: ["운영 p8 · p10~11"],
  },
  {
    name: "함정 번호가 붙은 운영 표기",
    input: "Team 데이터 자동 이관 불가(import 기능 자체가 없음). 운영 p4 · p16 함정②",
    text: "Team 데이터 자동 이관 불가(import 기능 자체가 없음).",
    removed: ["운영 p4 · p16 함정②"],
  },
  {
    name: "팩트 표기 네 가지 형태",
    input: "지출 리포트 CSV 매일 갱신. 팩트 확정",
    text: "지출 리포트 CSV 매일 갱신.",
    removed: ["팩트 확정"],
  },
  {
    name: "팩트 번호와 공식 문서 이름이 붙은 형태",
    input: "커넥터는 개별 도구 단위(허용/승인/차단) 제어. 팩트 ①(Manage custom roles 13930452)",
    text: "커넥터는 개별 도구 단위(허용/승인/차단) 제어.",
    removed: ["팩트 ①(Manage custom roles 13930452)"],
  },
  {
    name: "상태 문구와 근거 코드",
    input: "**경계 확정 문안 있음** — 무상: 계약 · 청구 / 유상: 거버넌스 설계. rev.3 §2 · 덱 12장",
    text: "무상: 계약 · 청구 / 유상: 거버넌스 설계.",
    removed: ["**경계 확정 문안 있음** —", "rev.3 §2", "덱 12장"],
  },
  {
    name: "덱 표기 뒤 근거 코드(P-4)",
    input: "회계 확정값은 30일 경과분 기준. 덱 09장 · P-4",
    text: "회계 확정값은 30일 경과분 기준.",
    removed: ["덱 09장", "P-4"],
  },
  {
    name: "검증 메모 괄호. 마침표 뒤 공백은 유지한다",
    input: "이메일 링크 24시간 유효(9970975 · 08-31 확인). CMEK 사용 조직은 Compliance API 경유. + 지출 리포트 CSV",
    text: "이메일 링크 24시간 유효. CMEK 사용 조직은 Compliance API 경유. 지출 리포트 CSV",
    removed: ["(9970975 · 08-31 확인)"],
  },
  {
    name: "고객사 사례가 담긴 지원 채널 메모는 통째로 제거",
    input: "미인증이면 신규 조직이 바로 인증 가능(리가켐 건 Anthropic 지원 채널 확인 08-25). 도메인 인증은 접근에 영향 없음.",
    text: "미인증이면 신규 조직이 바로 인증 가능. 도메인 인증은 접근에 영향 없음.",
    removed: ["(리가켐 건 Anthropic 지원 채널 확인 08-25)"],
  },
  {
    name: "원문 확인 날짜와 들여오기 정정 메모",
    input: "180일 보존. 9970975 원문 확인(2026-08-31) (2026-10-16 정정: 감사 로그 27종 → 35종 (README_폴더규칙 기준))",
    text: "180일 보존.",
    removed: ["9970975 원문 확인(2026-08-31)", "(2026-10-16 정정: 감사 로그 27종 → 35종 (README_폴더규칙 기준))"],
  },
  {
    name: "서면 확인 메모만 걷어내고 괄호 속 안내는 남긴다",
    input: "(Google Play는 자동 해지 대상 · 확인 권장 — Anthropic 지원팀 서면 확인 08-21). 마이그레이션은 로그인 상태에서 진행.",
    text: "(Google Play는 자동 해지 대상 · 확인 권장). 마이그레이션은 로그인 상태에서 진행.",
    removed: ["— Anthropic 지원팀 서면 확인 08-21"],
  },
];

describe("내부 작업 문서 표기 정제", () => {
  for (const c of CASES) {
    it(c.name, () => {
      const r = stripInternalRefs(c.input);
      expect(r.text).toBe(c.text);
      expect([...r.removed].sort()).toEqual([...c.removed].sort()); // 순서는 규칙 적용 순서라 의미 없음
    });
  }

  it("표기가 없는 문장은 그대로 둔다", () => {
    const s = "Enterprise는 감사 로그와 SCIM을 제공합니다. 시트당 월 $20 기준입니다.";
    expect(stripInternalRefs(s)).toEqual({ text: s, removed: [] });
  });

  it("문장 안에서 쓰인 '덱 표지 기재' 같은 표현은 지우지 않는다", () => {
    const s = "실적 3종은 덱 표지 기재. 국내 수치는 내부 확인 후 회신";
    expect(stripInternalRefs(s).text).toBe(s);
  });

  it("'팩트체크' 같은 일반 낱말은 건드리지 않는다", () => {
    const s = "팩트체크 결과를 먼저 확인하세요.";
    expect(stripInternalRefs(s).text).toBe(s);
  });

  it("두 번 적용해도 결과가 같다 (멱등)", () => {
    for (const c of CASES) {
      const once = stripInternalRefs(c.input).text;
      expect(stripInternalRefs(once).text).toBe(once);
    }
  });
});
