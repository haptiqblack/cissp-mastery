import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type {
  FeedbackCategory,
  FeedbackCreateInput,
  FeedbackEntityType,
  FeedbackGithubConfigUpdate,
  FeedbackStatus,
  FeedbackUpdateInput,
} from '@cissp/shared';
import { decryptSecret, encryptSecret, randomToken, sha256Hex } from '../db/crypto.js';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ATTACHMENTS_DIR_NAME = 'feedback-attachments';

const MIME_TO_EXT: Record<'image/png' | 'image/jpeg' | 'image/webp', string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export class FeedbackInputError extends Error {
  constructor(
    public readonly status: 400 | 413,
    message: string,
  ) {
    super(message);
    this.name = 'FeedbackInputError';
  }
}

export interface FeedbackItemDTO {
  id: number;
  category: FeedbackCategory;
  status: FeedbackStatus;
  title: string;
  message: string;
  route: string;
  entityType: FeedbackEntityType | null;
  entitySlug: string | null;
  entityLabel: string | null;
  diagnostics: Record<string, unknown>;
  hasAttachment: boolean;
  attachmentMime: string | null;
  attachmentSize: number | null;
  githubIssueNumber: number | null;
  githubIssueUrl: string | null;
  resolutionNote: string | null;
  resolvedCommit: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface FeedbackCounts {
  open: number;
  in_progress: number;
  resolved: number;
  wont_fix: number;
  total: number;
}

export interface AgentTokenStatus {
  configured: boolean;
  source: 'env' | 'settings' | 'none';
  hint: string | null;
}

export interface GithubSyncStatus {
  enabled: boolean;
  configured: boolean;
  source: 'env' | 'settings' | 'none';
  repo: string | null;
  tokenHint: string | null;
}

export interface GithubSyncResult {
  synced: boolean;
  issueNumber?: number;
  issueUrl?: string;
  error?: string;
}

function maskSecret(secret: string, prefixLen = 4): string {
  if (secret.length <= prefixLen + 4) return '****';
  return `${secret.slice(0, prefixLen)}...${secret.slice(-4)}`;
}

function safeTimingEqualHex(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length !== bBuf.length || aBuf.length === 0) return false;
  return timingSafeEqual(aBuf, bBuf);
}

function parseJsonSafe(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function mapFeedbackRow(row: Record<string, unknown>): FeedbackItemDTO {
  return {
    id: Number(row.id),
    category: String(row.category) as FeedbackCategory,
    status: String(row.status) as FeedbackStatus,
    title: String(row.title ?? ''),
    message: String(row.message ?? ''),
    route: String(row.route ?? ''),
    entityType: row.entity_type ? (String(row.entity_type) as FeedbackEntityType) : null,
    entitySlug: row.entity_slug ? String(row.entity_slug) : null,
    entityLabel: row.entity_label ? String(row.entity_label) : null,
    diagnostics: parseJsonSafe(row.diagnostics_json ? String(row.diagnostics_json) : '{}'),
    hasAttachment: Boolean(row.attachment_filename),
    attachmentMime: row.attachment_mime ? String(row.attachment_mime) : null,
    attachmentSize: row.attachment_size !== null && row.attachment_size !== undefined ? Number(row.attachment_size) : null,
    githubIssueNumber:
      row.github_issue_number !== null && row.github_issue_number !== undefined
        ? Number(row.github_issue_number)
        : null,
    githubIssueUrl: row.github_issue_url ? String(row.github_issue_url) : null,
    resolutionNote: row.resolution_note ? String(row.resolution_note) : null,
    resolvedCommit: row.resolved_commit ? String(row.resolved_commit) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
  };
}

function decodeAndValidateAttachment(
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp',
  rawBase64: string,
): { bytes: Buffer; ext: string } {
  const cleaned = rawBase64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!cleaned || !/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
    throw new FeedbackInputError(400, 'Invalid base64 image attachment');
  }
  const bytes = Buffer.from(cleaned, 'base64');
  if (bytes.length === 0) {
    throw new FeedbackInputError(400, 'Empty image attachment');
  }
  if (bytes.length > MAX_ATTACHMENT_BYTES) {
    throw new FeedbackInputError(413, 'Screenshot exceeds 5 MB limit');
  }

  let validMagic = false;
  if (mimeType === 'image/png') {
    validMagic =
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;
  } else if (mimeType === 'image/jpeg') {
    validMagic = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  } else if (mimeType === 'image/webp') {
    validMagic =
      bytes.length >= 12 &&
      bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
      bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  }

  if (!validMagic) {
    throw new FeedbackInputError(400, `Attachment bytes do not match declared MIME type (${mimeType})`);
  }

  return { bytes, ext: MIME_TO_EXT[mimeType] };
}

// ---------- Agent API Token Management ----------

export function getAgentTokenStatus(db: DatabaseSync): AgentTokenStatus {
  const envToken = process.env.AGENT_API_TOKEN?.trim();
  if (envToken) {
    return {
      configured: true,
      source: 'env',
      hint: maskSecret(envToken, 10),
    };
  }
  const row = db
    .prepare('SELECT agent_token_hash, agent_token_hint FROM feedback_config WHERE id = 1')
    .get() as { agent_token_hash: string | null; agent_token_hint: string | null } | undefined;

  if (row?.agent_token_hash) {
    return {
      configured: true,
      source: 'settings',
      hint: row.agent_token_hint ?? 'cissp_fb_...****',
    };
  }
  return { configured: false, source: 'none', hint: null };
}

export function validateAgentBearerToken(db: DatabaseSync, rawToken: string): boolean {
  const candidate = rawToken.trim();
  if (!candidate) return false;
  const candidateHash = sha256Hex(candidate);

  const envToken = process.env.AGENT_API_TOKEN?.trim();
  if (envToken) {
    return safeTimingEqualHex(candidateHash, sha256Hex(envToken));
  }

  const row = db
    .prepare('SELECT agent_token_hash FROM feedback_config WHERE id = 1')
    .get() as { agent_token_hash: string | null } | undefined;
  if (!row?.agent_token_hash) return false;
  return safeTimingEqualHex(candidateHash, row.agent_token_hash);
}

export function generateAgentToken(db: DatabaseSync): { token: string; hint: string } {
  const token = `cissp_fb_${randomToken(24)}`;
  const tokenHash = sha256Hex(token);
  const hint = maskSecret(token, 12);
  db.prepare(
    'UPDATE feedback_config SET agent_token_hash = ?, agent_token_hint = ?, updated_at = ? WHERE id = 1',
  ).run(tokenHash, hint, new Date().toISOString());
  return { token, hint };
}

export function revokeAgentToken(db: DatabaseSync): void {
  db.prepare(
    'UPDATE feedback_config SET agent_token_hash = NULL, agent_token_hint = NULL, updated_at = ? WHERE id = 1',
  ).run(new Date().toISOString());
}

// ---------- GitHub Issues Mirror (Copyright-Safe) ----------

function resolveGithubCredentials(
  db: DatabaseSync,
  appSecret: Buffer,
): {
  enabled: boolean;
  source: 'env' | 'settings' | 'none';
  repo: string | null;
  token: string | null;
} {
  const envToken = process.env.GITHUB_TOKEN?.trim();
  const envRepo = process.env.GITHUB_REPO?.trim();
  if (envToken && envRepo) {
    const enabled = (process.env.GITHUB_SYNC_ENABLED ?? 'true').toLowerCase() !== 'false';
    return { enabled, source: 'env', repo: envRepo, token: envToken };
  }

  const row = db
    .prepare('SELECT github_token_enc, github_repo, github_sync_enabled FROM feedback_config WHERE id = 1')
    .get() as
    | { github_token_enc: string | null; github_repo: string | null; github_sync_enabled: number }
    | undefined;

  if (!row) {
    return { enabled: false, source: 'none', repo: null, token: null };
  }

  const token = row.github_token_enc ? decryptSecret(row.github_token_enc, appSecret) : null;
  const repo = row.github_repo?.trim() || null;
  if (!token && !repo) {
    return { enabled: false, source: 'none', repo: null, token: null };
  }
  return {
    enabled: row.github_sync_enabled === 1 && Boolean(token) && Boolean(repo),
    source: 'settings',
    repo,
    token,
  };
}

export function getGithubSyncStatus(db: DatabaseSync, appSecret: Buffer): GithubSyncStatus {
  const resolved = resolveGithubCredentials(db, appSecret);
  return {
    enabled: resolved.enabled,
    configured: Boolean(resolved.token) && Boolean(resolved.repo),
    source: resolved.source,
    repo: resolved.repo,
    tokenHint: resolved.token ? maskSecret(resolved.token, 4) : null,
  };
}

export function saveGithubConfig(
  db: DatabaseSync,
  appSecret: Buffer,
  input: FeedbackGithubConfigUpdate,
): void {
  const existing = db
    .prepare('SELECT github_token_enc, github_repo FROM feedback_config WHERE id = 1')
    .get() as { github_token_enc: string | null; github_repo: string | null } | undefined;

  const nextTokenEnc = input.token
    ? encryptSecret(input.token.trim(), appSecret)
    : existing?.github_token_enc ?? null;
  const nextRepo =
    input.repo !== undefined ? (input.repo.trim() || null) : existing?.github_repo ?? null;

  db.prepare(
    `UPDATE feedback_config
     SET github_token_enc = ?, github_repo = ?, github_sync_enabled = ?, updated_at = ?
     WHERE id = 1`,
  ).run(nextTokenEnc, nextRepo, input.enabled ? 1 : 0, new Date().toISOString());
}

export function clearGithubConfig(db: DatabaseSync): void {
  db.prepare(
    `UPDATE feedback_config
     SET github_token_enc = NULL, github_repo = NULL, github_sync_enabled = 0, updated_at = ?
     WHERE id = 1`,
  ).run(new Date().toISOString());
}

function buildCopyrightSafeIssueBody(item: FeedbackItemDTO): string {
  // Strictly copyright-safe: never query or include book/question/lesson/flashcard text.
  const lines: string[] = [
    `### Study Feedback #${item.id}`,
    '',
    `- **Category:** \`${item.category}\``,
    `- **Route:** \`${item.route || '/'}\``,
  ];

  if (item.entityType && item.entitySlug) {
    const labelPart = item.entityLabel ? ` (${item.entityLabel})` : '';
    lines.push(`- **Target:** \`${item.entityType}:${item.entitySlug}\`${labelPart}`);
  }

  lines.push(`- **Screenshot Attached (local Unraid DB):** ${item.hasAttachment ? 'Yes' : 'No'}`);
  lines.push('', '### User Note', '', item.message);

  const diag = item.diagnostics;
  const diagLines: string[] = [];
  if (typeof diag.appVersion === 'string') diagLines.push(`- App Version: \`${diag.appVersion}\``);
  if (typeof diag.viewport === 'string') diagLines.push(`- Viewport: \`${diag.viewport}\``);
  if (typeof diag.isStandalonePwa === 'boolean') {
    diagLines.push(`- Standalone PWA: \`${diag.isStandalonePwa}\``);
  }
  if (Array.isArray(diag.recentErrors) && diag.recentErrors.length > 0) {
    diagLines.push(`- Recent Client Errors (${diag.recentErrors.length}):`);
    for (const err of diag.recentErrors.slice(0, 5)) {
      if (err && typeof err === 'object') {
        const e = err as Record<string, unknown>;
        const pathPart = typeof e.path === 'string' ? ` [${e.path}]` : '';
        const statusPart = typeof e.status === 'number' ? ` (${e.status})` : '';
        diagLines.push(`  - \`${String(e.kind ?? 'error')}\`${pathPart}${statusPart}: ${String(e.message ?? '')}`);
      }
    }
  }

  if (diagLines.length > 0) {
    lines.push('', '### Diagnostics', '', ...diagLines);
  }

  return lines.join('\n');
}

export async function syncFeedbackToGithub(
  db: DatabaseSync,
  appSecret: Buffer,
  item: FeedbackItemDTO,
): Promise<GithubSyncResult> {
  if (item.githubIssueNumber && item.githubIssueUrl) {
    return { synced: true, issueNumber: item.githubIssueNumber, issueUrl: item.githubIssueUrl };
  }
  const creds = resolveGithubCredentials(db, appSecret);
  if (!creds.enabled || !creds.token || !creds.repo) {
    return { synced: false };
  }

  const summaryTitle = (item.title || item.message.replace(/\s+/g, ' ').slice(0, 72)).trim();
  const issueTitle = `[${item.category.toUpperCase()}] ${summaryTitle}`;
  const body = buildCopyrightSafeIssueBody(item);

  try {
    const res = await fetch(`https://api.github.com/repos/${creds.repo}/issues`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
        'User-Agent': 'cissp-mastery-feedback',
      },
      body: JSON.stringify({
        title: issueTitle,
        body,
        labels: ['feedback', item.category],
      }),
    });

    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      return { synced: false, error: `GitHub HTTP ${res.status}: ${errTxt.slice(0, 160)}` };
    }

    const data = (await res.json()) as { number?: number; html_url?: string };
    if (typeof data.number === 'number' && typeof data.html_url === 'string') {
      db.prepare(
        'UPDATE feedback_items SET github_issue_number = ?, github_issue_url = ?, updated_at = ? WHERE id = ?',
      ).run(data.number, data.html_url, new Date().toISOString(), item.id);
      return { synced: true, issueNumber: data.number, issueUrl: data.html_url };
    }
    return { synced: false, error: 'Unexpected GitHub API response' };
  } catch (err) {
    return {
      synced: false,
      error: err instanceof Error ? err.message : 'GitHub request failed',
    };
  }
}

async function syncGithubIssueStatus(
  db: DatabaseSync,
  appSecret: Buffer,
  item: FeedbackItemDTO,
): Promise<GithubSyncResult> {
  if (!item.githubIssueNumber) return { synced: false };
  const creds = resolveGithubCredentials(db, appSecret);
  if (!creds.token || !creds.repo) return { synced: false };

  const headers = {
    Authorization: `Bearer ${creds.token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
    'User-Agent': 'cissp-mastery-feedback',
  };

  const baseIssueUrl = `https://api.github.com/repos/${creds.repo}/issues/${item.githubIssueNumber}`;
  try {
    const isClosing = item.status === 'resolved' || item.status === 'wont_fix';
    if (isClosing) {
      const commentParts = [`Marked **${item.status}** from CISSP Mastery.`];
      if (item.resolvedCommit) commentParts.push(`Commit: \`${item.resolvedCommit}\``);
      if (item.resolutionNote) commentParts.push('', item.resolutionNote);

      await fetch(`${baseIssueUrl}/comments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ body: commentParts.join('\n') }),
      });

      const patchRes = await fetch(baseIssueUrl, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          state: 'closed',
          state_reason: item.status === 'resolved' ? 'completed' : 'not_planned',
        }),
      });
      if (!patchRes.ok) {
        return { synced: false, error: `GitHub close failed (${patchRes.status})` };
      }
      return {
        synced: true,
        issueNumber: item.githubIssueNumber,
        issueUrl: item.githubIssueUrl ?? undefined,
      };
    }

    // Reopen if moved back to open / in_progress
    const patchRes = await fetch(baseIssueUrl, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ state: 'open' }),
    });
    if (!patchRes.ok) {
      return { synced: false, error: `GitHub reopen failed (${patchRes.status})` };
    }
    return {
      synced: true,
      issueNumber: item.githubIssueNumber,
      issueUrl: item.githubIssueUrl ?? undefined,
    };
  } catch (err) {
    return {
      synced: false,
      error: err instanceof Error ? err.message : 'GitHub status sync failed',
    };
  }
}

// ---------- Feedback CRUD ----------

export async function createFeedbackItem(
  db: DatabaseSync,
  dataDir: string,
  appSecret: Buffer,
  input: FeedbackCreateInput,
): Promise<{ item: FeedbackItemDTO; githubSync: GithubSyncResult }> {
  const decodedAttachment = input.attachment
    ? decodeAndValidateAttachment(input.attachment.mimeType, input.attachment.dataBase64)
    : null;

  const nowIso = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO feedback_items (
         category, status, title, message, route,
         entity_type, entity_slug, entity_label, diagnostics_json,
         created_at, updated_at
       ) VALUES (?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.category,
      input.title ?? '',
      input.message.trim(),
      input.route ?? '',
      input.entityType ?? null,
      input.entitySlug ?? null,
      input.entityLabel ?? null,
      JSON.stringify(input.diagnostics ?? {}),
      nowIso,
      nowIso,
    );

  const id = Number(result.lastInsertRowid);

  if (decodedAttachment && input.attachment) {
    const attachmentsDir = path.join(dataDir, ATTACHMENTS_DIR_NAME);
    fs.mkdirSync(attachmentsDir, { recursive: true });
    const filename = `${id}-${randomToken(8)}.${decodedAttachment.ext}`;
    const fullPath = path.join(attachmentsDir, filename);
    fs.writeFileSync(fullPath, decodedAttachment.bytes);

    db.prepare(
      `UPDATE feedback_items
       SET attachment_filename = ?, attachment_mime = ?, attachment_size = ?, updated_at = ?
       WHERE id = ?`,
    ).run(filename, input.attachment.mimeType, decodedAttachment.bytes.length, nowIso, id);
  }

  let item = getFeedbackItemById(db, id)!;
  const githubSync = await syncFeedbackToGithub(db, appSecret, item);
  if (githubSync.synced) {
    item = getFeedbackItemById(db, id)!;
  }

  return { item, githubSync };
}

export function listFeedbackItems(
  db: DatabaseSync,
  filter?: { status?: string; category?: string; limit?: number },
): { items: FeedbackItemDTO[]; counts: FeedbackCounts } {
  const clauses: string[] = [];
  const args: Array<string | number> = [];

  if (filter?.status && filter.status !== 'all') {
    clauses.push('status = ?');
    args.push(filter.status);
  }
  if (filter?.category && filter.category !== 'all') {
    clauses.push('category = ?');
    args.push(filter.category);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(200, Math.max(1, filter?.limit ?? 100));

  const rows = db
    .prepare(`SELECT * FROM feedback_items ${whereSql} ORDER BY id DESC LIMIT ?`)
    .all(...args, limit) as Array<Record<string, unknown>>;

  const countRows = db
    .prepare('SELECT status, COUNT(*) AS cnt FROM feedback_items GROUP BY status')
    .all() as Array<{ status: string; cnt: number }>;

  const counts: FeedbackCounts = {
    open: 0,
    in_progress: 0,
    resolved: 0,
    wont_fix: 0,
    total: 0,
  };
  for (const r of countRows) {
    if (r.status === 'open' || r.status === 'in_progress' || r.status === 'resolved' || r.status === 'wont_fix') {
      counts[r.status] = Number(r.cnt);
    }
    counts.total += Number(r.cnt);
  }

  return {
    items: rows.map(mapFeedbackRow),
    counts,
  };
}

export function getFeedbackItemById(db: DatabaseSync, id: number): FeedbackItemDTO | null {
  const row = db.prepare('SELECT * FROM feedback_items WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? mapFeedbackRow(row) : null;
}

export function getFeedbackAttachmentPath(
  db: DatabaseSync,
  dataDir: string,
  id: number,
): { filePath: string; mimeType: string; filename: string } | null {
  const row = db
    .prepare('SELECT attachment_filename, attachment_mime FROM feedback_items WHERE id = ?')
    .get(id) as { attachment_filename: string | null; attachment_mime: string | null } | undefined;

  if (!row?.attachment_filename || !row.attachment_mime) return null;
  const safeName = path.basename(row.attachment_filename);
  const attachmentsDir = path.resolve(dataDir, ATTACHMENTS_DIR_NAME);
  const filePath = path.resolve(attachmentsDir, safeName);
  if (!filePath.startsWith(attachmentsDir + path.sep)) return null;
  if (!fs.existsSync(filePath)) return null;

  return {
    filePath,
    mimeType: row.attachment_mime,
    filename: safeName,
  };
}

export async function updateFeedbackItem(
  db: DatabaseSync,
  appSecret: Buffer,
  id: number,
  patch: FeedbackUpdateInput,
): Promise<{ item: FeedbackItemDTO; githubSync: GithubSyncResult } | null> {
  const existing = getFeedbackItemById(db, id);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  const nextStatus = patch.status ?? existing.status;
  const nextNote =
    patch.resolutionNote !== undefined ? patch.resolutionNote : existing.resolutionNote;
  const nextCommit =
    patch.resolvedCommit !== undefined ? patch.resolvedCommit : existing.resolvedCommit;

  let nextResolvedAt = existing.resolvedAt;
  if (nextStatus === 'resolved' || nextStatus === 'wont_fix') {
    nextResolvedAt = existing.resolvedAt ?? nowIso;
  } else {
    nextResolvedAt = null;
  }

  db.prepare(
    `UPDATE feedback_items
     SET status = ?, resolution_note = ?, resolved_commit = ?, resolved_at = ?, updated_at = ?
     WHERE id = ?`,
  ).run(nextStatus, nextNote, nextCommit, nextResolvedAt, nowIso, id);

  const updated = getFeedbackItemById(db, id)!;
  let githubSync: GithubSyncResult = { synced: false };
  if (patch.status && patch.status !== existing.status && updated.githubIssueNumber) {
    githubSync = await syncGithubIssueStatus(db, appSecret, updated);
  }

  return { item: updated, githubSync };
}

export function deleteFeedbackItem(db: DatabaseSync, dataDir: string, id: number): boolean {
  const row = db
    .prepare('SELECT attachment_filename FROM feedback_items WHERE id = ?')
    .get(id) as { attachment_filename: string | null } | undefined;
  if (!row) return false;

  if (row.attachment_filename) {
    const safeName = path.basename(row.attachment_filename);
    const attachmentsDir = path.resolve(dataDir, ATTACHMENTS_DIR_NAME);
    const filePath = path.resolve(attachmentsDir, safeName);
    if (filePath.startsWith(attachmentsDir + path.sep) && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // Ignore cleanup errors on locked files
      }
    }
  }

  db.prepare('DELETE FROM feedback_items WHERE id = ?').run(id);
  return true;
}
