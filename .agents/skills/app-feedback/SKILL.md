---
name: app-feedback
description: Pull, triage, fix, and resolve user feedback from the live CISSP Mastery app (via the local feedback CLI or mirrored GitHub Issues). Use whenever the user asks to check, pull, review, triage, or fix app feedback.
---

# CISSP Mastery App Feedback Workflow

Use this workflow when the user asks to pull or address feedback submitted from the live Unraid app.

## Environment Reminder
- On Windows in this repo, Node/npm lives at `.\.tools\node` if not already on `PATH`.
- Accessing a remote/LAN Unraid host (`FEEDBACK_API_URL` in `.env.local`) requires network access (`BypassSandbox: true` on `run_command`).

## 1. Pull Open Feedback
Run the feedback CLI to fetch open items and download any attached screenshots into `.feedback-attachments/`:

```powershell
$env:PATH = "$PWD\.tools\node;$env:PATH"
npm run feedback:pull
```

If GitHub Issues mirroring is also enabled and preferred:
```powershell
gh issue list --label feedback --state open
```

If `.env.local` is missing or `AGENT_API_TOKEN` is unset, instruct the user to:
1. Open **Settings → Agent Retrieval & GitHub Mirror** in CISSP Mastery and click **Generate Token**.
2. Copy `.env.local.example` to `.env.local` and paste `FEEDBACK_API_URL` and `AGENT_API_TOKEN`.

## 2. Inspect Attached Screenshots
If `feedback:pull` saved screenshots (e.g., `.feedback-attachments/feedback-12.png`), inspect them with `read_file` before proposing or making UI fixes.

## 3. Triage & Fix
Group items into:
- **App / UI / Engine fixes** (`web/`, `server/`, `shared/`): implement fixes directly in the codebase.
- **Content-pack fixes** (`pipeline/`): locate the item by `entity_slug` in `pipeline/` scripts or local `pipeline/output/content-pack.json` (remember: NEVER commit `content-pack.json`, `sources/`, or copyrighted text to Git!).

## 4. Verify Changes
Before marking items resolved:
```powershell
$env:PATH = "$PWD\.tools\node;$env:PATH"
npm run build
npm run typecheck
npm test
```

## 5. Mark Feedback Resolved
For each addressed item, mark it resolved with a concise note and commit hash (omit `--commit` to auto-use `HEAD` after committing):
```powershell
$env:PATH = "$PWD\.tools\node;$env:PATH"
npm run feedback -- resolve <id> --note "Brief description of fix" --commit <short-sha>
```
If an item is deferred or not reproducible, update status appropriately (`in_progress` or `wont_fix`) via `npm run feedback -- update <id> --status <status> --note "..."`.
