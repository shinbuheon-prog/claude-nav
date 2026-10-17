import { buildQuery, parseLatestAvailable } from "./calc";

/**
 * Claude Enterprise Analytics API 클라이언트 (F3-65·77). 실키로는 아직 검증하지 못했다(P5).
 * 응답 모양은 공식 레퍼런스(platform.claude.com/docs/en/api/beta/organization/analytics)를 따른다.
 */

export const ANALYTICS_BASE = "https://api.anthropic.com/v1/organizations/analytics";
export const ANTHROPIC_VERSION = "2023-06-01";

export type AnalyticsFetch = (url: string, init: { method: "GET"; headers: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

/** 401·403: 키 문제. 수집을 멈추고 "키 확인 필요"로 표시한다. */
export class AuthError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "AuthError";
  }
}

/** 그 밖의 비정상 응답. 400이면 메시지에서 "가장 최근 사용 가능한 날"을 뽑아 둔다(추정). */
export class ApiError extends Error {
  latestAvailable: string | null;
  constructor(public status: number, public body: string) {
    super(`HTTP ${status}: ${body.slice(0, 300)}`);
    this.name = "ApiError";
    this.latestAvailable = status === 400 ? parseLatestAvailable(body) : null;
  }
}

export type ClientOptions = {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: AnalyticsFetch;
  /** 분당 요청 상한. 공식 한도 60의 절반인 30이 기본 (F3-77). 0이면 간격 없음(테스트) */
  maxRpm?: number;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

export type Page<T> = { data: T[]; next_page?: string | null; has_more?: boolean; data_refreshed_at?: string | null; [k: string]: unknown };

export class AnalyticsClient {
  private last = 0;
  private opts: Required<Omit<ClientOptions, "apiKey">> & { apiKey: string };
  calls = 0;

  constructor(o: ClientOptions) {
    this.opts = {
      baseUrl: ANALYTICS_BASE,
      fetchImpl: fetch as unknown as AnalyticsFetch,
      maxRpm: 30,
      maxRetries: 3,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      now: () => Date.now(),
      ...o,
    };
  }

  /** 호출 사이 최소 간격(60000/maxRpm ms)을 지킨다. */
  private async pace() {
    if (this.opts.maxRpm > 0) {
      const gap = 60_000 / this.opts.maxRpm;
      const wait = this.last + gap - this.opts.now();
      if (wait > 0) await this.opts.sleep(wait);
    }
    this.last = this.opts.now();
  }

  /** 429는 Retry-After(없으면 지수 대기)만큼 쉬고 최대 maxRetries회, 5xx는 2회까지 다시 시도한다. */
  async get<T = unknown>(path: string, params: Parameters<typeof buildQuery>[0] = {}): Promise<T> {
    const qs = buildQuery(params);
    const url = `${this.opts.baseUrl}${path}${qs ? `?${qs}` : ""}`;
    let attempt = 0;
    for (;;) {
      await this.pace();
      this.calls++;
      const res = await this.opts.fetchImpl(url, { method: "GET", headers: { "x-api-key": this.opts.apiKey, "anthropic-version": ANTHROPIC_VERSION, accept: "application/json" } });
      const text = await res.text();
      if (res.ok) {
        try {
          return JSON.parse(text) as T;
        } catch {
          throw new ApiError(res.status, `JSON이 아닌 응답: ${text.slice(0, 120)}`);
        }
      }
      if (res.status === 401 || res.status === 403) throw new AuthError(res.status, text.slice(0, 200));
      if (res.status === 429 && attempt < this.opts.maxRetries) {
        const ra = Number(res.headers.get("retry-after"));
        await this.opts.sleep((Number.isFinite(ra) && ra > 0 ? ra : 2 ** attempt * 5) * 1000);
        attempt++;
        continue;
      }
      if (res.status >= 500 && attempt < 2) {
        await this.opts.sleep(2 ** attempt * 2000);
        attempt++;
        continue;
      }
      throw new ApiError(res.status, text);
    }
  }

  /**
   * next_page 커서를 따라 모든 페이지를 모은다. 커서는 질의에 묶여 있으므로 파라미터를 바꾸지 않고 page만 더한다.
   * 마지막 응답의 data_refreshed_at을 함께 돌려준다.
   */
  async list<T>(path: string, params: Parameters<typeof buildQuery>[0] = {}, maxPages = 50): Promise<{ rows: T[]; refreshedAt: string | null; pages: number }> {
    const rows: T[] = [];
    let page: string | undefined;
    let refreshedAt: string | null = null;
    let pages = 0;
    do {
      const r = await this.get<Page<T>>(path, { ...params, page });
      rows.push(...(r.data ?? []));
      if (r.data_refreshed_at) refreshedAt = r.data_refreshed_at;
      page = r.next_page ?? undefined;
      pages++;
    } while (page && pages < maxPages);
    return { rows, refreshedAt, pages };
  }
}
