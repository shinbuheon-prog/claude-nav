import { validityNotice } from "./answer";
import { planNotice } from "../review/meta";
import { answerTier, type FreshStage, type Tier } from "../trust";

/** 답변 아래에 붙는 안내 문구와 전체 등급을 만든다 (F1-28 시효, RV-41 재확인, RV-45 플랜, RV-48 등급, RV-54 두 날짜). 순수 함수. */

export type NoticeCite = {
  validFrom: string | null;
  verifiedAt?: string | null;
  appliesTo?: string[];
  tier?: Tier;
  fresh?: FreshStage;
  reconfirmPending?: boolean;
};

export function composeNotice(cites: NoticeCite[], plan: string | null): { notice: string; tier: Tier | null; onlyC: boolean; onlyD: boolean } {
  const notes: string[] = [];
  const v = validityNotice(cites.map((c) => ({ validFrom: c.validFrom, verifiedAt: c.verifiedAt ?? null })));
  if (v) notes.push(v);
  if (cites.some((c) => c.reconfirmPending)) notes.push("인용한 공식 문서의 원문이 갱신되어 담당자가 재확인 중입니다. 최신 내용은 출처의 공식 문서를 확인하세요.");
  else if (cites.some((c) => c.fresh === "stale")) notes.push("검토 주기를 넘긴 FAQ가 포함되어 있습니다.");
  for (const c of cites) {
    const n = planNotice(plan, c.appliesTo ?? []);
    if (n && !notes.includes(n)) notes.push(n);
  }
  const t = answerTier(cites.map((c) => c.tier).filter((x): x is Tier => !!x));
  if (t.onlyC) notes.push("담당자 검수 전 답변입니다(운영자가 작성한 FAQ만 근거로 했습니다).");
  if (t.onlyD) notes.push("공식 문서 발췌만 근거로 한 답변입니다(당사 검수 전). 출처 링크의 원문을 확인하세요.");
  else if (cites.some((c) => c.tier === "D")) notes.push("일부 근거는 공식 문서 발췌(당사 검수 전)입니다.");
  return { notice: notes.join(" "), tier: t.tier, onlyC: t.onlyC, onlyD: t.onlyD };
}
