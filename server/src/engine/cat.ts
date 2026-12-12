import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  CAT_MAX_QUESTIONS,
  CAT_MIN_QUESTIONS,
  CAT_PASS_THETA,
  CAT_TIME_LIMIT_SEC,
  CISSP_DOMAINS,
} from '@cissp/shared';
import { getLocalDateStr } from '../lib/date.js';
import { enqueueMissedQuestion } from './fsrs.js';

const IRT_D = 1.7;
const THETA_MIN = -3.0;
const THETA_MAX = 3.0;
const THETA_STEP = 0.05;

const THETA_GRID: number[] = [];
for (let t = THETA_MIN; t <= THETA_MAX + 1e-9; t += THETA_STEP) {
  THETA_GRID.push(Number(t.toFixed(2)));
}

export function irtProb(theta: number, difficulty: number): number {
  const exponent = -IRT_D * (theta - difficulty);
  return 1 / (1 + Math.exp(exponent));
}

export function estimateThetaEAP(
  responses: Array<{ difficulty: number; isCorrect: boolean }>,
): { theta: number; se: number } {
  if (responses.length === 0) {
    return { theta: 0.0, se: 1.0 };
  }
  const logWeights = THETA_GRID.map((theta) => {
    // Standard normal prior log N(0,1)
    let lp = -0.5 * theta * theta;
    for (const r of responses) {
      const p = Math.min(0.9999, Math.max(0.0001, irtProb(theta, r.difficulty)));
      lp += r.isCorrect ? Math.log(p) : Math.log(1 - p);
    }
    return lp;
  });

  const maxLog = Math.max(...logWeights);
  const weights = logWeights.map((lw) => Math.exp(lw - maxLog));
  const sumW = weights.reduce((a, b) => a + b, 0);
  const probs = weights.map((w) => w / sumW);

  const theta = probs.reduce((acc, p, idx) => acc + p * THETA_GRID[idx], 0);
  const variance = probs.reduce((acc, p, idx) => acc + p * Math.pow(THETA_GRID[idx] - theta, 2), 0);
  return {
    theta: Number(theta.toFixed(4)),
    se: Number(Math.sqrt(Math.max(0.0001, variance)).toFixed(4)),
  };
}

export function thetaToScaledScore(theta: number): number {
  const raw = 700 + (theta - CAT_PASS_THETA) * 165;
  return Math.round(Math.max(100, Math.min(1000, raw)));
}

export function evaluateCatStopping(
  answeredCount: number,
  theta: number,
  se: number,
): { shouldStop: boolean; passed: boolean | null } {
  if (answeredCount < CAT_MIN_QUESTIONS) {
    return { shouldStop: false, passed: null };
  }
  const lower = theta - 1.96 * se;
  const upper = theta + 1.96 * se;
  if (lower > CAT_PASS_THETA) {
    return { shouldStop: true, passed: true };
  }
  if (upper < CAT_PASS_THETA) {
    return { shouldStop: true, passed: false };
  }
  if (answeredCount >= CAT_MAX_QUESTIONS) {
    return { shouldStop: true, passed: theta >= CAT_PASS_THETA };
  }
  return { shouldStop: false, passed: null };
}

export interface QuestionDTO {
  id: number;
  slug: string;
  source: string;
  section: string;
  domainId: number;
  subdomainCode: string;
  lessonSlug: string;
  stem: string;
  options: Record<string, string>;
  isMultiSelect: boolean;
  difficultyIrt: number;
  mindsetTag: string;
}

export interface QuestionReviewDTO extends QuestionDTO {
  correctOption: string;
  explanation: string;
  selectedOption?: string;
  isCorrect?: boolean;
  flagged?: boolean;
  eliminatedOptions?: string[];
  timeSpentSec?: number;
}

function mapQuestionRow(row: {
  id: number;
  slug: string;
  source: string;
  section: string;
  domain_id: number;
  subdomain_code: string;
  lesson_slug: string;
  stem: string;
  options_json: string;
  is_multi_select: number;
  difficulty_irt: number;
  mindset_tag: string;
}): QuestionDTO {
  return {
    id: row.id,
    slug: row.slug,
    source: row.source,
    section: row.section,
    domainId: row.domain_id,
    subdomainCode: row.subdomain_code,
    lessonSlug: row.lesson_slug,
    stem: row.stem,
    options: JSON.parse(row.options_json) as Record<string, string>,
    isMultiSelect: row.is_multi_select === 1,
    difficultyIrt: row.difficulty_irt,
    mindsetTag: row.mindset_tag,
  };
}

export function selectNextCatQuestion(
  db: DatabaseSync,
  sessionId: string,
  theta: number,
): QuestionDTO | null {
  const answeredRows = db
    .prepare(
      `SELECT ea.question_id, q.domain_id
       FROM exam_answers ea
       JOIN questions q ON q.id = ea.question_id
       WHERE ea.session_id = ?`,
    )
    .all(sessionId) as Array<{ question_id: number; domain_id: number }>;

  const answeredIds = new Set(answeredRows.map((r) => r.question_id));
  const domainCounts = new Map<number, number>();
  for (const d of CISSP_DOMAINS) domainCounts.set(d.id, 0);
  for (const r of answeredRows) {
    domainCounts.set(r.domain_id, (domainCounts.get(r.domain_id) ?? 0) + 1);
  }

  const nextNum = answeredRows.length + 1;
  // Rank domains by largest deficit relative to ISC2 2024 target weight
  const rankedDomains = [...CISSP_DOMAINS]
    .map((d) => ({
      id: d.id,
      deficit: (d.weightPct / 100) * nextNum - (domainCounts.get(d.id) ?? 0),
    }))
    .sort((a, b) => b.deficit - a.deficit);

  for (const dom of rankedDomains) {
    const candidates = db
      .prepare(
        `SELECT q.id, q.slug, q.source, q.section, q.domain_id, q.subdomain_code,
                l.slug AS lesson_slug, q.stem, q.options_json, q.is_multi_select,
                q.difficulty_irt, q.mindset_tag
         FROM questions q
         JOIN lessons l ON l.id = q.lesson_id
         WHERE q.domain_id = ?
         ORDER BY ABS(q.difficulty_irt - ?) ASC`,
      )
      .all(dom.id, theta) as Array<Parameters<typeof mapQuestionRow>[0]>;

    const available = candidates.filter((c) => !answeredIds.has(c.id));
    if (available.length > 0) {
      // Pick randomly among top 3 closest IRT matches to avoid identical item order every run
      const topPool = available.slice(0, Math.min(3, available.length));
      const pick = topPool[Math.floor(Math.random() * topPool.length)];
      return mapQuestionRow(pick);
    }
  }
  return null;
}

function selectStaticQuestionIds(
  db: DatabaseSync,
  opts: {
    mode: 'quick' | 'domain' | 'weekly' | 'weak_spots';
    domainId?: number;
    count: number;
    onlyUnseen?: boolean;
  },
): number[] {
  const unseenFilter = opts.onlyUnseen
    ? 'AND q.id NOT IN (SELECT DISTINCT question_id FROM exam_answers)'
    : '';

  if (opts.mode === 'domain' && opts.domainId) {
    const rows = db
      .prepare(
        `SELECT q.id FROM questions q
         WHERE q.domain_id = ? ${unseenFilter}
         ORDER BY RANDOM() LIMIT ?`,
      )
      .all(opts.domainId, opts.count) as Array<{ id: number }>;
    return rows.map((r) => r.id);
  }

  if (opts.mode === 'weak_spots') {
    // Prioritize FSRS due missed questions + lowest-accuracy subdomains
    const dueMissed = db
      .prepare(
        `SELECT entity_id AS id FROM fsrs_states
         WHERE entity_type = 'question' AND due <= ?
         ORDER BY due ASC LIMIT ?`,
      )
      .all(new Date().toISOString(), Math.ceil(opts.count / 2)) as Array<{ id: number }>;

    const weakSubs = db
      .prepare(
        `SELECT q.subdomain_code,
                AVG(ea.is_correct) AS acc
         FROM exam_answers ea
         JOIN questions q ON q.id = ea.question_id
         GROUP BY q.subdomain_code
         ORDER BY acc ASC
         LIMIT 4`,
      )
      .all() as Array<{ subdomain_code: string; acc: number }>;

    const chosen = new Set<number>(dueMissed.map((r) => r.id));
    if (weakSubs.length > 0 && chosen.size < opts.count) {
      const placeholders = weakSubs.map(() => '?').join(',');
      const subRows = db
        .prepare(
          `SELECT id FROM questions
           WHERE subdomain_code IN (${placeholders})
           ORDER BY RANDOM() LIMIT ?`,
        )
        .all(...weakSubs.map((s) => s.subdomain_code), opts.count) as Array<{ id: number }>;
      for (const r of subRows) {
        if (chosen.size >= opts.count) break;
        chosen.add(r.id);
      }
    }
    if (chosen.size < opts.count) {
      const fill = db
        .prepare('SELECT id FROM questions ORDER BY RANDOM() LIMIT ?')
        .all(opts.count * 2) as Array<{ id: number }>;
      for (const r of fill) {
        if (chosen.size >= opts.count) break;
        chosen.add(r.id);
      }
    }
    return [...chosen].slice(0, opts.count);
  }

  // Balanced across 8 domains using ISC2 weights ('quick' or 'weekly')
  const chosen: number[] = [];
  const seen = new Set<number>();
  for (const d of CISSP_DOMAINS) {
    const share = Math.max(1, Math.round((d.weightPct / 100) * opts.count));
    const rows = db
      .prepare(
        `SELECT q.id FROM questions q
         WHERE q.domain_id = ? ${unseenFilter}
         ORDER BY RANDOM() LIMIT ?`,
      )
      .all(d.id, share) as Array<{ id: number }>;
    for (const r of rows) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        chosen.push(r.id);
      }
    }
  }

  if (chosen.length < opts.count) {
    const extra = db
      .prepare('SELECT id FROM questions ORDER BY RANDOM() LIMIT ?')
      .all(opts.count * 2) as Array<{ id: number }>;
    for (const r of extra) {
      if (chosen.length >= opts.count) break;
      if (!seen.has(r.id)) {
        seen.add(r.id);
        chosen.push(r.id);
      }
    }
  }
  return chosen.slice(0, opts.count);
}

export function startExamSession(
  db: DatabaseSync,
  opts: {
    mode: 'quick' | 'domain' | 'weekly' | 'cat' | 'weak_spots';
    domainId?: number;
    questionCount?: number;
    onlyUnseen?: boolean;
  },
): {
  sessionId: string;
  mode: string;
  status: string;
  timeLimitSec: number;
  targetCount: number;
  currentQuestion: QuestionDTO | null;
} {
  const sessionId = randomUUID();
  const nowIso = new Date().toISOString();

  if (opts.mode === 'cat') {
    db.prepare(`
      INSERT INTO exam_sessions (
        id, mode, domain_filter, status, started_at, time_limit_sec,
        theta_estimate, theta_se, question_count, target_count, question_ids_json
      )
      VALUES (?, 'cat', NULL, 'in_progress', ?, ?, 0.0, 1.0, 0, ?, '[]')
    `).run(sessionId, nowIso, CAT_TIME_LIMIT_SEC, CAT_MAX_QUESTIONS);

    const firstQ = selectNextCatQuestion(db, sessionId, 0.0);
    return {
      sessionId,
      mode: 'cat',
      status: 'in_progress',
      timeLimitSec: CAT_TIME_LIMIT_SEC,
      targetCount: CAT_MAX_QUESTIONS,
      currentQuestion: firstQ,
    };
  }

  const defaultCount =
    opts.mode === 'weekly' ? 60 : opts.mode === 'domain' ? 30 : opts.mode === 'weak_spots' ? 20 : 15;
  const targetCount = opts.questionCount ?? defaultCount;
  const timeLimitSec = targetCount * 72;
  const qIds = selectStaticQuestionIds(db, {
    mode: opts.mode,
    domainId: opts.domainId,
    count: targetCount,
    onlyUnseen: opts.onlyUnseen,
  });

  db.prepare(`
    INSERT INTO exam_sessions (
      id, mode, domain_filter, status, started_at, time_limit_sec,
      theta_estimate, theta_se, question_count, target_count, question_ids_json
    )
    VALUES (?, ?, ?, 'in_progress', ?, ?, 0.0, 1.0, 0, ?, ?)
  `).run(
    sessionId,
    opts.mode,
    opts.domainId ?? null,
    nowIso,
    timeLimitSec,
    qIds.length,
    JSON.stringify(qIds),
  );

  const firstQ = qIds.length > 0 ? getQuestionById(db, qIds[0]) : null;
  return {
    sessionId,
    mode: opts.mode,
    status: 'in_progress',
    timeLimitSec,
    targetCount: qIds.length,
    currentQuestion: firstQ,
  };
}

export function getQuestionById(db: DatabaseSync, questionId: number): QuestionDTO | null {
  const row = db
    .prepare(
      `SELECT q.id, q.slug, q.source, q.section, q.domain_id, q.subdomain_code,
              l.slug AS lesson_slug, q.stem, q.options_json, q.is_multi_select,
              q.difficulty_irt, q.mindset_tag
       FROM questions q
       JOIN lessons l ON l.id = q.lesson_id
       WHERE q.id = ?`,
    )
    .get(questionId) as Parameters<typeof mapQuestionRow>[0] | undefined;
  return row ? mapQuestionRow(row) : null;
}

export function normalizeOptionSelection(selected: string): string {
  return selected
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
    .sort()
    .join(',');
}

export function submitExamAnswer(
  db: DatabaseSync,
  sessionId: string,
  payload: {
    questionId: number;
    selectedOption: string;
    flagged?: boolean;
    eliminatedOptions?: string[];
    timeSpentSec?: number;
  },
): {
  ok: true;
  sessionStatus: 'in_progress' | 'completed';
  answeredCount: number;
  thetaEstimate: number;
  thetaSe: number;
  scaledScore: number | null;
  passed: boolean | null;
  isCorrect: boolean | null;
  correctOption: string | null;
  explanation: string | null;
  nextQuestion: QuestionDTO | null;
} | { error: string; status: 400 | 404 | 409 } {
  const session = db
    .prepare('SELECT * FROM exam_sessions WHERE id = ?')
    .get(sessionId) as
    | {
        id: string;
        mode: string;
        status: string;
        question_ids_json: string;
        target_count: number;
        theta_estimate: number;
        theta_se: number;
      }
    | undefined;

  if (!session) return { error: 'Exam session not found', status: 404 };
  if (session.status !== 'in_progress') {
    return { error: 'Exam session is already completed', status: 409 };
  }

  const existingAnswer = db
    .prepare('SELECT id FROM exam_answers WHERE session_id = ? AND question_id = ?')
    .get(sessionId, payload.questionId) as { id: number } | undefined;

  if (existingAnswer && session.mode === 'cat') {
    return { error: 'CAT mode is forward-only; answered questions cannot be revisited', status: 409 };
  }

  const question = db
    .prepare('SELECT id, correct_option, explanation, difficulty_irt FROM questions WHERE id = ?')
    .get(payload.questionId) as
    | { id: number; correct_option: string; explanation: string; difficulty_irt: number }
    | undefined;
  if (!question) return { error: 'Question not found', status: 404 };

  const normSelected = normalizeOptionSelection(payload.selectedOption);
  const normCorrect = normalizeOptionSelection(question.correct_option);
  const isCorrect = normSelected === normCorrect;
  const now = new Date();
  const nowIso = now.toISOString();
  const today = getLocalDateStr(now);

  const prevAnsweredCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM exam_answers WHERE session_id = ?')
    .get(sessionId) as { cnt: number };
  const orderNum = existingAnswer ? prevAnsweredCountRow.cnt : prevAnsweredCountRow.cnt + 1;

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO exam_answers (
        session_id, question_id, order_num, selected_option, is_correct,
        flagged, eliminated_json, time_spent_sec, theta_after, answered_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_id, question_id) DO UPDATE SET
        selected_option = excluded.selected_option,
        is_correct = excluded.is_correct,
        flagged = excluded.flagged,
        eliminated_json = excluded.eliminated_json,
        time_spent_sec = excluded.time_spent_sec,
        answered_at = excluded.answered_at
    `).run(
      sessionId,
      payload.questionId,
      orderNum,
      normSelected,
      isCorrect ? 1 : 0,
      payload.flagged ? 1 : 0,
      JSON.stringify(payload.eliminatedOptions ?? []),
      payload.timeSpentSec ?? 0,
      session.theta_estimate,
      nowIso,
    );

    // Update theta EAP across all answers in this session
    const allResponses = db
      .prepare(
        `SELECT q.difficulty_irt AS difficulty, ea.is_correct AS isCorrect
         FROM exam_answers ea
         JOIN questions q ON q.id = ea.question_id
         WHERE ea.session_id = ?
         ORDER BY ea.order_num ASC`,
      )
      .all(sessionId) as Array<{ difficulty: number; isCorrect: number }>;

    const { theta, se } = estimateThetaEAP(
      allResponses.map((r) => ({ difficulty: r.difficulty, isCorrect: r.isCorrect === 1 })),
    );

    db.prepare('UPDATE exam_answers SET theta_after = ? WHERE session_id = ? AND question_id = ?').run(
      theta,
      sessionId,
      payload.questionId,
    );

    const answeredCount = allResponses.length;
    let newStatus: 'in_progress' | 'completed' = 'in_progress';
    let scaledScore: number | null = null;
    let passed: boolean | null = null;

    if (session.mode === 'cat') {
      const decision = evaluateCatStopping(answeredCount, theta, se);
      if (decision.shouldStop) {
        newStatus = 'completed';
        passed = decision.passed;
        scaledScore = thetaToScaledScore(theta);
      }
    } else if (answeredCount >= session.target_count) {
      newStatus = 'completed';
      const correctCnt = allResponses.filter((r) => r.isCorrect === 1).length;
      const pct = answeredCount > 0 ? correctCnt / answeredCount : 0;
      scaledScore = Math.round(pct * 1000);
      passed = pct >= 0.7;
    }

    db.prepare(`
      UPDATE exam_sessions
      SET theta_estimate = ?,
          theta_se = ?,
          question_count = ?,
          status = ?,
          completed_at = CASE WHEN ? = 'completed' THEN ? ELSE completed_at END,
          scaled_score = COALESCE(?, scaled_score),
          passed = COALESCE(?, passed)
      WHERE id = ?
    `).run(
      theta,
      se,
      answeredCount,
      newStatus,
      newStatus,
      nowIso,
      scaledScore,
      passed === null ? null : passed ? 1 : 0,
      sessionId,
    );

    if (!existingAnswer) {
      const studyMins = Math.max(1, Math.round((payload.timeSpentSec ?? 45) / 60));
      db.prepare(`
        INSERT INTO daily_activity (date, minutes_studied, questions_answered, questions_correct)
        VALUES (?, ?, 1, ?)
        ON CONFLICT(date) DO UPDATE SET
          minutes_studied = daily_activity.minutes_studied + excluded.minutes_studied,
          questions_answered = daily_activity.questions_answered + 1,
          questions_correct = daily_activity.questions_correct + excluded.questions_correct
      `).run(today, studyMins, isCorrect ? 1 : 0);

      // Automatically enqueue missed or flagged questions into FSRS remediation queue
      if (!isCorrect || payload.flagged) {
        enqueueMissedQuestion(db, payload.questionId);
      }
    }

    db.exec('COMMIT');

    let nextQuestion: QuestionDTO | null = null;
    if (newStatus === 'in_progress') {
      if (session.mode === 'cat') {
        nextQuestion = selectNextCatQuestion(db, sessionId, theta);
      } else {
        const qIds = JSON.parse(session.question_ids_json) as number[];
        const answeredSet = new Set(
          (
            db
              .prepare('SELECT question_id FROM exam_answers WHERE session_id = ?')
              .all(sessionId) as Array<{ question_id: number }>
          ).map((r) => r.question_id),
        );
        const nextId = qIds.find((id) => !answeredSet.has(id));
        if (nextId) nextQuestion = getQuestionById(db, nextId);
      }
    }

    const hideImmediateFeedback = session.mode === 'cat' || session.mode === 'weekly';
    return {
      ok: true,
      sessionStatus: newStatus,
      answeredCount,
      thetaEstimate: theta,
      thetaSe: se,
      scaledScore,
      passed,
      isCorrect: hideImmediateFeedback ? null : isCorrect,
      correctOption: hideImmediateFeedback ? null : question.correct_option,
      explanation: hideImmediateFeedback ? null : question.explanation,
      nextQuestion,
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function finishExamSession(db: DatabaseSync, sessionId: string): {
  status: string;
  scaledScore: number;
  passed: boolean;
} | null {
  const session = db
    .prepare('SELECT id, mode, status, theta_estimate FROM exam_sessions WHERE id = ?')
    .get(sessionId) as
    | { id: string; mode: string; status: string; theta_estimate: number }
    | undefined;
  if (!session) return null;

  const responses = db
    .prepare(
      `SELECT q.difficulty_irt AS difficulty, ea.is_correct AS isCorrect
       FROM exam_answers ea
       JOIN questions q ON q.id = ea.question_id
       WHERE ea.session_id = ?`,
    )
    .all(sessionId) as Array<{ difficulty: number; isCorrect: number }>;

  let scaledScore = 0;
  let passed = false;
  if (session.mode === 'cat') {
    const { theta } = estimateThetaEAP(
      responses.map((r) => ({ difficulty: r.difficulty, isCorrect: r.isCorrect === 1 })),
    );
    scaledScore = thetaToScaledScore(theta);
    // Ending a CAT early before 100 Qs cannot pass the real exam
    passed = responses.length >= CAT_MIN_QUESTIONS && theta >= CAT_PASS_THETA;
  } else {
    const correctCnt = responses.filter((r) => r.isCorrect === 1).length;
    const pct = responses.length > 0 ? correctCnt / responses.length : 0;
    scaledScore = Math.round(pct * 1000);
    passed = responses.length > 0 && pct >= 0.7;
  }

  db.prepare(
    `UPDATE exam_sessions
     SET status = 'completed',
         completed_at = COALESCE(completed_at, ?),
         question_count = ?,
         scaled_score = ?,
         passed = ?
     WHERE id = ?`,
  ).run(new Date().toISOString(), responses.length, scaledScore, passed ? 1 : 0, sessionId);

  return { status: 'completed', scaledScore, passed };
}
