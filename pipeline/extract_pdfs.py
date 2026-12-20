"""Structured extractor for CISSP Study Guide (10ed), Practice Tests (4ed), and Companion (2024)."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
SOURCES_DIR = ROOT / "sources"
EXTRACTED_DIR = ROOT / "pipeline" / "extracted"
OSG_DIR = EXTRACTED_DIR / "osg"

OSG_CHAPTER_DOMAINS: dict[int, dict[str, Any]] = {
    1: {"domain_id": 1, "secondary": []},
    2: {"domain_id": 1, "secondary": []},
    3: {"domain_id": 1, "secondary": []},
    4: {"domain_id": 1, "secondary": []},
    5: {"domain_id": 2, "secondary": []},
    6: {"domain_id": 3, "secondary": []},
    7: {"domain_id": 3, "secondary": []},
    8: {"domain_id": 3, "secondary": []},
    9: {"domain_id": 3, "secondary": []},
    10: {"domain_id": 3, "secondary": []},
    11: {"domain_id": 4, "secondary": []},
    12: {"domain_id": 4, "secondary": []},
    13: {"domain_id": 5, "secondary": []},
    14: {"domain_id": 5, "secondary": []},
    15: {"domain_id": 6, "secondary": []},
    16: {"domain_id": 7, "secondary": []},
    17: {"domain_id": 7, "secondary": []},
    18: {"domain_id": 7, "secondary": []},
    19: {"domain_id": 7, "secondary": [1]},
    20: {"domain_id": 8, "secondary": []},
    21: {"domain_id": 8, "secondary": []},
}

FIGURE_RX = re.compile(
    r"\b(figure\s+\d+|this\s+(?:figure|diagram|illustration|exhibit|table|chart)|"
    r"following\s+(?:[\w\s-]{0,30})?(figure|diagram|image|table|chart|exhibit|illustration)|"
    r"sees?\s+the\s+following\s+(?:message|results?|output)|"
    r"appear\s+on\s+(?:his|her|their|the)\s+(?:computer\s+)?screen|"
    r"scenario\s+and\s+(?:diagram|figure|table|exhibit)|shown\s+(below|above|here)|"
    r"refer\s+to\s+the\s+(following\s+)?(diagram|figure|exhibit|table)|in\s+the\s+diagram)\b",
    re.IGNORECASE,
)

SCENARIO_START_RX = re.compile(r"^\s*For questions?\s+(\d+)\s*[–\-]\s*(\d+),?\s*(.*)$", re.IGNORECASE)


def find_pdf(pattern: str) -> Path:
    matches = sorted(SOURCES_DIR.glob(pattern))
    if not matches:
        raise FileNotFoundError(f"No PDF matching {pattern} in {SOURCES_DIR}")
    return matches[0]


def clean_text(text: str) -> str:
    text = text.replace("\xa0", " ").replace("\u200b", "").replace("\r\n", "\n").replace("\r", "\n")
    lines = [re.sub(r"[ \t]+$", "", ln) for ln in text.split("\n")]
    return "\n".join(lines)


def get_pages_text(doc: pymupdf.Document, start_page_1: int, end_page_1: int) -> str:
    """Extract cleaned text for 1-based inclusive page range."""
    chunks = []
    for p in range(max(1, start_page_1), min(len(doc), end_page_1) + 1):
        chunks.append(clean_text(doc[p - 1].get_text("text")))
    return "\n".join(chunks)


def get_companion_pages_text(doc: pymupdf.Document, start_page_1: int, end_page_1: int) -> str:
    """Extract Companion text in native PyMuPDF order while filtering clipped margin slivers."""
    chunks = []
    for p in range(max(1, start_page_1), min(len(doc), end_page_1) + 1):
        d = doc[p - 1].get_text("dict")
        blocks = d.get("blocks", [])

        # Identify fragmented bottom-margin garble rows (y0 > 712.0) by quantized y0
        bottom_rows: dict[float, list[tuple[int, int, str]]] = {}
        for bi, b in enumerate(blocks):
            if b.get("type") != 0:
                continue
            for li, l in enumerate(b.get("lines", [])):
                y0 = round(float(l["bbox"][1]), 1)
                if y0 > 712.0:
                    txt = "".join(s.get("text", "") for s in l.get("spans", []))
                    if txt.strip():
                        bottom_rows.setdefault(y0, []).append((bi, li, txt))

        skip_lines: set[tuple[int, int]] = set()
        for items in bottom_rows.values():
            row_txt = " ".join(t.strip() for _, _, t in items).strip()
            if re.match(r"^(?:[A-L]\.|\d{1,3}\.|Answer:|Explanation:)", row_txt):
                continue
            tiny_fragments = sum(len(t.strip()) <= 2 for _, _, t in items)
            if (len(items) >= 3 and tiny_fragments >= 3) or re.search(r"(?:\b[a-z]{1,2}\s+){3,}", row_txt):
                for bi, li, _ in items:
                    skip_lines.add((bi, li))

        page_lines: list[str] = []
        for bi, b in enumerate(blocks):
            if b.get("type") != 0:
                continue
            for li, l in enumerate(b.get("lines", [])):
                if (bi, li) in skip_lines:
                    continue
                y0 = float(l["bbox"][1])
                txt = "".join(s.get("text", "") for s in l.get("spans", []))
                stripped = txt.strip()
                if not stripped:
                    continue
                if y0 < 63.0:
                    is_marker = bool(re.match(r"^(?:[A-L]\.|\d{1,3}\.|Answer:|Explanation:)", stripped))
                    is_shadow_y = abs(y0 - 60.1) < 0.25 or abs(y0 - 58.6) < 0.25
                    has_garble = bool(re.search(r"(?:\b[a-z]{1,2}\s+){2,}", stripped)) or len(stripped) <= 2
                    if not is_marker and (is_shadow_y or has_garble):
                        continue
                page_lines.append(txt)
        chunks.append(clean_text("\n".join(page_lines)))
    return "\n".join(chunks)


def parse_mc_questions(text: str, allow_newline_after_num: bool = False) -> list[dict[str, Any]]:
    """Parse numbered multiple-choice questions and A-L options from raw text."""
    lines = [ln for ln in text.split("\n") if ln.strip()]
    # Pre-join lines where a question number or option letter is alone on a line (common in Companion)
    if allow_newline_after_num:
        merged: list[str] = []
        i = 0
        while i < len(lines):
            s = lines[i].strip()
            if (re.match(r"^\d{1,3}\.$", s) or re.match(r"^[A-L]\.$", s)) and i + 1 < len(lines):
                nxt = lines[i + 1].strip()
                # Never merge an option letter like "D." with the next question number "20."
                is_opt_followed_by_q = bool(re.match(r"^[A-L]\.$", s) and re.match(r"^\d{1,3}\.(?:\s|$)", nxt))
                if nxt and not is_opt_followed_by_q:
                    merged.append(f"{s} {nxt}")
                    i += 2
                    continue
            merged.append(lines[i])
            i += 1
        # Split inline option markers like "...? A. Foo B. Bar C. Baz D. Qux"
        split_inline: list[str] = []
        for ln in merged:
            parts = re.split(r"(?<=\S)\s+(?=[A-L]\.\s+\S)", ln)
            split_inline.extend(parts)
        lines = split_inline

    q_start_rx = re.compile(r"^\s*(\d{1,3})\.\s+(.*)$")
    opt_start_rx = re.compile(r"^\s*([A-L])\.\s+(.*)$")

    questions: list[dict[str, Any]] = []
    current_q: dict[str, Any] | None = None
    current_opt: str | None = None
    pending_scenario: dict[str, Any] | None = None
    scenario_map: dict[int, tuple[str, bool]] = {}
    last_num = 0

    def flush_q() -> None:
        nonlocal current_q, current_opt
        if current_q is not None:
            current_q["stem"] = re.sub(r"\s+", " ", " ".join(current_q["stem_lines"])).strip()
            opts = {
                k: re.sub(r"\s+", " ", " ".join(v)).strip()
                for k, v in current_q["opt_lines"].items()
            }
            is_matching = bool(re.match(r"^Match\b", current_q["stem"], re.IGNORECASE))
            questions.append({
                "question_num": current_q["question_num"],
                "question_type": "matching" if is_matching else "mcq",
                "stem": current_q["stem"],
                "options": opts,
                "has_figure_ref": bool(FIGURE_RX.search(current_q["stem"])),
            })
        current_q = None
        current_opt = None

    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue

        sm = SCENARIO_START_RX.match(line)
        if sm:
            flush_q()
            pending_scenario = {
                "start": int(sm.group(1)),
                "end": int(sm.group(2)),
                "lines": [stripped],
            }
            continue

        qm = q_start_rx.match(line)
        if qm:
            num = int(qm.group(1))
            rest = qm.group(2).strip()
            # Guard against stray numbers inside prose/options:
            # Accept if first question (num==1) or sequential/near-sequential (> last_num and <= last_num + 5)
            # or if we aren't inside an option yet or already collected >=2 options on previous Q.
            prev_opts_count = len(current_q["opt_lines"]) if current_q else 0
            is_plausible = (
                (last_num == 0 and num == 1)
                or (num > last_num and num <= last_num + 5 and (current_q is None or prev_opts_count >= 2))
                or (num == last_num + 1)
            )
            if is_plausible:
                if pending_scenario is not None:
                    raw_scen = re.sub(r"\s+", " ", " ".join(pending_scenario["lines"])).strip()
                    m_body = re.search(
                        r"following\s+scenario(?:\s+and\s+(?:diagram|figure|table|exhibit))?[:.]?\s*(.+)$",
                        raw_scen,
                        re.IGNORECASE,
                    )
                    scen_body = m_body.group(1).strip() if m_body else ""
                    scen_has_fig = bool(FIGURE_RX.search(raw_scen))
                    for qn in range(pending_scenario["start"], pending_scenario["end"] + 1):
                        scenario_map[qn] = (scen_body, scen_has_fig)
                    pending_scenario = None

                flush_q()
                last_num = num
                current_q = {
                    "question_num": num,
                    "stem_lines": [rest] if rest else [],
                    "opt_lines": {},
                }
                continue

        if current_q is None and pending_scenario is not None:
            pending_scenario["lines"].append(stripped)
            continue

        if current_q is not None:
            om = opt_start_rx.match(line)
            if om:
                letter = om.group(1)
                # Ensure option letters progress reasonably (A first, or next letter)
                existing = current_q["opt_lines"]
                expected_letters = "ABCDEFGHIJKL"
                next_idx = len(existing)
                if next_idx < len(expected_letters) and letter == expected_letters[next_idx]:
                    current_opt = letter
                    existing[letter] = [om.group(2).strip()] if om.group(2).strip() else []
                    continue

            if current_opt is not None:
                current_q["opt_lines"][current_opt].append(stripped)
            else:
                current_q["stem_lines"].append(stripped)

    flush_q()
    if scenario_map:
        for q in questions:
            entry = scenario_map.get(q["question_num"])
            if entry:
                scen_body, scen_has_fig = entry
                if scen_body:
                    q["stem"] = f"**Scenario:** {scen_body}\n\n{q['stem']}"
                if scen_has_fig:
                    q["has_figure_ref"] = True
    return questions


def parse_chapple_answers(text: str) -> dict[int, dict[str, str]]:
    """Parse Sybex/Chapple answer key format: '1. C. Explanation...' or matching answers."""
    answers: dict[int, dict[str, str]] = {}
    ans_rx = re.compile(r"^\s*(\d{1,3})\.\s+([A-L])(?:\.|,|\s)\s*(.*)$")
    multi_rx = re.compile(
        r"^\s*(\d{1,3})\.\s+([A-L](?:(?:\s*,\s*(?:and\s+)?|\s+and\s+)[A-L])+)\.?\s*(.*)$"
    )
    any_num_rx = re.compile(r"^\s*(\d{1,3})\.\s+(.*)$")

    current_num: int | None = None
    current_letter: str | None = None
    buf: list[str] = []
    last_num = 0

    def flush() -> None:
        nonlocal current_num, current_letter, buf
        if current_num is not None:
            answers[current_num] = {
                "correct_option": current_letter,
                "explanation": re.sub(r"\s+", " ", " ".join(buf)).strip(),
            }
        current_num = None
        current_letter = None
        buf = []

    for line in text.split("\n"):
        s = line.strip()
        if not s:
            continue
        mm = multi_rx.match(line)
        am = ans_rx.match(line)
        m = mm or am
        if m:
            num = int(m.group(1))
            if (last_num == 0 and num == 1) or (num > last_num and num <= last_num + 5):
                flush()
                last_num = num
                current_num = num
                if mm:
                    letters = re.findall(r"\b[A-L]\b", m.group(2))
                    current_letter = ",".join(letters)
                else:
                    current_letter = m.group(2).upper()
                rest = m.group(3).strip()
                buf = [rest] if rest else []
                continue
        else:
            # Handle matching-question answer blocks (e.g., "100. 1-B, 2-A...") where next sequential number appears
            gm = any_num_rx.match(line)
            if gm and int(gm.group(1)) == last_num + 1:
                flush()
                last_num = int(gm.group(1))
                current_num = last_num
                current_letter = None
                buf = [gm.group(2).strip()] if gm.group(2).strip() else []
                continue
        if current_num is not None:
            buf.append(s)
    flush()
    return answers


def parse_companion_answers(text: str) -> dict[int, dict[str, str]]:
    """Parse Companion answer format, handling page-break swaps, bleeds, and multi-select."""
    raw_lines = [ln for ln in text.split("\n") if ln.strip()]

    # Handle page-break inversion where 'Answer: X. ...' appears right before standalone 'N.'
    reordered: list[str] = []
    i = 0
    while i < len(raw_lines):
        s = raw_lines[i].strip()
        if s.startswith("Answer") and not re.match(r"^\d{1,3}\.", s) and i + 1 < len(raw_lines):
            nxt = raw_lines[i + 1].strip()
            if re.match(r"^\d{1,3}\.$", nxt):
                reordered.append(f"{nxt} {s}")
                i += 2
                continue
        reordered.append(raw_lines[i])
        i += 1

    # Merge standalone '1.' with 'Answer: ...' if split
    merged: list[str] = []
    i = 0
    while i < len(reordered):
        s = reordered[i].strip()
        if re.match(r"^\d{1,3}\.$", s) and i + 1 < len(reordered):
            nxt = reordered[i + 1].strip()
            if nxt.startswith("Answer"):
                merged.append(f"{s} {nxt}")
                i += 2
                continue
        merged.append(reordered[i])
        i += 1

    # Also handle 'Answer:\nA. ...'
    merged2: list[str] = []
    i = 0
    while i < len(merged):
        s = merged[i].strip()
        if re.match(r"^(?:\d{1,3}\.\s+)?Answer:\s*$", s) and i + 1 < len(merged):
            nxt = merged[i + 1].strip()
            merged2.append(f"{s} {nxt}")
            i += 2
            continue
        merged2.append(merged[i])
        i += 1

    multi_ans_rx = re.compile(
        r"^\s*(\d{1,3})\.\s*Answer:\s*([A-L](?:(?:\s*,\s*(?:and\s+)?|\s+and\s+)[A-L])+)\.?\s*(.*)$",
        re.IGNORECASE,
    )
    ans_rx = re.compile(r"^\s*(\d{1,3})\.\s*Answer:\s*([A-L])(?:\.|,|\b)\s*(.*)$", re.IGNORECASE)
    unnumbered_ans_rx = re.compile(r"^\s*Answer:\s*([A-L])(?:\.|,|\b)\s*(.*)$", re.IGNORECASE)
    answers: dict[int, dict[str, str]] = {}
    current_num: int | None = None
    current_letter = ""
    buf: list[str] = []
    last_num = 0

    def flush() -> None:
        nonlocal current_num, current_letter, buf
        if current_num is not None:
            full = re.sub(r"\s+", " ", " ".join(buf)).strip()
            # If short lead before Explanation: contains additional option letters (e.g., "Foo and D. Bar Explanation:")
            m_exp = re.match(r"^(.+?)\s+Explanation:", full)
            if m_exp and "," not in current_letter:
                extra = re.findall(r"(?:,|and)\s*([A-L])\.\s", m_exp.group(1), re.IGNORECASE)
                if extra:
                    seen_l = [current_letter]
                    for l in extra:
                        lu = l.upper()
                        if lu not in seen_l:
                            seen_l.append(lu)
                    current_letter = ",".join(sorted(seen_l))
            answers[current_num] = {
                "correct_option": current_letter,
                "explanation": full,
            }
        current_num = None
        current_letter = ""
        buf = []

    for line in merged2:
        s = line.strip()
        if not s:
            continue
        mm = multi_ans_rx.match(line)
        am = ans_rx.match(line)
        m = mm or am
        if m:
            num = int(m.group(1))
            if (last_num == 0 and num == 1) or (num > last_num and num <= last_num + 5):
                flush()
                last_num = num
                current_num = num
                if mm:
                    current_letter = ",".join(sorted(set(re.findall(r"\b[A-L]\b", m.group(2)))))
                else:
                    current_letter = m.group(2).upper()
                rest = m.group(3).strip()
                buf = [rest] if rest else []
                continue

        # Detect page-break Answer: bleed when Explanation: was already emitted for current question
        um = unnumbered_ans_rx.match(line)
        if um and current_num is not None and any("Explanation:" in chunk for chunk in buf):
            flush()
            last_num += 1
            current_num = last_num
            current_letter = um.group(1).upper()
            rest = um.group(2).strip()
            buf = [rest] if rest else []
            continue

        if current_num is not None:
            buf.append(s)
    flush()
    return answers


def _dedup_adjacent_phrases(text: str) -> str:
    """Remove accidental adjacent duplicate multi-word phrases caused by PDF page wraps."""
    cleaned = re.sub(r"\(\s*Select all that apply\.\)\s*\(\s*Select all that apply\.\)", "(Select all that apply.)", text, flags=re.IGNORECASE)
    cleaned = re.sub(r"all that apply\.\)\s+all that apply\.\)", "all that apply.)", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b([a-zA-Z]{1,4})\s*\?\s*(\1[a-zA-Z]+\?)", r"\2", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b([a-zA-Z][a-zA-Z\s]{6,45}?:)\s+\1", r"\1", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b([a-zA-Z][a-zA-Z\s]{6,45}?)[,\s]+\1\b", r"\1", cleaned, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", cleaned).strip()


def clean_companion_questions(questions: list[dict[str, Any]]) -> None:
    """Deduplicate page-break phrases, fix comp-ch03-069, and reconcile answer letters."""
    for q in questions:
        q["stem"] = re.sub(r'([.?:"”])\s+[A-F]$', r"\1", _dedup_adjacent_phrases(q["stem"])).strip()
        q["options"] = {
            k: re.sub(r'([.?:"”])\s+[A-F]$', r"\1", _dedup_adjacent_phrases(v)).strip()
            for k, v in q["options"].items()
        }
        if q.get("explanation"):
            exp_clean = _dedup_adjacent_phrases(q["explanation"])
            if "Explanation:" in exp_clean:
                lead_part, rest_part = exp_clean.split("Explanation:", 1)
                ans_matches = list(re.finditer(r"(?:\b\d{1,3}\.\s+)?Answer:\s*[A-L]\.\s+", lead_part))
                if ans_matches:
                    lead_part = lead_part[ans_matches[-1].end():].strip()
                    exp_clean = f"{lead_part} Explanation:{rest_part}"
            q["explanation"] = exp_clean

        if q["id"] == "comp-ch03-069":
            q["stem"] = "In the context of outsourcing IT systems, which statement accurately describes regulatory and compliance obligations?"
            if "A" in q["options"]:
                q["options"]["A"] = "Applicable regulatory and compliance requirements must be clearly communicated and agreed upon with the provider."
        elif q["id"] == "comp-ch08-088":
            q["stem"] = "A switch port is configured as a mirrored (SPAN) port to copy network traffic for passive inspection. Which network device is most likely to be connected to this mirrored port?"
            q["explanation"] = (
                "An intrusion detection system (IDS) Explanation: A mirrored (SPAN) port sends a copy of switch traffic "
                "out-of-band for passive monitoring, which is how a network IDS operates without adding latency or a "
                "single point of failure. An IPS (A) must sit inline so it can actively block malicious packets. "
                "A honeypot (C) is a decoy system designed to attract attackers, and a sandbox (D) is an isolated "
                "environment for detonating suspicious files—neither requires a switch SPAN mirror."
            )
        elif q["id"] == "comp-ch04-031":
            q["stem"] = "What is the purpose of scoping and tailoring in the context of data security controls?"
        elif q["id"] == "comp-ch06-062":
            q["stem"] = "Which type of attack involves intercepting and potentially altering communications between two parties without their knowledge?"
        elif q["id"] == "comp-ch11-060":
            q["stem"] = "An organization is facing an increase in phishing attacks targeting its employees. The Chief Information Security Officer (CISO) wants to implement a solution to reduce the risk of employees falling victim to these attacks. Which of the following should be the company's PRIMARY strategy?"
        elif q["id"] == "comp-ch11-062":
            q["stem"] = "An organization permits remote employees to use public Wi-Fi networks to access company resources. The security team is concerned about the potential risks associated with public Wi-Fi. Which of the following should be the organization's PRIMARY focus to mitigate this risk?"

        # Answer-text reconciliation: check if explanation quotes a different option verbatim
        corr = q.get("correct_option") or ""
        exp = q.get("explanation") or ""
        opts = q.get("options") or {}
        if corr and "," not in corr and opts:
            m = re.match(r"^(.+?)\s+Explanation:", exp)
            if m:
                def norm(txt: str) -> str:
                    return re.sub(r"\W+", "", txt).lower()

                lead_raw = m.group(1).strip()
                # Also handle multi-select answers explicitly enumerated like "C, D, E. Clean desk..."
                lead_n = norm(lead_raw)
                corr_n = norm(opts.get(corr, ""))
                if lead_n and corr_n and lead_n[:25] != corr_n[:25] and lead_n != corr_n:
                    matches = [
                        k
                        for k, v in opts.items()
                        if norm(v) and (norm(v) == lead_n or (len(lead_n) >= 20 and norm(v).startswith(lead_n[:25])))
                    ]
                    if len(matches) == 1:
                        q["correct_option"] = matches[0]
                elif "," in lead_raw[:15]:
                    # E.g. comp-ch04-083 where Explanation lists multiple options
                    matched_multi = [
                        k for k, v in opts.items() if norm(v) and len(norm(v)) >= 8 and norm(v) in lead_n
                    ]
                    if len(matched_multi) >= 2:
                        q["correct_option"] = ",".join(sorted(matched_multi))


def extract_study_essentials_bullets(doc: pymupdf.Document, start_page_1: int, end_page_1: int) -> list[str]:
    """Extract Study Essentials items intact by separating bold lead prompts from regular explanation spans."""
    spans: list[tuple[bool | None, str]] = []
    started = False
    stopped = False

    for p in range(max(1, start_page_1), min(len(doc), end_page_1) + 1):
        if stopped:
            break
        page = doc[p - 1]
        for b in page.get_text("dict").get("blocks", []):
            if stopped:
                break
            for ln in b.get("lines", []):
                line_txt = "".join(s.get("text", "") for s in ln.get("spans", [])).strip()
                if not started:
                    if line_txt == "Study Essentials":
                        started = True
                    continue
                if line_txt in ("Written Lab", "Review Questions"):
                    stopped = True
                    break
                for s in ln.get("spans", []):
                    txt = s.get("text", "").replace("\xa0", " ").replace("\u200b", "")
                    is_bold = ("Bold" in s.get("font", "")) or bool(s.get("flags", 0) & 16)
                    spans.append((is_bold, txt))
                spans.append((None, " "))

    bullets: list[str] = []
    cur_lead: list[str] = []
    cur_body: list[str] = []
    in_body = False

    def flush() -> None:
        if cur_lead and cur_body:
            lead = re.sub(r"\s+", " ", "".join(cur_lead)).strip()
            body = re.sub(r"\s+", " ", "".join(cur_body)).strip().lstrip("\u2003 ").strip()
            if len(lead) >= 10 and len(body) >= 20:
                bullets.append(f"{lead}\u2003{body}")

    for is_bold, txt in spans:
        if is_bold is None:
            if in_body:
                cur_body.append(txt)
            elif cur_lead:
                cur_lead.append(txt)
            continue
        if is_bold:
            if in_body and cur_lead and cur_body:
                flush()
                cur_lead = [txt]
                cur_body = []
                in_body = False
            else:
                cur_lead.append(txt)
        else:
            if cur_lead:
                in_body = True
                cur_body.append(txt)
    flush()
    return bullets


def extract_osg() -> dict[str, Any]:
    """Extract OSG 10ed chapters, Study Essentials, Review Questions, Assessment Test, and key terms."""
    pdf_path = find_pdf("*Study Guide 10ed*.pdf")
    doc = pymupdf.open(pdf_path)
    toc = doc.get_toc()

    # Locate Chapter 1..21, Assessment Test, Answers to Assessment Test, Appendix A, Appendix B
    l1_entries = [(title, page) for lvl, title, page in toc if lvl == 1]
    l2_entries = [(title, page) for lvl, title, page in toc if lvl == 2]

    def find_page(entries: list[tuple[str, int]], prefix: str) -> int:
        for t, p in entries:
            if t.lower().startswith(prefix.lower()):
                return p
        raise ValueError(f"Could not find TOC entry starting with {prefix!r}")

    assess_start = find_page(l2_entries, "Assessment Test")
    assess_ans_start = find_page(l2_entries, "Answers to Assessment Test")
    app_a_start = find_page(l1_entries, "Appendix A")
    app_b_start = find_page(l1_entries, "Appendix B")

    chapters_meta: list[dict[str, Any]] = []
    chap_entries: list[tuple[int, str, int]] = []
    for t, p in l1_entries:
        m = re.match(r"^Chapter\s+(\d+):\s*(.+)$", t)
        if m:
            chap_entries.append((int(m.group(1)), m.group(2).strip(), p))

    exam_essentials: list[dict[str, Any]] = []
    review_questions: list[dict[str, Any]] = []
    glossary_terms: list[dict[str, Any]] = []

    # 1. Assessment Test
    assess_q_text = get_pages_text(doc, assess_start, assess_ans_start - 1)
    # Trim up to "Assessment Test" header if present
    at_idx = assess_q_text.find("Assessment Test")
    if at_idx != -1:
        assess_q_text = assess_q_text[at_idx:]
    assess_a_text = get_pages_text(doc, assess_ans_start, chap_entries[0][2] - 1)
    aa_idx = assess_a_text.find("Answers to Assessment Test")
    if aa_idx != -1:
        assess_a_text = assess_a_text[aa_idx:]

    assess_qs = parse_mc_questions(assess_q_text)
    assess_ans = parse_chapple_answers(assess_a_text)
    for q in assess_qs:
        a = assess_ans.get(q["question_num"], {})
        review_questions.append({
            "id": f"osg-assess-{q['question_num']:03d}",
            "source": "OSG_10ED",
            "section": "Assessment Test",
            "chapter": 0,
            "domain_id": None,
            "question_num": q["question_num"],
            "stem": q["stem"],
            "options": q["options"],
            "correct_option": a.get("correct_option"),
            "explanation": a.get("explanation", ""),
            "has_figure_ref": q["has_figure_ref"],
        })

    # 2. Appendix A chapter slices
    app_a_chapters: list[tuple[int, int]] = []
    for t, p in l2_entries:
        if p >= app_a_start and p < app_b_start:
            m = re.match(r"^Chapter\s+(\d+):", t)
            if m:
                app_a_chapters.append((int(m.group(1)), p))

    app_a_ranges: dict[int, tuple[int, int]] = {}
    for idx, (ch_num, start_p) in enumerate(app_a_chapters):
        end_p = app_a_chapters[idx + 1][1] - 1 if idx + 1 < len(app_a_chapters) else app_b_start - 1
        app_a_ranges[ch_num] = (start_p, end_p)

    # 3. Extract Chapters 1..21
    for idx, (ch_num, title, start_p) in enumerate(chap_entries):
        end_p = chap_entries[idx + 1][2] - 1 if idx + 1 < len(chap_entries) else app_a_start - 1
        dom_info = OSG_CHAPTER_DOMAINS[ch_num]

        # Sub-entries for Study Essentials & Review Questions
        ch_l2 = [(t, p) for t, p in l2_entries if start_p <= p <= end_p]
        se_page = next((p for t, p in ch_l2 if t.lower() == "study essentials"), None)
        rq_page = next((p for t, p in ch_l2 if t.lower() == "review questions"), None)

        full_ch_text = get_pages_text(doc, start_p, end_p)
        (OSG_DIR / f"ch{ch_num:02d}.txt").write_text(full_ch_text, encoding="utf-8")

        chapters_meta.append({
            "chapter": ch_num,
            "title": title,
            "start_page": start_p,
            "end_page": end_p,
            "page_count": end_p - start_p + 1,
            "domain_id": dom_info["domain_id"],
            "secondary_domain_ids": dom_info["secondary"],
            "sections": [{"title": t, "page": p} for t, p in ch_l2],
        })

        # Study Essentials extraction (bold-span + em-space boundary aware)
        if se_page is not None:
            se_end = rq_page if rq_page and rq_page >= se_page else end_p
            bullets = extract_study_essentials_bullets(doc, se_page, se_end)
            if bullets:
                exam_essentials.append({
                    "chapter": ch_num,
                    "title": title,
                    "domain_id": dom_info["domain_id"],
                    "bullets": bullets,
                })
                # Extract lead-in concept statements as key term candidates
                for b in bullets:
                    if "\u2003" in b:
                        lead, rest = b.split("\u2003", 1)
                        if 10 <= len(lead) <= 160 and len(rest.strip()) >= 20:
                            glossary_terms.append({
                                "chapter": ch_num,
                                "domain_id": dom_info["domain_id"],
                                "term_or_objective": lead.strip(),
                                "definition": rest.strip(),
                            })

        # Review Questions extraction
        if rq_page is not None:
            rq_text = get_pages_text(doc, rq_page, end_p)
            m_rq = re.search(r"\bReview Questions\b", rq_text)
            if m_rq:
                rq_text = rq_text[m_rq.end():]
            ch_qs = parse_mc_questions(rq_text)
            ans_range = app_a_ranges.get(ch_num)
            ch_ans: dict[int, dict[str, str]] = {}
            if ans_range:
                ans_text = get_pages_text(doc, ans_range[0], ans_range[1])
                ch_ans = parse_chapple_answers(ans_text)

            for q in ch_qs:
                a = ch_ans.get(q["question_num"], {})
                review_questions.append({
                    "id": f"osg-ch{ch_num:02d}-q{q['question_num']:03d}",
                    "source": "OSG_10ED",
                    "section": f"Chapter {ch_num}: {title}",
                    "chapter": ch_num,
                    "domain_id": dom_info["domain_id"],
                    "question_num": q["question_num"],
                    "stem": q["stem"],
                    "options": q["options"],
                    "correct_option": a.get("correct_option"),
                    "explanation": a.get("explanation", ""),
                    "has_figure_ref": q["has_figure_ref"],
                })

    doc.close()

    (OSG_DIR / "toc.json").write_text(json.dumps(chapters_meta, indent=2, ensure_ascii=False), encoding="utf-8")
    (OSG_DIR / "exam_essentials.json").write_text(json.dumps(exam_essentials, indent=2, ensure_ascii=False), encoding="utf-8")
    (OSG_DIR / "osg_review_questions.json").write_text(json.dumps(review_questions, indent=2, ensure_ascii=False), encoding="utf-8")
    (OSG_DIR / "osg_glossary.json").write_text(json.dumps(glossary_terms, indent=2, ensure_ascii=False), encoding="utf-8")

    return {
        "chapters": len(chapters_meta),
        "exam_essentials_sections": len(exam_essentials),
        "exam_essentials_bullets": sum(len(x["bullets"]) for x in exam_essentials),
        "glossary_items": len(glossary_terms),
        "questions": review_questions,
    }


def extract_opt() -> list[dict[str, Any]]:
    """Extract Official Practice Tests 4th Ed (Domains 1-8 + Practice Tests 1-4)."""
    pdf_path = find_pdf("*Practice Tests 4ed*.pdf")
    doc = pymupdf.open(pdf_path)
    toc = doc.get_toc()

    l1 = [(t, p) for lvl, t, p in toc if lvl == 1]
    l2 = [(t, p) for lvl, t, p in toc if lvl == 2]

    app_start = next(p for t, p in l1 if t.lower().startswith("appendix"))
    index_start = next(p for t, p in l1 if t.lower() == "index")

    q_chapters: list[tuple[int, str, int, int]] = []
    ch_l1 = [(t, p) for t, p in l1 if re.match(r"^Chapter\s+(\d+):", t)]
    for idx, (t, start_p) in enumerate(ch_l1):
        ch_num = int(re.match(r"^Chapter\s+(\d+):", t).group(1))
        end_p = ch_l1[idx + 1][1] - 1 if idx + 1 < len(ch_l1) else app_start - 1
        q_chapters.append((ch_num, t, start_p, end_p))

    a_chapters_raw = [(t, p) for t, p in l2 if app_start <= p < index_start and re.match(r"^Chapter\s+(\d+):", t)]
    a_ranges: dict[int, tuple[int, int]] = {}
    for idx, (t, start_p) in enumerate(a_chapters_raw):
        ch_num = int(re.match(r"^Chapter\s+(\d+):", t).group(1))
        end_p = a_chapters_raw[idx + 1][1] - 1 if idx + 1 < len(a_chapters_raw) else index_start - 1
        a_ranges[ch_num] = (start_p, end_p)

    all_questions: list[dict[str, Any]] = []
    for ch_num, title, start_p, end_p in q_chapters:
        domain_id = ch_num if 1 <= ch_num <= 8 else None
        q_text = get_pages_text(doc, start_p, end_p)
        qs = parse_mc_questions(q_text)

        ans_map: dict[int, dict[str, str]] = {}
        if ch_num in a_ranges:
            a_text = get_pages_text(doc, a_ranges[ch_num][0], a_ranges[ch_num][1])
            ans_map = parse_chapple_answers(a_text)

        tag = f"d{domain_id}" if domain_id else f"pt{ch_num - 8}"
        for q in qs:
            a = ans_map.get(q["question_num"], {})
            all_questions.append({
                "id": f"opt-{tag}-{q['question_num']:03d}",
                "source": "OPT_4ED",
                "section": title,
                "chapter": ch_num,
                "domain_id": domain_id,
                "question_num": q["question_num"],
                "question_type": q["question_type"],
                "stem": q["stem"],
                "options": q["options"],
                "correct_option": a.get("correct_option"),
                "explanation": a.get("explanation", ""),
                "has_figure_ref": q["has_figure_ref"],
            })

    doc.close()
    (EXTRACTED_DIR / "opt_questions.json").write_text(
        json.dumps(all_questions, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    return all_questions


def extract_companion() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Extract Companion 2024 domain/strategy prose and 1000+ practice questions."""
    pdf_path = find_pdf("*Certification Companion*.pdf")
    doc = pymupdf.open(pdf_path)
    toc = doc.get_toc()
    l1 = [(t, p) for lvl, t, p in toc if lvl == 1]

    # Chapters 3..10 correspond to Domains 1..8
    chap_domain_map = {3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6, 9: 7, 10: 8}

    questions: list[dict[str, Any]] = []
    strategies: list[dict[str, Any]] = []

    for idx, (title, start_p) in enumerate(l1):
        end_p = l1[idx + 1][1] - 1 if idx + 1 < len(l1) else len(doc)
        m = re.match(r"^(\d+)\.\s+(.+)$", title)
        if not m:
            continue
        ch_num = int(m.group(1))
        ch_title = m.group(2).strip()
        domain_id = chap_domain_map.get(ch_num)

        full_text = get_companion_pages_text(doc, start_p, end_p)
        # Strip Springer copyright/DOI footer noise
        full_text = re.sub(r"©\s*Mohamed Aly Bouke\s*\d{4}.*?(\n|$)", "\n", full_text)
        full_text = re.sub(r"https://doi\.org/\S+", "", full_text)

        # Split at standalone "Answers" heading
        ans_split = re.split(r"(?m)^\s*Answers\s*$", full_text, maxsplit=1)
        prose_and_q = ans_split[0]
        ans_text = ans_split[1] if len(ans_split) > 1 else ""

        # Extract questions where Q1 starts: test candidate '1.' markers and pick the one yielding the full quiz
        if ans_text:
            best_qs: list[dict[str, Any]] = []
            best_pos: int | None = None
            for cand in re.finditer(r"(?m)^\s*1\.(?:\s+|\s*\n)\S", prose_and_q):
                sub_qs = parse_mc_questions(prose_and_q[cand.start():], allow_newline_after_num=True)
                if len(sub_qs) > len(best_qs):
                    best_qs = sub_qs
                    best_pos = cand.start()

            prose_chunk = prose_and_q[:best_pos].strip() if best_pos is not None else prose_and_q.strip()
            if ch_num in (1, 2, 11, 12) and prose_chunk:
                strategies.append({
                    "chapter": ch_num,
                    "title": ch_title,
                    "text": prose_chunk,
                })

            if best_qs:
                ans_map = parse_companion_answers(ans_text)
                for q in best_qs:
                    a = ans_map.get(q["question_num"], {})
                    questions.append({
                        "id": f"comp-ch{ch_num:02d}-{q['question_num']:03d}",
                        "source": "COMPANION_2024",
                        "section": f"Chapter {ch_num}: {ch_title}",
                        "chapter": ch_num,
                        "domain_id": domain_id,
                        "question_num": q["question_num"],
                        "question_type": q["question_type"],
                        "stem": q["stem"],
                        "options": q["options"],
                        "correct_option": a.get("correct_option"),
                        "explanation": a.get("explanation", ""),
                        "has_figure_ref": q["has_figure_ref"],
                    })
        else:
            if ch_num in (1, 2, 11, 12):
                strategies.append({
                    "chapter": ch_num,
                    "title": ch_title,
                    "text": prose_and_q.strip(),
                })

    doc.close()
    clean_companion_questions(questions)
    (EXTRACTED_DIR / "companion_questions.json").write_text(
        json.dumps(questions, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    (EXTRACTED_DIR / "companion_strategies.json").write_text(
        json.dumps(strategies, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    return questions, strategies


def audit_question_set(name: str, qs: list[dict[str, Any]]) -> dict[str, Any]:
    total = len(qs)
    mc_qs = [q for q in qs if q.get("question_type", "mcq") == "mcq"]
    matching_qs = [q for q in qs if q.get("question_type") == "matching"]
    missing_opts = [q["id"] for q in mc_qs if len(q.get("options", {})) < 4]
    missing_key = [q["id"] for q in mc_qs if not q.get("correct_option")]
    missing_expl = [q["id"] for q in qs if not (q.get("explanation") or "").strip()]
    figure_refs = [q["id"] for q in qs if q.get("has_figure_ref")]
    by_domain: dict[str, int] = {}
    for q in qs:
        dk = str(q["domain_id"]) if q["domain_id"] is not None else "unclassified_mixed"
        by_domain[dk] = by_domain.get(dk, 0) + 1

    complete = sum(
        1
        for q in mc_qs
        if len(q.get("options", {})) >= 4 and q.get("correct_option") and (q.get("explanation") or "").strip()
    )
    mc_total = len(mc_qs)
    pct_complete = round((complete / mc_total * 100), 2) if mc_total else 0.0
    return {
        "dataset": name,
        "total": total,
        "mcq_total": mc_total,
        "matching_total": len(matching_qs),
        "complete": complete,
        "completeness_pct": pct_complete,
        "missing_options_count": len(missing_opts),
        "missing_options_ids": missing_opts[:25],
        "missing_answer_key_count": len(missing_key),
        "missing_answer_key_ids": missing_key[:25],
        "missing_explanation_count": len(missing_expl),
        "missing_explanation_ids": missing_expl[:25],
        "figure_ref_count": len(figure_refs),
        "by_domain": by_domain,
    }


def main() -> None:
    OSG_DIR.mkdir(parents=True, exist_ok=True)
    osg_res = extract_osg()
    opt_qs = extract_opt()
    comp_qs, comp_strats = extract_companion()

    osg_qs = osg_res["questions"]
    audit = {
        "osg_summary": {
            "chapters": osg_res["chapters"],
            "exam_essentials_sections": osg_res["exam_essentials_sections"],
            "exam_essentials_bullets": osg_res["exam_essentials_bullets"],
            "glossary_items": osg_res["glossary_items"],
        },
        "companion_strategies_chapters": len(comp_strats),
        "question_audits": [
            audit_question_set("OSG_10ED", osg_qs),
            audit_question_set("OPT_4ED", opt_qs),
            audit_question_set("COMPANION_2024", comp_qs),
        ],
        "samples": {
            "osg_review_q": osg_qs[20:22] if len(osg_qs) > 21 else osg_qs[:2],
            "opt_domain_q": opt_qs[:2],
            "opt_practice_test_q": [q for q in opt_qs if q["domain_id"] is None][:2],
            "companion_q": comp_qs[:2],
        },
    }

    (EXTRACTED_DIR / "audit_report.json").write_text(
        json.dumps(audit, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    print("=== EXTRACTION SUMMARY ===")
    print(f"OSG: {osg_res['chapters']} chapters | {osg_res['exam_essentials_sections']} Study Essentials sections ({osg_res['exam_essentials_bullets']} bullets) | {osg_res['glossary_items']} key-term leads")
    print(f"Companion strategy chapters: {len(comp_strats)}")
    for qa in audit["question_audits"]:
        print(
            f"- {qa['dataset']}: total={qa['total']} (mcq={qa['mcq_total']}, matching={qa['matching_total']}) | "
            f"complete={qa['complete']}/{qa['mcq_total']} ({qa['completeness_pct']}%) | "
            f"missing_opts={qa['missing_options_count']} | missing_key={qa['missing_answer_key_count']} | "
            f"missing_expl={qa['missing_explanation_count']} | fig_refs={qa['figure_ref_count']}"
        )
        if qa["missing_options_ids"] or qa["missing_answer_key_ids"]:
            print(f"    sample missing_opts={qa['missing_options_ids'][:10]} missing_key={qa['missing_answer_key_ids'][:10]}")


if __name__ == "__main__":
    main()
