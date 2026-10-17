import fs from "node:fs/promises";
import path from "node:path";

/**
 * 비밀 저장소 (ADR-008, 게이트 G5: 코드·로그·DB에 평문이 없다). 고객 Analytics 키처럼 앱이 보관하는 비밀은 이 인터페이스로만 읽고 쓴다.
 * 이름은 `analytics/<테넌트 id>` 같은 논리 이름이고, 어댑터가 실제 위치(파일·Secrets Manager)로 바꾼다.
 * 어댑터: file(개발 전용), aws(Secrets Manager, 운영, 미검증 — AWS 계정 확보 전), memory(시험).
 * SECRETS_PROVIDER = file | aws | memory. 운영은 지정 필수·aws만 허용. 값은 로그·오류·감사 기록에 남기지 않는다.
 */
export interface SecretStore {
  readonly name: "file" | "aws" | "memory";
  get(name: string): Promise<string | null>;
  put(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}

const NAME_RE = /^[a-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/;
const checkName = (n: string) => {
  if (!NAME_RE.test(n)) throw new Error(`허용되지 않는 비밀 이름: ${n}`);
  return n;
};

export function memorySecrets(): SecretStore & { names(): string[] } {
  const m = new Map<string, string>();
  return {
    name: "memory",
    async get(n) {
      return m.get(checkName(n)) ?? null;
    },
    async put(n, v) {
      m.set(checkName(n), v);
    },
    async delete(n) {
      m.delete(checkName(n));
    },
    names: () => [...m.keys()],
  };
}

/** 개발 전용: 로컬 파일(기본 data/secrets, gitignore, 권한 600). 읽기는 환경 변수 `SECRET_<이름>`(대문자·_)이 먼저다. */
export function fileSecrets(root: string = process.env.SECRETS_LOCAL_DIR ?? path.resolve(/*turbopackIgnore: true*/ process.cwd(), "data/secrets")): SecretStore {
  const file = (n: string) => path.join(path.resolve(root), `${checkName(n).replace(/\//g, "__")}.secret`);
  const envName = (n: string) => `SECRET_${n.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()}`;
  return {
    name: "file",
    async get(n) {
      const env = process.env[envName(checkName(n))]?.trim();
      if (env) return env;
      try {
        return (await fs.readFile(file(n), "utf8")).trim() || null;
      } catch {
        return null;
      }
    },
    async put(n, v) {
      await fs.mkdir(path.resolve(root), { recursive: true });
      await fs.writeFile(file(n), v, { mode: 0o600 });
    },
    async delete(n) {
      await fs.rm(file(n), { force: true });
    },
  };
}

type Send = (command: unknown) => Promise<{ SecretString?: string }>;

/**
 * AWS Secrets Manager. **미검증**(계약 테스트로 요청 형태만 확인). 비밀 ID는 `<SECRETS_PREFIX>/<이름>`(기본 접두사 claude-nav).
 * 삭제는 복구 기간 없이 즉시 지운다(고객이 키 폐기를 요청했을 때 남기지 않기 위해). 회전(90일)은 IaC·런북에서 다룬다.
 */
export function awsSecrets(opts: { send?: Send } = {}): SecretStore {
  const id = (n: string) => `${process.env.SECRETS_PREFIX ?? "claude-nav"}/${checkName(n)}`;
  async function call(make: (sdk: typeof import("@aws-sdk/client-secrets-manager")) => unknown, plain: unknown) {
    if (opts.send) return opts.send(plain);
    if (!process.env.AWS_REGION) throw new Error("AWS_REGION이 설정되지 않았습니다.");
    const sdk = await import("@aws-sdk/client-secrets-manager");
    return new sdk.SecretsManagerClient({ region: process.env.AWS_REGION }).send(make(sdk) as never) as ReturnType<Send>;
  }
  const named = (e: unknown, ...names: string[]) => names.includes((e as { name?: string })?.name ?? "");
  return {
    name: "aws",
    async get(n) {
      const input = { SecretId: id(n) };
      try {
        const r = await call((sdk) => new sdk.GetSecretValueCommand(input), { op: "GetSecretValue", input });
        return r.SecretString ?? null;
      } catch (e) {
        if (named(e, "ResourceNotFoundException")) return null;
        throw e;
      }
    },
    async put(n, v) {
      const create = { Name: id(n), SecretString: v };
      try {
        await call((sdk) => new sdk.CreateSecretCommand(create), { op: "CreateSecret", input: create });
      } catch (e) {
        if (!named(e, "ResourceExistsException")) throw e;
        const upd = { SecretId: id(n), SecretString: v };
        await call((sdk) => new sdk.PutSecretValueCommand(upd), { op: "PutSecretValue", input: upd });
      }
    },
    async delete(n) {
      const input = { SecretId: id(n), ForceDeleteWithoutRecovery: true };
      try {
        await call((sdk) => new sdk.DeleteSecretCommand(input), { op: "DeleteSecret", input });
      } catch (e) {
        if (!named(e, "ResourceNotFoundException")) throw e;
      }
    },
  };
}

let cached: { name: string; store: SecretStore } | null = null;
let override: SecretStore | null = null;

/** 테스트 전용 */
export function __setSecrets(s: SecretStore | null) {
  if (!process.env.VITEST) throw new Error("__setSecrets는 테스트에서만 쓸 수 있습니다.");
  override = s;
}

export function getSecrets(): SecretStore {
  if (override) return override;
  const prod = process.env.NODE_ENV === "production";
  const name = process.env.SECRETS_PROVIDER?.trim() || (prod ? undefined : "file");
  if (cached && cached.name === name) return cached.store;
  let store: SecretStore;
  if (name === "aws") store = awsSecrets();
  else if (name === "file" || name === "memory") {
    if (prod) throw new Error(`운영에서는 ${name} 비밀 저장소를 쓸 수 없습니다. SECRETS_PROVIDER=aws로 설정하세요.`);
    store = name === "file" ? fileSecrets() : memorySecrets();
  } else throw new Error("SECRETS_PROVIDER가 설정되지 않았거나 알 수 없는 값입니다 (file | aws).");
  cached = { name: name!, store };
  return store;
}
