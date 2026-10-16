#!/usr/bin/env python3
"""76문항 후보의 meta.verdict(✅🏢⏳📐) 복원 SQL 출력 (2026-10-17).

배경: 76문항을 처음 들여올 때는 meta 저장이 없었고, 이후 질문 초안을 넣을 때도 판정을 복원하지 않았다.
그 결과 일괄 승인 규칙이 내부 확인(🏢)·시산(📐) 건을 구분하지 못했다. 원본 md를 import_qa_md.py로 다시 읽은 JSON에서 판정을 가져와 채운다.
대기(pending) 후보 중 meta.qNums가 일치하는 행만 갱신한다. 이미 처리된 후보는 건드리지 않는다.

사용:
  python scripts/ingest/import_qa_md.py <md> --out data/tmp/qa76_verdict.json
  python scripts/dev/backfill_verdict.py data/tmp/qa76_verdict.json | docker exec -i claude-nav-db psql -U claude_nav -d claude_nav
"""
import io, json, sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")


def main():
    d = json.load(open(sys.argv[1], encoding="utf-8"))
    print("BEGIN;")
    for it in d["items"]:
        nums = json.dumps(it["q_nums"])
        verdict = it["verdict"].replace("'", "''")
        print(
            "UPDATE qa_candidates SET meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('verdict', '" + verdict + "') "
            f"WHERE status = 'pending' AND meta->'qNums' = '{nums}'::jsonb AND (meta->>'verdict') IS NULL;"
        )
    print("COMMIT;")
    print("SELECT coalesce(meta->>'verdict','(없음)') AS verdict, count(*) FROM qa_candidates WHERE status='pending' GROUP BY 1 ORDER BY 1;")


if __name__ == "__main__":
    main()
