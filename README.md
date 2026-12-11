<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="web/public/icon-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="web/public/icon-light.svg">
    <img alt="CISSP Mastery — Athena's Owl & Aegis" src="web/public/icon-dark.svg" width="96" height="96">
  </picture>
  <h1>CISSP Mastery</h1>
  <p><strong>Self-Hosted Study Engine &amp; CAT Exam Simulator</strong></p>
</div>

A mobile-friendly PWA and study engine built for Unraid (`Tower`) covering the **ISC2 CISSP 2024 Exam Outline** across all 8 domains:

- **56 Concept Lessons** with *"Think Like a Manager"* callouts, comparison tables, exam traps, personal Markdown notes, and comprehension checks.
- **640 Active-Recall Flashcards** scheduled via **FSRS-5** (`ts-fsrs`) plus a free Domain Cram mode.
- **2,717 Rationalized Practice Questions** across Quick Drills, Domain Deep-Dives, Weekly Readiness Exams, Weak-Spots Remediation, and a forward-only **100–150 Q CISSP CAT IRT Simulator**.
- **Optional Gemini AI Tutor (`gemini-4-hydrogen`)**: completely dormant and hidden until you supply a `GEMINI_API_KEY` env var or enter one in **Settings**.
- **Copyright-Clean Repo**: No PDFs, extracted book text, or `content-pack.json` are ever committed to Git or baked into the Docker image.

---

## Deploying on Unraid (`Tower`)

1. **Publish or Build the Image:**
   - Push this repo to GitHub (`ghcr.io/haptiqblack/cissp-mastery`), letting `.github/workflows/docker-publish.yml` build & push `ghcr.io/haptiqblack/cissp-mastery:latest`, **or** build locally (`docker build -t cissp-mastery:local .`).
2. **Add Container on Unraid:**
   - Use `unraid/my-cissp-mastery.xml` (or configure manually in Unraid Docker):
     - **Port:** `8430` → `3000`
     - **Path:** `/mnt/user/appdata/cissp-mastery` → `/data`
     - **Env:** `AUTH_ENABLED=true`, `TRUST_PROXY=true`, `TZ=America/Denver`, optional `GEMINI_API_KEY`
3. **Seed Your Pre-Generated Study Content (`content-pack.json`):**
   - **Option A (SMB):** Copy `pipeline/output/content-pack.json` into `/mnt/user/appdata/cissp-mastery/seed/content-pack.json` and restart the container (auto-imports on boot).
   - **Option B (Browser UI):** Open `http://tower:8430`, set your initial password, go to **Settings → Content Pack Sync**, and upload `pipeline/output/content-pack.json`.
   - Future re-imports upsert cleanly by `slug` without ever erasing your FSRS states, lesson notes, or exam history.
4. **Remote Access & Mobile PWA:**
   - Point **NginxProxyManager** or **Cloudflared Tunnel** at `http://<Unraid-IP>:8430`, then open the HTTPS URL on your phone and tap **Add to Home Screen**.

---

## Regenerating Content Packs Locally

Place CISSP PDFs in `sources/` (gitignored) and run:
```bash
pipeline\.venv\Scripts\python.exe pipeline\extract_pdfs.py
pipeline\.venv\Scripts\python.exe pipeline\build_content_pack.py
pipeline\.venv\Scripts\python.exe pipeline\validate_pack.py
```

---

## Feedback & Agent Triage

Every screen includes a **Send Feedback** button, plus inline **Report** buttons on lessons, comprehension checks, flashcards, and exam questions (with optional screenshot attachment and automatic route/viewport/error diagnostics).

1. **Direct Retrieval (Recommended):**
   - In the app, go to **Settings → Agent API Token** and click **Generate Token**.
   - Copy `.env.local.example` to `.env.local` (gitignored) and set `FEEDBACK_API_URL` and `AGENT_API_TOKEN`.
   - Pull open feedback locally:
     ```bash
     npm run feedback:pull
     ```
   - Mark items resolved after fixing:
     ```bash
     npm run feedback -- resolve <id> --note "Fixed explanation" --commit <sha>
     ```
2. **Optional GitHub Issues Mirror:**
   - Enable in **Settings → GitHub Issues Mirror** (or set `GITHUB_TOKEN` + `GITHUB_REPO` in Unraid) to mirror feedback metadata (slugs and your note only — never copyrighted question or book text) to GitHub Issues.
