/**
 * FAQ 메타 필드 (RV-43·44): articleType · audience · appliesTo.
 * 의존성이 없는 순수 규칙이라 Node 단독 스크립트(백필)에서도 그대로 쓴다.
 * 규칙은 "제안"만 한다. 확정은 승인 화면의 사람이 한다 (P2).
 */

export const ARTICLE_TYPES = ["how_to", "troubleshooting", "faq", "known_issue", "reference"] as const;
export const AUDIENCES = ["admin", "member", "both"] as const;
export const PLANS = ["team", "enterprise", "bedrock"] as const;
/** appliesTo에 들어갈 수 있는 값: 플랜 3종 + 전체(all). 빈 배열은 "미지정". */
export const APPLIES_TO = [...PLANS, "all"] as const;

export type ArticleType = (typeof ARTICLE_TYPES)[number];
export type Audience = (typeof AUDIENCES)[number];
export type Plan = (typeof PLANS)[number];

export const ARTICLE_TYPE_LABEL: Record<ArticleType, string> = {
  how_to: "방법 안내",
  troubleshooting: "문제 해결",
  faq: "FAQ",
  known_issue: "알려진 제한",
  reference: "기준 정보",
};
export const AUDIENCE_LABEL: Record<Audience, string> = { admin: "관리자", member: "임직원", both: "공통" };
export const PLAN_LABEL: Record<string, string> = { team: "Team", enterprise: "Enterprise", bedrock: "Bedrock", all: "전체 플랜" };

export type MetaSuggestion = { articleType: ArticleType; audience: Audience; appliesTo: string[] };

function has(re: RegExp, s: string) {
  return re.test(s);
}

/** 질문·답·카테고리 문구에서 메타를 제안한다. 근거가 없으면 appliesTo는 비워 둔다(미지정). */
export function suggestMeta(question: string, answer: string, category?: string | null): MetaSuggestion {
  const q = question;
  const text = `${question}\n${answer}`;

  let articleType: ArticleType = "faq";
  if (has(/오류|에러|실패|안 ?됩니다|안 ?돼|동작하지|접속이 안|해결/, q)) articleType = "troubleshooting";
  else if (has(/지원되지 않|미지원|제한 사항|제약|아직 .{0,10}(안|않)|알려진 (문제|이슈)/, text)) articleType = "known_issue";
  else if (has(/방법|어떻게|설정하|하려면|절차|등록하|연동하|가입하/, q)) articleType = "how_to";
  else if (has(/한도|단가|요금|가격|비교표|목록|기준|얼마/, q)) articleType = "reference";

  const adminRe = /관리자|오너|Owner|SSO|SCIM|도메인|조직 설정|청구|결제|계약|시트 (배정|관리|수)|Compliance|감사 로그|Analytics|Primary/i;
  const memberRe = /내 (계정|대화|데이터)|개별 사용자|임직원이|직원이|개인 (계정|프로젝트)|Skill을? (쓰|사용)|프롬프트/;
  const adm = has(adminRe, text) || (category ? ["과금", "청구", "계약구조", "시트"].includes(category) : false);
  const mem = has(memberRe, text);
  const audience: Audience = adm && !mem ? "admin" : mem && !adm ? "member" : "both";

  const appliesTo: string[] = [];
  if (has(/모든 플랜|전 플랜|플랜 (무관|공통)|전체 플랜/, text)) appliesTo.push("all");
  else {
    if (has(/Enterprise|엔터프라이즈/i, text)) appliesTo.push("enterprise");
    if (has(/\bTeam\b|팀 플랜|Team 플랜/, text)) appliesTo.push("team");
    if (has(/Bedrock|베드록/i, text)) appliesTo.push("bedrock");
  }
  return { articleType, audience, appliesTo };
}

/** 저장 전 정규화·검증. 잘못된 값이면 사유 문자열, 아니면 정규화한 값을 돌려준다. */
export function normalizeMeta(input: { articleType: string; audience: string; appliesTo: string[] }): { ok: true; value: MetaSuggestion } | { ok: false; reason: string } {
  if (!(ARTICLE_TYPES as readonly string[]).includes(input.articleType)) return { ok: false, reason: `알 수 없는 문서 유형: ${input.articleType}` };
  if (!(AUDIENCES as readonly string[]).includes(input.audience)) return { ok: false, reason: `알 수 없는 대상: ${input.audience}` };
  const bad = input.appliesTo.find((p) => !(APPLIES_TO as readonly string[]).includes(p));
  if (bad) return { ok: false, reason: `알 수 없는 적용 플랜: ${bad}` };
  const set = [...new Set(input.appliesTo)];
  const appliesTo = set.includes("all") ? ["all"] : set.sort();
  return { ok: true, value: { articleType: input.articleType as ArticleType, audience: input.audience as Audience, appliesTo } };
}

/** 질문자 플랜과 FAQ의 적용 플랜 비교 (RV-45). 다르면 안내 문구를 돌려준다. 어느 쪽이 비어 있으면 안내하지 않는다. */
export function planNotice(userPlan: string | null | undefined, appliesTo: string[]): string {
  if (!userPlan || appliesTo.length === 0 || appliesTo.includes("all") || appliesTo.includes(userPlan)) return "";
  const names = appliesTo.map((p) => PLAN_LABEL[p] ?? p).join("·");
  return `이 답은 ${names} 플랜 기준입니다. 현재 플랜(${PLAN_LABEL[userPlan] ?? userPlan})과 다를 수 있습니다.`;
}

/** 정렬 가중(RV-45): 플랜이 맞으면 1, 다르면 0, 판단 불가면 0.5. 후보를 제외하지 않고 순서에만 반영한다. */
export function planFit(userPlan: string | null | undefined, appliesTo: string[]): number {
  if (!userPlan || appliesTo.length === 0) return 0.5;
  return appliesTo.includes("all") || appliesTo.includes(userPlan) ? 1 : 0;
}
