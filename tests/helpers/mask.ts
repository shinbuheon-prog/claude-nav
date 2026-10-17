import fs from "node:fs";
import path from "node:path";
import { clearEntityCache } from "../../src/lib/mask/entities";
import { db } from "../../src/lib/tenancy";

/** 시험용 가짜 고객사명(tests/fixtures/mask-entities.txt)을 마스킹 사전(DB)에 넣고 뺀다. 운영자 컨텍스트 안에서 호출한다. */
const names = () =>
  fs
    .readFileSync(path.resolve(__dirname, "../fixtures/mask-entities.txt"), "utf8")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && !s.startsWith("#"));

export async function seedMaskFixture() {
  await removeMaskFixture();
  await db.maskEntity.createMany({ data: names().map((name) => ({ name, note: "__test_fixture__" })) });
  clearEntityCache();
}

export async function removeMaskFixture() {
  await db.maskEntity.deleteMany({ where: { note: "__test_fixture__" } });
  clearEntityCache();
}
