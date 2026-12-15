"""Assemble, classify, deduplicate, calibrate, and export pipeline/output/content-pack.json."""

from __future__ import annotations

import json
import math
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
EXTRACTED_DIR = ROOT / "pipeline" / "extracted"
DOMAINS_DIR = ROOT / "pipeline" / "domains"
OUTPUT_PATH = ROOT / "pipeline" / "output" / "content-pack.json"

OFFICIAL_DOMAINS: list[dict[str, Any]] = [
    {
        "id": 1,
        "code": "D1",
        "name": "Security and Risk Management",
        "weight_pct": 16.0,
        "description": "Ethics, security concepts, governance, compliance, investigations, policies, business continuity, personnel security, risk management, threat modeling, supply chain risk, and awareness programs.",
        "subdomains": [
            {"code": "1.1", "name": "Understand, adhere to, and promote professional ethics"},
            {"code": "1.2", "name": "Understand and apply security concepts"},
            {"code": "1.3", "name": "Evaluate and apply security governance principles"},
            {"code": "1.4", "name": "Understand legal, regulatory, and compliance issues"},
            {"code": "1.5", "name": "Understand requirements for investigation types"},
            {"code": "1.6", "name": "Develop, document, and implement security policy, standards, procedures, and guidelines"},
            {"code": "1.7", "name": "Identify, analyze, assess, prioritize, and implement Business Continuity (BC) requirements"},
            {"code": "1.8", "name": "Contribute to and enforce personnel security policies and procedures"},
            {"code": "1.9", "name": "Understand and apply risk management concepts"},
            {"code": "1.10", "name": "Understand and apply threat modeling concepts and methodologies"},
            {"code": "1.11", "name": "Apply supply chain risk management (SCRM) concepts"},
            {"code": "1.12", "name": "Establish and maintain a security awareness, education, and training program"},
        ],
    },
    {
        "id": 2,
        "code": "D2",
        "name": "Asset Security",
        "weight_pct": 10.0,
        "description": "Identifying and classifying information and assets, handling requirements, secure provisioning, data lifecycle, asset retention (EOL/EOS), and data security controls.",
        "subdomains": [
            {"code": "2.1", "name": "Identify and classify information and assets"},
            {"code": "2.2", "name": "Establish information and asset handling requirements"},
            {"code": "2.3", "name": "Provision information and assets securely"},
            {"code": "2.4", "name": "Manage data lifecycle"},
            {"code": "2.5", "name": "Ensure appropriate asset retention"},
            {"code": "2.6", "name": "Determine data security controls and compliance requirements"},
        ],
    },
    {
        "id": 3,
        "code": "D3",
        "name": "Security Architecture and Engineering",
        "weight_pct": 13.0,
        "description": "Secure design principles, formal security models, evaluation criteria, system security capabilities, cloud/ICS/IoT vulnerabilities, cryptography, cryptanalysis, physical site security, and system lifecycle.",
        "subdomains": [
            {"code": "3.1", "name": "Research, implement, and manage engineering processes using secure design principles"},
            {"code": "3.2", "name": "Understand the fundamental concepts of security models"},
            {"code": "3.3", "name": "Select controls based upon systems security requirements"},
            {"code": "3.4", "name": "Understand security capabilities of Information Systems (IS)"},
            {"code": "3.5", "name": "Assess and mitigate the vulnerabilities of security architectures, designs, and solution elements"},
            {"code": "3.6", "name": "Select and determine cryptographic solutions"},
            {"code": "3.7", "name": "Understand methods of cryptanalytic attacks"},
            {"code": "3.8", "name": "Apply security principles to site and facility design"},
            {"code": "3.9", "name": "Design site and facility security controls"},
            {"code": "3.10", "name": "Manage the information system lifecycle"},
        ],
    },
    {
        "id": 4,
        "code": "D4",
        "name": "Communication and Network Security",
        "weight_pct": 13.0,
        "description": "Secure network architecture design principles (OSI, IP, SDN, Zero Trust), securing network components (firewalls, IDS/IPS, switches), and secure communication channels (IPsec, TLS, wireless, VPNs).",
        "subdomains": [
            {"code": "4.1", "name": "Apply secure design principles in network architectures"},
            {"code": "4.2", "name": "Secure network components"},
            {"code": "4.3", "name": "Implement secure communication channels according to design"},
        ],
    },
    {
        "id": 5,
        "code": "D5",
        "name": "Identity and Access Management (IAM)",
        "weight_pct": 13.0,
        "description": "Physical and logical access control, identification and authentication strategies, federated identity (SAML, OAuth, OIDC), authorization models (DAC, MAC, RBAC, ABAC), IAM lifecycle, and authentication systems.",
        "subdomains": [
            {"code": "5.1", "name": "Control physical and logical access to assets"},
            {"code": "5.2", "name": "Design identification and authentication strategy"},
            {"code": "5.3", "name": "Federated identity with a third-party service"},
            {"code": "5.4", "name": "Implement and manage authorization mechanisms"},
            {"code": "5.5", "name": "Manage the identity and access provisioning lifecycle"},
            {"code": "5.6", "name": "Implement authentication systems"},
        ],
    },
    {
        "id": 6,
        "code": "D6",
        "name": "Security Assessment and Testing",
        "weight_pct": 12.0,
        "description": "Assessment, test, and audit strategies, vulnerability scanning and penetration testing, software/interface testing, security process metrics, test reporting, and third-party/SOC audits.",
        "subdomains": [
            {"code": "6.1", "name": "Design and validate assessment, test, and audit strategies"},
            {"code": "6.2", "name": "Conduct security controls testing"},
            {"code": "6.3", "name": "Collect security process data"},
            {"code": "6.4", "name": "Analyze test output and generate report"},
            {"code": "6.5", "name": "Conduct or facilitate security audits"},
        ],
    },
    {
        "id": 7,
        "code": "D7",
        "name": "Security Operations",
        "weight_pct": 13.0,
        "description": "Investigations and forensics, logging and SIEM/SOAR monitoring, configuration and change management, foundational operations, incident management, patch management, disaster recovery, business continuity testing, and personnel safety.",
        "subdomains": [
            {"code": "7.1", "name": "Understand and comply with investigations"},
            {"code": "7.2", "name": "Conduct logging and monitoring activities"},
            {"code": "7.3", "name": "Perform configuration management (CM)"},
            {"code": "7.4", "name": "Apply foundational security operations concepts"},
            {"code": "7.5", "name": "Apply resource protection"},
            {"code": "7.6", "name": "Conduct incident management"},
            {"code": "7.7", "name": "Operate and maintain detection and preventative measures"},
            {"code": "7.8", "name": "Implement and support patch and vulnerability management"},
            {"code": "7.9", "name": "Understand and participate in change management processes"},
            {"code": "7.10", "name": "Implement recovery strategies"},
            {"code": "7.11", "name": "Implement disaster recovery (DR) processes"},
            {"code": "7.12", "name": "Test disaster recovery plan (DRP)"},
            {"code": "7.13", "name": "Participate in Business Continuity (BC) planning and exercises"},
            {"code": "7.14", "name": "Implement and manage physical security"},
            {"code": "7.15", "name": "Address personnel safety and security concerns"},
        ],
    },
    {
        "id": 8,
        "code": "D8",
        "name": "Software Development Security",
        "weight_pct": 10.0,
        "description": "Integrating security into the SDLC, DevSecOps, maturity models, database security, software testing (SAST/DAST/IAST), acquired software risk, and secure coding against OWASP vulnerabilities.",
        "subdomains": [
            {"code": "8.1", "name": "Understand and integrate security in the Software Development Life Cycle (SDLC)"},
            {"code": "8.2", "name": "Identify and apply security controls in software development ecosystems"},
            {"code": "8.3", "name": "Assess the effectiveness of software security"},
            {"code": "8.4", "name": "Assess security impact of acquired software"},
            {"code": "8.5", "name": "Define and apply secure coding guidelines and standards"},
        ],
    },
]

STOPWORDS = {
    "the", "a", "an", "and", "or", "of", "to", "in", "is", "are", "was", "were", "be", "been",
    "being", "for", "on", "with", "that", "this", "these", "those", "by", "as", "at", "from",
    "which", "what", "who", "whom", "whose", "when", "where", "why", "how", "following", "best",
    "most", "least", "first", "not", "except", "all", "can", "should", "would", "could", "will",
    "may", "might", "must", "does", "do", "did", "has", "have", "had", "into", "about", "such",
    "than", "then", "it", "its", "their", "they", "them", "she", "he", "her", "his", "you", "your",
    "organization", "company", "answer", "incorrect", "correct", "option", "question", "used", "using", "use",
}

SOURCE_PRIORITY = {"OPT_4ED": 3, "OSG_10ED": 2, "COMPANION_2024": 1}

OSG_CHAPTER_DOMAIN = {
    1: 1, 2: 1, 3: 1, 4: 1, 5: 2, 6: 3, 7: 3, 8: 3, 9: 3, 10: 3,
    11: 4, 12: 4, 13: 5, 14: 5, 15: 6, 16: 7, 17: 7, 18: 7, 19: 7, 20: 8, 21: 8,
}


def tokenize(text: str) -> list[str]:
    words = re.findall(r"[a-z0-9][a-z0-9\-/]{1,}", text.lower())
    tokens = [w for w in words if w not in STOPWORDS and not w.isdigit()]
    bigrams = [f"{tokens[i]}_{tokens[i+1]}" for i in range(len(tokens) - 1)]
    return tokens + bigrams


def normalize_stem(stem: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", stem.lower())


class DomainClassifier:
    """Complement Naive Bayes + TF-IDF Centroid ensemble over 8 CISSP domains."""

    def __init__(self, alpha: float = 0.5) -> None:
        self.alpha = alpha
        self.vocab: dict[str, int] = {}
        self.idf: np.ndarray | None = None
        self.class_log_weights: np.ndarray | None = None
        self.centroids: np.ndarray | None = None
        self.domains = [1, 2, 3, 4, 5, 6, 7, 8]

    def fit(self, docs: list[str], labels: list[int], weights: list[float] | None = None) -> None:
        if weights is None:
            weights = [1.0] * len(docs)
        tokenized = [tokenize(d) for d in docs]
        df: Counter[str] = Counter()
        for toks in tokenized:
            df.update(set(toks))

        # Keep tokens appearing in >= 2 docs
        vocab_list = [tok for tok, cnt in df.items() if cnt >= 2]
        self.vocab = {tok: idx for idx, tok in enumerate(vocab_list)}
        V = len(self.vocab)
        N = len(docs)

        df_vec = np.array([df[t] for t in vocab_list], dtype=np.float64)
        self.idf = np.log((N + 1.0) / (df_vec + 1.0)) + 1.0

        # Class term counts for Complement Naive Bayes + class centroids
        class_counts = np.zeros((8, V), dtype=np.float64)
        centroids = np.zeros((8, V), dtype=np.float64)

        for toks, lbl, w in zip(tokenized, labels, weights):
            c_idx = lbl - 1
            tf = Counter(toks)
            doc_vec = np.zeros(V, dtype=np.float64)
            for t, cnt in tf.items():
                j = self.vocab.get(t)
                if j is not None:
                    val = (1.0 + math.log(cnt)) * self.idf[j]
                    class_counts[c_idx, j] += val * w
                    doc_vec[j] = val
            norm = np.linalg.norm(doc_vec)
            if norm > 0:
                centroids[c_idx] += (doc_vec / norm) * w

        # Complement NB weights: log( (sum_other + alpha) / (total_other + alpha*V) )
        total_per_term = class_counts.sum(axis=0)
        comp_counts = total_per_term[None, :] - class_counts + self.alpha
        comp_totals = comp_counts.sum(axis=1, keepdims=True)
        # Negative log prob (smaller complement prob => higher affinity to target class)
        w_cnb = -np.log(comp_counts / comp_totals)
        # Normalize row-wise as recommended by Rennie et al.
        w_cnb = w_cnb / (np.abs(w_cnb).sum(axis=1, keepdims=True) + 1e-12)
        self.class_log_weights = w_cnb

        # L2 normalize centroids
        c_norms = np.linalg.norm(centroids, axis=1, keepdims=True)
        self.centroids = centroids / np.maximum(c_norms, 1e-12)

    def predict(self, docs: list[str]) -> list[int]:
        assert self.idf is not None and self.class_log_weights is not None and self.centroids is not None
        V = len(self.vocab)
        preds: list[int] = []
        for d in docs:
            tf = Counter(tokenize(d))
            vec = np.zeros(V, dtype=np.float64)
            for t, cnt in tf.items():
                j = self.vocab.get(t)
                if j is not None:
                    vec[j] = (1.0 + math.log(cnt)) * self.idf[j]
            norm = np.linalg.norm(vec)
            if norm > 0:
                vec_norm = vec / norm
            else:
                vec_norm = vec
            cnb_scores = self.class_log_weights @ vec_norm
            cos_scores = self.centroids @ vec_norm
            # Scale & blend CNB and cosine similarity
            cnb_z = (cnb_scores - cnb_scores.mean()) / (cnb_scores.std() + 1e-9)
            cos_z = (cos_scores - cos_scores.mean()) / (cos_scores.std() + 1e-9)
            combined = 0.55 * cnb_z + 0.45 * cos_z
            preds.append(int(np.argmax(combined)) + 1)
        return preds


def cross_validate_classifier(q_docs: list[str], q_labels: list[int], osg_docs: list[str], osg_labels: list[int], k: int = 5) -> float:
    rng = np.random.default_rng(42)
    indices = np.arange(len(q_docs))
    rng.shuffle(indices)
    folds = np.array_split(indices, k)
    correct = 0
    total = 0
    for f_idx in range(k):
        val_idx = set(folds[f_idx].tolist())
        # Balance OSG chunk weights equally across all 8 domains
        osg_dom_counts = Counter(osg_labels)
        avg_osg = sum(osg_dom_counts.values()) / 8.0
        osg_weights = [0.35 * (avg_osg / osg_dom_counts[lbl]) for lbl in osg_labels]

        train_docs = [q_docs[i] for i in range(len(q_docs)) if i not in val_idx] + osg_docs
        train_labels = [q_labels[i] for i in range(len(q_labels)) if i not in val_idx] + osg_labels
        train_weights = [1.0] * (len(q_docs) - len(val_idx)) + osg_weights

        val_docs = [q_docs[i] for i in val_idx]
        val_labels = [q_labels[i] for i in val_idx]

        clf = DomainClassifier(alpha=0.25)
        clf.fit(train_docs, train_labels, train_weights)
        preds = clf.predict(val_docs)
        for p, y in zip(preds, val_labels):
            if p == y:
                correct += 1
            total += 1
    return round(correct / max(1, total), 4)


def best_matching_lesson(text: str, lessons_in_domain: list[dict[str, Any]]) -> dict[str, Any]:
    """Match an item (flashcard or question) to the closest lesson in its domain via TF-IDF overlap."""
    q_toks = set(tokenize(text))
    best_lesson = lessons_in_domain[0]
    best_score = -1.0
    for les in lessons_in_domain:
        les_toks = les["_tokens"]
        title_toks = les["_title_tokens"]
        overlap = len(q_toks & les_toks)
        title_overlap = len(q_toks & title_toks)
        score = overlap + 2.5 * title_overlap
        if score > best_score:
            best_score = score
            best_lesson = les
    return best_lesson


def format_osg_front(lead: str) -> str:
    """Convert an OSG Study Essentials objective statement into a crisp active-recall question."""
    clean = re.sub(r"\s+", " ", lead).strip().rstrip(".?!")

    # Specific natural-question transforms
    m = re.match(r"^(?:Be able to explain|Explain)\s+(?:the\s+)?basic provisions of\s+(.+)$", clean, re.I)
    if m:
        return f"What are the basic provisions of **{m.group(1).strip()}**?"

    m = re.match(r"^(?:Understand|Know|Explain|Recognize)\s+(?:the\s+)?differences?\s+(between|among)\s+(.+)$", clean, re.I)
    if m:
        return f"What are the key differences {m.group(1).lower()} **{m.group(2).strip()}**?"

    m = re.match(r"^(?:Compare|Distinguish(?:\s+between)?)\s+(.+)$", clean, re.I)
    if m:
        return f"Compare **{m.group(1).strip()}**."

    m = re.match(r"^(?:Understand|Know|Explain|Remember)\s+why\s+(.+)$", clean, re.I)
    if m:
        body = m.group(1).strip()
        return f"Why {body}?"

    m = re.match(r"^(?:Understand|Know|Explain|Remember)\s+how\s+(.+)$", clean, re.I)
    if m:
        body = m.group(1).strip()
        return f"How {body}?"

    m = re.match(r"^(?:Know|Understand|Explain)\s+what\s+(.+?)\s+(is|are)$", clean, re.I)
    if m:
        topic = m.group(1).strip()
        verb = m.group(2).lower()
        return f"What {verb} **{topic}**?"

    m = re.match(r"^(?:Understand|Know|Identify|Describe)\s+(?:the\s+)?key\s+(.+)$", clean, re.I)
    if m:
        return f"What are the **key {m.group(1).strip()}**?"

    m = re.match(r"^(?:List and describe|Identify and describe|Describe|Explain|Be able to describe)\s+(.+)$", clean, re.I)
    if m:
        topic = m.group(1).strip()
        return f"Explain **{topic}**."

    m = re.match(r"^(?:Understand|Know about|Know|Remember|Recognize|Identify)\s+(.+)$", clean, re.I)
    if m:
        topic = m.group(1).strip()
        return f"What should a CISSP know about **{topic}**?"

    return f"Explain **{clean}**."


def _bold_leading_subject(sentence: str) -> str:
    """Bold leading 'Label:' / 'Term =' or the leading defined subject in a bullet sentence."""
    m_colon = re.match(r"^([A-Za-z0-9][A-Za-z0-9 /&(),\-]{1,42}):\s+(.+)$", sentence)
    if m_colon:
        return f"**{m_colon.group(1).strip()}:** {m_colon.group(2)}"
    m_eq = re.match(r"^([A-Za-z0-9][A-Za-z0-9 /&(),\-]{1,36})\s*=\s*(.+)$", sentence)
    if m_eq:
        return f"**{m_eq.group(1).strip()}** = {m_eq.group(2)}"
    m_subj = re.match(
        r"^((?:The\s+)?[A-Z][A-Za-z0-9 /&(),\-]{2,48}?)\s+"
        r"(is|are|protects?|prohibits?|prevents?|requires?|enforces?|provides?|limits?|states|means|refers to|ensures?|covers?)\b(.*)$",
        sentence,
    )
    if m_subj and len(m_subj.group(1).split()) <= 6:
        return f"**{m_subj.group(1).strip()}** {m_subj.group(2)}{m_subj.group(3)}"
    return sentence


def format_question_stem(stem: str) -> str:
    """Preserve any **Scenario:** prefix and format inline numbered steps cleanly."""
    scenario_prefix = ""
    prompt = stem
    if stem.startswith("**Scenario:** ") and "\n\n" in stem:
        scenario_prefix, prompt = stem.split("\n\n", 1)
        scenario_prefix += "\n\n"

    # Format inline numbered lists when at least 1., 2., 3. appear sequentially after punctuation
    m_list = re.search(r"^(.*?[.?:])\s+(1\.\s+.+\s+2\.\s+.+\s+3\.\s+.+)$", prompt)
    if m_list:
        intro = m_list.group(1).strip()
        list_body = re.sub(r"\s+(?=\d{1,2}\.\s+)", "\n", m_list.group(2).strip())
        prompt = f"{intro}\n\n{list_body}"

    return f"{scenario_prefix}{prompt}"


def format_card_back_markdown(back: str, card_type: str) -> str:
    """Format dense multi-part flashcard backs into scannable Markdown bullets."""
    txt = back.strip()
    if "\n- " in txt or "\n* " in txt or "\n1. " in txt or txt.startswith(("- ", "1. ", "**")):
        return txt

    # Split into sentences carefully (avoid splitting inside 'e.g.', 'i.e.', 'Ch.', 'U.S.', 'SP 800-37.')
    sentences = [
        s.strip()
        for s in re.split(r"(?<!\be\.g)(?<!\bi\.e)(?<!\bCh)(?<!\bU\.S)(?<=[.!?])\s+(?=[A-Z0-9])", txt)
        if s.strip()
    ]

    # Case 1: Inline enumeration of 4+ comma-separated items in a single concise sentence
    if len(sentences) == 1:
        m_enum = re.match(
            r"^([^.!?]{8,95}?\b(?:are|include|includes|consist of|comprise))\s+([^.!?]+)\.$",
            sentences[0],
        )
        if m_enum and m_enum.group(2).count(",") >= 3:
            intro = m_enum.group(1).strip()
            raw_items = re.split(r",\s*(?:and\s+)?|\s+and\s+", m_enum.group(2).strip())
            clean_items = [it.strip() for it in raw_items if it.strip()]
            if len(clean_items) >= 4 and all(len(it.split()) <= 5 for it in clean_items):
                bullets = "\n".join(
                    f"- **{it[0].upper() + it[1:] if len(it) > 1 else it.upper()}**"
                    for it in clean_items
                )
                return f"{intro}:\n{bullets}"

    # Case 2: Multiple Label: desc segments inside one sentence separated by semicolons
    if len(sentences) == 1 and ";" in txt:
        semi_parts = [p.strip() for p in txt.split(";") if p.strip()]
        if len(semi_parts) >= 2 and sum(1 for p in semi_parts if ":" in p[:45] or "=" in p[:40]) >= 2:
            return "\n".join(f"- {_bold_leading_subject(p)}" for p in semi_parts)

    # Case 3: Multi-sentence comparison or 3+ sentence explanation -> clean bullets
    if len(sentences) >= 3 or (card_type in ("comparison", "framework", "law") and len(sentences) >= 2):
        return "\n".join(f"- {_bold_leading_subject(s)}" for s in sentences)

    if len(sentences) == 2 and len(txt) >= 170:
        return "\n".join(f"- {_bold_leading_subject(s)}" for s in sentences)

    return _bold_leading_subject(txt) if len(sentences) == 1 else txt


OSG_FLASHCARD_OVERRIDES: dict[str, dict[str, str]] = {
    "fc-osg-ch01-17": {
        "front": "What are the **6 key security roles** and what does each do?",
        "back": (
            "- **Senior Manager:** Ultimately accountable for security; sets policy, approves risk, and provides budget/sponsorship.\n"
            "- **Security Professional:** Designs, implements, monitors, and advises on security architecture and controls (e.g., CISO/engineers).\n"
            "- **Asset (Data) Owner:** Business leader who classifies data, defines access rules, and owns asset risk.\n"
            "- **Custodian:** Day-to-day technical caretaker implementing controls, backups, and patching per the owner's policy.\n"
            "- **User:** End user authorized to access systems who must follow Acceptable Use Policies and report incidents.\n"
            "- **Auditor:** Independent reviewer who assesses compliance and control effectiveness objectively."
        ),
    },
    "fc-osg-ch01-02": {
        "front": "What are the **5 elements of AAA services** and how do they work together?",
        "back": (
            "- **Identification:** Claiming an identity (e.g., username, badge ID) — *who you say you are*.\n"
            "- **Authentication:** Proving that claimed identity via factors (something you know, have, or are).\n"
            "- **Authorization:** Determining what an authenticated subject is allowed to access or do (least privilege / permissions).\n"
            "- **Auditing:** Recording system events and user actions in tamper-evident logs for review and compliance.\n"
            "- **Accounting (Accountability):** Tracking resource usage and tying logged actions back to a unique individual (requires non-shared accounts)."
        ),
    },
}


def make_osg_flashcards(lessons_by_domain: dict[int, list[dict[str, Any]]], existing_fronts: set[str]) -> list[dict[str, Any]]:
    ee_path = EXTRACTED_DIR / "osg" / "exam_essentials.json"
    ee_sections = json.loads(ee_path.read_text(encoding="utf-8"))
    cards: list[dict[str, Any]] = []
    seen_fronts = set(existing_fronts)

    for sec in ee_sections:
        ch = sec["chapter"]
        dom_id = sec["domain_id"]
        for idx, bullet in enumerate(sec["bullets"], start=1):
            if "\u2003" in bullet:
                lead, raw_back = bullet.split("\u2003", 1)
                lead = re.sub(r"\s+", " ", lead).strip()
                raw_back = re.sub(r"\s+", " ", raw_back).strip()
            else:
                clean_b = re.sub(r"\s+", " ", bullet).strip()
                m = re.match(r"^([^.?!]{12,160}[.?])\s+(.+)$", clean_b)
                if not m:
                    continue
                lead = m.group(1).strip()
                raw_back = m.group(2).strip()

            front = format_osg_front(lead)
            back = format_card_back_markdown(raw_back[:950], "concept")
            if len(front) < 15 or len(back) < 25:
                continue

            norm_f = normalize_stem(front)[:90]
            if norm_f in seen_fronts:
                continue
            seen_fronts.add(norm_f)

            les = best_matching_lesson(f"{lead} {raw_back}", lessons_by_domain[dom_id])
            slug = f"fc-osg-ch{ch:02d}-{idx:02d}"
            override = OSG_FLASHCARD_OVERRIDES.get(slug)
            if override:
                front = override["front"]
                back = override["back"]
            cards.append({
                "slug": slug,
                "domain_id": dom_id,
                "subdomain_code": les["subdomain_code"],
                "lesson_slug": les["slug"],
                "card_type": "concept",
                "front": front,
                "back": back,
                "mnemonic_hint": f"OSG Ch.{ch}: {sec['title']}",
            })
    return cards


def compute_irt_difficulty(q: dict[str, Any]) -> float:
    base = {"COMPANION_2024": -0.35, "OSG_10ED": 0.0, "OPT_4ED": 0.25}[q["source"]]
    stem = q["stem"]
    stem_lower = stem.lower()

    # Scenario length complexity
    words = len(stem.split())
    if words >= 65:
        base += 0.45
    elif words >= 40:
        base += 0.25
    elif words <= 16:
        base -= 0.25

    # Managerial / subtle judgment cues
    if re.search(r"\b(BEST|MOST|FIRST|PRIMARY|LEAST|EXCEPT|NOT|GREATEST|HIGHEST|LOWEST)\b", stem):
        base += 0.30
    if re.search(r"\b(scenario|organization|recently|consultant|auditor|security manager|director)\b", stem_lower):
        base += 0.15
    if "," in str(q.get("correct_option", "")):
        base += 0.35

    # Slight deterministic jitter via hash so CAT items distribute smoothly
    h = sum(ord(c) for c in q["id"]) % 21
    base += (h - 10) * 0.02

    return round(max(-1.6, min(1.8, base)), 2)


def infer_mindset_tag(stem: str, explanation: str) -> str:
    txt = f"{stem} {explanation}".lower()
    rules = [
        ("human_safety", ["safety", "life", "fire", "evacuat", "fail-open", "medical", "hazard", "emergency exit", "personnel safety"]),
        ("legal", ["law", "statute", "gdpr", "hipaa", "glba", "sox", "cfaa", "dmca", "copyright", "patent", "trademark", "trade secret", "subpoena", "forensic", "chain of custody", "court", "liability", "criminal", "civil"]),
        ("governance", ["policy", "policies", "governance", "board", "senior management", "ethics", "canon", "charter", "compliance", "audit", "soc 2", "iso 27001", "cobit", "owner"]),
        ("risk", ["risk", "ale", "sle", "aro", "bia", "mtd", "rto", "rpo", "threat model", "residual", "inherent", "mitigat", "transfer", "insurance", "likelihood", "impact", "cost-benefit"]),
        ("process", ["change management", "cab", "incident", "containment", "eradication", "sdlc", "bcp", "drp", "parallel test", "tabletop", "onboarding", "termination", "procedure", "playbook"]),
    ]
    best_tag = "technical"
    best_hits = 0
    for tag, kws in rules:
        hits = sum(1 for kw in kws if kw in txt)
        if hits > best_hits:
            best_hits = hits
            best_tag = tag
    return best_tag


def load_osg_chapter_docs() -> tuple[list[str], list[int]]:
    docs: list[str] = []
    labels: list[int] = []
    for ch_num, dom_id in OSG_CHAPTER_DOMAIN.items():
        ch_path = EXTRACTED_DIR / "osg" / f"ch{ch_num:02d}.txt"
        text = ch_path.read_text(encoding="utf-8")
        # Cut off Review Questions at the end so training stays cleanly separated
        rq_idx = text.rfind("Review Questions")
        if rq_idx != -1:
            text = text[:rq_idx]
        # Split into ~2,500-char chunks as domain context documents
        words = text.split()
        chunk_size = 350
        for i in range(0, len(words), chunk_size):
            chunk = " ".join(words[i : i + chunk_size])
            if len(chunk) > 200:
                docs.append(chunk)
                labels.append(dom_id)
    return docs, labels


def main() -> None:
    # 1. Load authored domain packs
    lessons: list[dict[str, Any]] = []
    curated_cards: list[dict[str, Any]] = []
    lessons_by_domain: dict[int, list[dict[str, Any]]] = defaultdict(list)

    for dom_id in range(1, 9):
        dom_file = DOMAINS_DIR / f"domain_{dom_id}.json"
        data = json.loads(dom_file.read_text(encoding="utf-8"))
        for les in data["lessons"]:
            les_copy = dict(les)
            les_copy["_tokens"] = set(tokenize(
                f"{les['title']} {les['summary']} {les['body_markdown']} {' '.join(les['key_takeaways'])}"
            ))
            les_copy["_title_tokens"] = set(tokenize(les["title"]))
            lessons.append(les_copy)
            lessons_by_domain[dom_id].append(les_copy)
        for fc in data["flashcards"]:
            fc_copy = dict(fc)
            fc_copy["back"] = format_card_back_markdown(fc_copy["back"], fc_copy["card_type"])
            curated_cards.append(fc_copy)

    # 2. Generate OSG Study Essentials flashcards
    existing_fronts = {normalize_stem(c["front"])[:90] for c in curated_cards}
    osg_cards = make_osg_flashcards(lessons_by_domain, existing_fronts)
    all_cards = curated_cards + osg_cards

    # 3. Load & filter extracted questions
    raw_qs = (
        json.loads((EXTRACTED_DIR / "opt_questions.json").read_text(encoding="utf-8"))
        + json.loads((EXTRACTED_DIR / "osg" / "osg_review_questions.json").read_text(encoding="utf-8"))
        + json.loads((EXTRACTED_DIR / "companion_questions.json").read_text(encoding="utf-8"))
    )

    figure_excluded = 0
    valid_qs: list[dict[str, Any]] = []
    for q in raw_qs:
        if q.get("question_type", "mcq") != "mcq":
            continue
        if len(q.get("options", {})) < 4 or not q.get("correct_option") or not (q.get("explanation") or "").strip():
            continue
        stem_clean = (q.get("stem") or "").strip()
        if len(stem_clean) < 15 or (len(stem_clean) < 25 and stem_clean[0].islower()):
            continue
        if q.get("has_figure_ref"):
            figure_excluded += 1
            continue
        # Ensure all correct_option letters actually exist in options
        opts = q["options"]
        corr_letters = [c.strip() for c in q["correct_option"].split(",") if c.strip()]
        if not corr_letters or any(c not in opts for c in corr_letters):
            continue
        valid_qs.append(q)

    # Deduplicate by normalized stem, preferring OPT_4ED > OSG_10ED > COMPANION_2024
    valid_qs.sort(key=lambda x: SOURCE_PRIORITY.get(x["source"], 0), reverse=True)
    dedup_map: dict[str, dict[str, Any]] = {}
    dedup_removed = 0
    for q in valid_qs:
        sig = normalize_stem(q["stem"])
        if sig in dedup_map:
            dedup_removed += 1
        else:
            dedup_map[sig] = q
    unique_qs = list(dedup_map.values())

    # 4. Train domain classifier & cross-validate
    labeled_qs = [q for q in unique_qs if q.get("domain_id") in range(1, 9)]
    unlabeled_qs = [q for q in unique_qs if q.get("domain_id") not in range(1, 9)]

    def q_text(q: dict[str, Any]) -> str:
        opts_txt = " ".join(q["options"].values())
        return f"{q['stem']} {opts_txt} {q['explanation']}"

    q_docs = [q_text(q) for q in labeled_qs]
    q_labels = [int(q["domain_id"]) for q in labeled_qs]
    osg_docs, osg_labels = load_osg_chapter_docs()

    cv_acc = cross_validate_classifier(q_docs, q_labels, osg_docs, osg_labels, k=5)
    print(f"5-fold CV domain classification accuracy: {cv_acc * 100:.2f}% (on {len(q_docs)} labeled Qs)")

    # Fit final classifier on all labeled Qs + balanced OSG chunks
    osg_dom_counts = Counter(osg_labels)
    avg_osg = sum(osg_dom_counts.values()) / 8.0
    osg_weights = [0.35 * (avg_osg / osg_dom_counts[lbl]) for lbl in osg_labels]
    clf = DomainClassifier(alpha=0.25)
    clf.fit(q_docs + osg_docs, q_labels + osg_labels, [1.0] * len(q_docs) + osg_weights)
    pred_domains = clf.predict([q_text(q) for q in unlabeled_qs])
    for q, d_id in zip(unlabeled_qs, pred_domains):
        q["domain_id"] = d_id

    # 5. Enrich every question with lesson_slug, subdomain_code, difficulty_irt, mindset_tag
    final_questions: list[dict[str, Any]] = []
    for q in unique_qs:
        dom_id = int(q["domain_id"])
        les = best_matching_lesson(q_text(q), lessons_by_domain[dom_id])
        corr = ",".join(c.strip() for c in q["correct_option"].split(",") if c.strip())
        final_questions.append({
            "slug": re.sub(r"[^a-z0-9-]+", "-", q["id"].lower()).strip("-"),
            "source": q["source"],
            "section": q["section"],
            "domain_id": dom_id,
            "subdomain_code": les["subdomain_code"],
            "lesson_slug": les["slug"],
            "stem": format_question_stem(q["stem"]),
            "options": q["options"],
            "correct_option": corr,
            "is_multi_select": "," in corr,
            "explanation": q["explanation"],
            "difficulty_irt": compute_irt_difficulty(q),
            "mindset_tag": infer_mindset_tag(q["stem"], q["explanation"]),
        })

    # Strip helper token keys from lessons before export
    export_lessons = []
    for les in lessons:
        clean_l = {k: v for k, v in les.items() if not k.startswith("_")}
        export_lessons.append(clean_l)

    pack = {
        "version": "1.3.1",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "metadata": {
            "sources": ["OSG_10ED", "OPT_4ED", "COMPANION_2024"],
            "classifier_cv_accuracy": cv_acc,
            "dedup_removed": dedup_removed,
            "figure_excluded": figure_excluded,
            "counts": {
                "domains": len(OFFICIAL_DOMAINS),
                "lessons": len(export_lessons),
                "flashcards": len(all_cards),
                "questions": len(final_questions),
            },
        },
        "domains": OFFICIAL_DOMAINS,
        "lessons": export_lessons,
        "flashcards": all_cards,
        "questions": final_questions,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(pack, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"Wrote {OUTPUT_PATH} ({OUTPUT_PATH.stat().st_size / (1024*1024):.2f} MB)")
    print(f"Totals: {len(OFFICIAL_DOMAINS)} domains | {len(export_lessons)} lessons | {len(all_cards)} flashcards | {len(final_questions)} questions")
    print(f"Dedup removed: {dedup_removed} | Figure-referenced excluded: {figure_excluded}")
    for d in range(1, 9):
        dl = sum(1 for x in export_lessons if x["domain_id"] == d)
        df_c = sum(1 for x in all_cards if x["domain_id"] == d)
        dq = [x for x in final_questions if x["domain_id"] == d]
        easy = sum(1 for x in dq if x["difficulty_irt"] < -0.1)
        med = sum(1 for x in dq if -0.1 <= x["difficulty_irt"] <= 0.5)
        hard = sum(1 for x in dq if x["difficulty_irt"] > 0.5)
        print(f"  Domain {d}: {dl} lessons | {df_c} flashcards | {len(dq)} Qs (E={easy}, M={med}, H={hard})")


if __name__ == "__main__":
    main()
