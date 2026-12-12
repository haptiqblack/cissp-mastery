import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Flame,
  Layers,
  Play,
  Target,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, type AnalyticsOverview, type DailyMissionResponse } from '../lib/api';

function localTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function DashboardPage() {
  const [mission, setMission] = useState<DailyMissionResponse | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [startingQuiz, setStartingQuiz] = useState(false);
  const navigate = useNavigate();
  const lastFetchedAtRef = useRef<number>(0);
  const lastLocalDateRef = useRef<string>(localTodayStr());

  const refreshDashboard = useCallback(async () => {
    try {
      const [m, a] = await Promise.all([api.dashboard(), api.analyticsOverview()]);
      setMission(m);
      setAnalytics(a);
      lastFetchedAtRef.current = Date.now();
      lastLocalDateRef.current = localTodayStr();
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshDashboard();
  }, [refreshDashboard]);

  useEffect(() => {
    const maybeRefresh = () => {
      if (document.visibilityState !== 'visible') return;
      const dateChanged = localTodayStr() !== lastLocalDateRef.current;
      const stale = Date.now() - lastFetchedAtRef.current >= 15_000;
      if (dateChanged || stale) {
        void refreshDashboard();
      }
    };
    document.addEventListener('visibilitychange', maybeRefresh);
    window.addEventListener('focus', maybeRefresh);
    return () => {
      document.removeEventListener('visibilitychange', maybeRefresh);
      window.removeEventListener('focus', maybeRefresh);
    };
  }, [refreshDashboard]);

  const launchDailyDrill = async (questionCount: number) => {
    setStartingQuiz(true);
    try {
      const mode = (mission?.queueCounts.dueRemediationQuestions ?? 0) > 0 ? 'weak_spots' : 'quick';
      const started = await api.startExam({ mode, questionCount });
      navigate(`/exams/${started.sessionId}`);
    } finally {
      setStartingQuiz(false);
    }
  };

  if (loading || !mission) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading your CISSP mission...</div>;
  }

  const paceBadge =
    mission.pacing.onTrackStatus === 'ahead'
      ? { label: 'Ahead of Pace', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' }
      : mission.pacing.onTrackStatus === 'on_track'
        ? { label: 'On Track', cls: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400' }
        : mission.pacing.onTrackStatus === 'behind'
          ? { label: 'Behind Schedule', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' }
          : { label: 'Self-Paced', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-400' };

  const minGoalPct = Math.min(
    100,
    Math.round((mission.todayProgress.minutesStudied / Math.max(1, mission.dailyMinutesGoal)) * 100),
  );
  const dailyCardsGoal = mission.dailyCardsGoal ?? 25;
  const cardsReviewedToday = mission.todayProgress.cardsReviewed;
  const cardsGoalMet = cardsReviewedToday >= dailyCardsGoal;
  const cardsGoalPct = Math.min(100, Math.round((cardsReviewedToday / Math.max(1, dailyCardsGoal)) * 100));
  const cardsRemainingToday = Math.max(0, dailyCardsGoal - cardsReviewedToday);

  const dailyLessonsGoal = Math.max(1, mission.pacing.recommendedDailyLessons);
  const lessonsDoneToday = mission.todayProgress.lessonsCompleted;
  const allLessonsFinished = mission.nextLesson === null;
  const lessonsGoalMet = allLessonsFinished || lessonsDoneToday >= dailyLessonsGoal;
  const lessonsGoalPct = allLessonsFinished
    ? 100
    : Math.min(100, Math.round((lessonsDoneToday / dailyLessonsGoal) * 100));

  const dailyQuestionsGoal = Math.max(1, mission.pacing.recommendedDailyQuestions);
  const questionsDoneToday = mission.todayProgress.questionsAnswered;
  const questionsGoalMet = questionsDoneToday >= dailyQuestionsGoal;
  const questionsGoalPct = Math.min(100, Math.round((questionsDoneToday / dailyQuestionsGoal) * 100));
  const questionsRemainingToday = Math.max(0, dailyQuestionsGoal - questionsDoneToday);
  const drillLaunchCount = questionsGoalMet ? dailyQuestionsGoal : Math.max(5, questionsRemainingToday);

  const dailyTasksCompleted = [cardsGoalMet, lessonsGoalMet, questionsGoalMet].filter(Boolean).length;
  const allDailyTasksMet = dailyTasksCompleted === 3;

  return (
    <div className="space-y-6">
      {/* Top Status Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Today&apos;s CISSP Mission</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Daily spaced repetition, concept mastery, and adaptive exam readiness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs font-semibold">
            <Flame className="w-4 h-4" />
            <span>{mission.streakDays}d streak</span>
          </div>

          {mission.daysUntilExam !== null ? (
            <Link
              to="/settings"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold hover:border-indigo-500 transition"
            >
              <Calendar className="w-4 h-4 text-indigo-500" />
              <span>
                {mission.daysUntilExam >= 0 ? `${mission.daysUntilExam}d to exam` : 'Exam date passed'}
              </span>
            </Link>
          ) : (
            <Link
              to="/settings"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold text-indigo-600 dark:text-indigo-400"
            >
              <Calendar className="w-4 h-4" />
              <span>Set Exam Date</span>
            </Link>
          )}

          <span className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${paceBadge.cls}`}>
            {paceBadge.label}
          </span>
        </div>
      </div>

      {/* Weekly Exam Due Banner */}
      {mission.isWeeklyExamDueToday && (
        <div className="rounded-2xl border border-indigo-500/30 bg-indigo-600/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-indigo-500 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-sm">Weekly Readiness Checkpoint Due</div>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Take a 60-question weighted domain exam or CAT simulator today to calibrate your weak spots.
              </p>
            </div>
          </div>
          <Link
            to="/exams"
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shrink-0 text-center"
          >
            Launch Weekly Exam
          </Link>
        </div>
      )}

      {/* Active In-Progress Exam Banner */}
      {mission.activeExam && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex items-center justify-between gap-3">
          <div>
            <div className="font-semibold text-sm text-emerald-700 dark:text-emerald-300">
              Resume Active {mission.activeExam.mode.toUpperCase()} Session
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              Progress: {mission.activeExam.answeredCount} / {mission.activeExam.targetCount} questions answered
            </div>
          </div>
          <Link
            to={`/exams/${mission.activeExam.id}`}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            Resume
          </Link>
        </div>
      )}

      {/* Daily Progress & Readiness Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Exam Readiness</span>
            <Target className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-bold mt-1">{mission.readinessScore}%</div>
          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 mt-2 overflow-hidden">
            <div
              className="h-full bg-indigo-600 rounded-full"
              style={{ width: `${mission.readinessScore}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Today&apos;s Goal</div>
          <div className="text-2xl font-bold mt-1">
            {mission.todayProgress.minutesStudied}
            <span className="text-sm font-normal text-slate-400"> / {mission.dailyMinutesGoal}m</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 mt-2 overflow-hidden">
            <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${minGoalPct}%` }} />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Concepts Reviewed</div>
          <div className="text-2xl font-bold mt-1">
            {mission.queueCounts.lessonsReviewedTotal}
            <span className="text-sm font-normal text-slate-400"> / {mission.queueCounts.lessonsTotal}</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {mission.queueCounts.lessonsCompletedTotal} mastered • Rec: {mission.pacing.recommendedDailyLessons}/day
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Today&apos;s Accuracy</div>
          <div className="text-2xl font-bold mt-1">
            {mission.todayProgress.questionsAnswered > 0
              ? `${Math.round((mission.todayProgress.questionsCorrect / mission.todayProgress.questionsAnswered) * 100)}%`
              : '—'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {mission.todayProgress.cardsReviewed} cards • {mission.todayProgress.questionsAnswered} Qs
          </div>
        </div>
      </div>

      {/* 3-Step Daily Study Loop */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Your 3-Step Daily Loop
          </h2>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
              allDailyTasksMet
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {allDailyTasksMet && <CheckCircle2 className="w-3.5 h-3.5" />}
            <span>
              {allDailyTasksMet
                ? 'All 3 Daily Tasks Complete'
                : `${dailyTasksCompleted} / 3 Daily Tasks Complete`}
            </span>
          </span>
        </div>
        <div className="grid md:grid-cols-3 gap-4">
          {/* Step 1: SRS Flashcards */}
          <div
            className={`rounded-2xl border p-5 flex flex-col justify-between transition ${
              cardsGoalMet
                ? 'border-emerald-500/40 bg-emerald-500/5 dark:bg-emerald-950/20'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold uppercase text-emerald-600 dark:text-emerald-400">
                  1. Memory Lock (FSRS)
                </span>
                {cardsGoalMet ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Done for Today</span>
                  </span>
                ) : (
                  <Layers className="w-4 h-4 text-emerald-500" />
                )}
              </div>
              <div className="text-lg font-bold">
                {cardsGoalMet
                  ? `${cardsReviewedToday} / ${dailyCardsGoal} Reviewed Today`
                  : `${cardsRemainingToday} left for today (${cardsReviewedToday}/${dailyCardsGoal})`}
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 mt-2 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all"
                  style={{ width: `${cardsGoalPct}%` }}
                />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                {cardsGoalMet
                  ? `Daily goal complete! ${mission.queueCounts.dueFlashcards} due • ${mission.queueCounts.newFlashcards} new available for bonus review.`
                  : `${mission.queueCounts.dueFlashcards} due • ${mission.queueCounts.newFlashcards} new in your spaced-repetition queue.`}
              </p>
            </div>
            <Link
              to="/flashcards"
              className={`mt-4 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition ${
                cardsGoalMet
                  ? 'border border-emerald-500/40 bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-700 dark:text-emerald-300'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              <span>{cardsGoalMet ? 'Review Bonus Cards' : 'Review Flashcards'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* Step 2: Next Paced Lesson */}
          <div
            className={`rounded-2xl border p-5 flex flex-col justify-between transition ${
              lessonsGoalMet
                ? 'border-emerald-500/40 bg-emerald-500/5 dark:bg-emerald-950/20'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <span
                  className={`text-xs font-bold uppercase ${
                    lessonsGoalMet
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-indigo-600 dark:text-indigo-400'
                  }`}
                >
                  2. Concept Lesson
                </span>
                {lessonsGoalMet ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Done for Today</span>
                  </span>
                ) : (
                  <BookOpen className="w-4 h-4 text-indigo-500" />
                )}
              </div>
              {mission.nextLesson ? (
                <>
                  <div className="text-xs font-medium text-slate-400">
                    Domain {mission.nextLesson.domainId} • ~{mission.nextLesson.estimatedMinutes} min
                  </div>
                  <div className="text-base font-bold mt-0.5 line-clamp-2">{mission.nextLesson.title}</div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 line-clamp-2">
                    {mission.nextLesson.summary}
                  </p>
                </>
              ) : (
                <div className="text-base font-bold">All 56 lessons reviewed!</div>
              )}
              <div className="mt-3">
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    {allLessonsFinished
                      ? 'Curriculum complete'
                      : `${lessonsDoneToday} / ${dailyLessonsGoal} reviewed today`}
                  </span>
                  <span>{lessonsGoalPct}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 mt-1 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      lessonsGoalMet ? 'bg-emerald-500' : 'bg-indigo-500'
                    }`}
                    style={{ width: `${lessonsGoalPct}%` }}
                  />
                </div>
              </div>
            </div>
            <Link
              to={mission.nextLesson ? `/learn/${mission.nextLesson.slug}` : '/learn'}
              className={`mt-4 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition ${
                lessonsGoalMet
                  ? 'border border-emerald-500/40 bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-700 dark:text-emerald-300'
                  : 'bg-indigo-600 hover:bg-indigo-500 text-white'
              }`}
            >
              <span>
                {!mission.nextLesson
                  ? 'Browse Curriculum'
                  : lessonsGoalMet
                    ? 'Study Bonus Lesson'
                    : 'Open Lesson'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* Step 3: Scenario Drill */}
          <div
            className={`rounded-2xl border p-5 flex flex-col justify-between transition ${
              questionsGoalMet
                ? 'border-emerald-500/40 bg-emerald-500/5 dark:bg-emerald-950/20'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <span
                  className={`text-xs font-bold uppercase ${
                    questionsGoalMet
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  3. Scenario Drill
                </span>
                {questionsGoalMet ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Done for Today</span>
                  </span>
                ) : (
                  <ClipboardCheck className="w-4 h-4 text-amber-500" />
                )}
              </div>
              <div className="text-lg font-bold">
                {questionsGoalMet
                  ? `${questionsDoneToday} / ${dailyQuestionsGoal} Answered Today`
                  : `${questionsRemainingToday} left for today (${questionsDoneToday}/${dailyQuestionsGoal})`}
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 mt-2 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    questionsGoalMet ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                  style={{ width: `${questionsGoalPct}%` }}
                />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                {questionsGoalMet
                  ? mission.queueCounts.dueRemediationQuestions > 0
                    ? `Daily goal complete! ${mission.queueCounts.dueRemediationQuestions} remediation Qs ready for bonus review.`
                    : 'Daily goal complete! Launch an extra drill anytime to sharpen weak domains.'
                  : mission.queueCounts.dueRemediationQuestions > 0
                    ? `${mission.queueCounts.dueRemediationQuestions} missed question(s) queued for remediation.`
                    : 'Practice manager-mindset elimination and turn missed items into spaced-repetition drills.'}
              </p>
            </div>
            <button
              onClick={() => void launchDailyDrill(drillLaunchCount)}
              disabled={startingQuiz}
              className={`mt-4 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition disabled:opacity-50 ${
                questionsGoalMet
                  ? 'border border-emerald-500/40 bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-600 hover:bg-amber-500 text-white'
              }`}
            >
              <span>
                {startingQuiz
                  ? 'Starting...'
                  : questionsGoalMet
                    ? `Start Bonus ${drillLaunchCount}-Q Drill`
                    : `Start ${drillLaunchCount}-Q Drill`}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 8-Domain Mastery Snapshot */}
      {analytics && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-base">8-Domain Mastery Snapshot</h2>
            <Link to="/analytics" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
              Full Analytics →
            </Link>
          </div>
          <div className="grid sm:grid-cols-2 gap-x-6 gap-y-3.5">
            {analytics.domains.map((d) => (
              <Link
                key={d.domainId}
                to={`/learn?domain=${d.domainId}`}
                className="group block"
              >
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium group-hover:text-indigo-500 transition truncate pr-2">
                    <span className="font-bold mr-1">{d.code}</span>
                    {d.shortName}
                    <span className="text-slate-400 ml-1">({d.weightPct}%)</span>
                  </span>
                  <span className="font-semibold shrink-0">{d.masteryScore}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${d.masteryScore}%`, backgroundColor: d.color }}
                  />
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
