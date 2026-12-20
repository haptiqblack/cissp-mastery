import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createBackup, openDatabase } from '../src/db/client.js';
import { importContentPack } from '../src/db/importer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_PATH = path.resolve(__dirname, '../../pipeline/output/content-pack.json');

describe('Auth, Rate Limiter, Tutor Key Encryption & Backups', () => {
  it('enforces auth setup/login/rate-limit, encrypts Gemini key, and creates SQLite backups', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cissp-api-'));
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
      // Health is always public
      const healthRes = await app.request('/api/health');
      expect(healthRes.status).toBe(200);
      const healthBody = (await healthRes.json()) as { contentLoaded: boolean; counts: { lessons: number } };
      expect(healthBody.contentLoaded).toBe(true);
      expect(healthBody.counts.lessons).toBe(56);

      // Unauthenticated protected routes return 401
      const unauthDash = await app.request('/api/dashboard');
      expect(unauthDash.status).toBe(401);

      // Auth status shows setup needed
      const statusBefore = (await (await app.request('/api/auth/status')).json()) as {
        needsSetup: boolean;
        authenticated: boolean;
      };
      expect(statusBefore.needsSetup).toBe(true);
      expect(statusBefore.authenticated).toBe(false);

      // First-run setup behind HTTPS reverse proxy sets HttpOnly + Secure cookie
      const setupRes = await app.request('/api/auth/setup', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-proto': 'https',
          'x-forwarded-for': '203.0.113.10',
        },
        body: JSON.stringify({ password: 'CISSP-Strong-Password-2026!' }),
      });
      expect(setupRes.status).toBe(200);
      const setCookieHeader = setupRes.headers.get('set-cookie') ?? '';
      expect(setCookieHeader).toContain('HttpOnly');
      expect(setCookieHeader).toContain('Secure');
      const cookiePair = setCookieHeader.split(';')[0];

      // Authenticated dashboard succeeds
      const dashRes = await app.request('/api/dashboard', {
        headers: { cookie: cookiePair },
      });
      expect(dashRes.status).toBe(200);

      // Tutor starts disabled with default model
      const tutorOff = (await (
        await app.request('/api/tutor/status', { headers: { cookie: cookiePair } })
      ).json()) as { enabled: boolean; source: string; model: string; modelSource: string };
      expect(tutorOff.enabled).toBe(false);
      expect(tutorOff.source).toBe('none');
      expect(tutorOff.model).toBe('gemini-4-hydrogen');
      expect(tutorOff.modelSource).toBe('default');

      // Asking disabled tutor returns 503
      const askDisabled = await app.request('/api/tutor/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookiePair },
        body: JSON.stringify({ contextType: 'general', question: 'Explain Bell-LaPadula' }),
      });
      expect(askDisabled.status).toBe(503);

      // Save Gemini API key in settings -> stored encrypted in DB, masked hint returned
      const saveKey = await app.request('/api/settings/tutor-key', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', cookie: cookiePair },
        body: JSON.stringify({ apiKey: 'AIzaSyTestSecretKey123456789' }),
      });
      expect(saveKey.status).toBe(200);
      const saveBody = (await saveKey.json()) as {
        tutor: { enabled: boolean; source: string; keyHint: string };
      };
      expect(saveBody.tutor.enabled).toBe(true);
      expect(saveBody.tutor.source).toBe('settings');
      expect(saveBody.tutor.keyHint).toBe('AIza...6789');

      // Verify raw DB does NOT contain plaintext key
      const rawRow = db.prepare('SELECT gemini_api_key_enc FROM study_profile WHERE id = 1').get() as {
        gemini_api_key_enc: string;
      };
      expect(rawRow.gemini_api_key_enc).not.toContain('AIzaSyTestSecretKey');

      // Delete Gemini API key -> tutor disabled again
      const delKey = await app.request('/api/settings/tutor-key', {
        method: 'DELETE',
        headers: { cookie: cookiePair },
      });
      expect(delKey.status).toBe(200);
      const delBody = (await delKey.json()) as { tutor: { enabled: boolean } };
      expect(delBody.tutor.enabled).toBe(false);

      // Switch Gemini tutor model -> persists in DB and appears in status + settings
      const setModel = await app.request('/api/settings/tutor-model', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', cookie: cookiePair },
        body: JSON.stringify({ model: 'gemini-3.5-flash-lite' }),
      });
      expect(setModel.status).toBe(200);
      const setModelBody = (await setModel.json()) as {
        tutor: { model: string; modelSource: string };
      };
      expect(setModelBody.tutor.model).toBe('gemini-3.5-flash-lite');
      expect(setModelBody.tutor.modelSource).toBe('settings');

      const tutorStatusAfter = (await (
        await app.request('/api/tutor/status', { headers: { cookie: cookiePair } })
      ).json()) as { model: string; modelSource: string };
      expect(tutorStatusAfter.model).toBe('gemini-3.5-flash-lite');
      expect(tutorStatusAfter.modelSource).toBe('settings');

      const settingsAfter = (await (
        await app.request('/api/settings', { headers: { cookie: cookiePair } })
      ).json()) as { tutor: { model: string; modelSource: string } };
      expect(settingsAfter.tutor.model).toBe('gemini-3.5-flash-lite');
      expect(settingsAfter.tutor.modelSource).toBe('settings');

      // Deprecated/invalid model ID is rejected with 400
      const invalidModel = await app.request('/api/settings/tutor-model', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', cookie: cookiePair },
        body: JSON.stringify({ model: 'gemini-2.0-flash' }),
      });
      expect(invalidModel.status).toBe(400);

      // GEMINI_MODEL env override takes precedence and blocks settings changes with 409
      const prevEnvModel = process.env.GEMINI_MODEL;
      process.env.GEMINI_MODEL = 'gemini-4-neon';
      try {
        const tutorEnvStatus = (await (
          await app.request('/api/tutor/status', { headers: { cookie: cookiePair } })
        ).json()) as { model: string; modelSource: string };
        expect(tutorEnvStatus.model).toBe('gemini-4-neon');
        expect(tutorEnvStatus.modelSource).toBe('env');

        const blockedEnvModel = await app.request('/api/settings/tutor-model', {
          method: 'PUT',
          headers: { 'content-type': 'application/json', cookie: cookiePair },
          body: JSON.stringify({ model: 'gemini-4-hydrogen' }),
        });
        expect(blockedEnvModel.status).toBe(409);
      } finally {
        if (prevEnvModel === undefined) delete process.env.GEMINI_MODEL;
        else process.env.GEMINI_MODEL = prevEnvModel;
      }

      // Rate limiting after 5 failed login attempts from same IP
      for (let i = 0; i < 5; i++) {
        const failRes = await app.request('/api/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.42' },
          body: JSON.stringify({ password: 'wrong-password' }),
        });
        expect(failRes.status).toBe(401);
      }
      const blockedRes = await app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.42' },
        body: JSON.stringify({ password: 'CISSP-Strong-Password-2026!' }),
      });
      expect(blockedRes.status).toBe(429);

      // Backup creation via VACUUM INTO
      const backup = createBackup(db, path.join(tmpDir, 'backups'));
      expect(fs.existsSync(backup.path)).toBe(true);
      expect(backup.sizeBytes).toBeGreaterThan(100_000);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('serves index.html/sw.js with no-store Cache-Control, /assets with immutable, and exposes buildId', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cissp-static-'));
    const staticDir = path.join(tmpDir, 'dist');
    const assetsDir = path.join(staticDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(
      path.join(staticDir, 'index.html'),
      '<!doctype html><html><head><meta name="cissp-build-id" content="test-build-123" /></head><body>ok</body></html>',
    );
    fs.writeFileSync(path.join(staticDir, 'sw.js'), 'self.__WB_MANIFEST = [];');
    fs.writeFileSync(path.join(assetsDir, 'app-abc.js'), 'console.log(1);');

    const db = openDatabase(path.join(tmpDir, 'app.db'));
    const app = createApp({
      db,
      dataDir: tmpDir,
      authEnabled: false,
      staticDir,
    });

    try {
      const healthRes = await app.request('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers.get('cache-control')).toContain('no-store');
      const healthJson = (await healthRes.json()) as { buildId: string | null };
      expect(healthJson.buildId).toBe('test-build-123');

      const rootRes = await app.request('/');
      expect(rootRes.status).toBe(200);
      expect(rootRes.headers.get('cache-control')).toContain('no-store');

      const swRes = await app.request('/sw.js');
      expect(swRes.status).toBe(200);
      expect(swRes.headers.get('cache-control')).toContain('no-store');

      const assetRes = await app.request('/assets/app-abc.js');
      expect(assetRes.status).toBe(200);
      expect(assetRes.headers.get('cache-control')).toContain('immutable');
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
