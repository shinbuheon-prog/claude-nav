// 개발 DB 통합 테스트 실행기. TEST_DB=1을 켜고 DB 테스트만 돌린다 (윈도우 cmd에서도 동작하도록 환경 변수를 여기서 설정).
import { spawnSync } from "node:child_process";

const r = spawnSync("npx", ["vitest", "run", "tests/approval.db.test.ts", "tests/docs.db.test.ts", "tests/analytics.db.test.ts", "tests/tenancy.db.test.ts"], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, TEST_DB: "1" },
});
process.exit(r.status ?? 1);
