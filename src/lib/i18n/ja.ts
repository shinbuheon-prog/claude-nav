import type { MessageKey } from "./ko";

/**
 * 일본어 사전 — **자리만 있다**(Q107). 일본 파일럿이 확정되면 번역을 채운다. 없는 키는 ko로 대체된다.
 * 번역은 사람이 검수한 것만 넣는다(기계 번역 그대로 넣지 않는다).
 */
export const ja: Partial<Record<MessageKey, string>> = {
  "app.title": "Claude 導入ナビゲーター",
  "nav.ask": "問い合わせ",
  "nav.faq": "確定FAQ",
  "nav.admin": "管理",
  "nav.logout": "ログアウト",
};
