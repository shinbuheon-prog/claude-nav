/**
 * Silver 단계 정제: 답변 본문에 섞인 "내부 작업 문서 표기"를 걷어낸다 (2026-10-17).
 *
 * 76문항 매핑 같은 내부 정리 자료는 답 끝에 "덱 05장", "운영 p10", "팩트 ①" 같은 작업 메모를 붙여 두었다.
 * 고객이 보는 FAQ 본문에 나가면 안 되고, 출처는 어차피 sourceRefs(파일·페이지)와 officialRefs(공식 URL)가 담당한다.
 * 의미를 바꾸지 않도록 "문서 위치 표기"와 "작업 상태 메모"만 제거하고, 제거한 토큰은 호출자가 meta에 남겨 사람이 확인한다.
 * 문장 안에서 쓰인 표현("…은 덱 표지 기재")은 지우면 문장이 깨지므로 대상에서 뺀다.
 * 순수 함수라 DB 없이 테스트한다.
 */
export type CleanResult = { text: string; removed: string[] };

const REFS: RegExp[] = [
  // 검증·정정 메모. 지원 채널 메모에는 고객사 사례가 섞여 있다
  /\s*\(\s*\d{6,}\s*·\s*\d{2}-\d{2}\s*확인\s*\)/g, // (9970975 · 08-31 확인)
  /\s*\([^()]*지원 채널 확인[^()]*\)/g, // (… 지원 채널 확인 08-25)
  /\s*—\s*Anthropic 지원팀 서면 확인 \d{2}-\d{2}/g, // — Anthropic 지원팀 서면 확인 08-21
  /\d{6,}\s*원문 확인\s*\(\s*\d{4}-\d{2}-\d{2}\s*\)/g, // 9970975 원문 확인(2026-08-31)
  /\s*\(\d{4}-\d{2}-\d{2} 정정:.*?\(README_폴더규칙 기준\)\)/g, // 들여오기 때 붙은 정정 메모
  // 작업 상태 문구
  /\*\*경계 확정 문안 있음\*\*\s*—\s*/g,
  // 마스터 덱·가이드의 위치 표기
  /rev\.\d+\s*§\d+/g,
  /덱\s*p\.\d+/g,
  /덱\s*\d+(?:\/\d+)?\s*장(?:\s*논리)?/g,
  /비교\s*\d+(?:~\d+)?\s*쪽/g,
  /운영\s*p\d+(?:~\d+)?(?:\s*·\s*p\d+(?:~\d+)?)*(?:\s*함정[①-⑩])?/g,
  /Team회신\s*\d+번/g,
  /아키\s*장표\s*제시/g,
  /팩트(?=\s*[①-⑩🚨]|\s+확정)(?:\s*[①-⑩🚨])?(?:\([^()]*\))?(?:\s*·\s*재검수)?(?:\s*확정)?/gu,
  // 내부 근거 인덱스 코드. 공식 URL 연결은 officialRefs가 맡는다
  /\b[RPE]-\d+(?:\s*[~·]\s*[RPE]?-?\d+)*/g,
];

export function stripInternalRefs(input: string): CleanResult {
  let text = input;
  const removed: string[] = [];
  for (const re of REFS) {
    text = text.replace(re, (m) => {
      const t = m.trim();
      if (t) removed.push(t);
      return "";
    });
  }
  text = text
    .replace(/\(\s*\)|「\s*」/g, "") // 비어 버린 괄호
    .replace(/\s*[·+—]\s*(?=[.,)]|\s*$)/g, "") // 끝에 매달린 구분자
    .replace(/^\s*[·+—]\s*/, "") // 맨 앞에 남은 구분자
    .replace(/\.\s*[·+—]\s*/g, ". ") // 마침표 뒤에 남은 구분자. 공백은 유지한다
    .replace(/\n\s*[·+—]\s*/g, "\n")
    .replace(/\s+([.,)])/g, "$1") // 문장부호 앞 공백
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return { text, removed: [...new Set(removed)] };
}
