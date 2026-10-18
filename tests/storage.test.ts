import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { analyticsSecretName } from "../src/lib/analytics/keys";
import { awsSecrets, fileSecrets, getSecrets, memorySecrets } from "../src/lib/secrets";
import { ObjectNotFoundError, assetKey, deletePrefix, getStore, keyBelongsTo, safeFileName } from "../src/lib/storage";
import { localStore } from "../src/lib/storage/local";
import { memoryStore } from "../src/lib/storage/memory";
import { s3Store } from "../src/lib/storage/s3";

const T1 = "11111111-1111-4111-8111-111111111111";
const T2 = "22222222-2222-4222-8222-222222222222";
const tmp: string[] = [];
const mkTmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "claude-nav-test-"));
  tmp.push(d);
  return d;
};
afterEach(() => {
  vi.unstubAllEnvs();
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("저장소 키 (ADR-008, G4)", () => {
  it("파일 이름에서 경로·제어 문자를 없앤다", () => {
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName("C:\\Users\\x\\보고서 최종.pdf")).toBe("보고서 최종.pdf");
    expect(safeFileName("a\u0000b\nc.md")).toBe("a_b_c.md");
    expect(safeFileName("...")).toBe("file");
    expect(safeFileName("가".repeat(300)).length).toBe(120);
  });
  it("키는 테넌트(또는 shared) 접두사로 시작하고, 다른 테넌트의 영역이 아님을 확인할 수 있다", () => {
    const k = assetKey(T1, "a1", "x.pdf");
    expect(k).toBe(`tenants/${T1}/assets/a1/x.pdf`);
    expect(assetKey(null, "a1", "x.pdf")).toBe("tenants/shared/assets/a1/x.pdf");
    expect(keyBelongsTo(k, T1)).toBe(true);
    expect(keyBelongsTo(k, T2)).toBe(false);
    expect(keyBelongsTo(k, null)).toBe(false);
    expect(keyBelongsTo(assetKey(null, "a", "x.md"), null)).toBe(true);
    expect(keyBelongsTo(`tenants/${T1}/../${T2}/x`, T1)).toBe(false); // 우회 경로
    expect(keyBelongsTo("/etc/passwd", null)).toBe(false);
    expect(keyBelongsTo("", T1)).toBe(false);
  });
});

describe("저장소 어댑터 계약", () => {
  async function contract(s: ReturnType<typeof memoryStore> | ReturnType<typeof localStore>) {
    const key = assetKey(T1, "a1", "문서.md");
    expect(await s.exists(key)).toBe(false);
    await expect(s.get(key)).rejects.toBeInstanceOf(ObjectNotFoundError);
    await s.put(key, Buffer.from("안녕"));
    expect(await s.exists(key)).toBe(true);
    expect((await s.get(key)).toString("utf8")).toBe("안녕");
    await s.put(key, Buffer.from("덮어쓰기"));
    expect((await s.get(key)).toString("utf8")).toBe("덮어쓰기");
    await s.delete(key);
    expect(await s.exists(key)).toBe(false);
    await s.delete(key); // 없는 객체 삭제는 오류가 아니다
    // list: 접두사 아래의 키만, 정렬해서
    const a = assetKey(T1, "a1", "1.md"), b = assetKey(T1, "a2", "2.md"), c = assetKey(T2, "a3", "3.md");
    for (const k of [b, a, c]) await s.put(k, Buffer.from("x"));
    expect(await s.list(`tenants/${T1}/`)).toEqual([a, b]);
    expect(await s.list(`tenants/${T2}/`)).toEqual([c]);
    expect(await s.list(`tenants/33333333-3333-4333-8333-333333333333/`)).toEqual([]);
    expect(await deletePrefix(s, `tenants/${T1}/`)).toBe(2);
    expect(await s.list(`tenants/${T1}/`)).toEqual([]);
    expect(await s.exists(c)).toBe(true); // 다른 테넌트는 그대로
  }
  it("memory", async () => contract(memoryStore()));
  it("local — 지정한 폴더 안에서만 읽고 쓴다", async () => {
    const root = mkTmp();
    await contract(localStore(root));
    const s = localStore(root);
    for (const bad of ["../escape.txt", "/abs.txt", "tenants\\x\\y", "a/../../b"]) {
      await expect(s.put(bad, Buffer.from("x")), bad).rejects.toThrow("허용되지 않는 저장소 키");
    }
  });
  it("s3 — 요청 형태(버킷·키·암호화)와 없음 처리 (가짜 클라이언트, 실제 AWS 호출은 미검증)", async () => {
    vi.stubEnv("S3_BUCKET_UPLOADS", "test-bucket");
    vi.stubEnv("S3_KMS_KEY_ID", "kms-key-1");
    const sent: { op: string; input: Record<string, unknown> }[] = [];
    const store = new Map<string, Buffer>();
    const s = s3Store({
      send: async (c) => {
        const cmd = c as { op: string; input: { Key: string; Body?: Buffer } };
        sent.push(cmd);
        if (cmd.op === "PutObject") store.set(cmd.input.Key, cmd.input.Body!);
        if (cmd.op === "DeleteObject") store.delete(cmd.input.Key);
        if (cmd.op === "GetObject" || cmd.op === "HeadObject") {
          const v = store.get(cmd.input.Key);
          if (!v) throw Object.assign(new Error("nf"), { name: cmd.op === "GetObject" ? "NoSuchKey" : "NotFound" });
          return { Body: { transformToByteArray: async () => new Uint8Array(v) } };
        }
        return {};
      },
    });
    const key = assetKey(T1, "a1", "x.md");
    await expect(s.get(key)).rejects.toBeInstanceOf(ObjectNotFoundError);
    expect(await s.exists(key)).toBe(false);
    await s.put(key, Buffer.from("본문"), { contentType: "text/markdown" });
    expect(sent.find((x) => x.op === "PutObject")!.input).toMatchObject({ Bucket: "test-bucket", Key: key, ContentType: "text/markdown", ServerSideEncryption: "aws:kms", SSEKMSKeyId: "kms-key-1" });
    expect((await s.get(key)).toString("utf8")).toBe("본문");
    expect(await s.exists(key)).toBe(true);
    await s.delete(key);
    expect(await s.exists(key)).toBe(false);
  });
  it("deletePrefix는 `tenants/<id>/` 형태의 접두사만 받는다 (잘못된 접두사로 전체를 지우는 사고 방지)", async () => {
    const s = memoryStore();
    await s.put(assetKey(T1, "a", "x.md"), Buffer.from("x"));
    for (const bad of ["", "tenants/", "tenants/abc/", "/", "tenants/../", `tenants/${T1}/../`, "shared/"]) await expect(deletePrefix(s, bad), bad).rejects.toThrow("허용되지 않는 삭제 접두사");
    expect(s.keys()).toHaveLength(1);
  });
  it("s3 — list는 여러 쪽(continuation)을 모두 읽는다", async () => {
    vi.stubEnv("S3_BUCKET_UPLOADS", "test-bucket");
    const pages = [{ Contents: [{ Key: "tenants/a/1" }], IsTruncated: true, NextContinuationToken: "t1" }, { Contents: [{ Key: "tenants/a/2" }], IsTruncated: false }];
    const tokens: (string | undefined)[] = [];
    const s = s3Store({
      send: async (c) => {
        const x = c as { op: string; input: { ContinuationToken?: string } };
        tokens.push(x.input.ContinuationToken);
        return pages.shift()!;
      },
    });
    expect(await s.list("tenants/a/")).toEqual(["tenants/a/1", "tenants/a/2"]);
    expect(tokens).toEqual([undefined, "t1"]);
  });
  it("s3 — 버킷 설정이 없으면 호출하지 않고 오류", async () => {
    vi.stubEnv("S3_BUCKET_UPLOADS", "");
    await expect(s3Store({ send: async () => ({}) }).put("k", Buffer.from("x"))).rejects.toThrow("S3_BUCKET_UPLOADS");
  });
});

describe("저장소·비밀 저장소 선택 (운영에서는 로컬 디스크에 의존하지 않는다, G4·G5)", () => {
  it("운영에서는 지정이 필수이고 local·memory(저장소), file·memory(비밀)는 거부된다", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("STORAGE_PROVIDER", "");
    vi.stubEnv("SECRETS_PROVIDER", "");
    expect(() => getStore()).toThrow();
    expect(() => getSecrets()).toThrow();
    for (const n of ["local", "memory"]) {
      vi.stubEnv("STORAGE_PROVIDER", n);
      expect(() => getStore(), n).toThrow("운영에서는");
    }
    for (const n of ["file", "memory"]) {
      vi.stubEnv("SECRETS_PROVIDER", n);
      expect(() => getSecrets(), n).toThrow("운영에서는");
    }
    vi.stubEnv("STORAGE_PROVIDER", "s3");
    vi.stubEnv("SECRETS_PROVIDER", "aws");
    expect(getStore().name).toBe("s3");
    expect(getSecrets().name).toBe("aws");
  });
  it("개발에서는 비우면 local·file이고, 모르는 이름은 거부", () => {
    vi.stubEnv("STORAGE_PROVIDER", "");
    vi.stubEnv("SECRETS_PROVIDER", "");
    expect(getStore().name).toBe("local");
    expect(getSecrets().name).toBe("file");
    vi.stubEnv("STORAGE_PROVIDER", "ftp");
    expect(() => getStore()).toThrow();
    vi.stubEnv("SECRETS_PROVIDER", "vault");
    expect(() => getSecrets()).toThrow();
  });
});

describe("비밀 저장소 어댑터 계약", () => {
  const name = analyticsSecretName(T1);
  async function contract(s: ReturnType<typeof memorySecrets> | ReturnType<typeof fileSecrets>) {
    expect(await s.get(name)).toBeNull();
    await s.put(name, "secret-value-1");
    expect(await s.get(name)).toBe("secret-value-1");
    await s.put(name, "secret-value-2");
    expect(await s.get(name)).toBe("secret-value-2");
    await s.delete(name);
    expect(await s.get(name)).toBeNull();
    await s.delete(name);
  }
  it("memory", async () => contract(memorySecrets()));
  it("file — 폴더 안에 파일로 두고, 이름이 경로를 벗어나지 못한다", async () => {
    const root = mkTmp();
    await contract(fileSecrets(root));
    const s = fileSecrets(root);
    for (const bad of ["../x", "a/../b", "/abs", "UPPER/x", "a b", ""]) await expect(s.put(bad, "v"), bad).rejects.toThrow("허용되지 않는 비밀 이름");
  });
  it("file — 환경 변수 SECRET_<이름>이 파일보다 먼저다(개발 편의)", async () => {
    const root = mkTmp();
    const s = fileSecrets(root);
    await s.put(name, "from-file");
    vi.stubEnv(`SECRET_${name.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()}`, "from-env");
    expect(await s.get(name)).toBe("from-env");
  });
  it("aws — 요청 형태, 있으면 갱신·없으면 생성, 없음은 null, 삭제는 복구 기간 없이 (가짜 클라이언트, 미검증)", async () => {
    vi.stubEnv("SECRETS_PREFIX", "test-prefix");
    const sent: { op: string; input: Record<string, unknown> }[] = [];
    const vals = new Map<string, string>();
    const s = awsSecrets({
      send: async (c) => {
        const cmd = c as { op: string; input: { Name?: string; SecretId?: string; SecretString?: string } };
        sent.push(cmd);
        const id = (cmd.input.Name ?? cmd.input.SecretId)!;
        if (cmd.op === "CreateSecret") {
          if (vals.has(id)) throw Object.assign(new Error("exists"), { name: "ResourceExistsException" });
          vals.set(id, cmd.input.SecretString!);
        }
        if (cmd.op === "PutSecretValue") vals.set(id, cmd.input.SecretString!);
        if (cmd.op === "GetSecretValue") {
          if (!vals.has(id)) throw Object.assign(new Error("nf"), { name: "ResourceNotFoundException" });
          return { SecretString: vals.get(id) };
        }
        if (cmd.op === "DeleteSecret") {
          if (!vals.has(id)) throw Object.assign(new Error("nf"), { name: "ResourceNotFoundException" });
          vals.delete(id);
        }
        return {};
      },
    });
    expect(await s.get(name)).toBeNull();
    await s.put(name, "v1");
    await s.put(name, "v2"); // 이미 있으면 새 버전
    expect(sent.filter((x) => x.op === "PutSecretValue")).toHaveLength(1);
    expect(sent.find((x) => x.op === "CreateSecret")!.input.Name).toBe(`test-prefix/${name}`);
    expect(await s.get(name)).toBe("v2");
    await s.delete(name);
    expect(sent.find((x) => x.op === "DeleteSecret")!.input).toMatchObject({ ForceDeleteWithoutRecovery: true });
    expect(await s.get(name)).toBeNull();
    await s.delete(name); // 없는 비밀 삭제는 오류가 아니다
  });
});

describe("구조 규칙 (G4·G5): 로컬 디스크 상태 금지", () => {
  const root = path.resolve(__dirname, "..");
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const rel = (f: string) => path.relative(root, f).split(path.sep).join("/");
  const sources = walk(path.join(root, "src")).filter((f) => /\.(ts|tsx)$/.test(f));
  // 개발 전용 어댑터만 data/ 아래 경로를 알 수 있다
  const DEV_ONLY = new Set(["src/lib/storage/local.ts", "src/lib/secrets/index.ts", "src/lib/auth/dev.ts"]);
  it('data/ 아래 로컬 경로(data/uploads·data/secrets·data/mask·data/tmp)는 개발 전용 어댑터 밖에 없다', () => {
    for (const f of sources) {
      if (DEV_ONLY.has(rel(f))) continue;
      const s = fs.readFileSync(f, "utf8").split("\n").filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*") && !l.trim().startsWith("/*"));
      expect(s.join("\n"), rel(f)).not.toMatch(/["'`]\.?\/?data\/(uploads|secrets|mask|tmp)/);
    }
  });
  it("파일 시스템에 직접 쓰는 곳은 임시 디렉터리(os.tmpdir)나 개발 어댑터뿐이다", () => {
    for (const f of sources) {
      if (DEV_ONLY.has(rel(f))) continue;
      const s = fs.readFileSync(f, "utf8");
      if (/writeFileSync|writeFile\(|mkdirSync|mkdtempSync/.test(s)) expect(s, `${rel(f)}: 로컬 쓰기는 os.tmpdir 안에서만`).toMatch(/os\.tmpdir\(\)/);
    }
  });
  it("마스킹 사전 파일·환경 변수는 더 이상 없다", () => {
    for (const f of sources) expect(fs.readFileSync(f, "utf8"), rel(f)).not.toMatch(/MASK_ENTITIES_FILE|entities\.txt/);
  });
});
