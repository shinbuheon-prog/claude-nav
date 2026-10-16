#!/usr/bin/env python3
"""claude-nav v0 파서 (R1-3, R2-18).
입력 파일(pdf·pptx·docx·md·txt) → 페이지 단위 JSON. DB를 건드리지 않는다.

사용:  python scripts/ingest/parse.py <file> --out <json>
출력:  {"file","kind","doc_date","page_count","pages":[{"page_no","title","text"}]}
"""
import argparse, io, json, os, re, sys
from datetime import datetime

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

DATE_RE = re.compile(r"(20\d{2})[._-](\d{1,2})[._-](\d{1,2})")


def doc_date_from_name(path: str):
    m = DATE_RE.search(os.path.basename(path))
    if m:
        y, mo, d = (int(x) for x in m.groups())
        try:
            return datetime(y, mo, d).date().isoformat()
        except ValueError:
            pass
    return datetime.fromtimestamp(os.path.getmtime(path)).date().isoformat()


def page_title(spans):
    """가장 큰 글자 크기(±1pt) 텍스트를 제목으로 본다."""
    if not spans:
        return ""
    mx = max(s["size"] for s in spans)
    return " ".join(s["text"].strip() for s in spans if s["size"] >= mx - 1.0)[:120]


def parse_pdf(path):
    import fitz  # pymupdf
    doc = fitz.open(path)
    pages = []
    for i, p in enumerate(doc):
        d = p.get_text("dict")
        spans = [s for b in d["blocks"] for l in b.get("lines", []) for s in l.get("spans", []) if s["text"].strip()]
        pages.append({"page_no": i + 1, "title": page_title(spans), "text": p.get_text().strip()})
    return pages


def parse_pptx(path):
    from pptx import Presentation
    prs = Presentation(path)
    pages = []
    for i, s in enumerate(prs.slides):
        texts, title = [], ""
        if s.shapes.title is not None and s.shapes.title.has_text_frame:
            title = s.shapes.title.text_frame.text.strip()
        for sh in s.shapes:
            if sh.has_text_frame:
                t = sh.text_frame.text.strip()
                if t:
                    texts.append(t)
            if getattr(sh, "has_table", False) and sh.has_table:
                for r in sh.table.rows:
                    texts.append(" | ".join(c.text.strip() for c in r.cells))
        if s.has_notes_slide and s.notes_slide.notes_text_frame is not None:
            n = s.notes_slide.notes_text_frame.text.strip()
            if n:
                texts.append("[notes] " + n)
        if not title and texts:
            title = texts[0].split("\n")[0][:120]
        pages.append({"page_no": i + 1, "title": title, "text": "\n".join(texts)})
    return pages


def parse_docx(path):
    import docx
    d = docx.Document(path)
    # 제목(Heading) 단위로 페이지를 나눈다. 제목이 없으면 문서 전체를 1페이지.
    pages, cur_title, buf = [], "", []
    for p in d.paragraphs:
        t = p.text.strip()
        if not t:
            continue
        if p.style.name.lower().startswith(("heading", "title")):
            if buf:
                pages.append({"page_no": len(pages) + 1, "title": cur_title, "text": "\n".join(buf)})
            cur_title, buf = t[:120], []
        else:
            buf.append(t)
    for tb in d.tables:
        for r in tb.rows:
            buf.append(" | ".join(c.text.strip() for c in r.cells))
    if buf or not pages:
        pages.append({"page_no": len(pages) + 1, "title": cur_title, "text": "\n".join(buf)})
    return pages


def parse_text(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        raw = f.read()
    # 마크다운은 ## 제목 단위, 그 외는 2,500자 단위로 나눈다.
    if path.lower().endswith(".md") and re.search(r"^#{1,3} ", raw, re.M):
        parts = re.split(r"(?m)^(?=#{1,3} )", raw)
        pages = []
        for part in parts:
            part = part.strip()
            if not part:
                continue
            first = part.split("\n", 1)[0]
            pages.append({"page_no": len(pages) + 1, "title": first.lstrip("# ").strip()[:120], "text": part})
        return pages
    chunks = [raw[i:i + 2500] for i in range(0, max(len(raw), 1), 2500)]
    return [{"page_no": i + 1, "title": "", "text": c.strip()} for i, c in enumerate(chunks)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("file")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    ext = os.path.splitext(a.file)[1].lower().lstrip(".")
    if ext == "pdf":
        pages = parse_pdf(a.file)
    elif ext == "pptx":
        pages = parse_pptx(a.file)
    elif ext == "docx":
        pages = parse_docx(a.file)
    elif ext in ("md", "txt"):
        pages = parse_text(a.file)
    else:
        print(json.dumps({"error": f"unsupported: {ext}"}), file=sys.stderr)
        sys.exit(2)
    out = {
        "file": os.path.basename(a.file),
        "kind": ext,
        "doc_date": doc_date_from_name(a.file),
        "page_count": len(pages),
        "pages": pages,
    }
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(json.dumps({"ok": True, "pages": len(pages), "doc_date": out["doc_date"]}))


if __name__ == "__main__":
    main()
