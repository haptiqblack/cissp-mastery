import type { DatabaseSync } from 'node:sqlite';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { hashPassword, randomToken, sha256Hex, verifyPassword } from '../db/crypto.js';
import { validateAgentBearerToken } from '../feedback/service.js';

export const SESSION_COOKIE_NAME = 'cissp_session';
const SESSION_TTL_DAYS = 30;
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

interface RateLimitEntry {
  failures: number;
  resetAt: number;
}

export class LoginRateLimiter {
  private readonly buckets = new Map<string, RateLimitEntry>();

  isBlocked(key: string, now = Date.now()): { blocked: boolean; retryAfterSec: number } {
    const entry = this.buckets.get(key);
    if (!entry) return { blocked: false, retryAfterSec: 0 };
    if (now >= entry.resetAt) {
      this.buckets.delete(key);
      return { blocked: false, retryAfterSec: 0 };
    }
    if (entry.failures >= RATE_LIMIT_MAX_ATTEMPTS) {
      return {
        blocked: true,
        retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
      };
    }
    return { blocked: false, retryAfterSec: 0 };
  }

  recordFailure(key: string, now = Date.now()): void {
    const entry = this.buckets.get(key);
    if (!entry || now >= entry.resetAt) {
      this.buckets.set(key, { failures: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
      return;
    }
    entry.failures += 1;
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }
}

export function bootstrapPasswordFromEnv(db: DatabaseSync): void {
  const envPw = process.env.APP_PASSWORD?.trim();
  if (!envPw) return;
  const row = db.prepare('SELECT password_hash FROM study_profile WHERE id = 1').get() as
    | { password_hash: string | null }
    | undefined;
  if (!row?.password_hash) {
    db.prepare('UPDATE study_profile SET password_hash = ?, updated_at = ? WHERE id = 1').run(
      hashPassword(envPw),
      new Date().toISOString(),
    );
  }
}

export function needsPasswordSetup(db: DatabaseSync): boolean {
  const row = db.prepare('SELECT password_hash FROM study_profile WHERE id = 1').get() as
    | { password_hash: string | null }
    | undefined;
  return !row?.password_hash;
}

export function isRequestSecure(c: Context, trustProxy: boolean): boolean {
  if (trustProxy) {
    const xfProto = c.req.header('x-forwarded-proto');
    if (xfProto) {
      return xfProto.split(',')[0].trim().toLowerCase() === 'https';
    }
  }
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function getClientKey(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const xff = c.req.header('x-forwarded-for');
    if (xff) return xff.split(',')[0].trim();
  }
  return c.req.header('x-real-ip') ?? 'local';
}

export function createUserSession(
  db: DatabaseSync,
  c: Context,
  trustProxy: boolean,
): string {
  const token = randomToken(32);
  const tokenHash = sha256Hex(token);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  const ua = (c.req.header('user-agent') ?? '').slice(0, 200);

  db.prepare(
    'INSERT INTO sessions (token_hash, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?)',
  ).run(tokenHash, now.toISOString(), expires.toISOString(), ua);

  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isRequestSecure(c, trustProxy),
    path: '/',
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  });
  return token;
}

export function validateSessionCookie(db: DatabaseSync, c: Context): boolean {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) return false;
  const tokenHash = sha256Hex(token);
  const row = db
    .prepare('SELECT expires_at FROM sessions WHERE token_hash = ?')
    .get(tokenHash) as { expires_at: string } | undefined;
  if (!row) return false;
  if (Date.parse(row.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return false;
  }
  return true;
}

export function clearUserSession(db: DatabaseSync, c: Context): void {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256Hex(token));
  }
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
}

export function verifyProfilePassword(db: DatabaseSync, password: string): boolean {
  const row = db.prepare('SELECT password_hash FROM study_profile WHERE id = 1').get() as
    | { password_hash: string | null }
    | undefined;
  if (!row?.password_hash) return false;
  return verifyPassword(password, row.password_hash);
}

export function setProfilePassword(db: DatabaseSync, password: string): void {
  db.prepare('UPDATE study_profile SET password_hash = ?, updated_at = ? WHERE id = 1').run(
    hashPassword(password),
    new Date().toISOString(),
  );
}

export function securityHeadersMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'same-origin');
    c.header(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'",
    );
  };
}

export function authMiddleware(db: DatabaseSync, authEnabled: boolean): MiddlewareHandler {
  return async (c, next) => {
    if (!authEnabled) {
      await next();
      return;
    }
    const reqPath = c.req.path;
    if (reqPath === '/api/health' || reqPath.startsWith('/api/auth/')) {
      await next();
      return;
    }
    if (validateSessionCookie(db, c)) {
      await next();
      return;
    }

    // Scoped Bearer token is ONLY valid on /api/feedback* and POST /api/admin/import
    const isFeedbackRoute = reqPath === '/api/feedback' || reqPath.startsWith('/api/feedback/');
    const isPackImportRoute = reqPath === '/api/admin/import' && c.req.method === 'POST';
    if (isFeedbackRoute || isPackImportRoute) {
      const authHeader = c.req.header('authorization') ?? '';
      const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      if (match && validateAgentBearerToken(db, match[1])) {
        await next();
        return;
      }
    }

    return c.json({ error: 'Unauthorized' }, 401);
  };
}
