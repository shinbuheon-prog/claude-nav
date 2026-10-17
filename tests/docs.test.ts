import { describe, expect, it } from "vitest";
import { articleId, findEffectiveDate, hashBody, htmlToText, lineOps, normalizeBody, numberChanges, numbersIn, parseLlmsSections, summarizeDiff } from "../src/lib/docs/diff";
import { codesAffectedBy } from "../src/lib/docs/check";
import { sourceFor } from "../src/lib/docs/fetch";

describe("해시 규칙 (RV-57)", () => {
  it("줄바꿈 통일과 줄 끝 공백 제거만 한다", () => {
    expect(normalizeBody("a  \r\nb\t\r\n\r\n")).toBe("a\nb");
    expect(normalizeBody("﻿a\nb")).toBe("a\nb");
  });
  it("줄바꿈 방식이 달라도 같은 해시, 내용이 다르면 다른 해시", () => {
    expect(hashBody(normalizeBody("x\r\ny"))).toBe(hashBody(normalizeBody("x\ny  ")));
    expect(hashBody(normalizeBody("x\ny"))).not.toBe(hashBody(normalizeBody("x\nz")));
  });
  it("중간 공백이나 대소문자는 건드리지 않는다 (가공 최소화)", () => {
    expect(normalizeBody("A  b")).toBe("A  b");
  });
});

describe("줄 단위 diff와 숫자 변경 강조 (RV-41)", () => {
  const oldT = "# 한도\n입력 $3 / 100만 토큰\n출력 $15\n기간 30일";
  const newT = "# 한도\n입력 $4 / 100만 토큰\n출력 $15\n기간 30일\n새 줄";
  it("바뀐 줄만 +/-로 나온다", () => {
    const ops = lineOps(oldT, newT).filter((o) => o.op !== " ");
    expect(ops).toEqual([{ op: "-", line: "입력 $3 / 100만 토큰" }, { op: "+", line: "입력 $4 / 100만 토큰" }, { op: "+", line: "새 줄" }]);
  });
  it("숫자 토큰 차이를 뽑고 같은 숫자는 상쇄한다", () => {
    expect(numbersIn("월 1,000건, 3.5%, $15")).toEqual(["1,000", "3.5%", "$15"]);
    const s = summarizeDiff(oldT, newT);
    expect(s.addedLines).toBe(2);
    expect(s.removedLines).toBe(1);
    expect(s.numberChanges).toEqual({ added: ["$4"], removed: ["$3"] });
  });
  it("숫자가 같은 줄 이동은 숫자 변경으로 보지 않는다", () => {
    expect(numberChanges(["한도 100"], ["한도 100"])).toEqual({ added: [], removed: [] });
  });
  it("diff 문구는 변경 줄 앞뒤 1줄 문맥만 담고 건너뛴 구간은 @@로 표시한다", () => {
    const base = Array.from({ length: 12 }, (_, i) => `줄${i}`);
    const changed = [...base];
    changed[1] = "바뀜A";
    changed[10] = "바뀜B";
    const s = summarizeDiff(base.join("\n"), changed.join("\n"));
    expect(s.diffText).toContain("@@");
    expect(s.diffText).toContain("- 줄1");
    expect(s.diffText).toContain("+ 바뀜B");
    expect(s.diffText).not.toContain("줄5");
  });
  it("같은 본문이면 변경 0", () => {
    const s = summarizeDiff("a\nb", "a\nb");
    expect([s.addedLines, s.removedLines]).toEqual([0, 0]);
  });
  it("너무 긴 diff는 잘린다", () => {
    const s = summarizeDiff("x", Array.from({ length: 3000 }, (_, i) => `줄 ${i}`).join("\n"), 500);
    expect(s.truncated).toBe(true);
    expect(s.diffText.length).toBeLessThan(600);
  });
});

describe("약관 HTML (R-19)", () => {
  const html = `<html><head><style>.a{}</style><script>var x=1</script></head><body><nav>메뉴</nav><main><h1>Commercial Terms</h1><p>Effective June 17, 2025</p><p>Welcome &amp; hello</p></main></body></html>`;
  it("main 본문만 텍스트로 뽑고 스크립트·스타일은 버린다", () => {
    const t = htmlToText(html);
    expect(t).toContain("Commercial Terms");
    expect(t).toContain("Welcome & hello");
    expect(t).not.toContain("var x");
    expect(t).not.toContain("메뉴");
  });
  it("Effective 문구에서 발효일을 찾는다", () => {
    expect(findEffectiveDate("Effective June 17, 2025\nblah")).toBe("June 17, 2025");
    expect(findEffectiveDate("Effective as of March 3, 2026")).toBe("March 3, 2026");
    expect(findEffectiveDate("no date here")).toBeNull();
  });
});

describe("수집 주소 규칙 (RV-38)", () => {
  it("문서 호스트는 .md 원문을, 그 밖은 HTML 그대로", () => {
    expect(sourceFor("https://support.claude.com/en/articles/9970975")).toEqual({ fetchUrl: "https://support.claude.com/en/articles/9970975.md", kind: "md" });
    expect(sourceFor("https://platform.claude.com/docs/en/manage-claude/analytics-api/")).toEqual({ fetchUrl: "https://platform.claude.com/docs/en/manage-claude/analytics-api.md", kind: "md" });
    expect(sourceFor("https://www.anthropic.com/legal/commercial-terms").kind).toBe("html");
  });
});

describe("llms.txt 신규 문서 후보 (RV-39)", () => {
  const txt = [
    "# Claude Help Center", "## English", "### Claude", "- [x](https://support.claude.com/en/articles/1-a.md)",
    "### Team and Enterprise plans", "", "- [What is the Enterprise plan?](https://support.claude.com/en/articles/9797531-what-is-the-enterprise-plan.md)",
    "### Identity management \\(SSO, JIT, SCIM\\)", "- [SSO](https://support.claude.com/en/articles/13132-sso.md)",
    "### Claude Code", "- [cc](https://support.claude.com/en/articles/99-cc.md)",
    "## Français", "### Forfaits Équipe et Entreprise", "- [fr](https://support.claude.com/fr/articles/5-x.md)",
  ].join("\n");
  const links = parseLlmsSections(txt, ["Team and Enterprise plans", "Identity management", "Claude Cowork"]);
  it("영어 구역의 지정 절만 읽는다", () => {
    expect(links.map((l) => l.section)).toEqual(["Team and Enterprise plans", "Identity management"]);
    expect(links[0].url).toBe("https://support.claude.com/en/articles/9797531-what-is-the-enterprise-plan");
  });
  it("슬러그가 있든 없든 글 번호가 같으면 같은 글이다", () => {
    expect(articleId(links[0].url)).toBe("9797531");
    expect(articleId("https://support.claude.com/en/articles/9797531")).toBe("9797531");
    expect(articleId("https://www.anthropic.com/legal/commercial-terms")).toBeNull();
  });
});

describe("변경이 닿는 인용 코드 (RV-57)", () => {
  it("현행 약관 R-19는 고정 아카이브 R-18을 인용한 FAQ에도 닿는다", () => {
    expect(codesAffectedBy("R-19")).toEqual(["R-19", "R-18"]);
    expect(codesAffectedBy("R-9")).toEqual(["R-9"]);
    expect(codesAffectedBy(null)).toEqual([]);
  });
});
