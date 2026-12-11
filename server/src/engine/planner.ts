import type { DatabaseSync } from 'node:sqlite';
import { CISSP_DOMAINS } from '@cissp/shared';
import { getMasteryAnalytics } from './mastery.js';

export interface DailyMissionSummary {
  today: string;
  targetExamDate: string | null;
  daysUntilExam: number | null;
  dailyMinutesGoal: number;
  dailyCardsGoal: number;
  weeklyExamDay: number;
  isWeeklyExamDueToday: boolean;
  streakDays: number;
  todayProgress: {
    minutesStudied: number;
    lessonsCompleted: number;
    cardsReviewed: number;
    questionsAnswered: number;
    questionsCorrect: number;
  };
  queueCounts: {
    dueFlashcards: number;
    newFlashcards: number;
    dueRemediationQuestions: number;
    lessonsReviewedTotal: number;
    lessonsCompletedTotal: number;
    lessonsTotal: number;
  };
  pacing: {
    recommendedDailyLessons: number;
    recommendedDailyCards: number;
    recommendedDailyQuestions: number;
    onTrackStatus: 'ahead' | 'on_track' | 'behind' | 'unscheduled';
  };
  nextLesson: {
    id: number;
    slug: string;
    domainId: number;
    domainName: string;
    title: string;
    summary: string;
    estimatedMinutes: number;
    status: string;
  } | null;
  activeExam: {
    id: string;
    mode: string;
    answeredCount: number;
    targetCount: number;
    startedAt: string;
  } | null;
  readinessScore: number;
}

export function calculateStreakDays(db: DatabaseSync, todayStr: string): number {
  const rows = db
    .prepare(
      `SELECT date FROM daily_activity
       WHERE (minutes_studied > 0 OR cards_reviewed > 0 OR questions_answered > 0 OR lessons_completed > 0)
       ORDER BY date DESC`,
    )
    .all() as Array<{ date: string }>;

  if (rows.length === 0) return 0;
  const activeDates = new Set(rows.map((r) => r.date));

  let cursor = new Date(`${todayStr}T12:00:00Z`);
  if (!activeDates.has(todayStr)) {
    // Allow streak to stay alive if yesterday was studied and today hasn't started yet
    cursor = new Date(cursor.getTime() - 86_400_000);
    if (!activeDates.has(cursor.toISOString().slice(0, 10))) {
      return 0;
    }
  }

  let streak = 0;
  while (activeDates.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor = new Date(cursor.getTime() - 86_400_000);
  }
  return streak;
}

export function getDailyMission(db: DatabaseSync, now = new Date()): DailyMissionSummary {
  const today = now.toISOString().slice(0, 10);
  const nowIso = now.toISOString();

  const profile = db
    .prepare(
      'SELECT target_exam_date, daily_minutes_goal, daily_cards_goal, weekly_exam_day FROM study_profile WHERE id = 1',
    )
    .get() as
    | {
        target_exam_date: string | null;
        daily_minutes_goal: number;
        daily_cards_goal: number;
        weekly_exam_day: number;
      }
    | undefined;

  const targetExamDate = profile?.target_exam_date ?? null;
  const dailyMinutesGoal = profile?.daily_minutes_goal ?? 45;
  const dailyCardsGoal = profile?.daily_cards_goal ?? 25;
  const weeklyExamDay = profile?.weekly_exam_day ?? 0;

  let daysUntilExam: number | null = null;
  if (targetExamDate) {
    const diffMs = Date.parse(`${targetExamDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
    daysUntilExam = Math.ceil(diffMs / 86_400_000);
  }

  const todayRow = db
    .prepare('SELECT * FROM daily_activity WHERE date = ?')
    .get(today) as
    | {
        minutes_studied: number;
        lessons_completed: number;
        cards_reviewed: number;
        questions_answered: number;
        questions_correct: number;
      }
    | undefined;

  const dueCards = (
    db
      .prepare("SELECT COUNT(*) AS cnt FROM fsrs_states WHERE entity_type = 'flashcard' AND due <= ?")
      .get(nowIso) as { cnt: number }
  ).cnt;

  const newCards = (
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM flashcards f
         LEFT JOIN fsrs_states s ON s.entity_type = 'flashcard' AND s.entity_id = f.id
         WHERE s.entity_id IS NULL`,
      )
      .get() as { cnt: number }
  ).cnt;

  const dueRemediation = (
    db
      .prepare("SELECT COUNT(*) AS cnt FROM fsrs_states WHERE entity_type = 'question' AND due <= ?")
      .get(nowIso) as { cnt: number }
  ).cnt;

  const lessonsTotal = (db.prepare('SELECT COUNT(*) AS cnt FROM lessons').get() as { cnt: number }).cnt;
  const lessonsReviewedTotal = (
    db
      .prepare("SELECT COUNT(*) AS cnt FROM lesson_progress WHERE status IN ('reviewed', 'mastered')")
      .get() as { cnt: number }
  ).cnt;
  const lessonsCompletedTotal = (
    db.prepare("SELECT COUNT(*) AS cnt FROM lesson_progress WHERE status = 'mastered'").get() as {
      cnt: number;
    }
  ).cnt;

  const nextLessonRow = db
    .prepare(
      `SELECT l.id, l.slug, l.domain_id, l.title, l.summary, l.estimated_minutes,
              COALESCE(lp.status, 'not_started') AS status
       FROM lessons l
       LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id
       WHERE COALESCE(lp.status, 'not_started') IN ('not_started', 'in_progress')
       ORDER BY CASE WHEN lp.status = 'in_progress' THEN 0 ELSE 1 END,
                l.domain_id ASC, l.order_index ASC
       LIMIT 1`,
    )
    .get() as
    | {
        id: number;
        slug: string;
        domain_id: number;
        title: string;
        summary: string;
        estimated_minutes: number;
        status: string;
      }
    | undefined;

  const activeExamRow = db
    .prepare(
      `SELECT id, mode, question_count, target_count, started_at
       FROM exam_sessions
       WHERE status = 'in_progress'
       ORDER BY started_at DESC
       LIMIT 1`,
    )
    .get() as
    | {
        id: string;
        mode: string;
        question_count: number;
        target_count: number;
        started_at: string;
      }
    | undefined;

  // Weekly exam check: has a weekly or CAT exam been completed in the past 6 days?
  const sixDaysAgo = new Date(now.getTime() - 6 * 86_400_000).toISOString();
  const recentWeekly = (
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM exam_sessions
         WHERE mode IN ('weekly', 'cat') AND status = 'completed' AND completed_at >= ?`,
      )
      .get(sixDaysAgo) as { cnt: number }
  ).cnt;
  const isWeeklyExamDueToday = now.getUTCDay() === weeklyExamDay && recentWeekly === 0;

  // Pacing calculation: finish lessons 14 days prior to exam
  const remainingLessons = Math.max(0, lessonsTotal - lessonsReviewedTotal);
  let recommendedDailyLessons = remainingLessons > 0 ? 1 : 0;
  let onTrackStatus: 'ahead' | 'on_track' | 'behind' | 'unscheduled' = 'unscheduled';

  if (daysUntilExam !== null) {
    const studyDaysLeft = Math.max(1, daysUntilExam - 14);
    recommendedDailyLessons =
      remainingLessons === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil(remainingLessons / studyDaysLeft)));
    const expectedDone =
      daysUntilExam <= 14
        ? lessonsTotal
        : Math.max(0, Math.round(lessonsTotal * (1 - studyDaysLeft / Math.max(studyDaysLeft, 60))));
    if (lessonsReviewedTotal > expectedDone + 2) onTrackStatus = 'ahead';
    else if (lessonsReviewedTotal + 2 >= expectedDone) onTrackStatus = 'on_track';
    else onTrackStatus = 'behind';
  }

  const recommendedDailyCards = dailyCardsGoal;
  const recommendedDailyQuestions = Math.max(10, Math.min(25, Math.round(dailyMinutesGoal / 3)));

  const analytics = getMasteryAnalytics(db, now);
  const nextDomainName = nextLessonRow
    ? CISSP_DOMAINS.find((d) => d.id === nextLessonRow.domain_id)?.name ?? `Domain ${nextLessonRow.domain_id}`
    : '';

  return {
    today,
    targetExamDate,
    daysUntilExam,
    dailyMinutesGoal,
    dailyCardsGoal,
    weeklyExamDay,
    isWeeklyExamDueToday,
    streakDays: calculateStreakDays(db, today),
    todayProgress: {
      minutesStudied: todayRow?.minutes_studied ?? 0,
      lessonsCompleted: todayRow?.lessons_completed ?? 0,
      cardsReviewed: todayRow?.cards_reviewed ?? 0,
      questionsAnswered: todayRow?.questions_answered ?? 0,
      questionsCorrect: todayRow?.questions_correct ?? 0,
    },
    queueCounts: {
      dueFlashcards: dueCards,
      newFlashcards: newCards,
      dueRemediationQuestions: dueRemediation,
      lessonsReviewedTotal,
      lessonsCompletedTotal,
      lessonsTotal,
    },
    pacing: {
      recommendedDailyLessons,
      recommendedDailyCards,
      recommendedDailyQuestions,
      onTrackStatus,
    },
    nextLesson: nextLessonRow
      ? {
          id: nextLessonRow.id,
          slug: nextLessonRow.slug,
          domainId: nextLessonRow.domain_id,
          domainName: nextDomainName,
          title: nextLessonRow.title,
          summary: nextLessonRow.summary,
          estimatedMinutes: nextLessonRow.estimated_minutes,
          status: nextLessonRow.status,
        }
      : null,
    activeExam: activeExamRow
      ? {
          id: activeExamRow.id,
          mode: activeExamRow.mode,
          answeredCount: activeExamRow.question_count,
          targetCount: activeExamRow.target_count,
          startedAt: activeExamRow.started_at,
        }
      : null,
    readinessScore: analytics.overallReadinessScore,
  };
}
