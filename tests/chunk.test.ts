import { describe, expect, it } from "vitest";
import { chunkDocument, paragraphs, slugify, splitSections } from "../src/lib/docs/chunk";

/** ADR-014 ② 헤딩 청크 분할 (Q122). 순수 함수. */
const DOC = `# Team and Enterprise plans
Intro paragraph one.

## Add members
You can add members from the admin console.

Second paragraph about seats.

### Roles
Owner, admin, member.

## Audit logs
\`\`\`
# not a heading inside code
curl https://example
\`\`\`

| col | val |
|---|---|
| a | 1 |
`;

describe("splitSections: 헤딩 경로", () => {
  it("헤딩마다 섹션을 나누고 경로는 '제목 > 상위 > 하위'", () => {
    const s = splitSections(DOC, "Doc");
    expect(s.map((x) => x.path.join(" > "))).toEqual([
      "Doc > Team and Enterprise plans",
      "Doc > Team and Enterprise plans > Add members",
      "Doc > Team and Enterprise plans > Add members > Roles",
      "Doc > Team and Enterprise plans > Audit logs",
    ]);
    expect(s[1].anchor).toBe("add-members");
  });
  it("코드 블록 안의 #은 헤딩이 아니다", () => {
    const s = splitSections(DOC, "Doc");
    expect(s[3].lines.join("\n")).toContain("# not a heading inside code");
  });
  it("문서 제목과 같은 H1은 경로에 중복해서 넣지 않는다", () => {
    const s = splitSections("# Manage roles\nintro\n## Custom roles\nbody", "Manage roles");
    expect(s.map((x) => x.path.join(" > "))).toEqual(["Manage roles", "Manage roles > Custom roles"]);
  });
  it("헤딩이 없는 본문은 제목만 경로로 쓴다", () => {
    const s = splitSections("plain text\n\nmore", "약관");
    expect(s).toHaveLength(1);
    expect(s[0].path).toEqual(["약관"]);
    expect(s[0].anchor).toBeNull();
  });
});

describe("paragraphs: 코드 블록·표는 한 문단", () => {
  it("빈 줄로 나누되 코드 블록은 통째로", () => {
    const p = paragraphs(["a", "", "```", "x", "", "y", "```", "", "| t |", "|---|", "| 1 |"]);
    expect(p).toEqual(["a", "```\nx\n\ny\n```", "| t |\n|---|\n| 1 |"]);
  });
});

describe("chunkDocument: 길이 규칙과 해시", () => {
  it("섹션별로 청크가 나오고 idx는 0부터 연속", () => {
    const c = chunkDocument(DOC, "Doc");
    expect(c.map((x) => x.idx)).toEqual([0, 1, 2, 3]);
    expect(c[1].text).toContain("Second paragraph about seats.");
    expect(c.every((x) => x.textHash.length === 32 && x.chars === x.text.length)).toBe(true);
  });
  it("긴 섹션은 문단 경계로 나누고 한도를 넘지 않는다, 짧은 꼬리는 앞에 붙는다", () => {
    const para = "문장입니다. ".repeat(30).trim(); // ~210자
    const body = `# 긴 절\n${Array.from({ length: 8 }, () => para).join("\n\n")}\n\n끝.`;
    const c = chunkDocument(body, "D", 500);
    expect(c.length).toBeGreaterThan(1);
    expect(c.every((x) => x.chars <= 500 + 10)).toBe(true);
    expect(c[c.length - 1].text.endsWith("끝.")).toBe(true);
    expect(c[c.length - 1].chars).toBeGreaterThanOrEqual(80);
  });
  it("문단 하나가 한도보다 길면 문장 단위로 자른다", () => {
    const body = `# 절\n${"This is a sentence. ".repeat(80)}`;
    const c = chunkDocument(body, "D", 300);
    expect(c.length).toBeGreaterThan(3);
    expect(c.every((x) => x.chars <= 310)).toBe(true);
  });
  it("같은 본문이면 같은 해시, 경로가 다르면 다른 해시", () => {
    const a = chunkDocument("# A\nsame text", "D")[0], b = chunkDocument("# A\nsame text", "D")[0], c = chunkDocument("# B\nsame text", "D")[0];
    expect(a.textHash).toBe(b.textHash);
    expect(a.textHash).not.toBe(c.textHash);
  });
  it("slugify는 소문자·하이픈, 한글 유지", () => {
    expect(slugify("Add members (SSO)")).toBe("add-members-sso");
    expect(slugify("감사 로그 내보내기")).toBe("감사-로그-내보내기");
  });
});
