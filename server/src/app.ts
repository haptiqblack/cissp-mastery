import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  AuthChangePasswordSchema,
  AuthLoginSchema,
  AuthSetupSchema,
  ExamAnswerSchema,
  ExamStartSchema,
  FeedbackCreateSchema,
  FeedbackGithubConfigUpdateSchema,
  FeedbackUpdateSchema,
  FlashcardReviewSchema,
  LessonProgressUpdateSchema,
  StudyProfileUpdateSchema,
  TutorAskSchema,
  TutorKeyUpdateSchema,
  TutorModelUpdateSchema,
} from '@cissp/shared';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import {
  authMiddleware,
  clearUserSession,
  createUserSession,
  getClientKey,
  LoginRateLimiter,
  needsPasswordSetup,
  securityHeadersMiddleware,
  setProfilePassword,
  validateSessionCookie,
  verifyProfilePassword,
} from './auth/session.js';
import { createBackup, getLatestBackupPath } from './db/client.js';
import { getAppSecret, sha256Hex } from './db/crypto.js';
import { importContentPack } from './db/importer.js';
import {
  finishExamSession,
  getQuestionById,
  selectNextCatQuestion,
  startExamSession,
  submitExamAnswer,
  type QuestionReviewDTO,
} from './engine/cat.js';
import {
  enqueueMissedQuestion,
  evaluateLessonAutoMastery,
  getAllLessonFlashcardProgress,
  getDueFlashcards,
  getLessonFlashcardProgress,
  getPreviewIntervals,
  recordFsrsReview,
} from './engine/fsrs.js';
import { getMasteryAnalytics, getWeeklyDigest } from './engine/mastery.js';
import { getDailyMission } from './engine/planner.js';
import { getLocalDateStr } from './lib/date.js';
import {
  askGeminiTutor,
  clearSettingsTutorKey,
  getTutorStatus,
  saveSettingsTutorKey,
  saveSettingsTutorModel,
} from './tutor/gemini.js';
import {
  clearGithubConfig,
  createFeedbackItem,
  deleteFeedbackItem,
  FeedbackInputError,
  generateAgentToken,
  getAgentTokenStatus,
  getFeedbackAttachmentPath,
  getFeedbackItemById,
  getGithubSyncStatus,
  listFeedbackItems,
  revokeAgentToken,
  saveGithubConfig,
  syncFeedbackToGithub,
  updateFeedbackItem,
} from './feedback/service.js';

export interface AppOptions {
  db: DatabaseSync;
  dataDir: string;
  authEnabled?: boolean;
  trustProxy?: boolean;
  staticDir?: string;
}

function sanitizeFtsQuery(raw: string): string {
  const terms = raw
    .trim()
    .split(/[\s\-/]+/)
    .map((t) => t.replace(/["*^():+]/g, '').trim())
    .filter((t) => t.length >= 2);
  if (terms.length === 0) return '';
  return terms.map((t) => `"${t}"*`).join(' AND ');
}

export function createApp(opts: AppOptions): Hono {
  const app = new Hono();
  const { db, dataDir } = opts;
  const authEnabled = opts.authEnabled ?? true;
  const trustProxy = opts.trustProxy ?? false;
  const appSecret = getAppSecret(dataDir);
  const backupDir = path.join(dataDir, 'backups');
  const rateLimiter = new LoginRateLimiter();

  let frontendBuildId: string | null = null;
  if (opts.staticDir) {
    const indexPath = path.join(opts.staticDir, 'index.html');
    if (fs.existsSync(indexPath)) {
      const html = fs.readFileSync(indexPath, 'utf8');
      const metaMatch = html.match(/<meta\s+name="cissp-build-id"\s+content="([^"]+)"/i);
      frontendBuildId = metaMatch ? metaMatch[1] : sha256Hex(html).slice(0, 12);
    }
  }

  app.use('*', securityHeadersMiddleware());
  app.use('/api/*', authMiddleware(db, authEnabled));

  // Healthcheck
  app.get('/api/health', (c) => {
    const lessons = (db.prepare('SELECT COUNT(*) AS cnt FROM lessons').get() as { cnt: number }).cnt;
    const flashcards = (db.prepare('SELECT COUNT(*) AS cnt FROM flashcards').get() as { cnt: number }).cnt;
    const questions = (db.prepare('SELECT COUNT(*) AS cnt FROM questions').get() as { cnt: number }).cnt;
    const meta = db.prepare("SELECT value FROM content_meta WHERE key = 'pack_version'").get() as
      | { value: string }
      | undefined;

    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    return c.json({
      status: 'ok',
      dbReady: true,
      contentLoaded: lessons > 0 && questions > 0,
      packVersion: meta?.value ?? null,
      buildId: frontendBuildId,
      counts: { lessons, flashcards, questions },
    });
  });

  // Auth routes
  app.get('/api/auth/status', (c) => {
    const setupRequired = authEnabled ? needsPasswordSetup(db) : false;
    const authenticated = authEnabled ? validateSessionCookie(db, c) : true;
    return c.json({
      authEnabled,
      needsSetup: setupRequired,
      authenticated,
    });
  });

  app.post('/api/auth/setup', async (c) => {
    if (!authEnabled) return c.json({ error: 'Authentication is disabled' }, 400);
    if (!needsPasswordSetup(db)) {
      return c.json({ error: 'Password is already configured' }, 409);
    }
    const body = AuthSetupSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Password must be at least 8 characters' }, 400);

    setProfilePassword(db, body.data.password);
    createUserSession(db, c, trustProxy);
    return c.json({ ok: true, authenticated: true });
  });

  app.post('/api/auth/login', async (c) => {
    if (!authEnabled) return c.json({ ok: true, authenticated: true });
    if (needsPasswordSetup(db)) {
      return c.json({ error: 'Initial password setup required', needsSetup: true }, 400);
    }

    const clientKey = getClientKey(c, trustProxy);
    const limitCheck = rateLimiter.isBlocked(clientKey);
    if (limitCheck.blocked) {
      c.header('Retry-After', String(limitCheck.retryAfterSec));
      return c.json(
        { error: `Too many failed attempts. Try again in ${limitCheck.retryAfterSec}s.` },
        429,
      );
    }

    const body = AuthLoginSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Password is required' }, 400);

    if (!verifyProfilePassword(db, body.data.password)) {
      rateLimiter.recordFailure(clientKey);
      return c.json({ error: 'Invalid password' }, 401);
    }

    rateLimiter.reset(clientKey);
    createUserSession(db, c, trustProxy);
    return c.json({ ok: true, authenticated: true });
  });

  app.post('/api/auth/logout', (c) => {
    clearUserSession(db, c);
    return c.json({ ok: true });
  });

  app.post('/api/auth/change-password', async (c) => {
    if (!authEnabled) return c.json({ error: 'Authentication is disabled' }, 400);
    if (!validateSessionCookie(db, c)) return c.json({ error: 'Unauthorized' }, 401);
    const body = AuthChangePasswordSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid payload' }, 400);
    if (!verifyProfilePassword(db, body.data.currentPassword)) {
      return c.json({ error: 'Current password is incorrect' }, 401);
    }
    setProfilePassword(db, body.data.newPassword);
    return c.json({ ok: true });
  });

  // Dashboard
  app.get('/api/dashboard', (c) => {
    return c.json(getDailyMission(db));
  });

  // Domains & Lessons
  app.get('/api/domains', (c) => {
    const domains = db.prepare('SELECT * FROM domains ORDER BY id ASC').all() as Array<{
      id: number;
      code: string;
      name: string;
      weight_pct: number;
      description: string;
    }>;
    const subs = db.prepare('SELECT domain_id, code, name FROM subdomains ORDER BY id ASC').all() as Array<{
      domain_id: number;
      code: string;
      name: string;
    }>;
    const analytics = getMasteryAnalytics(db);
    const masteryMap = new Map(analytics.domains.map((d) => [d.domainId, d]));

    return c.json(
      domains.map((d) => ({
        id: d.id,
        code: d.code,
        name: d.name,
        weightPct: d.weight_pct,
        description: d.description,
        subdomains: subs.filter((s) => s.domain_id === d.id).map((s) => ({ code: s.code, name: s.name })),
        stats: masteryMap.get(d.id) ?? null,
      })),
    );
  });

  app.get('/api/lessons', (c) => {
    const domainParam = c.req.query('domain');
    const whereClause = domainParam ? 'WHERE l.domain_id = ?' : '';
    const args = domainParam ? [Number(domainParam)] : [];
    const rows = db
      .prepare(
        `SELECT l.id, l.slug, l.domain_id, l.subdomain_code, l.order_index, l.title, l.summary,
                l.estimated_minutes,
                COALESCE(lp.status, 'not_started') AS status,
                COALESCE(lp.bookmarked, 0) AS bookmarked,
                lp.completed_at, lp.last_viewed_at
         FROM lessons l
         LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id
         ${whereClause}
         ORDER BY l.domain_id ASC, l.order_index ASC`,
      )
      .all(...args) as Array<{
      id: number;
      slug: string;
      domain_id: number;
      subdomain_code: string;
      order_index: number;
      title: string;
      summary: string;
      estimated_minutes: number;
      status: string;
      bookmarked: number;
      completed_at: string | null;
      last_viewed_at: string | null;
    }>;

    const progressByLesson = getAllLessonFlashcardProgress(db);

    return c.json(
      rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        domainId: r.domain_id,
        subdomainCode: r.subdomain_code,
        orderIndex: r.order_index,
        title: r.title,
        summary: r.summary,
        estimatedMinutes: r.estimated_minutes,
        status: r.status,
        bookmarked: r.bookmarked === 1,
        completedAt: r.completed_at,
        lastViewedAt: r.last_viewed_at,
        flashcardProgress: progressByLesson.get(r.id) ?? {
          total: 0,
          reviewed: 0,
          learning: 0,
          retained: 0,
          pct: 0,
        },
      })),
    );
  });

  app.get('/api/lessons/:slug', (c) => {
    const slug = c.req.param('slug');
    const row = db
      .prepare(
        `SELECT l.*, d.name AS domain_name, d.code AS domain_code,
                COALESCE(lp.status, 'not_started') AS status,
                COALESCE(lp.notes_markdown, '') AS notes_markdown,
                COALESCE(lp.bookmarked, 0) AS bookmarked,
                lp.completed_at
         FROM lessons l
         JOIN domains d ON d.id = l.domain_id
         LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id
         WHERE l.slug = ?`,
      )
      .get(slug) as Record<string, unknown> | undefined;

    if (!row) return c.json({ error: 'Lesson not found' }, 404);

    const flashcards = db
      .prepare('SELECT id, slug, card_type, front, back, mnemonic_hint FROM flashcards WHERE lesson_id = ?')
      .all(Number(row.id)) as Array<{
      id: number;
      slug: string;
      card_type: string;
      front: string;
      back: string;
      mnemonic_hint: string | null;
    }>;

    const sampleQuestions = db
      .prepare(
        `SELECT id, slug, stem, options_json, correct_option, is_multi_select, explanation, difficulty_irt
         FROM questions WHERE lesson_id = ? LIMIT 5`,
      )
      .all(Number(row.id)) as Array<{
      id: number;
      slug: string;
      stem: string;
      options_json: string;
      correct_option: string;
      is_multi_select: number;
      explanation: string;
      difficulty_irt: number;
    }>;

    const orderedLessons = db
      .prepare('SELECT slug, title, domain_id FROM lessons ORDER BY domain_id ASC, order_index ASC')
      .all() as Array<{ slug: string; title: string; domain_id: number }>;
    const curIdx = orderedLessons.findIndex((l) => l.slug === slug);
    const prevRow = curIdx > 0 ? orderedLessons[curIdx - 1] : null;
    const nextRow = curIdx >= 0 && curIdx < orderedLessons.length - 1 ? orderedLessons[curIdx + 1] : null;
    const flashcardProgress = getLessonFlashcardProgress(db, Number(row.id));

    return c.json({
      id: row.id,
      slug: row.slug,
      domainId: row.domain_id,
      domainCode: row.domain_code,
      domainName: row.domain_name,
      subdomainCode: row.subdomain_code,
      orderIndex: row.order_index,
      title: row.title,
      summary: row.summary,
      bodyMarkdown: row.body_markdown,
      managerMindset: row.manager_mindset,
      examTraps: JSON.parse(String(row.exam_traps_json)) as string[],
      keyTakeaways: JSON.parse(String(row.key_takeaways_json)) as string[],
      estimatedMinutes: row.estimated_minutes,
      sourceChapters: JSON.parse(String(row.source_chapters_json)) as number[],
      status: row.status,
      notesMarkdown: row.notes_markdown,
      bookmarked: row.bookmarked === 1,
      completedAt: row.completed_at,
      flashcardProgress,
      prevLesson: prevRow
        ? { slug: prevRow.slug, title: prevRow.title, domainId: prevRow.domain_id }
        : null,
      nextLesson: nextRow
        ? { slug: nextRow.slug, title: nextRow.title, domainId: nextRow.domain_id }
        : null,
      flashcards: flashcards.map((f) => ({
        id: f.id,
        slug: f.slug,
        cardType: f.card_type,
        front: f.front,
        back: f.back,
        mnemonicHint: f.mnemonic_hint,
      })),
      checkQuestions: sampleQuestions.map((q) => ({
        id: q.id,
        slug: q.slug,
        stem: q.stem,
        options: JSON.parse(q.options_json) as Record<string, string>,
        correctOption: q.correct_option,
        isMultiSelect: q.is_multi_select === 1,
        explanation: q.explanation,
        difficultyIrt: q.difficulty_irt,
      })),
    });
  });

  app.patch('/api/lessons/:slug/progress', async (c) => {
    const slug = c.req.param('slug');
    const lesson = db
      .prepare('SELECT id, estimated_minutes FROM lessons WHERE slug = ?')
      .get(slug) as { id: number; estimated_minutes: number } | undefined;
    if (!lesson) return c.json({ error: 'Lesson not found' }, 404);

    const parsed = LessonProgressUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid progress update' }, 400);

    const existing = db
      .prepare('SELECT * FROM lesson_progress WHERE lesson_id = ?')
      .get(lesson.id) as
      | { status: string; notes_markdown: string; bookmarked: number; completed_at: string | null }
      | undefined;

    const now = new Date();
    const nowIso = now.toISOString();
    const today = getLocalDateStr(now);
    const nextStatus = parsed.data.status ?? existing?.status ?? 'in_progress';
    const nextNotes = parsed.data.notesMarkdown ?? existing?.notes_markdown ?? '';
    const nextBookmarked =
      parsed.data.bookmarked !== undefined ? (parsed.data.bookmarked ? 1 : 0) : existing?.bookmarked ?? 0;
    const isCompletedStage = nextStatus === 'reviewed' || nextStatus === 'mastered';
    const newlyCompleted = isCompletedStage && !existing?.completed_at;
    const completedAt = isCompletedStage ? existing?.completed_at ?? nowIso : existing?.completed_at ?? null;

    db.prepare(`
      INSERT INTO lesson_progress (lesson_id, status, notes_markdown, bookmarked, completed_at, last_viewed_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(lesson_id) DO UPDATE SET
        status = excluded.status,
        notes_markdown = excluded.notes_markdown,
        bookmarked = excluded.bookmarked,
        completed_at = excluded.completed_at,
        last_viewed_at = excluded.last_viewed_at
    `).run(lesson.id, nextStatus, nextNotes, nextBookmarked, completedAt, nowIso);

    if (newlyCompleted) {
      db.prepare(`
        INSERT INTO daily_activity (date, minutes_studied, lessons_completed)
        VALUES (?, ?, 1)
        ON CONFLICT(date) DO UPDATE SET
          minutes_studied = daily_activity.minutes_studied + excluded.minutes_studied,
          lessons_completed = daily_activity.lessons_completed + 1
      `).run(today, lesson.estimated_minutes);
    }

    let finalStatus = nextStatus;
    let autoPromoted = false;
    if (nextStatus === 'reviewed') {
      const promoted = evaluateLessonAutoMastery(db, lesson.id);
      if (promoted) {
        finalStatus = 'mastered';
        autoPromoted = true;
      }
    }

    return c.json({
      ok: true,
      status: finalStatus,
      autoPromoted,
      notesMarkdown: nextNotes,
      bookmarked: nextBookmarked === 1,
      completedAt,
      flashcardProgress: getLessonFlashcardProgress(db, lesson.id),
    });
  });

  // Flashcards & FSRS
  app.get('/api/flashcards/due', (c) => {
    const domainId = c.req.query('domain') ? Number(c.req.query('domain')) : undefined;
    const lessonSlug = c.req.query('lesson')?.trim() || undefined;
    const limit = c.req.query('limit') ? Math.min(100, Number(c.req.query('limit'))) : 25;
    const includeNew = c.req.query('includeNew') !== 'false';
    return c.json(getDueFlashcards(db, { domainId, lessonSlug, limit, includeNew }));
  });

  app.get('/api/flashcards/cram', (c) => {
    const domainId = c.req.query('domain') ? Number(c.req.query('domain')) : undefined;
    const lessonSlug = c.req.query('lesson')?.trim() || undefined;
    const limit = c.req.query('limit') ? Math.min(100, Number(c.req.query('limit'))) : 30;
    const clauses: string[] = [];
    const args: Array<string | number> = [];
    if (domainId) {
      clauses.push('f.domain_id = ?');
      args.push(domainId);
    }
    if (lessonSlug) {
      clauses.push('l.slug = ?');
      args.push(lessonSlug);
    }
    const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT f.id, f.slug, f.domain_id, f.subdomain_code, l.slug AS lesson_slug, l.title AS lesson_title,
                f.card_type, f.front, f.back, f.mnemonic_hint
         FROM flashcards f
         JOIN lessons l ON l.id = f.lesson_id
         ${whereClause}
         ORDER BY RANDOM()
         LIMIT ?`,
      )
      .all(...args, limit) as Array<{
      id: number;
      slug: string;
      domain_id: number;
      subdomain_code: string;
      lesson_slug: string;
      lesson_title: string;
      card_type: string;
      front: string;
      back: string;
      mnemonic_hint: string | null;
    }>;

    return c.json({
      items: rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        domainId: r.domain_id,
        subdomainCode: r.subdomain_code,
        lessonSlug: r.lesson_slug,
        lessonTitle: r.lesson_title,
        cardType: r.card_type,
        front: r.front,
        back: r.back,
        mnemonicHint: r.mnemonic_hint,
        isNew: false,
        fsrsState: null,
        previews: getPreviewIntervals(db, 'flashcard', r.id),
      })),
    });
  });

  app.post('/api/flashcards/:id/review', async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid flashcard id' }, 400);

    const body = FlashcardReviewSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid review payload' }, 400);

    const table = body.data.entityType === 'question' ? 'questions' : 'flashcards';
    const exists = db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id);
    if (!exists) return c.json({ error: 'Item not found' }, 404);

    const outcome = recordFsrsReview(
      db,
      body.data.entityType,
      id,
      body.data.rating,
      body.data.responseMs ?? 0,
    );
    return c.json({ ok: true, ...outcome });
  });

  app.get('/api/remediation/due', (c) => {
    const nowIso = new Date().toISOString();
    const rows = db
      .prepare(
        `SELECT q.id, q.slug, q.domain_id, q.subdomain_code, q.stem, q.options_json,
                q.correct_option, q.is_multi_select, q.explanation, s.due, s.reps, s.lapses
         FROM fsrs_states s
         JOIN questions q ON q.id = s.entity_id
         WHERE s.entity_type = 'question' AND s.due <= ?
         ORDER BY s.due ASC
         LIMIT 25`,
      )
      .all(nowIso) as Array<Record<string, unknown>>;

    return c.json({
      items: rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        domainId: r.domain_id,
        subdomainCode: r.subdomain_code,
        stem: r.stem,
        options: JSON.parse(String(r.options_json)) as Record<string, string>,
        correctOption: r.correct_option,
        isMultiSelect: r.is_multi_select === 1,
        explanation: r.explanation,
        previews: getPreviewIntervals(db, 'question', Number(r.id)),
      })),
    });
  });

  // Exams & CAT Simulator
  app.get('/api/exams', (c) => {
    const rows = db
      .prepare(
        `SELECT id, mode, domain_filter, status, started_at, completed_at,
                time_limit_sec, theta_estimate, theta_se, scaled_score, passed,
                question_count, target_count
         FROM exam_sessions
         ORDER BY started_at DESC
         LIMIT 30`,
      )
      .all() as Array<Record<string, unknown>>;

    return c.json(
      rows.map((r) => ({
        id: r.id,
        mode: r.mode,
        domainFilter: r.domain_filter,
        status: r.status,
        startedAt: r.started_at,
        completedAt: r.completed_at,
        timeLimitSec: r.time_limit_sec,
        thetaEstimate: r.theta_estimate,
        thetaSe: r.theta_se,
        scaledScore: r.scaled_score,
        passed: r.passed === null ? null : r.passed === 1,
        questionCount: r.question_count,
        targetCount: r.target_count,
      })),
    );
  });

  app.post('/api/exams/start', async (c) => {
    const body = ExamStartSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid exam configuration' }, 400);
    if (body.data.mode === 'domain' && !body.data.domainId) {
      return c.json({ error: 'domainId is required for domain mode' }, 400);
    }

    const started = startExamSession(db, body.data);
    return c.json(started, 201);
  });

  app.get('/api/exams/:id', (c) => {
    const sessionId = c.req.param('id');
    const session = db
      .prepare('SELECT * FROM exam_sessions WHERE id = ?')
      .get(sessionId) as Record<string, unknown> | undefined;
    if (!session) return c.json({ error: 'Exam session not found' }, 404);

    const answerRows = db
      .prepare(
        `SELECT ea.*, q.slug, q.source, q.section, q.domain_id, q.subdomain_code,
                l.slug AS lesson_slug, q.stem, q.options_json, q.correct_option,
                q.is_multi_select, q.explanation, q.difficulty_irt, q.mindset_tag
         FROM exam_answers ea
         JOIN questions q ON q.id = ea.question_id
         JOIN lessons l ON l.id = q.lesson_id
         WHERE ea.session_id = ?
         ORDER BY ea.order_num ASC`,
      )
      .all(sessionId) as Array<Record<string, unknown>>;

    const isCompleted = session.status === 'completed';

    let currentQuestion = null;
    if (!isCompleted) {
      if (session.mode === 'cat') {
        currentQuestion = selectNextCatQuestion(db, sessionId, Number(session.theta_estimate));
      } else {
        const qIds = JSON.parse(String(session.question_ids_json)) as number[];
        const answeredIds = new Set(answerRows.map((a) => Number(a.question_id)));
        const nextId = qIds.find((id) => !answeredIds.has(id));
        if (nextId) currentQuestion = getQuestionById(db, nextId);
      }
    }

    const reviewItems: QuestionReviewDTO[] = answerRows.map((a) => ({
      id: Number(a.question_id),
      slug: String(a.slug),
      source: String(a.source),
      section: String(a.section),
      domainId: Number(a.domain_id),
      subdomainCode: String(a.subdomain_code),
      lessonSlug: String(a.lesson_slug),
      stem: String(a.stem),
      options: JSON.parse(String(a.options_json)) as Record<string, string>,
      isMultiSelect: a.is_multi_select === 1,
      difficultyIrt: Number(a.difficulty_irt),
      mindsetTag: String(a.mindset_tag),
      correctOption: isCompleted || (session.mode !== 'cat' && session.mode !== 'weekly')
        ? String(a.correct_option)
        : '',
      explanation: isCompleted || (session.mode !== 'cat' && session.mode !== 'weekly')
        ? String(a.explanation)
        : '',
      selectedOption: String(a.selected_option),
      isCorrect: a.is_correct === 1,
      flagged: a.flagged === 1,
      eliminatedOptions: JSON.parse(String(a.eliminated_json)) as string[],
      timeSpentSec: Number(a.time_spent_sec),
    }));

    return c.json({
      id: session.id,
      mode: session.mode,
      domainFilter: session.domain_filter,
      status: session.status,
      startedAt: session.started_at,
      completedAt: session.completed_at,
      timeLimitSec: session.time_limit_sec,
      thetaEstimate: session.theta_estimate,
      thetaSe: session.theta_se,
      scaledScore: session.scaled_score,
      passed: session.passed === null ? null : session.passed === 1,
      questionCount: session.question_count,
      targetCount: session.target_count,
      currentQuestion,
      answers: reviewItems,
    });
  });

  app.post('/api/exams/:id/answer', async (c) => {
    const sessionId = c.req.param('id');
    const body = ExamAnswerSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid exam answer payload' }, 400);

    const res = submitExamAnswer(db, sessionId, body.data);
    if ('error' in res) {
      return c.json({ error: res.error }, res.status);
    }
    return c.json(res);
  });

  app.post('/api/exams/:id/finish', (c) => {
    const sessionId = c.req.param('id');
    const res = finishExamSession(db, sessionId);
    if (!res) return c.json({ error: 'Exam session not found' }, 404);
    return c.json(res);
  });

  app.post('/api/exams/:id/remediate', (c) => {
    const sessionId = c.req.param('id');
    const missed = db
      .prepare('SELECT question_id FROM exam_answers WHERE session_id = ? AND (is_correct = 0 OR flagged = 1)')
      .all(sessionId) as Array<{ question_id: number }>;
    for (const row of missed) {
      enqueueMissedQuestion(db, row.question_id);
    }
    return c.json({ ok: true, enqueuedCount: missed.length });
  });

  // Analytics
  app.get('/api/analytics/overview', (c) => {
    return c.json(getMasteryAnalytics(db));
  });

  app.get('/api/analytics/weekly', (c) => {
    return c.json(getWeeklyDigest(db));
  });

  // Global FTS5 Search
  app.get('/api/search', (c) => {
    const rawQ = c.req.query('q') ?? '';
    const domainParam = c.req.query('domain');
    const ftsQuery = sanitizeFtsQuery(rawQ);
    if (!ftsQuery) return c.json({ results: [] });

    const domainFilter = domainParam ? 'AND domain_id = ?' : '';
    const args = domainParam ? [ftsQuery, Number(domainParam)] : [ftsQuery];

    const rows = db
      .prepare(
        `SELECT entity_type, entity_id, domain_id, slug, title,
                snippet(content_fts, 5, '<mark>', '</mark>', '...', 18) AS excerpt
         FROM content_fts
         WHERE content_fts MATCH ? ${domainFilter}
         ORDER BY bm25(content_fts)
         LIMIT 25`,
      )
      .all(...args) as Array<{
      entity_type: string;
      entity_id: number;
      domain_id: number;
      slug: string;
      title: string;
      excerpt: string;
    }>;

    return c.json({
      results: rows.map((r) => ({
        entityType: r.entity_type,
        entityId: r.entity_id,
        domainId: r.domain_id,
        slug: r.slug,
        title: r.title,
        excerpt: r.excerpt,
      })),
    });
  });

  // Optional Gemini AI Tutor
  app.get('/api/tutor/status', (c) => {
    return c.json(getTutorStatus(db, appSecret));
  });

  app.post('/api/tutor/ask', async (c) => {
    const body = TutorAskSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid tutor request' }, 400);

    try {
      const reply = await askGeminiTutor(db, appSecret, body.data);
      return c.json(reply);
    } catch (err) {
      if (err instanceof Error && err.message === 'TUTOR_DISABLED') {
        return c.json({ error: 'AI Tutor is not configured. Add a Gemini API key in Settings.' }, 503);
      }
      if (err instanceof Error && err.message === 'TUTOR_TIMEOUT') {
        return c.json({ error: 'AI Tutor timed out — please try asking again.' }, 504);
      }
      const message = err instanceof Error ? err.message : 'Gemini request failed';
      return c.json({ error: message }, 502);
    }
  });

  // Settings & Admin
  app.get('/api/settings', (c) => {
    const row = db
      .prepare(
        'SELECT target_exam_date, daily_minutes_goal, daily_cards_goal, weekly_exam_day, fsrs_retention, updated_at FROM study_profile WHERE id = 1',
      )
      .get() as Record<string, unknown>;
    const metaRows = db.prepare('SELECT key, value FROM content_meta').all() as Array<{
      key: string;
      value: string;
    }>;
    const meta = Object.fromEntries(metaRows.map((m) => [m.key, m.value]));

    return c.json({
      targetExamDate: row.target_exam_date,
      dailyMinutesGoal: row.daily_minutes_goal,
      dailyCardsGoal: row.daily_cards_goal ?? 25,
      weeklyExamDay: row.weekly_exam_day,
      fsrsRetention: row.fsrs_retention,
      updatedAt: row.updated_at,
      tutor: getTutorStatus(db, appSecret),
      feedback: {
        agentToken: getAgentTokenStatus(db),
        github: getGithubSyncStatus(db, appSecret),
      },
      contentMeta: meta,
    });
  });

  app.patch('/api/settings', async (c) => {
    const body = StudyProfileUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid settings update' }, 400);

    const existing = db
      .prepare('SELECT * FROM study_profile WHERE id = 1')
      .get() as Record<string, unknown>;

    const targetExamDate =
      body.data.targetExamDate !== undefined ? body.data.targetExamDate : existing.target_exam_date;
    const dailyMinutesGoal =
      body.data.dailyMinutesGoal ?? Number(existing.daily_minutes_goal);
    const dailyCardsGoal =
      body.data.dailyCardsGoal ?? Number(existing.daily_cards_goal ?? 25);
    const weeklyExamDay = body.data.weeklyExamDay ?? Number(existing.weekly_exam_day);
    const fsrsRetention = body.data.fsrsRetention ?? Number(existing.fsrs_retention);
    const nowIso = new Date().toISOString();

    db.prepare(
      `UPDATE study_profile
       SET target_exam_date = ?, daily_minutes_goal = ?, daily_cards_goal = ?, weekly_exam_day = ?, fsrs_retention = ?, updated_at = ?
       WHERE id = 1`,
    ).run(
      targetExamDate as string | null,
      dailyMinutesGoal,
      dailyCardsGoal,
      weeklyExamDay,
      fsrsRetention,
      nowIso,
    );

    return c.json({
      ok: true,
      targetExamDate,
      dailyMinutesGoal,
      dailyCardsGoal,
      weeklyExamDay,
      fsrsRetention,
    });
  });

  app.put('/api/settings/tutor-key', async (c) => {
    const body = TutorKeyUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Valid Gemini API key required' }, 400);
    saveSettingsTutorKey(db, appSecret, body.data.apiKey);
    return c.json({ ok: true, tutor: getTutorStatus(db, appSecret) });
  });

  app.delete('/api/settings/tutor-key', (c) => {
    clearSettingsTutorKey(db);
    return c.json({ ok: true, tutor: getTutorStatus(db, appSecret) });
  });

  app.put('/api/settings/tutor-model', async (c) => {
    const current = getTutorStatus(db, appSecret);
    if (current.modelSource === 'env') {
      return c.json(
        { error: 'Tutor model is managed by GEMINI_MODEL environment variable.' },
        409,
      );
    }
    const body = TutorModelUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid Gemini tutor model' }, 400);
    saveSettingsTutorModel(db, body.data.model);
    return c.json({ ok: true, tutor: getTutorStatus(db, appSecret) });
  });

  // Feedback Settings (session-cookie protected)
  app.post('/api/settings/feedback/agent-token', (c) => {
    const current = getAgentTokenStatus(db);
    if (current.source === 'env') {
      return c.json(
        { error: 'Agent API token is managed by AGENT_API_TOKEN environment variable.' },
        409,
      );
    }
    const generated = generateAgentToken(db);
    return c.json({
      ok: true,
      token: generated.token,
      agentToken: getAgentTokenStatus(db),
    });
  });

  app.delete('/api/settings/feedback/agent-token', (c) => {
    const current = getAgentTokenStatus(db);
    if (current.source === 'env') {
      return c.json(
        { error: 'Agent API token is managed by AGENT_API_TOKEN environment variable.' },
        409,
      );
    }
    revokeAgentToken(db);
    return c.json({ ok: true, agentToken: getAgentTokenStatus(db) });
  });

  app.put('/api/settings/feedback/github', async (c) => {
    const current = getGithubSyncStatus(db, appSecret);
    if (current.source === 'env') {
      return c.json(
        { error: 'GitHub sync is managed by GITHUB_TOKEN / GITHUB_REPO environment variables.' },
        409,
      );
    }
    const body = FeedbackGithubConfigUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid GitHub sync configuration' }, 400);

    saveGithubConfig(db, appSecret, body.data);
    return c.json({ ok: true, github: getGithubSyncStatus(db, appSecret) });
  });

  app.delete('/api/settings/feedback/github', (c) => {
    const current = getGithubSyncStatus(db, appSecret);
    if (current.source === 'env') {
      return c.json(
        { error: 'GitHub sync is managed by GITHUB_TOKEN / GITHUB_REPO environment variables.' },
        409,
      );
    }
    clearGithubConfig(db);
    return c.json({ ok: true, github: getGithubSyncStatus(db, appSecret) });
  });

  // Feedback Capture & Retrieval (session cookie OR scoped Agent Bearer token)
  app.get('/api/feedback', (c) => {
    const status = c.req.query('status');
    const category = c.req.query('category');
    const limitRaw = c.req.query('limit');
    const limit = limitRaw ? Number(limitRaw) : undefined;
    return c.json(listFeedbackItems(db, { status, category, limit }));
  });

  app.post('/api/feedback', async (c) => {
    const body = FeedbackCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid feedback submission' }, 400);

    try {
      const res = await createFeedbackItem(db, dataDir, appSecret, body.data);
      return c.json({ ok: true, ...res }, 201);
    } catch (err) {
      if (err instanceof FeedbackInputError) {
        return c.json({ error: err.message }, err.status);
      }
      throw err;
    }
  });

  app.get('/api/feedback/:id', (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid feedback id' }, 400);
    const item = getFeedbackItemById(db, id);
    if (!item) return c.json({ error: 'Feedback not found' }, 404);
    return c.json({ item });
  });

  app.get('/api/feedback/:id/attachment', (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid feedback id' }, 400);
    const attachment = getFeedbackAttachmentPath(db, dataDir, id);
    if (!attachment) return c.json({ error: 'Attachment not found' }, 404);

    const bytes = new Uint8Array(fs.readFileSync(attachment.filePath));
    c.header('Content-Type', attachment.mimeType);
    c.header('Cache-Control', 'private, max-age=300');
    return c.body(bytes);
  });

  app.patch('/api/feedback/:id', async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid feedback id' }, 400);
    const body = FeedbackUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid feedback update' }, 400);

    const updated = await updateFeedbackItem(db, appSecret, id, body.data);
    if (!updated) return c.json({ error: 'Feedback not found' }, 404);
    return c.json({ ok: true, ...updated });
  });

  app.delete('/api/feedback/:id', (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid feedback id' }, 400);
    const deleted = deleteFeedbackItem(db, dataDir, id);
    if (!deleted) return c.json({ error: 'Feedback not found' }, 404);
    return c.json({ ok: true });
  });

  app.post('/api/feedback/:id/sync-github', async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Invalid feedback id' }, 400);
    const item = getFeedbackItemById(db, id);
    if (!item) return c.json({ error: 'Feedback not found' }, 404);
    const githubSync = await syncFeedbackToGithub(db, appSecret, item);
    if (!githubSync.synced) {
      return c.json(
        { error: githubSync.error ?? 'GitHub mirror is not enabled or configured' },
        400,
      );
    }
    return c.json({ ok: true, item: getFeedbackItemById(db, id), githubSync });
  });

  app.post('/api/admin/import', async (c) => {
    const raw = await c.req.json().catch(() => null);
    if (!raw) return c.json({ error: 'Invalid JSON payload' }, 400);
    try {
      const summary = importContentPack(db, raw, sha256Hex(JSON.stringify(raw)));
      return c.json({ ok: true, summary });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Content pack validation failed';
      return c.json({ error: msg }, 400);
    }
  });

  app.post('/api/admin/backup', (c) => {
    const backup = createBackup(db, backupDir);
    return c.json({ ok: true, filename: backup.filename, sizeBytes: backup.sizeBytes });
  });

  app.get('/api/admin/backup/latest', (c) => {
    let latest = getLatestBackupPath(backupDir);
    if (!latest) {
      latest = createBackup(db, backupDir).path;
    }
    const bytes = fs.readFileSync(latest);
    c.header('Content-Type', 'application/octet-stream');
    c.header('Content-Disposition', `attachment; filename="${path.basename(latest)}"`);
    return c.body(bytes);
  });

  // Static PWA serving (when built web/dist exists)
  if (opts.staticDir && fs.existsSync(opts.staticDir)) {
    app.use('/*', async (c, next) => {
      if (c.req.path.startsWith('/api/')) {
        await next();
        return;
      }
      await next();
      if (/^\/assets\//.test(c.req.path)) {
        c.header('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (
        c.req.path === '/' ||
        /^\/(index\.html|sw\.js|registerSW\.js|manifest\.webmanifest|workbox-[^/]+\.js)$/i.test(
          c.req.path,
        )
      ) {
        c.header('Cache-Control', 'no-cache, no-store, must-revalidate');
        c.header('Pragma', 'no-cache');
        c.header('Expires', '0');
      }
    });
    app.use('/*', serveStatic({ root: opts.staticDir }));
    app.get('*', (c) => {
      if (c.req.path.startsWith('/api/')) {
        return c.json({ error: 'Not found' }, 404);
      }
      if (/\.(png|jpg|jpeg|webp|svg|ico|webmanifest|js|css|map|woff2?)$/i.test(c.req.path)) {
        return c.text('Not found', 404);
      }
      const indexPath = path.join(opts.staticDir!, 'index.html');
      if (fs.existsSync(indexPath)) {
        c.header('Cache-Control', 'no-cache, no-store, must-revalidate');
        c.header('Pragma', 'no-cache');
        c.header('Expires', '0');
        return c.html(fs.readFileSync(indexPath, 'utf8'));
      }
      return c.text('Frontend build missing', 404);
    });
  }

  return app;
}
