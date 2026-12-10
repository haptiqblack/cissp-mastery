"""Inspect structure, TOC bookmarks, text layer, and sample pages of CISSP source PDFs."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import fitz  # PyMuPDF

ROOT = Path(__file__).resolve().parent.parent
SOURCES_DIR = ROOT / "sources"
OUT_PATH = ROOT / "pipeline" / "extracted" / "pdf_structure_report.json"


def sample_text_check(doc: fitz.Document) -> list[dict[str, Any]]:
    """Sample 5 evenly spaced pages to verify selectable text exists."""
    n = len(doc)
    if n == 0:
        return []
    indices = sorted({min(n - 1, max(0, round(i * (n - 1) / 4))) for i in range(5)})
    samples = []
    for idx in indices:
        txt = doc[idx].get_text("text").strip()
        samples.append({
            "page_1based": idx + 1,
            "char_count": len(txt),
            "has_text": len(txt) > 30,
            "snippet": txt[:250].replace("\n", " "),
        })
    return samples


def find_keyword_pages(doc: fitz.Document, patterns: list[str], max_hits: int = 4) -> dict[str, list[dict[str, Any]]]:
    """Find representative pages matching given regex patterns and capture 1,500-char samples."""
    hits: dict[str, list[dict[str, Any]]] = {p: [] for p in patterns}
    compiled = {p: re.compile(p, re.IGNORECASE) for p in patterns}
    for idx in range(len(doc)):
        if all(len(v) >= max_hits for v in hits.values()):
            break
        txt = doc[idx].get_text("text")
        for pat, rx in compiled.items():
            if len(hits[pat]) < max_hits and rx.search(txt):
                hits[pat].append({
                    "page_1based": idx + 1,
                    "sample": txt[:1500],
                })
    return hits


def inspect_pdf(pdf_path: Path) -> dict[str, Any]:
    doc = fitz.open(pdf_path)
    try:
        toc = doc.get_toc()
        toc_entries = [{"level": lvl, "title": title, "page": page} for lvl, title, page in toc]

        # First few pages to inspect printed TOC pages
        front_pages = []
        for idx in range(min(20, len(doc))):
            txt = doc[idx].get_text("text")
            if re.search(r"(table of contents|\bcontents\b|chapter\s+1\b|domain\s+1\b)", txt, re.IGNORECASE):
                front_pages.append({"page_1based": idx + 1, "sample": txt[:1500]})
            if len(front_pages) >= 4:
                break

        keyword_samples = find_keyword_pages(
            doc,
            [
                r"Exam Essentials",
                r"Review Questions",
                r"Appendix\s+[AB]|Answers to Review Questions|Answer Key",
                r"Practice Test\s+1|Chapter\s+1[:\s]|Domain\s+1[:\s]",
                r"Glossary",
            ],
            max_hits=3,
        )

        # Also grab a sample near 15%, 50%, 85% of the PDF
        mid_samples = []
        for frac in (0.15, 0.50, 0.85):
            idx = min(len(doc) - 1, max(0, int(len(doc) * frac)))
            mid_samples.append({
                "fraction": frac,
                "page_1based": idx + 1,
                "sample": doc[idx].get_text("text")[:1500],
            })

        return {
            "filename": pdf_path.name,
            "size_bytes": pdf_path.stat().st_size,
            "page_count": len(doc),
            "is_encrypted": doc.is_encrypted,
            "needs_pass": doc.needs_pass,
            "toc_count": len(toc_entries),
            "toc": toc_entries,
            "text_check": sample_text_check(doc),
            "front_pages": front_pages,
            "keyword_samples": keyword_samples,
            "mid_samples": mid_samples,
        }
    finally:
        doc.close()


def main() -> None:
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    pdfs = sorted(SOURCES_DIR.glob("*.pdf"))
    report: dict[str, Any] = {"pdf_count": len(pdfs), "pdfs": []}

    for pdf in pdfs:
        info = inspect_pdf(pdf)
        report["pdfs"].append(info)
        text_ok = sum(1 for s in info["text_check"] if s["has_text"])
        print(
            f"- {info['filename']}: {info['page_count']} pages | "
            f"encrypted={info['is_encrypted']} | toc_entries={info['toc_count']} | "
            f"text_samples_ok={text_ok}/{len(info['text_check'])}"
        )

    OUT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote structure report to: {OUT_PATH}")


if __name__ == "__main__":
    main()
