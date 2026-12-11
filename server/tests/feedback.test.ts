import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db/client.js';
import { importContentPack } from '../src/db/importer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_PATH = path.resolve(__dirname, '../../pipeline/output/content-pack.json');

// Minimal valid 1x1 transparent PNG
const VALID_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('Feedback Capture, Scoped Agent Bearer Auth & Copyright-Safe GitHub Mirror', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('supports screenshot attachments, scoped bearer auth, GitHub mirror, and cleanup', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cissp-fb-'));
    const db = openDatabase(path.join(tmpDir, 'app.db'));
    const pack = JSON.parse(fs.readFileSync(PACK_PATH, 'utf8'));
    importContentPack(db, pack);

    const app = createApp({
      db,
      dataDir: tmpDir,
      authEnabled: true,
      trustProxy: true,
    });

    try {
      // Initial setup to obtain session cookie
      const setupRes = await app.request('/api/auth/setup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: 'CISSP-Strong-Password-2026!' }),
      });
      expect(setupRes.status).toBe(200);
      const cookiePair = (setupRes.headers.get('set-cookie') ?? '').split(';')[0];

      // 1. Reject spoofed magic bytes with 400
      const badImgRes = await app.request('/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookiePair },
        body: JSON.stringify({
          category: 'bug',
          message: 'Spoofed attachment payload',
          attachment: {
            mimeType: 'image/png',
            filename: 'fake.png',
            dataBase64: Buffer.from('not-a-real-png').toString('base64'),
          },
        }),
      });
      expect(badImgRes.status).toBe(400);

      // 2. Submit valid feedback with PNG screenshot
      const createRes = await app.request('/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookiePair },
        body: JSON.stringify({
          category: 'ux',
          title: 'Mobile card spacing',
          message: 'Buttons overlap slightly on 375px width.',
          route: '/flashcards',
          diagnostics: { viewport: '375x812', isStandalonePwa: true },
          attachment: {
            mimeType: 'image/png',
            filename: 'mobile.png',
            dataBase64: VALID_PNG_BYTES.toString('base64'),
          },
        }),
      });
      expect(createRes.status).toBe(201);
      const createBody = (await createRes.json()) as {
        ok: boolean;
        item: { id: number; hasAttachment: boolean; status: string };
      };
      expect(createBody.ok).toBe(true);
      expect(createBody.item.hasAttachment).toBe(true);
      expect(createBody.item.status).toBe('open');

      const fbId = createBody.item.id;
      const attachDir = path.join(tmpDir, 'feedback-attachments');
      expect(fs.readdirSync(attachDir).length).toBe(1);

      // 3. Generate scoped Agent API token (stored hashed only)
      const genRes = await app.request('/api/settings/feedback/agent-token', {
        method: 'POST',
        headers: { cookie: cookiePair },
      });
      expect(genRes.status).toBe(200);
      const genBody = (await genRes.json()) as {
        ok: boolean;
        token: string;
        agentToken: { configured: boolean; source: string; hint: string };
      };
      expect(genBody.token).toMatch(/^cissp_fb_/);
      expect(genBody.agentToken.configured).toBe(true);
      expect(genBody.agentToken.source).toBe('settings');

      const rawCfg = db
        .prepare('SELECT agent_token_hash FROM feedback_config WHERE id = 1')
        .get() as { agent_token_hash: string };
      expect(rawCfg.agent_token_hash).not.toBe(genBody.token);

      const bearerHeaders = { authorization: `Bearer ${genBody.token}` };

      // 4. Least-privilege check: Bearer token is rejected on non-feedback routes
      expect((await app.request('/api/dashboard', { headers: bearerHeaders })).status).toBe(401);
      expect((await app.request('/api/settings', { headers: bearerHeaders })).status).toBe(401);
      expect(
        (await app.request('/api/admin/backup', { method: 'POST', headers: bearerHeaders })).status,
      ).toBe(401);

      // 5. Bearer token can list, fetch attachment bytes, and resolve feedback
      const listRes = await app.request('/api/feedback?status=open', { headers: bearerHeaders });
      expect(listRes.status).toBe(200);
      const listBody = (await listRes.json()) as {
        items: Array<{ id: number }>;
        counts: { open: number };
      };
      expect(listBody.counts.open).toBe(1);
      expect(listBody.items[0].id).toBe(fbId);

      const attRes = await app.request(`/api/feedback/${fbId}/attachment`, {
        headers: bearerHeaders,
      });
      expect(attRes.status).toBe(200);
      expect(attRes.headers.get('content-type')).toBe('image/png');
      const attBytes = Buffer.from(await attRes.arrayBuffer());
      expect(attBytes.equals(VALID_PNG_BYTES)).toBe(true);

      const resolveRes = await app.request(`/api/feedback/${fbId}`, {
        method: 'PATCH',
        headers: { ...bearerHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({
          status: 'resolved',
          resolutionNote: 'Adjusted flex wrap on FlashcardsPage',
          resolvedCommit: 'abc1234',
        }),
      });
      expect(resolveRes.status).toBe(200);
      const resolveBody = (await resolveRes.json()) as {
        item: { status: string; resolutionNote: string; resolvedCommit: string; resolvedAt: string };
      };
      expect(resolveBody.item.status).toBe('resolved');
      expect(resolveBody.item.resolvedCommit).toBe('abc1234');
      expect(resolveBody.item.resolvedAt).toBeTruthy();

      // 5b. Daily cards goal setting + dueFlashcards progress + scoped Bearer import
      const setGoalRes = await app.request('/api/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: cookiePair },
        body: JSON.stringify({ dailyCardsGoal: 30 }),
      });
      expect(setGoalRes.status).toBe(200);

      const dueRes = await app.request('/api/flashcards/due?limit=5', {
        headers: { cookie: cookiePair },
      });
      expect(dueRes.status).toBe(200);
      const dueBody = (await dueRes.json()) as { todayReviewed: number; dailyCardsGoal: number };
      expect(dueBody.dailyCardsGoal).toBe(30);
      expect(dueBody.todayReviewed).toBe(0);

      const importBearerRes = await app.request('/api/admin/import', {
        method: 'POST',
        headers: { ...bearerHeaders, 'content-type': 'application/json' },
        body: JSON.stringify(pack),
      });
      expect(importBearerRes.status).toBe(200);

      // 6. Revoking token immediately blocks Bearer access
      const revokeRes = await app.request('/api/settings/feedback/agent-token', {
        method: 'DELETE',
        headers: { cookie: cookiePair },
      });
      expect(revokeRes.status).toBe(200);
      expect((await app.request('/api/feedback', { headers: bearerHeaders })).status).toBe(401);

      // 7. GitHub Issues Mirror (mocked fetch, strictly copyright-safe)
      const ghCalls: Array<{ url: string; method: string; body: Record<string, unknown> }> = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL, init?: RequestInit) => {
          const method = init?.method ?? 'GET';
          const parsedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
          ghCalls.push({ url: String(url), method, body: parsedBody });
          if (method === 'POST' && String(url).endsWith('/issues')) {
            return new Response(
              JSON.stringify({
                number: 42,
                html_url: 'https://github.com/haptiqblack/cissp-mastery/issues/42',
              }),
              { status: 201, headers: { 'content-type': 'application/json' } },
            );
          }
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }),
      );

      const sampleQ = db
        .prepare('SELECT slug, stem, explanation FROM questions LIMIT 1')
        .get() as { slug: string; stem: string; explanation: string };

      const saveGhRes = await app.request('/api/settings/feedback/github', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', cookie: cookiePair },
        body: JSON.stringify({
          enabled: true,
          repo: 'haptiqblack/cissp-mastery',
          token: 'github_pat_fake_secret_token_value',
        }),
      });
      expect(saveGhRes.status).toBe(200);

      // Verify raw DB does NOT contain plaintext PAT
      const ghRow = db
        .prepare('SELECT github_token_enc FROM feedback_config WHERE id = 1')
        .get() as { github_token_enc: string };
      expect(ghRow.github_token_enc).not.toContain('github_pat_fake_secret_token_value');

      const qFbRes = await app.request('/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookiePair },
        body: JSON.stringify({
          category: 'content',
          title: 'Clarify option B distractor',
          message: 'Distractor B sounds almost identical to C.',
          route: '/exams/run-1',
          entityType: 'question',
          entitySlug: sampleQ.slug,
          entityLabel: 'D1 1.1',
        }),
      });
      expect(qFbRes.status).toBe(201);
      const qFbBody = (await qFbRes.json()) as {
        item: { id: number; githubIssueNumber: number; githubIssueUrl: string };
        githubSync: { synced: boolean; issueNumber: number };
      };
      expect(qFbBody.githubSync.synced).toBe(true);
      expect(qFbBody.item.githubIssueNumber).toBe(42);

      // Assert GitHub issue body contains slug + user note, and NEVER question stem/explanation
      expect(ghCalls.length).toBe(1);
      expect(ghCalls[0].url).toBe('https://api.github.com/repos/haptiqblack/cissp-mastery/issues');
      const issueBody = String(ghCalls[0].body.body);
      expect(issueBody).toContain(sampleQ.slug);
      expect(issueBody).toContain('Distractor B sounds almost identical to C.');
      expect(issueBody).not.toContain(sampleQ.stem);
      expect(issueBody).not.toContain(sampleQ.explanation);

      // Resolving synced feedback posts comment & closes GitHub issue
      const resolveGhRes = await app.request(`/api/feedback/${qFbBody.item.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: cookiePair },
        body: JSON.stringify({
          status: 'resolved',
          resolutionNote: 'Tightened distractor wording',
          resolvedCommit: 'def5678',
        }),
      });
      expect(resolveGhRes.status).toBe(200);
      expect(ghCalls.some((c) => c.method === 'POST' && c.url.endsWith('/issues/42/comments'))).toBe(
        true,
      );
      expect(
        ghCalls.some(
          (c) =>
            c.method === 'PATCH' &&
            c.url.endsWith('/issues/42') &&
            c.body.state === 'closed' &&
            c.body.state_reason === 'completed',
        ),
      ).toBe(true);

      // 8. Deleting feedback item removes DB row and attachment file from disk
      const delRes = await app.request(`/api/feedback/${fbId}`, {
        method: 'DELETE',
        headers: { cookie: cookiePair },
      });
      expect(delRes.status).toBe(200);
      expect(fs.readdirSync(attachDir).length).toBe(0);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
