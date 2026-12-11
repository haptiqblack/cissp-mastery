import type { DatabaseSync } from 'node:sqlite';
import { CISSP_DOMAINS } from '@cissp/shared';
import { getCardRetrievability, type FsrsRow } from './fsrs.js';

export interface DomainMasteryDTO {
  domainId: number;
  code: string;
  name: string;
  shortName: string;
  weightPct: number;
  color: string;
  lessonsTotal: number;
  lessonsReviewed: number;
  lessonsMastered: number;
  flashcardsTotal: number;
  flashcardsReviewed: number;
  avgRetrievabilityPct: number;
  questionsAnswered: number;
  questionsCorrect: number;
  examAccuracyPct: number;
  masteryScore: number;
}

export interface SubdomainWeaknessDTO {
  domainId: number;
  subdomainCode: string;
  subdomainName: string;
  answered: number;
  correct: number;
  accuracyPct: number;
}

export interface MasteryAnalyticsDTO {
  overallReadinessScore: number;
  domains: DomainMasteryDTO[];
  weakestSubdomains: SubdomainWeaknessDTO[];
  activityHeatmap: Array<{
    date: string;
    minutesStudied: number;
    cardsReviewed: number;
    questionsAnswered: number;
    questionsCorrect: number;
    lessonsCompleted: number;
  }>;
  examHistory: Array<{
    id: string;
    mode: string;
    domainFilter: number | null;
    completedAt: string | null;
    questionCount: number;
    scaledScore: number | null;
    passed: boolean | null;
    thetaEstimate: number;
  }>;
}

export interface WeeklyDigestDTO {
  periodStart: string;
  periodEnd: string;
  currentWeek: {
    minutesStudied: number;
    lessonsCompleted: number;
    cardsReviewed: number;
    questionsAnswered: number;
    questionsCorrect: number;
    accuracyPct: number;
  };
  previousWeek: {
    minutesStudied: number;
    cardsReviewed: number;
    questionsAnswered: number;
    accuracyPct: number;
  };
  topWeakSubdomains: SubdomainWeaknessDTO[];
  recommendedAction: string;
}

export function getMasteryAnalytics(db: DatabaseSync, now = new Date()): MasteryAnalyticsDTO {
  const domains: DomainMasteryDTO[] = [];

  for (const d of CISSP_DOMAINS) {
    const lessonCounts = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN lp.status = 'reviewed' THEN 1 ELSE 0 END) AS reviewed,
                SUM(CASE WHEN lp.status = 'mastered' THEN 1 ELSE 0 END) AS mastered
         FROM lessons l
         LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id
         WHERE l.domain_id = ?`,
      )
      .get(d.id) as { total: number; reviewed: number | null; mastered: number | null };

    const fcTotal = (
      db.prepare('SELECT COUNT(*) AS cnt FROM flashcards WHERE domain_id = ?').get(d.id) as { cnt: number }
    ).cnt;

    const fsrsRows = db
      .prepare(
        `SELECT s.*
         FROM fsrs_states s
         JOIN flashcards f ON f.id = s.entity_id
         WHERE s.entity_type = 'flashcard' AND f.domain_id = ?`,
      )
      .all(d.id) as unknown as FsrsRow[];

    let avgRet = 0;
    if (fcTotal > 0 && fsrsRows.length > 0) {
      const sumR = fsrsRows.reduce((acc, row) => acc + getCardRetrievability(row, now), 0);
      // Scale across reviewed vs. domain total (coverage-aware retention)
      const coverage = Math.min(1, fsrsRows.length / Math.max(1, Math.min(fcTotal, 40)));
      avgRet = (sumR / fsrsRows.length) * (0.4 + 0.6 * coverage);
    }

    const qStats = db
      .prepare(
        `SELECT COUNT(*) AS answered,
                SUM(ea.is_correct) AS correct
         FROM exam_answers ea
         JOIN questions q ON q.id = ea.question_id
         WHERE q.domain_id = ?`,
      )
      .get(d.id) as { answered: number; correct: number | null };

    const lessonsTotal = lessonCounts.total;
    const lessonsReviewed = lessonCounts.reviewed ?? 0;
    const lessonsMastered = lessonCounts.mastered ?? 0;
    const lessonPct =
      lessonsTotal > 0 ? ((lessonsMastered + 0.5 * lessonsReviewed) / lessonsTotal) * 100 : 0;
    const avgRetrievabilityPct = Math.round(avgRet * 100);
    const questionsAnswered = qStats.answered;
    const questionsCorrect = qStats.correct ?? 0;
    const examAccuracyPct =
      questionsAnswered > 0 ? Math.round((questionsCorrect / questionsAnswered) * 100) : 0;

    // Bayesian smoothing for exam accuracy so 1/1 doesn't jump straight to 100%
    const smoothedExamAccPct =
      questionsAnswered > 0 ? ((questionsCorrect + 0.5 * 4) / (questionsAnswered + 4)) * 100 : 0;

    const masteryScore = Math.round(
      0.2 * lessonPct + 0.3 * avgRetrievabilityPct + 0.5 * smoothedExamAccPct,
    );

    domains.push({
      domainId: d.id,
      code: d.code,
      name: d.name,
      shortName: d.shortName,
      weightPct: d.weightPct,
      color: d.color,
      lessonsTotal,
      lessonsReviewed,
      lessonsMastered,
      flashcardsTotal: fcTotal,
      flashcardsReviewed: fsrsRows.length,
      avgRetrievabilityPct,
      questionsAnswered,
      questionsCorrect,
      examAccuracyPct,
      masteryScore,
    });
  }

  const overallReadinessScore = Math.round(
    domains.reduce((acc, dom) => acc + (dom.masteryScore * dom.weightPct) / 100, 0),
  );

  const subRows = db
    .prepare(
      `SELECT q.domain_id, q.subdomain_code, sd.name AS subdomain_name,
              COUNT(*) AS answered, SUM(ea.is_correct) AS correct
       FROM exam_answers ea
       JOIN questions q ON q.id = ea.question_id
       JOIN subdomains sd ON sd.code = q.subdomain_code
       GROUP BY q.subdomain_code
       HAVING COUNT(*) >= 2
       ORDER BY (CAST(SUM(ea.is_correct) AS REAL) / COUNT(*)) ASC, COUNT(*) DESC
       LIMIT 6`,
    )
    .all() as Array<{
    domain_id: number;
    subdomain_code: string;
    subdomain_name: string;
    answered: number;
    correct: number;
  }>;

  const weakestSubdomains: SubdomainWeaknessDTO[] = subRows.map((r) => ({
    domainId: r.domain_id,
    subdomainCode: r.subdomain_code,
    subdomainName: r.subdomain_name,
    answered: r.answered,
    correct: r.correct,
    accuracyPct: Math.round((r.correct / r.answered) * 100),
  }));

  const cutoff = new Date(now.getTime() - 365 * 86_400_000).toISOString().slice(0, 10);
  const activityHeatmap = (
    db
      .prepare(
        `SELECT date, minutes_studied, cards_reviewed, questions_answered, questions_correct, lessons_completed
         FROM daily_activity
         WHERE date >= ?
         ORDER BY date ASC`,
      )
      .all(cutoff) as Array<{
      date: string;
      minutes_studied: number;
      cards_reviewed: number;
      questions_answered: number;
      questions_correct: number;
      lessons_completed: number;
    }>
  ).map((r) => ({
    date: r.date,
    minutesStudied: r.minutes_studied,
    cardsReviewed: r.cards_reviewed,
    questionsAnswered: r.questions_answered,
    questionsCorrect: r.questions_correct,
    lessonsCompleted: r.lessons_completed,
  }));

  const examHistory = (
    db
      .prepare(
        `SELECT id, mode, domain_filter, completed_at, question_count, scaled_score, passed, theta_estimate
         FROM exam_sessions
         WHERE status = 'completed'
         ORDER BY completed_at DESC
         LIMIT 25`,
      )
      .all() as Array<{
      id: string;
      mode: string;
      domain_filter: number | null;
      completed_at: string | null;
      question_count: number;
      scaled_score: number | null;
      passed: number | null;
      theta_estimate: number;
    }>
  ).map((e) => ({
    id: e.id,
    mode: e.mode,
    domainFilter: e.domain_filter,
    completedAt: e.completed_at,
    questionCount: e.question_count,
    scaledScore: e.scaled_score,
    passed: e.passed === null ? null : e.passed === 1,
    thetaEstimate: e.theta_estimate,
  }));

  return {
    overallReadinessScore,
    domains,
    weakestSubdomains,
    activityHeatmap,
    examHistory,
  };
}

export function getWeeklyDigest(db: DatabaseSync, now = new Date()): WeeklyDigestDTO {
  const today = now.toISOString().slice(0, 10);
  const weekStart = new Date(now.getTime() - 6 * 86_400_000).toISOString().slice(0, 10);
  const prevStart = new Date(now.getTime() - 13 * 86_400_000).toISOString().slice(0, 10);
  const prevEnd = new Date(now.getTime() - 7 * 86_400_000).toISOString().slice(0, 10);

  const cur = db
    .prepare(
      `SELECT COALESCE(SUM(minutes_studied), 0) AS mins,
              COALESCE(SUM(lessons_completed), 0) AS lessons,
              COALESCE(SUM(cards_reviewed), 0) AS cards,
              COALESCE(SUM(questions_answered), 0) AS qs,
              COALESCE(SUM(questions_correct), 0) AS qcorr
       FROM daily_activity WHERE date BETWEEN ? AND ?`,
    )
    .get(weekStart, today) as {
    mins: number;
    lessons: number;
    cards: number;
    qs: number;
    qcorr: number;
  };

  const prev = db
    .prepare(
      `SELECT COALESCE(SUM(minutes_studied), 0) AS mins,
              COALESCE(SUM(cards_reviewed), 0) AS cards,
              COALESCE(SUM(questions_answered), 0) AS qs,
              COALESCE(SUM(questions_correct), 0) AS qcorr
       FROM daily_activity WHERE date BETWEEN ? AND ?`,
    )
    .get(prevStart, prevEnd) as {
    mins: number;
    cards: number;
    qs: number;
    qcorr: number;
  };

  const analytics = getMasteryAnalytics(db, now);
  const topWeakSubdomains = analytics.weakestSubdomains.slice(0, 3);

  let recommendedAction = 'Complete today’s spaced-repetition flashcards and read your next concept lesson.';
  if (topWeakSubdomains.length > 0) {
    recommendedAction = `Run a 20-question Weak Spots drill targeting ${topWeakSubdomains
      .map((s) => s.subdomainCode)
      .join(', ')} and review linked lessons.`;
  } else if (cur.qs < 25) {
    recommendedAction = 'Take a 60-question Weekly Readiness Exam to benchmark all 8 CISSP domains.';
  }

  return {
    periodStart: weekStart,
    periodEnd: today,
    currentWeek: {
      minutesStudied: cur.mins,
      lessonsCompleted: cur.lessons,
      cardsReviewed: cur.cards,
      questionsAnswered: cur.qs,
      questionsCorrect: cur.qcorr,
      accuracyPct: cur.qs > 0 ? Math.round((cur.qcorr / cur.qs) * 100) : 0,
    },
    previousWeek: {
      minutesStudied: prev.mins,
      cardsReviewed: prev.cards,
      questionsAnswered: prev.qs,
      accuracyPct: prev.qs > 0 ? Math.round((prev.qcorr / prev.qs) * 100) : 0,
    },
    topWeakSubdomains,
    recommendedAction,
  };
}
