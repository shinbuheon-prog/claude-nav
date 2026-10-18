// 마이그레이션 호환 규칙 (docs/DEPLOY.md "DB 변경 규칙", ADR-009).
// expand → 배포 → contract: 한 릴리스에서 열·테이블 삭제, 이름 변경, 타입 변경 같은 파괴적 변경을 하지 않는다.
// 다음 릴리스의 contract 단계에서 꼭 필요하면 마이그레이션에 `-- contract-approved: <이유>` 주석을 달아 사람이 의식적으로 허용한다.
const PATTERNS = [
  [/\bDROP\s+TABLE\b/i, "DROP TABLE"],
  [/\bDROP\s+COLUMN\b/i, "DROP COLUMN"],
  [/\bDROP\s+(SCHEMA|DATABASE)\b/i, "DROP SCHEMA/DATABASE"],
  [/\bRENAME\s+(COLUMN|TO|CONSTRAINT)\b/i, "RENAME"],
  [/\bALTER\s+COLUMN\s+"?\w+"?\s+(SET\s+DATA\s+)?TYPE\b/i, "ALTER COLUMN TYPE"],
  [/\bALTER\s+TABLE\b[^;]*\bSET\s+NOT\s+NULL\b/i, "SET NOT NULL (기존 행이 있으면 실패할 수 있음)"],
  [/\bTRUNCATE\b/i, "TRUNCATE"],
  [/\bDELETE\s+FROM\b/i, "DELETE FROM"],
];

/** SQL에서 주석을 걷어낸 본문. 주석 안의 단어가 규칙에 걸리지 않게 한다. */
/** @param {string} sql */
export const stripComments = (sql) => sql.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * 파괴적 변경 목록. `-- contract-approved: <이유>`(같은 줄에 이유 필수)가 있으면 허용한다.
 * SET NOT NULL은 같은 파일에 백필 UPDATE가 있으면 허용한다(열을 만들고 채운 뒤 제약을 거는 정상 절차).
 * @param {string} sql
 * @returns {string[]}
 */
export function findDestructive(sql) {
  if (/^[ \t]*--[ \t]*contract-approved:[ \t]*\S/im.test(sql)) return [];
  const body = stripComments(sql);
  const backfilled = /\bUPDATE\s+"?\w+"?\s+\w*\s*SET\b/i.test(body);
  return PATTERNS.filter(([re, name]) => re.test(body) && !(backfilled && name.startsWith("SET NOT NULL"))).map(([, name]) => String(name));
}
