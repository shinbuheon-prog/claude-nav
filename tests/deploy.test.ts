import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** 배포 산출물의 구조 규칙 (B7). 실제 이미지 빌드·기동 검증은 `npm run deploy:verify`(Docker 필요)가 한다. */
const root = path.resolve(__dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string>; dependencies: Record<string, string>; devDependencies: Record<string, string> };

describe("Dockerfile (ADR-002)", () => {
  const df = read("Dockerfile");
  const stage = (name: string) => {
    const m = df.match(new RegExp(`FROM [^\\n]+ AS ${name}\\n([\\s\\S]*?)(?=\\nFROM |$)`));
    expect(m, `${name} 단계가 없음`).toBeTruthy();
    return m![1];
  };
  it("web·worker·migrate 세 가지 목표가 있다", () => {
    for (const t of ["web", "worker", "migrate"]) stage(t);
  });
  it("실행 이미지는 모두 비루트(node) 사용자로 실행한다", () => {
    for (const t of ["web", "worker", "migrate"]) expect(stage(t), t).toMatch(/^USER node$/m);
  });
  it("이미지에 비밀·고객 데이터를 넣지 않는다: ENV에 비밀 이름이 없고, .env·data는 컨텍스트에서 제외", () => {
    expect(df).not.toMatch(/^\s*(ENV|ARG)\s+\w*(SECRET|PASSWORD|API_KEY|TOKEN)\w*=/im);
    expect(df).not.toMatch(/COPY\s+.*\.env/);
    const ig = read(".dockerignore").split("\n").map((l) => l.trim());
    for (const must of [".env", ".env.*", "data", "node_modules", ".git", ".next"]) expect(ig, must).toContain(must);
  });
  it("웹은 standalone 출력과 /healthz 상태 확인을 쓴다", () => {
    expect(read("next.config.ts")).toMatch(/output:\s*"standalone"/);
    expect(read("next.config.ts")).toMatch(/poweredByHeader:\s*false/);
    expect(stage("web")).toMatch(/HEALTHCHECK[\s\S]*\/healthz/);
  });
  it("작업자는 파이썬 파서를 갖고 SIGTERM을 받는 단일 프로세스로 시작한다(tsx는 운영 의존성)", () => {
    const w = stage("worker");
    expect(w).toMatch(/requirements\.txt/);
    expect(w).toMatch(/CMD \["node", "--import", "tsx", "scripts\/worker\.mts"\]/);
    expect(pkg.dependencies.tsx).toBeTruthy();
    expect(pkg.devDependencies.tsx).toBeUndefined();
  });
  it("마이그레이션 이미지는 앱 의존성이 아니라 prisma CLI만 설치한다", () => {
    const m = stage("migrate");
    expect(m).toMatch(/npm init -y/);
    expect(m).toMatch(/npm install[^\n]*prisma@/);
    expect(m).not.toMatch(/npm ci/);
  });
});

describe("검증용 compose (deploy/compose.verify.yml)", () => {
  const yml = read("deploy/compose.verify.yml");
  it("비밀번호는 파일에 없고 실행 때 넣는 환경 변수만 쓴다", () => {
    expect(yml).toMatch(/\$\{VERIFY_OWNER_PASSWORD:\?\}/);
    expect(yml).toMatch(/\$\{VERIFY_APP_PASSWORD:\?\}/);
    expect(yml).not.toMatch(/PASSWORD:\s*[A-Za-z0-9]/);
  });
  it("운영 모드(NODE_ENV=production)로 운영 어댑터 설정을 쓴다 — 개발용 어댑터가 아니다", () => {
    expect(yml).toMatch(/NODE_ENV: production/);
    for (const [k, v] of [["AUTH_PROVIDER", "cognito"], ["STORAGE_PROVIDER", "s3"], ["SECRETS_PROVIDER", "aws"], ["AI_PROVIDER", "bedrock"], ["ALERT_PROVIDER", "ses"]]) expect(yml).toContain(`${k}: ${v}`);
  });
});

describe("CI (.github/workflows/ci.yml)", () => {
  const ci = read(".github/workflows/ci.yml");
  it("로컬 게이트와 같은 단계를 돈다: verify · db:dryrun · deploy:verify", () => {
    for (const s of ["npm run verify", "npm run db:dryrun", "npm run deploy:verify", "npm run db:migrate"]) expect(ci, s).toContain(s);
    expect(ci).toMatch(/node-version: "24"/);
    expect(ci).toMatch(/pgvector\/pgvector:pg16/);
  });
  it("CI가 부르는 npm 스크립트는 모두 package.json에 있다", () => {
    for (const m of ci.matchAll(/npm run ([\w:-]+)/g)) expect(pkg.scripts[m[1]], `scripts.${m[1]}`).toBeTruthy();
  });
  it("verify 스크립트는 게이트 6단계를 모두 포함한다", () => {
    for (const s of ["npm run lint", "npm run typecheck", "npm test", "npm run test:db", "npm run build", "npm run audit:prod"]) expect(pkg.scripts.verify, s).toContain(s);
  });
  it("이미지 스캔은 3종 모두, 고쳐진 HIGH 이상이면 실패한다", () => {
    expect(ci).toMatch(/target: \[web, worker, migrate\]/);
    expect(ci).toMatch(/severity: HIGH,CRITICAL/);
    expect(ci).toMatch(/exit-code: "1"/);
  });
  it("실행 권한은 읽기 전용이고 비밀을 쓰지 않는다", () => {
    expect(ci).toMatch(/permissions:\s*\n\s*contents: read/);
    expect(ci).not.toMatch(/secrets\./);
  });
});
