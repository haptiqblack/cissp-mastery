import type { DatabaseSync } from 'node:sqlite';
import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs';
import { getLocalDateStr } from '../lib/date.js';

export type FsrsEntityType = 'flashcard' | 'question';

export interface FsrsRow {
  entity_type: FsrsEntityType;
  entity_id: number;
  state: number;
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  learning_steps: number;
  last_review: string | null;
}

function getRetentionTarget(db: DatabaseSync): number {
  const row = db.prepare('SELECT fsrs_retention FROM study_profile WHERE id = 1').get() as
    | { fsrs_retention: number }
    | undefined;
  return row?.fsrs_retention ?? 0.9;
}

function getDailyCardProgress(db: DatabaseSync, todayStr: string): { todayReviewed: number; dailyCardsGoal: number } {
  const actRow = db
    .prepare('SELECT cards_reviewed FROM daily_activity WHERE date = ?')
    .get(todayStr) as { cards_reviewed: number } | undefined;
  const profRow = db
    .prepare('SELECT daily_cards_goal FROM study_profile WHERE id = 1')
    .get() as { daily_cards_goal: number } | undefined;
  return {
    todayReviewed: actRow?.cards_reviewed ?? 0,
    dailyCardsGoal: profRow?.daily_cards_goal ?? 25,
  };
}

function makeScheduler(retention: number, enableFuzz = false) {
  return fsrs(
    generatorParameters({
      request_retention: retention,
      enable_fuzz: enableFuzz,
      learning_steps: ['1m'],
      relearning_steps: ['5m'],
    }),
  );
}

function rowToCard(row: FsrsRow | undefined, now: Date): Card {
  if (!row) return createEmptyCard(now);
  return {
    due: new Date(row.due),
    stability: row.stability,
    difficulty: row.difficulty,
    scheduled_days: row.scheduled_days,
    reps: row.reps,
    lapses: row.lapses,
    learning_steps: row.learning_steps ?? 0,
    state: row.state as State,
    last_review: row.last_review ? new Date(row.last_review) : undefined,
  };
}

export function formatIntervalLabel(from: Date, to: Date): string {
  const diffMs = Math.max(0, to.getTime() - from.getTime());
  const mins = Math.round(diffMs / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(diffMs / 86_400_000);
  if (days < 30) return `${days}d`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}mo`;
  return `${(days / 365).toFixed(1)}y`;
}

export function getPreviewIntervals(
  db: DatabaseSync,
  entityType: FsrsEntityType,
  entityId: number,
  now = new Date(),
): Record<'1' | '2' | '3' | '4', string> {
  const row = db
    .prepare('SELECT * FROM fsrs_states WHERE entity_type = ? AND entity_id = ?')
    .get(entityType, entityId) as FsrsRow | undefined;
  const scheduler = makeScheduler(getRetentionTarget(db), false);
  const card = rowToCard(row, now);
  const outcomes = scheduler.repeat(card, now);

  return {
    '1': formatIntervalLabel(now, outcomes[Rating.Again].card.due),
    '2': formatIntervalLabel(now, outcomes[Rating.Hard].card.due),
    '3': formatIntervalLabel(now, outcomes[Rating.Good].card.due),
    '4': formatIntervalLabel(now, outcomes[Rating.Easy].card.due),
  };
}

export interface LessonFlashcardProgress {
  total: number;
  reviewed: number;
  learning: number;
  retained: number;
  pct: number;
}

function buildLessonProgress(
  total: number,
  fsrsRows: FsrsRow[],
  now: Date,
): LessonFlashcardProgress {
  let reviewed = 0;
  let learning = 0;
  let retained = 0;
  for (const row of fsrsRows) {
    if (row.reps >= 1) reviewed += 1;
    if (row.state === State.Review && getCardRetrievability(row, now) >= 0.85) {
      retained += 1;
    } else if (row.state === State.Learning && row.stability >= 2.0) {
      learning += 1;
    }
  }
  return {
    total,
    reviewed,
    learning,
    retained,
    pct: total > 0 ? Math.round((retained / total) * 100) : 0,
  };
}

export function getLessonFlashcardProgress(
  db: DatabaseSync,
  lessonId: number,
  now = new Date(),
): LessonFlashcardProgress {
  const total = (
    db.prepare('SELECT COUNT(*) AS cnt FROM flashcards WHERE lesson_id = ?').get(lessonId) as {
      cnt: number;
    }
  ).cnt;
  const fsrsRows = db
    .prepare(
      `SELECT s.*
       FROM fsrs_states s
       JOIN flashcards f ON f.id = s.entity_id
       WHERE s.entity_type = 'flashcard' AND f.lesson_id = ?`,
    )
    .all(lessonId) as unknown as FsrsRow[];
  return buildLessonProgress(total, fsrsRows, now);
}

export function getAllLessonFlashcardProgress(
  db: DatabaseSync,
  now = new Date(),
): Map<number, LessonFlashcardProgress> {
  const totals = db
    .prepare('SELECT lesson_id, COUNT(*) AS cnt FROM flashcards GROUP BY lesson_id')
    .all() as Array<{ lesson_id: number; cnt: number }>;
  const stateRows = db
    .prepare(
      `SELECT f.lesson_id, s.*
       FROM fsrs_states s
       JOIN flashcards f ON f.id = s.entity_id
       WHERE s.entity_type = 'flashcard'`,
    )
    .all() as unknown as Array<FsrsRow & { lesson_id: number }>;

  const rowsByLesson = new Map<number, FsrsRow[]>();
  for (const r of stateRows) {
    const arr = rowsByLesson.get(r.lesson_id);
    if (arr) arr.push(r);
    else rowsByLesson.set(r.lesson_id, [r]);
  }

  const out = new Map<number, LessonFlashcardProgress>();
  for (const t of totals) {
    out.set(t.lesson_id, buildLessonProgress(t.cnt, rowsByLesson.get(t.lesson_id) ?? [], now));
  }
  return out;
}

export function evaluateLessonAutoMastery(
  db: DatabaseSync,
  lessonId: number,
  now = new Date(),
): { slug: string; title: string } | null {
  const lp = db
    .prepare(
      `SELECT lp.status, l.slug, l.title
       FROM lesson_progress lp
       JOIN lessons l ON l.id = lp.lesson_id
       WHERE lp.lesson_id = ?`,
    )
    .get(lessonId) as { status: string; slug: string; title: string } | undefined;

  if (!lp || lp.status !== 'reviewed') return null;

  const progress = getLessonFlashcardProgress(db, lessonId, now);
  if (progress.total <= 0 || progress.retained / progress.total < 0.8) {
    return null;
  }

  const nowIso = now.toISOString();
  db.prepare(
    `UPDATE lesson_progress
     SET status = 'mastered',
         completed_at = COALESCE(completed_at, ?),
         last_viewed_at = ?
     WHERE lesson_id = ?`,
  ).run(nowIso, nowIso, lessonId);

  return { slug: lp.slug, title: lp.title };
}

export function recordFsrsReview(
  db: DatabaseSync,
  entityType: FsrsEntityType,
  entityId: number,
  rating: 1 | 2 | 3 | 4,
  responseMs = 0,
  now = new Date(),
): {
  nextDue: string;
  intervalLabel: string;
  state: number;
  reps: number;
  lapses: number;
  dueInMs: number;
  previews: Record<'1' | '2' | '3' | '4', string>;
  todayReviewed: number;
  dailyCardsGoal: number;
  lessonPromoted: { slug: string; title: string } | null;
} {
  const row = db
    .prepare('SELECT * FROM fsrs_states WHERE entity_type = ? AND entity_id = ?')
    .get(entityType, entityId) as FsrsRow | undefined;

  const scheduler = makeScheduler(getRetentionTarget(db), true);
  const card = rowToCard(row, now);
  const grade = rating as Grade;
  const result = scheduler.repeat(card, now)[grade];
  const updated = result.card;

  const prevReviewMs = row?.last_review ? Date.parse(row.last_review) : now.getTime();
  const elapsedDays = Math.max(0, Math.floor((now.getTime() - prevReviewMs) / 86_400_000));
  const dueIso = updated.due.toISOString();
  const nowIso = now.toISOString();
  const today = getLocalDateStr(now);

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO fsrs_states (
        entity_type, entity_id, state, due, stability, difficulty,
        elapsed_days, scheduled_days, reps, lapses, learning_steps, last_review
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(entity_type, entity_id) DO UPDATE SET
        state = excluded.state,
        due = excluded.due,
        stability = excluded.stability,
        difficulty = excluded.difficulty,
        elapsed_days = excluded.elapsed_days,
        scheduled_days = excluded.scheduled_days,
        reps = excluded.reps,
        lapses = excluded.lapses,
        learning_steps = excluded.learning_steps,
        last_review = excluded.last_review
    `).run(
      entityType,
      entityId,
      updated.state,
      dueIso,
      updated.stability,
      updated.difficulty,
      elapsedDays,
      updated.scheduled_days,
      updated.reps,
      updated.lapses,
      updated.learning_steps ?? 0,
      nowIso,
    );

    db.prepare(
      'INSERT INTO review_logs (entity_type, entity_id, rating, response_ms, reviewed_at) VALUES (?, ?, ?, ?, ?)',
    ).run(entityType, entityId, rating, responseMs, nowIso);

    const minsIncrement = Math.max(1, Math.round(Math.min(responseMs, 180_000) / 60_000));
    db.prepare(`
      INSERT INTO daily_activity (date, minutes_studied, cards_reviewed)
      VALUES (?, ?, 1)
      ON CONFLICT(date) DO UPDATE SET
        minutes_studied = daily_activity.minutes_studied + excluded.minutes_studied,
        cards_reviewed = daily_activity.cards_reviewed + 1
    `).run(today, entityType === 'flashcard' ? minsIncrement : 0);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  let lessonPromoted: { slug: string; title: string } | null = null;
  if (entityType === 'flashcard') {
    const fcRow = db.prepare('SELECT lesson_id FROM flashcards WHERE id = ?').get(entityId) as
      | { lesson_id: number }
      | undefined;
    if (fcRow) {
      lessonPromoted = evaluateLessonAutoMastery(db, fcRow.lesson_id, now);
    }
  }

  const progress = getDailyCardProgress(db, today);
  return {
    nextDue: dueIso,
    intervalLabel: formatIntervalLabel(now, updated.due),
    state: updated.state,
    reps: updated.reps,
    lapses: updated.lapses,
    dueInMs: Math.max(0, updated.due.getTime() - now.getTime()),
    previews: getPreviewIntervals(db, entityType, entityId, now),
    todayReviewed: progress.todayReviewed,
    dailyCardsGoal: progress.dailyCardsGoal,
    lessonPromoted,
  };
}

export function enqueueMissedQuestion(db: DatabaseSync, questionId: number, now = new Date()): void {
  const card = createEmptyCard(now);
  const dueIso = now.toISOString();
  db.prepare(`
    INSERT INTO fsrs_states (
      entity_type, entity_id, state, due, stability, difficulty,
      elapsed_days, scheduled_days, reps, lapses, learning_steps, last_review
    )
    VALUES ('question', ?, ?, ?, ?, ?, 0, 0, 0, 1, 0, NULL)
    ON CONFLICT(entity_type, entity_id) DO UPDATE SET
      due = excluded.due,
      state = excluded.state,
      lapses = fsrs_states.lapses + 1
  `).run(questionId, State.Relearning, dueIso, card.stability, card.difficulty);
}

export interface FlashcardStudyItem {
  id: number;
  slug: string;
  domainId: number;
  subdomainCode: string;
  lessonSlug: string;
  lessonTitle: string;
  cardType: string;
  front: string;
  back: string;
  mnemonicHint: string | null;
  isNew: boolean;
  fsrsState: {
    state: number;
    reps: number;
    lapses: number;
    due: string | null;
  } | null;
  previews: Record<'1' | '2' | '3' | '4', string>;
}

export function getDueFlashcards(
  db: DatabaseSync,
  opts: { domainId?: number; lessonSlug?: string; limit?: number; includeNew?: boolean; now?: Date },
): {
  items: FlashcardStudyItem[];
  dueTotal: number;
  newTotal: number;
  todayReviewed: number;
  dailyCardsGoal: number;
} {
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const limit = opts.limit ?? 25;
  const includeNew = opts.includeNew ?? true;
  const filterClauses: string[] = [];
  const filterArgs: Array<string | number> = [];
  if (opts.domainId) {
    filterClauses.push('f.domain_id = ?');
    filterArgs.push(opts.domainId);
  }
  if (opts.lessonSlug) {
    filterClauses.push('l.slug = ?');
    filterArgs.push(opts.lessonSlug);
  }
  const extraClause = filterClauses.length > 0 ? `AND ${filterClauses.join(' AND ')}` : '';

  const dueCountRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM fsrs_states s
       JOIN flashcards f ON f.id = s.entity_id
       JOIN lessons l ON l.id = f.lesson_id
       WHERE s.entity_type = 'flashcard' AND s.due <= ? ${extraClause}`,
    )
    .get(nowIso, ...filterArgs) as { cnt: number };

  const newCountRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM flashcards f
       JOIN lessons l ON l.id = f.lesson_id
       LEFT JOIN fsrs_states s ON s.entity_type = 'flashcard' AND s.entity_id = f.id
       WHERE s.entity_id IS NULL ${extraClause}`,
    )
    .get(...filterArgs) as { cnt: number };

  const dueRows = db
    .prepare(
      `SELECT f.id, f.slug, f.domain_id, f.subdomain_code, l.slug AS lesson_slug, l.title AS lesson_title,
              f.card_type, f.front, f.back, f.mnemonic_hint,
              s.state, s.reps, s.lapses, s.due
       FROM fsrs_states s
       JOIN flashcards f ON f.id = s.entity_id
       JOIN lessons l ON l.id = f.lesson_id
       WHERE s.entity_type = 'flashcard' AND s.due <= ? ${extraClause}
       ORDER BY CASE WHEN s.state IN (1, 3) THEN 0 ELSE 1 END ASC, s.due ASC
       LIMIT ?`,
    )
    .all(nowIso, ...filterArgs, limit) as Array<{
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
    state: number;
    reps: number;
    lapses: number;
    due: string;
  }>;

  const remaining = Math.max(0, limit - dueRows.length);
  const newRows =
    includeNew && remaining > 0
      ? (db
          .prepare(
            `SELECT f.id, f.slug, f.domain_id, f.subdomain_code, l.slug AS lesson_slug, l.title AS lesson_title,
                    f.card_type, f.front, f.back, f.mnemonic_hint,
                    CASE WHEN lp.status IN ('in_progress', 'reviewed', 'mastered') THEN 0 ELSE 1 END AS priority_bucket
             FROM flashcards f
             JOIN lessons l ON l.id = f.lesson_id
             LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id
             LEFT JOIN fsrs_states s ON s.entity_type = 'flashcard' AND s.entity_id = f.id
             WHERE s.entity_id IS NULL ${extraClause}
             ORDER BY priority_bucket ASC, l.domain_id ASC, l.order_index ASC, f.id ASC
             LIMIT ?`,
          )
          .all(...filterArgs, remaining) as Array<{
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
        }>)
      : [];

  const items: FlashcardStudyItem[] = [
    ...dueRows.map((r) => ({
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
      fsrsState: { state: r.state, reps: r.reps, lapses: r.lapses, due: r.due },
      previews: getPreviewIntervals(db, 'flashcard', r.id, now),
    })),
    ...newRows.map((r) => ({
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
      isNew: true,
      fsrsState: null,
      previews: getPreviewIntervals(db, 'flashcard', r.id, now),
    })),
  ];

  const progress = getDailyCardProgress(db, getLocalDateStr(now));
  return {
    items,
    dueTotal: dueCountRow.cnt,
    newTotal: newCountRow.cnt,
    todayReviewed: progress.todayReviewed,
    dailyCardsGoal: progress.dailyCardsGoal,
  };
}

export function getCardRetrievability(row: FsrsRow, now = new Date()): number {
  if (row.reps === 0 || row.stability <= 0 || !row.last_review) return 0;
  const elapsedDays = Math.max(0, (now.getTime() - Date.parse(row.last_review)) / 86_400_000);
  // FSRS-5 power forgetting curve: R(t, S) = (1 + (19/81) * t / S)^(-0.5)
  const factor = 19 / 81;
  const r = Math.pow(1 + (factor * elapsedDays) / row.stability, -0.5);
  return Math.max(0, Math.min(1, r));
}
