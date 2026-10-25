// 개발 DB 통합 테스트 실행기(같은 DB를 쓰므로 파일을 하나씩 실행한다 — 병렬이면 정리 중 교착이 난다). TEST_DB=1을 켜고 DB 테스트만 돌린다 (윈도우 cmd에서도 동작하도록 환경 변수를 여기서 설정).
import { spawnSync } from "node:child_process";

const r = spawnSync("npx", ["vitest", "run", "--no-file-parallelism", "tests/approval.db.test.ts", "tests/docs.db.test.ts", "tests/analytics.db.test.ts", "tests/tenancy.db.test.ts", "tests/jobs.db.test.ts", "tests/ai.db.test.ts", "tests/ingest.db.test.ts", "tests/mask.db.test.ts", "tests/ops.db.test.ts", "tests/tenant-faq.db.test.ts", "tests/answer.db.test.ts", "tests/adopt.db.test.ts", "tests/index.db.test.ts", "tests/official.db.test.ts", "tests/context.db.test.ts"], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, TEST_DB: "1" },
});
process.exit(r.status ?? 1);
