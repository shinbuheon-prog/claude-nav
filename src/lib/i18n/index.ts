import { ja } from "./ja";
import { ko, type MessageKey } from "./ko";

/**
 * 고객 화면 i18n 기반 (S3-4, Q107). 지금은 ko가 기본이고 ja는 자리만 있다.
 *  - 로케일은 쿠키 `nav_locale`(ko|ja)로 정하고, 없으면 ko(`server.ts`의 getLocale). 전환 UI는 일본 파일럿 때 붙인다. 이 파일은 순수 함수만 두어 클라이언트 컴포넌트도 import한다.
 *  - `t(locale, key, params)`: 사전에 없으면 ko → 키 문자열 순으로 대체. `{name}` 자리를 params로 채운다.
 *  - 날짜·금액 포맷은 `fmtDate`·`fmtUsd`로 통일한다(화면에서 직접 toLocaleString을 쓰지 않는다).
 * 운영자 콘솔은 이 모듈을 쓰지 않는다(당사 내부 도구, 한국어 고정).
 */
export type Locale = "ko" | "ja";
export const LOCALES: readonly Locale[] = ["ko", "ja"];
export const DEFAULT_LOCALE: Locale = "ko";
export const LOCALE_COOKIE = "nav_locale";

const DICT: Record<Locale, Partial<Record<MessageKey, string>>> = { ko, ja };

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

export function t(locale: Locale, key: MessageKey, params: Record<string, string | number> = {}): string {
  const raw = DICT[locale][key] ?? ko[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (_, name: string) => (name in params ? String(params[name]) : `{${name}}`));
}

/** 로케일에 묶인 번역 함수. 페이지 함수에서 한 번 만들어 컴포넌트에 넘긴다. */
export const translator = (locale: Locale) => (key: MessageKey, params?: Record<string, string | number>) => t(locale, key, params);
export type T = ReturnType<typeof translator>;

const DATE_LOCALE: Record<Locale, string> = { ko: "ko-KR", ja: "ja-JP" };

/** YYYY-MM-DD (KST). 로케일별 표기 차이는 아직 두지 않는다 — 고객 문서(기준일)와 같은 형식을 유지한다. */
export function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return "—";
  return new Date(new Date(d).getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

export function fmtUsd(usd: number, locale: Locale = DEFAULT_LOCALE): string {
  return `$${usd.toLocaleString(DATE_LOCALE[locale], { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtInt(n: number, locale: Locale = DEFAULT_LOCALE): string {
  return n.toLocaleString(DATE_LOCALE[locale]);
}
