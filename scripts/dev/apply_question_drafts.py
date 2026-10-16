#!/usr/bin/env python3
"""질문 초안 JSON → qa_candidates.question/meta 갱신 SQL 출력 (2026-10-16, 76문항 질문 복원 보조).

Silver 단계의 AI 정제이므로 published에는 손대지 않는다. pending 상태 후보만 갱신한다.
사용:  python scripts/dev/apply_question_drafts.py data/tmp/question_drafts.json | docker exec -i claude-nav-db psql -U claude_nav -d claude_nav
"""
import json, re, sys, io

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")


def q(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def main():
    d = json.load(open(sys.argv[1], encoding="utf-8"))
    print("BEGIN;")
    for it in d["items"]:
        if not re.fullmatch(r"[0-9a-f]{8}", it["id"]):
            raise SystemExit(f"bad id {it['id']}")
        meta = {"qNums": it["q"], "draftBy": d["draftBy"], "draftDate": d["date"], "reviewNote": it.get("note")}
        print(
            "UPDATE qa_candidates SET "
            f"meta = COALESCE(meta, '{{}}'::jsonb) || {q(json.dumps(meta, ensure_ascii=False))}::jsonb || jsonb_build_object('originalLabel', question, 'chapter', page_no), "
            f"question = {q(it['question'])} "
            f"WHERE id::text LIKE {q(it['id'] + '%')} AND status = 'pending' AND question LIKE '[질문 복원 필요]%';"
        )
    print("COMMIT;")
    print("SELECT count(*) AS drafted FROM qa_candidates WHERE meta->>'draftBy' = 'claude';")


if __name__ == "__main__":
    main()
