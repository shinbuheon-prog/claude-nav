import fs from "node:fs";
import path from "node:path";
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet, type JWK } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { __resetProviderCache, __setSessionResolver, AuthRequiredError, ForbiddenError, getProvider, requireSession, sessionToCtx } from "../src/lib/auth";
import { cognitoIssuer, cognitoProvider } from "../src/lib/auth/cognito";
import { devProvider, signDevSession } from "../src/lib/auth/dev";
import { ACTION_REGISTRY, definePage, defineAction, PAGE_REGISTRY } from "../src/lib/auth/guard";
import { normalizeSession, ROLES, type Session } from "../src/lib/auth/types";
import { currentContext } from "../src/lib/tenancy";

const T1 = "11111111-1111-4111-8111-111111111111";
const future = () => Date.now() + 3600_000;
const session = (over: Partial<Session> = {}): Session => ({ userId: "u1", email: "u1@x.test", role: "cm_operator", tenantId: null, expiresAt: future(), provider: "dev", ...over });

afterEach(() => {
  __setSessionResolver(null);
  __resetProviderCache();
  vi.unstubAllEnvs();
});

describe("세션 정규화 (ADR-004)", () => {
  const base = { userId: "u", email: "a@x.test", expiresAt: future(), provider: "dev" as const };
  it("알 수 없는 역할은 거부한다", () => {
    expect(normalizeSession({ ...base, role: "root", tenantId: T1 })).toBeNull();
    expect(normalizeSession({ ...base, role: undefined })).toBeNull();
  });
  it("테넌트 역할은 올바른 형식의 테넌트 id가 있어야 하고, 운영자의 테넌트 값은 무시한다", () => {
    expect(normalizeSession({ ...base, role: "member" })).toBeNull();
    expect(normalizeSession({ ...base, role: "tenant_admin", tenantId: "not-a-uuid" })).toBeNull();
    expect(normalizeSession({ ...base, role: "member", tenantId: T1.toUpperCase() })?.tenantId).toBe(T1);
    expect(normalizeSession({ ...base, role: "cm_operator", tenantId: T1 })?.tenantId).toBeNull();
  });
  it("사용자 id와 만료 시각이 없으면 거부한다", () => {
    expect(normalizeSession({ ...base, userId: "", role: "cm_operator" })).toBeNull();
    expect(normalizeSession({ ...base, expiresAt: undefined, role: "cm_operator" })).toBeNull();
  });
  it("세션이 DB 컨텍스트로 바뀐다: 운영자는 테넌트 없음, 그 밖은 자기 테넌트", () => {
    expect(sessionToCtx(session())).toMatchObject({ role: "cm_operator", tenantId: null });
    expect(sessionToCtx(session({ role: "tenant_admin", tenantId: T1 }))).toMatchObject({ role: "tenant_admin", tenantId: T1 });
  });
});

describe("dev 인증 공급자", () => {
  it("서명한 세션을 검증한다", async () => {
    const s = session({ role: "tenant_admin", tenantId: T1 });
    expect(await devProvider.verify(signDevSession(s))).toMatchObject({ userId: "u1", role: "tenant_admin", tenantId: T1, provider: "dev" });
  });
  it("내용을 바꾸거나 서명을 위조하면 거부한다", async () => {
    const token = signDevSession(session({ role: "member", tenantId: T1 }));
    const [v, payload, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "u1", e: "", r: "cm_operator", t: null, x: future() })).toString("base64url"); // 역할 격상 시도
    expect(await devProvider.verify(`${v}.${forged}.${sig}`)).toBeNull();
    expect(await devProvider.verify(`${v}.${payload}.${sig.slice(0, -2)}AA`)).toBeNull();
    expect(await devProvider.verify("garbage")).toBeNull();
    expect(await devProvider.verify("v2.a.b")).toBeNull();
  });
  it("만료된 세션은 거부한다", async () => {
    expect(await devProvider.verify(signDevSession(session({ expiresAt: Date.now() - 1000 })))).toBeNull();
  });
  it("운영에서는 서명도 검증도 할 수 없다", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => signDevSession(session())).toThrow("운영에서는 dev 인증 공급자를 쓸 수 없습니다");
  });
});

describe("Cognito 인증 공급자 (로컬 키쌍으로 검증 규칙을 시험)", () => {
  const region = "xx-test-1";
  const poolId = "xx-test-1_Pool";
  const clientId = "client-abc";
  const issuer = cognitoIssuer(region, poolId);
  let keys: ReturnType<typeof createLocalJWKSet>;
  let priv: CryptoKey;
  let otherPriv: CryptoKey;

  beforeAll(async () => {
    const kp = await generateKeyPair("RS256");
    const other = await generateKeyPair("RS256");
    priv = kp.privateKey as CryptoKey;
    otherPriv = other.privateKey as CryptoKey;
    const jwk: JWK = { ...(await exportJWK(kp.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
    keys = createLocalJWKSet({ keys: [jwk] });
  });

  const sign = (claims: Record<string, unknown>, o: { key?: CryptoKey; kid?: string; iss?: string; aud?: string; exp?: number | string } = {}) =>
    new SignJWT({ token_use: "id", email: "a@x.test", "custom:role": "tenant_admin", "custom:tenant_id": T1, ...claims })
      .setProtectedHeader({ alg: "RS256", kid: o.kid ?? "k1" })
      .setSubject("sub-1")
      .setIssuer(o.iss ?? issuer)
      .setAudience(o.aud ?? clientId)
      .setIssuedAt()
      .setExpirationTime(o.exp ?? "1h")
      .sign(o.key ?? priv);
  const provider = () => cognitoProvider({ region, poolId, clientId, keys });

  it("올바른 ID 토큰은 세션이 된다 (사용자 지정 클레임 → 역할·테넌트)", async () => {
    expect(await provider().verify(await sign({}))).toMatchObject({ userId: "sub-1", email: "a@x.test", role: "tenant_admin", tenantId: T1, provider: "cognito" });
    expect((await provider().verify(await sign({ "custom:role": "cm_operator", "custom:tenant_id": undefined })))?.tenantId).toBeNull();
  });
  it("다른 키로 서명했거나 모르는 kid면 거부한다", async () => {
    expect(await provider().verify(await sign({}, { key: otherPriv }))).toBeNull();
    expect(await provider().verify(await sign({}, { kid: "unknown" }))).toBeNull();
  });
  it("발급자·대상(앱 클라이언트)이 다르면 거부한다", async () => {
    expect(await provider().verify(await sign({}, { iss: "https://evil.example/pool" }))).toBeNull();
    expect(await provider().verify(await sign({}, { aud: "other-client" }))).toBeNull();
  });
  it("만료된 토큰과 ID 토큰이 아닌 토큰은 거부한다", async () => {
    expect(await provider().verify(await sign({}, { exp: Math.floor(Date.now() / 1000) - 60 }))).toBeNull();
    expect(await provider().verify(await sign({ token_use: "access" }))).toBeNull();
  });
  it("역할이 없거나 모르는 값이면, 테넌트 역할에 테넌트가 없으면 거부한다", async () => {
    expect(await provider().verify(await sign({ "custom:role": undefined }))).toBeNull();
    expect(await provider().verify(await sign({ "custom:role": "superadmin" }))).toBeNull();
    expect(await provider().verify(await sign({ "custom:tenant_id": undefined }))).toBeNull();
  });
  it("alg=none 같은 서명 없는 토큰은 거부한다", async () => {
    const none = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: "x", iss: issuer, aud: clientId, token_use: "id", "custom:role": "cm_operator", exp: future() / 1000 })).toString("base64url")}.`;
    expect(await provider().verify(none)).toBeNull();
  });
});

describe("공급자 선택 (운영 안전장치)", () => {
  it("운영에서는 dev를 거부하고 공급자를 명시하지 않아도 거부한다", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_PROVIDER", "dev");
    expect(() => getProvider()).toThrow("운영에서는 dev 인증 공급자를 쓸 수 없습니다");
    __resetProviderCache();
    vi.stubEnv("AUTH_PROVIDER", "");
    expect(() => getProvider()).toThrow();
  });
  it("개발에서는 기본이 dev, cognito는 설정이 모두 있어야 한다", () => {
    vi.stubEnv("AUTH_PROVIDER", "");
    expect(getProvider().name).toBe("dev");
    __resetProviderCache();
    vi.stubEnv("AUTH_PROVIDER", "cognito");
    vi.stubEnv("AWS_REGION", "");
    expect(() => getProvider()).toThrow("Cognito 설정이 없습니다");
    vi.stubEnv("AWS_REGION", "xx-test-1");
    vi.stubEnv("COGNITO_USER_POOL_ID", "xx-test-1_Pool");
    vi.stubEnv("COGNITO_CLIENT_ID", "c");
    expect(getProvider().name).toBe("cognito");
  });
  it("모르는 공급자 이름은 거부한다", () => {
    vi.stubEnv("AUTH_PROVIDER", "magic");
    expect(() => getProvider()).toThrow();
  });
});

describe("requireSession과 진입점 래퍼", () => {
  it("세션이 없으면 AuthRequiredError, 역할이 모자라면 ForbiddenError", async () => {
    __setSessionResolver(async () => null);
    await expect(requireSession(ROLES.operator)).rejects.toBeInstanceOf(AuthRequiredError);
    __setSessionResolver(async () => session({ role: "member", tenantId: T1 }));
    await expect(requireSession(ROLES.operator)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(requireSession(ROLES.any)).resolves.toMatchObject({ role: "member" });
  });
  it("Server Action: 세션 없음 → 로그인으로 보냄, 역할 부족 → 거부 결과, 통과 → 그 세션의 컨텍스트에서 실행", async () => {
    const act = defineAction("t.act", ROLES.admin, async () => currentContext(), () => null as never);
    __setSessionResolver(async () => null);
    await expect(act()).rejects.toMatchObject({ digest: expect.stringContaining("/login") });
    __setSessionResolver(async () => session({ role: "member", tenantId: T1 }));
    await expect(act()).resolves.toBeNull();
    __setSessionResolver(async () => session({ role: "tenant_admin", tenantId: T1 }));
    await expect(act()).resolves.toMatchObject({ role: "tenant_admin", tenantId: T1 });
    __setSessionResolver(async () => session());
    await expect(act()).resolves.toMatchObject({ role: "cm_operator", tenantId: null });
  });
  it("페이지: 세션 없음 → 로그인으로 보냄, 역할 부족 → 403 화면, 통과 → 컨텍스트에서 실행", async () => {
    let ran = 0;
    const page = definePage("t.page", ROLES.operator, async () => (ran++, "ok"));
    __setSessionResolver(async () => null);
    await expect(page({})).rejects.toMatchObject({ digest: expect.stringContaining("/login") });
    __setSessionResolver(async () => session({ role: "member", tenantId: T1 }));
    const denied = await page({});
    expect(typeof denied).toBe("object"); // 403 요소
    expect(ran).toBe(0);
    __setSessionResolver(async () => session());
    expect(await page({})).toBe("ok");
    expect(ran).toBe(1);
  });
});

// ───────── 게이트 누락 자동 검사 (G1) ─────────
const APP = path.resolve(__dirname, "../src/app");
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(APP);
const rel = (f: string) => path.relative(APP, f).split(path.sep).join("/");

describe("게이트 누락 검사: 모든 진입점은 래퍼로만 만든다 (G1)", () => {
  it('"use server" 파일의 export는 전부 게이트 래퍼(act·defineAction·definePublicAction)로 만든 상수이거나 타입이다', () => {
    const serverFiles = files.filter((f) => /\.(ts|tsx)$/.test(f) && fs.readFileSync(f, "utf8").trimStart().startsWith('"use server"'));
    expect(serverFiles.map(rel).sort()).toEqual(["actions.ts", "login/actions.ts"]);
    for (const f of serverFiles) {
      const exports = fs.readFileSync(f, "utf8").split("\n").filter((l) => /^export\s/.test(l) && !/^export type\s/.test(l));
      for (const l of exports) expect(l, `${rel(f)}: 게이트 없는 export — ${l.slice(0, 80)}`).toMatch(/^export const \w+ = (act|defineAction|definePublicAction)\(/);
    }
  });
  it("모든 page.tsx의 기본 export는 definePage·definePublicPage로 감싼다", () => {
    const pages = files.filter((f) => f.endsWith(`${path.sep}page.tsx`) || f.endsWith("/page.tsx"));
    expect(pages.length).toBeGreaterThanOrEqual(15);
    for (const f of pages) expect(fs.readFileSync(f, "utf8"), `${rel(f)}: 게이트 없는 페이지`).toMatch(/export default (definePage|definePublicPage)\(/);
  });
  it("Route Handler(route.ts)는 공개 상태 확인 둘뿐이다(healthz·readyz, GET만) — 다른 것이 생기면 게이트 규칙을 먼저 정한다", () => {
    const routes = files.filter((f) => /(^|[\\/])route\.(ts|tsx|js)$/.test(f)).map(rel).sort();
    expect(routes).toEqual(["healthz/route.ts", "readyz/route.ts"]);
    for (const r of routes) {
      const src = fs.readFileSync(path.join(APP, r), "utf8");
      expect(src, `${r}: GET 외 메서드`).not.toMatch(/export (async )?function (POST|PUT|PATCH|DELETE)/);
      expect(src, `${r}: DB·테넌트·세션을 직접 쓰면 안 된다`).not.toMatch(/lib\/tenancy|lib\/auth/);
    }
  });
  it("레이아웃은 DB(tenancy)를 직접 쓰지 않는다 (세션 표시만)", () => {
    expect(fs.readFileSync(path.join(APP, "layout.tsx"), "utf8")).not.toMatch(/lib\/tenancy/);
  });

  // 역할 표: docs/API.md·AUTH.md와 같이 바꾼다. 선언된 역할이 이 표와 다르면 실패한다.
  const OP = ["cm_operator"];
  const ANY = ["member", "tenant_admin", "cm_operator"];
  const ADMIN = ["tenant_admin", "cm_operator"];
  const EXPECTED_ACTIONS: Record<string, string[] | "public"> = {
    ingestPathAction: OP, uploadAction: OP, decomposeAction: OP, importQa76Action: OP, importOfficialAction: OP,
    approveAction: OP, rejectAction: OP, mergeAction: OP, bulkApproveAction: OP, assignPlanAction: OP,
    askAction: ANY, verdictAction: OP, resolveAction: OP,
    checkDocsAction: OP, clearReconfirmAction: OP, startRevisionAction: OP, ignoreDocCandidateAction: OP, adoptDocCandidatesAction: OP,
    createTenantAction: OP, registerKeyAction: OP, revokeKeyAction: OP, collectNowAction: OP, setGroupNameAction: OP,
    addMaskEntityAction: OP, retireMaskEntityAction: OP,
    startOffboardingAction: OP, confirmExportAction: OP, approveDeletionAction: OP, cancelOffboardingAction: OP,
    tenantFaqAction: ADMIN, tenantDiscardInquiryAction: ADMIN,
    setTenantEngineAction: OP, setTenantAiLimitAction: OP,
    tenantContextAction: ADMIN, tenantContextRetireAction: ADMIN,
    devLoginAction: "public", logoutAction: "public",
  };
  const EXPECTED_PAGES: Record<string, string[] | "public"> = { "/": OP, "/ask": OP, "/assets": OP, "/contents": OP, "/insights": OP, "/review": OP, "/unresolved": OP, "/usage": OP, "/masking": OP, "/offboarding": OP, "/tenants": OP, "/app": ANY, "/app/faq": ANY, "/app/admin": ADMIN, "/login": "public" };

  it("등록된 Server Action과 선언된 역할이 역할 표와 일치한다", async () => {
    await import("../src/app/actions");
    await import("../src/app/login/actions");
    const got = Object.fromEntries([...ACTION_REGISTRY.entries()].filter(([n]) => !n.startsWith("t.")).map(([n, m]) => [n, m.public ? "public" : [...m.roles]]));
    expect(got).toEqual(EXPECTED_ACTIONS);
  });
  it("페이지의 선언된 역할이 역할 표와 일치한다", async () => {
    for (const f of files.filter((x) => /page\.tsx$/.test(x))) {
      const src = fs.readFileSync(f, "utf8");
      const m = src.match(/export default (definePage|definePublicPage)\("([^"]+)"(?:, ROLES\.(\w+))?/)!;
      PAGE_REGISTRY.set(m[2], { name: m[2], roles: m[3] ? ROLES[m[3] as keyof typeof ROLES] : [], public: m[1] === "definePublicPage" });
    }
    const got = Object.fromEntries([...PAGE_REGISTRY.entries()].filter(([n]) => n.startsWith("/")).map(([n, m]) => [n, m.public ? "public" : [...m.roles]]));
    expect(got).toEqual(EXPECTED_PAGES);
  });
  it("실제 액션도 게이트를 지난다: 세션 없음 → 로그인으로, 임직원 → 거부(DB 접근 없음)", async () => {
    const { rejectAction, approveAction } = await import("../src/app/actions");
    __setSessionResolver(async () => null);
    await expect(rejectAction("x")).rejects.toMatchObject({ digest: expect.stringContaining("/login") });
    __setSessionResolver(async () => session({ role: "member", tenantId: T1 }));
    await expect(rejectAction("x")).resolves.toEqual({ ok: false, message: "이 작업을 할 권한이 없습니다." });
    __setSessionResolver(async () => session({ role: "tenant_admin", tenantId: T1 }));
    await expect(approveAction(null, new FormData())).resolves.toEqual({ ok: false, message: "이 작업을 할 권한이 없습니다." });
  });
  it("로컬 경로 입력은 운영에서 플래그와 무관하게 꺼진다 (G2)", async () => {
    const { localPathIngestEnabled } = await import("../src/lib/ingest/local");
    vi.stubEnv("ENABLE_LOCAL_PATH_INGEST", "1");
    vi.stubEnv("NODE_ENV", "production");
    expect(localPathIngestEnabled()).toBe(false);
    vi.stubEnv("NODE_ENV", "development");
    expect(localPathIngestEnabled()).toBe(true);
    vi.stubEnv("ENABLE_LOCAL_PATH_INGEST", "");
    expect(localPathIngestEnabled()).toBe(false);
  });
});
