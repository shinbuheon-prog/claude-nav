/**
 * 한국어 질문 → 영문 공식 문서 검색어 사전 (ADR-014 ⑤ A안, EMBEDDING_DECISION_2026-10-25 §3).
 * 공식 문서 청크는 영문이고 임직원 질문은 한국어라 어휘 검색이 닿지 않는 문제를, 임베딩(DN-4 뒤) 전까지 사전으로 메운다.
 *  - 순수 함수. 질문 전체를 공백 없이 비교하므로 조사가 붙어도("감사 로그는") 맞는다. 긴 키부터 본다.
 *  - 값은 영문 검색어(복수형·동의어 포함). 사전 밖 표현은 여전히 미검출 — 골든 20문항으로 효과를 재고 단어를 더한다.
 *  - 실제 제품 용어가 아니라 검색 보조 어휘다. 고객명·개인정보를 넣지 않는다.
 */
export const KO_EN: Readonly<Record<string, readonly string[]>> = {
  "감사 로그": ["audit", "audit log", "audit logs"], // 공백 없이 비교하므로 "감사로그"도 여기에 걸린다
  "로그": ["log", "logs"],
  "보존 기간": ["retention", "retention period"],
  "보존": ["retention", "retain"],
  "리걸 홀드": ["legal hold"],
  "법적 보류": ["legal hold"],
  "법무 보존": ["legal hold"],
  "시트": ["seat", "seats"],
  "좌석": ["seat", "seats"],
  "초대": ["invite", "invitation"],
  "구성원": ["member", "members"],
  "멤버": ["member", "members"],
  "사용자": ["user", "users", "member"],
  "관리자": ["admin", "admins", "administrator"],
  "소유자": ["owner", "owners"],
  "비활성화": ["deactivate", "deactivated", "deactivation"],
  "퇴사": ["deactivate", "offboarding", "remove member"],
  "플랜": ["plan", "plans"],
  "요금": ["billing", "pricing", "price"],
  "청구": ["billing", "invoice"],
  "결제": ["payment", "billing"],
  "단가": ["price", "pricing"],
  "한도": ["limit", "limits", "quota"],
  "사용량": ["usage"],
  "외부 공유": ["sharing", "share externally", "external sharing"],
  "공유": ["share", "sharing"],
  "프로젝트": ["project", "projects"],
  "파일": ["file", "files", "upload"],
  "설정": ["settings", "configure"],
  "조직": ["organization", "org"],
  "내보내기": ["export"],
  "내보내": ["export"],
  "비밀번호": ["password"],
  "로그인": ["sign in", "login", "log in"],
  "도메인": ["domain"],
  "암호화": ["encryption", "encrypted"],
  "대화": ["conversation", "conversations", "chat"],
  "삭제": ["delete", "deletion", "deleted"],
  "모바일": ["mobile", "mobile app"],
  "앱": ["app"],
  "데이터": ["data"],
  "보안": ["security"],
  "권한": ["permission", "permissions", "role"],
  "역할": ["role", "roles"],
  "계정": ["account", "accounts"],
  "이메일": ["email"],
  "인증": ["authentication", "verify"],
  "통합": ["integration"],
  "커넥터": ["connector", "connectors"],
  "스킬": ["skill", "skills"],
  "모델": ["model", "models"],
  "토큰": ["token", "tokens"],
  "리포트": ["report", "analytics"],
  "대시보드": ["dashboard", "analytics"],
  "학습": ["training", "train"],
  "약관": ["terms", "commercial terms"],
  "계약": ["contract", "agreement"],
  "지원": ["support"],
  "제한": ["limit", "restriction"],
  "기능": ["feature", "features"],
};

const squash = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

export type Expansion = { terms: string[]; matched: string[] };

/** 질문에 들어 있는 사전 키(긴 것 우선, 겹치면 긴 키만)를 찾아 영문 검색어를 돌려준다. 중복 제거. */
export function expandQueryTerms(question: string, dict: Readonly<Record<string, readonly string[]>> = KO_EN): Expansion {
  const q = squash(question);
  const keys = Object.keys(dict).sort((a, b) => squash(b).length - squash(a).length);
  const matched: string[] = [];
  const terms = new Set<string>();
  let remaining = q;
  for (const k of keys) {
    const sk = squash(k);
    if (!sk || !remaining.includes(sk)) continue;
    matched.push(k);
    for (const t of dict[k]) terms.add(t.toLowerCase());
    remaining = remaining.split(sk).join(" "); // 겹치는 짧은 키("로그" ⊂ "감사 로그")가 다시 잡히지 않게 지운다
  }
  return { terms: [...terms], matched };
}

/** 검색용: 원 질문 + 영문 검색어를 한 문자열로. 사전에 걸린 것이 없으면 원 질문 그대로. */
export function expandQuestion(question: string): { text: string; extraTokens: string[] } {
  const { terms } = expandQueryTerms(question);
  if (!terms.length) return { text: question, extraTokens: [] };
  return { text: `${question} ${terms.join(" ")}`, extraTokens: terms };
}
