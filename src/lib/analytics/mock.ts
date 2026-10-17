import type { AnalyticsFetch } from "./client";
import { DAY_MS, utcDay } from "./calc";

/**
 * 공식 스키마 모양을 흉내 낸 Analytics API 모의 서버 (F3-65·78). 테스트와 시연 시드가 실제 수집 파이프라인을 통과시키는 데 쓴다.
 * 값은 전부 가상이다(고객 데이터 아님). 응답 필드명은 레퍼런스에서 가져왔고, 값의 분포와 400 메시지 문구는 추정이다.
 */

export const MOCK_GROUPS = ["rbac_group_0001a1b2", "rbac_group_0002c3d4", "rbac_group_0003e5f6"];
const MODELS = ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"];
const PRODUCTS = ["chat", "claude_code", "cowork"];
const USERS = Array.from({ length: 12 }, (_, i) => ({ user_id: `user_demo${String(i + 1).padStart(2, "0")}`, email: `member${String(i + 1).padStart(2, "0")}@demo.example`, name: `시연 사용자 ${i + 1}` }));

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** 문자열 키에서 0~1 값을 결정적으로 뽑는다. */
const rnd = (key: string) => (hash(key) % 10000) / 10000;

export type MockOptions = {
  /** 현재 시각 (기본: 지금) */
  now?: Date;
  /** 최신 가능일이 오늘보다 며칠 전인지 (기본 2: 1일 지연 + 파이프라인 여유) */
  lagDays?: number;
  seats?: number | null;
  /** 이 경로(접미사)는 지정한 상태 코드로 실패시킨다 (테스트용). 횟수 제한 가능 */
  fail?: { suffix: string; status: number; times?: number; body?: string }[];
  /** 그룹 분해 응답이 100그룹을 채운 것처럼 보이게 한다 */
  fullBuckets?: boolean;
  calls?: string[];
};

export function createMockFetch(o: MockOptions = {}): AnalyticsFetch {
  const now = o.now ?? new Date();
  const lag = o.lagDays ?? 2;
  const seats = o.seats === undefined ? 50 : o.seats;
  const latest = utcDay(new Date(now.getTime() - lag * DAY_MS));
  const failLeft = new Map((o.fail ?? []).map((f, i) => [i, f.times ?? Infinity]));
  const refreshed = new Date(now.getTime() - 5 * 3600_000);

  const json = (status: number, body: unknown) => ({ ok: status < 400, status, headers: { get: () => null }, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
  const days = (from: string, toExcl: string) => {
    const out: string[] = [];
    for (let t = new Date(`${from}T00:00:00Z`).getTime(); t < new Date(`${toExcl}T00:00:00Z`).getTime(); t += DAY_MS) out.push(utcDay(new Date(t)));
    return out;
  };

  return async (url) => {
    const u = new URL(url);
    const path = u.pathname.replace("/v1/organizations/analytics", "");
    o.calls?.push(path);
    for (const [i, f] of (o.fail ?? []).entries()) {
      if (path.endsWith(f.suffix) && (failLeft.get(i) ?? 0) > 0) {
        failLeft.set(i, (failLeft.get(i) ?? 0) - 1);
        return json(f.status, f.body ?? "mock failure");
      }
    }
    const q = (k: string) => u.searchParams.get(k);
    const qa = (k: string) => u.searchParams.getAll(`${k}[]`);

    // 일 단위 구간 엔드포인트 (summaries)
    if (path === "/summaries") {
      const start = q("starting_date")!;
      const end = q("ending_date") ?? utcDay(new Date(now.getTime() + DAY_MS));
      if (end > utcDay(new Date(new Date(`${latest}T00:00:00Z`).getTime() + DAY_MS))) return json(400, `Data for ${end} is not available yet. The most recent available day is ${latest}.`);
      const data = days(start, end).map((d) => {
        const base = 0.55 + rnd(`m${d}`) * 0.15;
        const mau = seats ? Math.round(seats * base) : Math.round(30 * base);
        const dau = Math.round(mau * (0.45 + rnd(`d${d}`) * 0.15));
        return {
          starting_at: `${d}T00:00:00Z`, ending_at: `${utcDay(new Date(new Date(`${d}T00:00:00Z`).getTime() + DAY_MS))}T00:00:00Z`,
          assigned_seat_count: seats, pending_invite_count: seats == null ? null : 3,
          daily_active_user_count: dau, weekly_active_user_count: Math.round(mau * 0.85), monthly_active_user_count: mau,
          daily_adoption_rate: seats ? dau / seats : null, weekly_adoption_rate: seats ? (mau * 0.85) / seats : null, monthly_adoption_rate: seats ? mau / seats : null,
          cowork_daily_active_user_count: Math.round(dau * 0.2), cowork_weekly_active_user_count: Math.round(mau * 0.2), cowork_monthly_active_user_count: Math.round(mau * 0.25),
          chat_daily_active_user_count: Math.round(dau * 0.9), chat_weekly_active_user_count: Math.round(mau * 0.8), chat_monthly_active_user_count: Math.round(mau * 0.9),
          claude_code_daily_active_user_count: Math.round(dau * 0.3), claude_code_weekly_active_user_count: Math.round(mau * 0.3), claude_code_monthly_active_user_count: Math.round(mau * 0.35),
        };
      });
      return json(200, { data, summaries: data, next_page: null });
    }

    // 시간 버킷 엔드포인트 (cost_report, usage_report)
    if (path === "/cost_report" || path === "/usage_report") {
      const start = utcDay(new Date(q("starting_at")!));
      const end = q("ending_at") ? utcDay(new Date(q("ending_at")!)) : utcDay(new Date(Math.min(now.getTime(), new Date(`${start}T00:00:00Z`).getTime() + 31 * DAY_MS)));
      const span = (new Date(`${end}T00:00:00Z`).getTime() - new Date(`${start}T00:00:00Z`).getTime()) / DAY_MS;
      if (span > 31) return json(400, "The range may span at most 31 days.");
      const limit = Math.min(31, Number(q("limit") ?? 7));
      const offset = Number(q("page") ?? 0);
      const all = days(start, end).filter((d) => d <= utcDay(now));
      const slice = all.slice(offset, offset + limit);
      const groupBy = qa("group_by");
      const groups = groupBy.includes("rbac_group_id") ? MOCK_GROUPS : [null];
      const models = groupBy.includes("model") ? MODELS : [null];
      const products = groupBy.includes("product") ? PRODUCTS : [null];
      const data = slice.map((d) => {
        const results: Record<string, unknown>[] = [];
        for (const g of groups) for (const m of models) for (const p of products) {
          const k = `${d}${g}${m}${p}`;
          const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
          const f = (weekday === 0 || weekday === 6 ? 0.25 : 1) * (0.5 + rnd(k));
          const tokensIn = Math.round(f * 900_000);
          const tokensOut = Math.round(f * 160_000);
          if (path === "/cost_report") {
            const cents = f * (m === "claude-opus-5-5" ? 2400 : m === "claude-haiku-5-5" ? 260 : 900);
            results.push({ amount: cents.toFixed(6), list_amount: (cents * 1.1).toFixed(6), currency: "USD", model: m, product: p, rbac_group_id: g, requests: Math.round(f * 400), cost_type: null, token_type: null, context_window: null, inference_geo: null, speed: null, claude_tag_category: null, claude_tag_user_id: null, slack_channel_id: null });
          } else {
            results.push({ uncached_input_tokens: Math.round(tokensIn * 0.6), cache_read_input_tokens: Math.round(tokensIn * 0.3), cache_creation: { ephemeral_5m_input_tokens: Math.round(tokensIn * 0.1), ephemeral_1h_input_tokens: 0 }, output_tokens: tokensOut, server_tool_use: { web_search_requests: 0 }, model: m, product: p, rbac_group_id: g, requests: Math.round(f * 400), context_window: null, inference_geo: null, speed: null, claude_tag_category: null, claude_tag_user_id: null, slack_channel_id: null });
          }
        }
        if (o.fullBuckets) while (results.length < 100) results.push({ ...results[0] });
        return { starting_at: `${d}T00:00:00Z`, ending_at: `${utcDay(new Date(new Date(`${d}T00:00:00Z`).getTime() + DAY_MS))}T00:00:00Z`, results };
      });
      const more = offset + limit < all.length;
      return json(200, { data, data_refreshed_at: refreshed.toISOString(), has_more: more, next_page: more ? String(offset + limit) : null, organization_id: "org_demo" });
    }

    // 사용자별 합산 (user_cost_report, user_usage_report)
    if (path === "/user_cost_report" || path === "/user_usage_report") {
      const start = utcDay(new Date(q("starting_at")!));
      const limit = Math.min(1000, Number(q("limit") ?? 20));
      const offset = Number(q("page") ?? 0);
      const rows = USERS.map((usr, i) => {
        const f = 0.3 + rnd(`u${usr.user_id}${start.slice(0, 7)}`) * (i < 3 ? 4 : 1);
        const actor = { type: "user_actor", user_id: usr.user_id, email: usr.email, email_address: usr.email, name: usr.name, deleted: false };
        return path === "/user_cost_report"
          ? { actor, amount: (f * 5200).toFixed(6), list_amount: (f * 5700).toFixed(6), currency: "USD", requests: Math.round(f * 900), starting_at: null, ending_at: null, model: null, product: null, rbac_group_id: null, cost_type: null, token_type: null }
          : { actor, total_tokens: Math.round(f * 4_000_000), uncached_input_tokens: Math.round(f * 2_000_000), cache_read_input_tokens: Math.round(f * 1_000_000), cache_creation: { ephemeral_5m_input_tokens: Math.round(f * 300_000), ephemeral_1h_input_tokens: 0 }, output_tokens: Math.round(f * 700_000), requests: Math.round(f * 900), starting_at: null, ending_at: null, model: null, product: null, rbac_group_id: null };
      });
      const slice = rows.slice(offset, offset + limit);
      const more = offset + limit < rows.length;
      return json(200, { data: slice, data_refreshed_at: refreshed.toISOString(), has_more: more, next_page: more ? String(offset + limit) : null, organization_id: "org_demo" });
    }

    // 채택 현황 롤업
    if (path === "/apps/chat/projects") {
      const data = ["고객 응대 정리", "회의록 요약", "영업 제안서 초안", "사내 규정 Q&A"].map((n, i) => ({ project_id: `claude_proj_demo${i}`, project_name: n, distinct_user_count: 12 - i * 2, message_count: 340 - i * 70, created_by: { type: "user", id: USERS[i].user_id, email_address: USERS[i].email }, user_id: null }));
      return json(200, { data, next_page: null });
    }
    if (path === "/skills") {
      const data = ["docx-report", "meeting-notes", "csv-cleaner"].map((n, i) => ({ skill_name: n, skill_display_name: n, distinct_user_count: 9 - i * 3, invocation_count: 120 - i * 40, chat_metrics: { distinct_conversation_skill_used_count: 10 }, claude_code_metrics: { distinct_session_skill_used_count: 2 }, cowork_metrics: { distinct_session_skill_used_count: 3 }, office_metrics: {} }));
      return json(200, { data, next_page: null });
    }
    if (path === "/connectors") {
      const data = ["slack", "atlassian", "google_drive"].map((n, i) => ({ connector_name: n, connector_display_name: n, distinct_user_count: 10 - i * 3, read_call_count: 500 - i * 150, write_call_count: 60 - i * 20, chat_metrics: { distinct_conversation_connector_used_count: 12 }, claude_code_metrics: {}, cowork_metrics: {}, office_metrics: {} }));
      return json(200, { data, next_page: null });
    }
    return json(404, "mock: unknown path " + path);
  };
}
