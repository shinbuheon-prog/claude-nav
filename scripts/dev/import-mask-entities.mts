// T15: 예전 마스킹 사전 파일(data/mask/entities.txt, gitignore)을 DB(mask_entities)로 한 번 옮긴다. 이미 있는 이름은 건너뛴다.
// 사전 자체가 민감해서 이름은 출력하지 않고 건수만 보인다. 실행: npx tsx scripts/dev/import-mask-entities.mts [파일 경로]
import fs from "node:fs";
import path from "node:path";
import { importEntities } from "../../src/lib/mask/entities";
import { closeDb, ctxOperator, runAs } from "../../src/lib/tenancy";

const file = path.resolve(process.argv[2] ?? "data/mask/entities.txt");
if (!fs.existsSync(file)) {
  console.log("가져올 파일이 없습니다.");
} else {
  const names = fs.readFileSync(file, "utf8").split(/\r?\n/).map((s) => s.trim()).filter((s) => s.length >= 2 && !s.startsWith("#"));
  const r = await runAs(ctxOperator(), () => importEntities(names, "import"));
  console.log(`읽은 이름 ${names.length}건 → 추가 ${r.added} · 건너뜀 ${r.skipped}`);
}
await closeDb();
