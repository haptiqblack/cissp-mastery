#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ATTACHMENTS_DIR = path.join(ROOT_DIR, '.feedback-attachments');

const MIME_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function loadConfig() {
  const fromEnv = parseEnvFile(path.join(ROOT_DIR, '.env'));
  const fromLocal = parseEnvFile(path.join(ROOT_DIR, '.env.local'));
  const merged = { ...fromEnv, ...fromLocal, ...process.env };
  const baseUrl = (merged.FEEDBACK_API_URL || merged.APP_URL || '').trim().replace(/\/+$/, '');
  const token = (merged.AGENT_API_TOKEN || '').trim();
  return { baseUrl, token };
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function printUsage() {
  console.log(`Usage:
  node scripts/feedback-cli.mjs list [--status open|in_progress|resolved|wont_fix|all] [--category bug|content|ux|idea] [--json] [--download-attachments]
  node scripts/feedback-cli.mjs show <id> [--json] [--download-attachments]
  node scripts/feedback-cli.mjs update <id> --status <status> [--note "..."] [--commit <sha>]
  node scripts/feedback-cli.mjs resolve <id> [--note "..."] [--commit <sha>]
  node scripts/feedback-cli.mjs sync-github <id>
  node scripts/feedback-cli.mjs push-pack [path/to/content-pack.json]`);
}

function resolveGitShortSha() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

async function apiFetch(baseUrl, token, reqPath, init = {}) {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} on ${reqPath}: ${txt}`);
  }
  return res;
}

async function downloadAttachmentIfPresent(baseUrl, token, item) {
  if (!item.hasAttachment) return null;
  const res = await apiFetch(baseUrl, token, `/api/feedback/${item.id}/attachment`);
  const contentType = res.headers.get('content-type') || item.attachmentMime || 'image/png';
  const ext = MIME_TO_EXT[contentType] || 'png';
  fs.mkdirSync(ATTACHMENTS_DIR, { recursive: true });
  const filePath = path.join(ATTACHMENTS_DIR, `feedback-${item.id}.${ext}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(filePath, bytes);
  return filePath;
}

function formatItem(item, attachmentPath) {
  const lines = [];
  const titlePart = item.title ? ` — ${item.title}` : '';
  lines.push(`### #${item.id} [${item.category.toUpperCase()}] (${item.status})${titlePart}`);
  lines.push(`- Created: ${item.createdAt}`);
  if (item.route) lines.push(`- Route: \`${item.route}\``);
  if (item.entityType && item.entitySlug) {
    const label = item.entityLabel ? ` (${item.entityLabel})` : '';
    lines.push(`- Target: \`${item.entityType}:${item.entitySlug}\`${label}`);
  }
  if (item.githubIssueUrl) {
    lines.push(`- GitHub: #${item.githubIssueNumber} (${item.githubIssueUrl})`);
  }
  if (item.hasAttachment) {
    lines.push(
      attachmentPath
        ? `- Screenshot: ${attachmentPath}`
        : `- Screenshot: Yes (${item.attachmentMime}, ${item.attachmentSize} bytes)`,
    );
  }
  lines.push(`- Message: ${item.message}`);
  if (item.diagnostics && typeof item.diagnostics === 'object') {
    const d = item.diagnostics;
    const errs = Array.isArray(d.recentErrors) ? d.recentErrors : [];
    if (d.viewport || errs.length > 0) {
      lines.push(
        `- Diagnostics: viewport=${d.viewport ?? 'unknown'}, pwa=${Boolean(d.isStandalonePwa)}, recentErrors=${errs.length}`,
      );
      for (const err of errs.slice(0, 3)) {
        if (err && typeof err === 'object') {
          lines.push(`  - [${err.kind}] ${err.path ?? ''} ${err.status ?? ''}: ${err.message}`);
        }
      }
    }
  }
  if (item.resolutionNote || item.resolvedCommit) {
    lines.push(
      `- Resolution: ${item.resolutionNote ?? ''}${item.resolvedCommit ? ` (commit ${item.resolvedCommit})` : ''}`,
    );
  }
  return lines.join('\n');
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const cmd = positional[0];
  if (!cmd || cmd === 'help' || flags.help) {
    printUsage();
    process.exit(0);
  }

  const { baseUrl, token } = loadConfig();
  if (!baseUrl || !token) {
    console.error(
      'Missing FEEDBACK_API_URL or AGENT_API_TOKEN.\n' +
        'Copy .env.local.example to .env.local and fill in your Unraid URL and token from Settings -> Agent API Token.',
    );
    process.exit(1);
  }

  const downloadAttachments = Boolean(flags['download-attachments']);
  const asJson = Boolean(flags.json);

  if (cmd === 'list') {
    const qs = new URLSearchParams();
    if (flags.status && flags.status !== 'all') qs.set('status', String(flags.status));
    else if (!flags.status) qs.set('status', 'open');
    if (flags.category) qs.set('category', String(flags.category));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await apiFetch(baseUrl, token, `/api/feedback${suffix}`);
    const data = await res.json();

    const attachmentPaths = {};
    if (downloadAttachments) {
      for (const item of data.items) {
        if (item.hasAttachment) {
          attachmentPaths[item.id] = await downloadAttachmentIfPresent(baseUrl, token, item);
        }
      }
    }

    if (asJson) {
      console.log(JSON.stringify({ ...data, attachmentPaths }, null, 2));
      return;
    }

    console.log(
      `Feedback Counts — open: ${data.counts.open}, in_progress: ${data.counts.in_progress}, resolved: ${data.counts.resolved}, total: ${data.counts.total}\n`,
    );
    if (data.items.length === 0) {
      console.log('No feedback items matched.');
      return;
    }
    for (const item of data.items) {
      console.log(formatItem(item, attachmentPaths[item.id]));
      console.log('');
    }
    return;
  }

  if (cmd === 'show') {
    const id = Number(positional[1]);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('Provide a valid numeric feedback <id>.');
    }
    const res = await apiFetch(baseUrl, token, `/api/feedback/${id}`);
    const data = await res.json();
    const attachmentPath = downloadAttachments
      ? await downloadAttachmentIfPresent(baseUrl, token, data.item)
      : null;

    if (asJson) {
      console.log(JSON.stringify({ ...data, attachmentPath }, null, 2));
      return;
    }
    console.log(formatItem(data.item, attachmentPath));
    return;
  }

  if (cmd === 'update' || cmd === 'resolve') {
    const id = Number(positional[1]);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('Provide a valid numeric feedback <id>.');
    }
    const status = cmd === 'resolve' ? 'resolved' : flags.status;
    if (!status) {
      throw new Error('Provide --status <open|in_progress|resolved|wont_fix>.');
    }
    const commit =
      typeof flags.commit === 'string'
        ? flags.commit
        : cmd === 'resolve'
          ? resolveGitShortSha()
          : undefined;

    const payload = {
      status,
      ...(typeof flags.note === 'string' ? { resolutionNote: flags.note } : {}),
      ...(commit ? { resolvedCommit: commit } : {}),
    };

    const res = await apiFetch(baseUrl, token, `/api/feedback/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (asJson) {
      console.log(JSON.stringify(data, null, 2));
      return;
    }
    console.log(`Updated feedback #${id} -> ${data.item.status}${data.item.resolvedCommit ? ` (${data.item.resolvedCommit})` : ''}`);
    if (data.githubSync?.synced) {
      console.log(`Synced GitHub Issue #${data.githubSync.issueNumber}`);
    }
    return;
  }

  if (cmd === 'sync-github') {
    const id = Number(positional[1]);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('Provide a valid numeric feedback <id>.');
    }
    const res = await apiFetch(baseUrl, token, `/api/feedback/${id}/sync-github`, {
      method: 'POST',
    });
    const data = await res.json();
    console.log(`Mirrored feedback #${id} -> ${data.githubSync?.issueUrl}`);
    return;
  }

  if (cmd === 'push-pack') {
    const targetPath = positional[1]
      ? path.resolve(process.cwd(), positional[1])
      : path.join(ROOT_DIR, 'pipeline', 'output', 'content-pack.json');
    if (!fs.existsSync(targetPath)) {
      throw new Error(`Content pack not found at ${targetPath}`);
    }
    const rawPack = fs.readFileSync(targetPath, 'utf8');
    const res = await apiFetch(baseUrl, token, '/api/admin/import', {
      method: 'POST',
      body: rawPack,
    });
    const data = await res.json();
    console.log('Imported content pack:', JSON.stringify(data.summary));
    return;
  }

  printUsage();
  process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
