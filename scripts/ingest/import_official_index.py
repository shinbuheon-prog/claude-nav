#!/usr/bin/env python3
"""76문항 매핑 md 말미의 「공식 근거 인덱스」 → official_docs JSON (F1-20, F1-33).

표 형식:  | 번호 | 문서 | URL | 지지 내용 · 주요 문항 |
"관련 문항" 열에서 Q 번호를 뽑는다: (Q18) · (Q50 · 56~59 · 74) · (Q27~29) · (Q26 인접) · (Q46 대비, §6)
출력: {"items":[{"code":"R-1","title":"...","url":"https://...","related_q":[46],"tier":"verified|listed"}]}
"""
import argparse, io, json, re, sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

ROW_RE = re.compile(r"^\|\s*([RPE]-\d+)\s*\|\s*(.+?)\s*\|\s*(https?://\S+?)\s*\|\s*(.*?)\s*\|\s*$")
QSEG_RE = re.compile(r"Q\s*([\d]+(?:\s*(?:~|·|,|\s)\s*\d+)*)")


def expand_q(text: str):
    nums = set()
    for seg in QSEG_RE.findall(text):
        # "50 · 56~59 · 74" → 토큰 단위로 범위 확장
        for tok in re.split(r"\s*(?:·|,)\s*|\s+", seg.strip()):
            if not tok:
                continue
            m = re.fullmatch(r"(\d+)~(\d+)", tok)
            if m:
                a, b = int(m.group(1)), int(m.group(2))
                nums.update(range(a, b + 1))
            elif tok.isdigit():
                nums.add(int(tok))
    return sorted(nums)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("file")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    with open(a.file, encoding="utf-8") as f:
        lines = f.read().splitlines()
    items, tier, in_index = [], None, False
    for ln in lines:
        if ln.startswith("## 공식 근거 인덱스"):
            in_index = True
            continue
        if in_index and ln.startswith("## ") and "근거 인덱스" not in ln:
            break
        if not in_index:
            continue
        if ln.startswith("### 원문 확인"):
            tier = "verified"
        elif ln.startswith("### 존재 확인"):
            tier = "listed"
        m = ROW_RE.match(ln)
        if m:
            code, title, url, note = m.groups()
            items.append({"code": code, "title": title.strip(), "url": url.rstrip(".,)"), "related_q": expand_q(note), "tier": tier or "listed", "note": note})
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump({"file": a.file.replace("\\", "/").split("/")[-1], "items": items}, f, ensure_ascii=False, indent=1)
    print(json.dumps({"ok": True, "docs": len(items), "with_q": sum(1 for i in items if i["related_q"])}, ensure_ascii=False))


if __name__ == "__main__":
    main()
