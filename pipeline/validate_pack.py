"""Validate pipeline/output/content-pack.json against JSON schema and pedagogical invariants."""

from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parent.parent
SCHEMA_PATH = ROOT / "pipeline" / "schema" / "content-pack.schema.json"
PACK_PATH = ROOT / "pipeline" / "output" / "content-pack.json"


def main() -> int:
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    pack = json.loads(PACK_PATH.read_text(encoding="utf-8"))

    # 1. JSON Schema validation
    validator = Draft202012Validator(schema)
    errors = sorted(validator.iter_errors(pack), key=lambda e: list(e.path))
    if errors:
        print(f"FAIL: {len(errors)} JSON Schema errors:")
        for err in errors[:15]:
            path = ".".join(str(p) for p in err.path)
            print(f"  [{path}] {err.message}")
        return 1

    failures: list[str] = []

    # 2. Domains & weight check
    domains = pack["domains"]
    if len(domains) != 8:
        failures.append(f"Expected 8 domains, got {len(domains)}")
    weight_sum = sum(d["weight_pct"] for d in domains)
    if abs(weight_sum - 100.0) > 1e-6:
        failures.append(f"Domain weights sum to {weight_sum}, expected 100.0")

    valid_subdomains: dict[int, set[str]] = {
        d["id"]: {sd["code"] for sd in d["subdomains"]} for d in domains
    }

    # 3. Lessons uniqueness & coverage
    lesson_map: dict[str, dict] = {}
    for les in pack["lessons"]:
        slug = les["slug"]
        if slug in lesson_map:
            failures.append(f"Duplicate lesson slug: {slug}")
        lesson_map[slug] = les
        if les["subdomain_code"] not in valid_subdomains.get(les["domain_id"], set()):
            failures.append(f"Lesson {slug} has invalid subdomain_code {les['subdomain_code']} for D{les['domain_id']}")

    # 4. Flashcards uniqueness & foreign keys
    fc_slugs: set[str] = set()
    for fc in pack["flashcards"]:
        slug = fc["slug"]
        if slug in fc_slugs:
            failures.append(f"Duplicate flashcard slug: {slug}")
        fc_slugs.add(slug)
        les = lesson_map.get(fc["lesson_slug"])
        if not les:
            failures.append(f"Flashcard {slug} references missing lesson {fc['lesson_slug']}")
        elif les["domain_id"] != fc["domain_id"]:
            failures.append(f"Flashcard {slug} domain D{fc['domain_id']} != lesson domain D{les['domain_id']}")
        if fc["subdomain_code"] not in valid_subdomains.get(fc["domain_id"], set()):
            failures.append(f"Flashcard {slug} has invalid subdomain_code {fc['subdomain_code']}")

    # 5. Questions uniqueness, option keys, IRT spread
    q_slugs: set[str] = set()
    for q in pack["questions"]:
        slug = q["slug"]
        if slug in q_slugs:
            failures.append(f"Duplicate question slug: {slug}")
        q_slugs.add(slug)
        les = lesson_map.get(q["lesson_slug"])
        if not les:
            failures.append(f"Question {slug} references missing lesson {q['lesson_slug']}")
        elif les["domain_id"] != q["domain_id"]:
            failures.append(f"Question {slug} domain D{q['domain_id']} != lesson domain D{les['domain_id']}")
        if q["subdomain_code"] not in valid_subdomains.get(q["domain_id"], set()):
            failures.append(f"Question {slug} has invalid subdomain_code {q['subdomain_code']}")
        for letter in q["correct_option"].split(","):
            if letter not in q["options"]:
                failures.append(f"Question {slug} correct_option '{letter}' missing from options {list(q['options'].keys())}")

    # 6. Per-domain minimum thresholds & IRT bucket spread
    l_cnt = Counter(l["domain_id"] for l in pack["lessons"])
    fc_cnt = Counter(c["domain_id"] for c in pack["flashcards"])
    q_cnt = Counter(q["domain_id"] for q in pack["questions"])

    for d_id in range(1, 9):
        if l_cnt[d_id] < 6:
            failures.append(f"Domain {d_id} has {l_cnt[d_id]} lessons (< 6)")
        if fc_cnt[d_id] < 40:
            failures.append(f"Domain {d_id} has {fc_cnt[d_id]} flashcards (< 40)")
        if q_cnt[d_id] < 200:
            failures.append(f"Domain {d_id} has {q_cnt[d_id]} questions (< 200)")
        dqs = [q["difficulty_irt"] for q in pack["questions"] if q["domain_id"] == d_id]
        easy = sum(1 for x in dqs if x < -0.1)
        med = sum(1 for x in dqs if -0.1 <= x <= 0.5)
        hard = sum(1 for x in dqs if x > 0.5)
        if easy < 20 or med < 20 or hard < 20:
            failures.append(f"Domain {d_id} weak IRT spread (E={easy}, M={med}, H={hard})")

    if failures:
        print(f"FAIL: {len(failures)} integrity checks failed:")
        for f in failures[:25]:
            print(f"  - {f}")
        return 1

    print("PASS: All schema, referential, balance, and IRT spread checks passed!")
    print(
        f"Summary: {len(domains)} domains (100% weight) | "
        f"{len(pack['lessons'])} lessons | {len(pack['flashcards'])} flashcards | "
        f"{len(pack['questions'])} questions | CV acc={pack['metadata']['classifier_cv_accuracy']*100:.2f}%"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
