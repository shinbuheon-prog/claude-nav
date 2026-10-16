#!/usr/bin/env python3
"""76문항 답변 매핑 md → Q&A 후보 JSON (R1-4 직접 들여오기, R2-15).

입력 표 형식:  | Q | 판정 | 답 요지 · 근거 |   (Q는 "1, 4" / "22, (55)" 처럼 묶일 수 있다)
출력: {"file","doc_date","items":[{"q_nums":[..],"verdict":"✅|🏢|⏳|📐","chapter":1,"category":"계약구조",
        "question":"...","answer":"...","status":"review|draft","valid_from":"2026-09-21"}]}

규칙:
- 판정 ✅(즉답) → status review, 그 외 → draft (R2-15)
- 원문에는 질문 문장이 없고 답 요지만 있다. question은 "[질문 복원 필요] Q{n} · {장}"으로 두고 검수자가 채운다.
- Q26의 감사 로그 "27종"은 "35종"으로 정정하고 정정 메모를 남긴다 (R2-15). valid_from은 2026-09-21.
"""
import argparse, io, json, re, sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

CHAPTER_CATEGORY = {1: "계약구조", 2: "지원", 3: "기능", 4: "보안", 5: "이관", 6: "시트", 7: "과금", 8: "청구"}
CHAPTER_RE = re.compile(r"^## (\d+)\. (.+?)(?: \(Q|\s—|$)")
ROW_RE = re.compile(r"^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*(.+?)\s*\|\s*$")
QNUM_RE = re.compile(r"\d+")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("file")
    ap.add_argument("--out", required=True)
    ap.add_argument("--valid-from", default="2026-09-21")
    a = ap.parse_args()
    with open(a.file, encoding="utf-8") as f:
        lines = f.read().splitlines()

    items, chapter, chapter_name = [], None, ""
    for ln in lines:
        m = CHAPTER_RE.match(ln)
        if m:
            chapter, chapter_name = int(m.group(1)), m.group(2).strip()
            continue
        if ln.startswith("## ") and not m:
            chapter = None  # 후속 과제·근거 인덱스 등은 건너뜀
            continue
        if chapter is None:
            continue
        r = ROW_RE.match(ln)
        if not r:
            continue
        qcol, verdict_col, answer = r.group(1), r.group(2), r.group(3)
        if qcol in ("Q", "---") or verdict_col.startswith("--"):
            continue
        q_nums = [int(x) for x in QNUM_RE.findall(qcol)]
        if not q_nums:
            continue
        verdict = next((s for s in ("✅", "🏢", "⏳", "📐") if s in verdict_col), verdict_col.strip())
        notes = []
        if 26 in q_nums and "27종" in answer:
            answer = answer.replace("27종", "35종")
            notes.append("2026-10-16 정정: 감사 로그 27종 → 35종 (README_폴더규칙 기준)")
        items.append({
            "q_nums": q_nums,
            "verdict": verdict,
            "chapter": chapter,
            "chapter_name": chapter_name,
            "category": CHAPTER_CATEGORY.get(chapter, ""),
            "question": f"[질문 복원 필요] Q{','.join(map(str, q_nums))} · {chapter_name}",
            "answer": answer.strip(),
            "status": "review" if verdict == "✅" else "draft",
            "valid_from": a.valid_from,
            "notes": notes,
        })

    out = {"file": a.file.replace("\\", "/").split("/")[-1], "doc_date": a.valid_from, "items": items}
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    n_review = sum(1 for i in items if i["status"] == "review")
    print(json.dumps({"ok": True, "rows": len(items), "review": n_review, "draft": len(items) - n_review,
                      "questions": sum(len(i["q_nums"]) for i in items)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
