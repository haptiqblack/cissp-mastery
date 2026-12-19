import { CheckCircle2, Eye, MessageSquarePlus, RotateCcw, Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Link, useSearchParams } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import { TutorDrawer } from '../components/TutorDrawer';
import { useAppContext } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { api, type FlashcardItem } from '../lib/api';

const DOMAIN_OPTIONS = [
  { id: 0, label: 'All 8 Domains' },
  { id: 1, label: 'D1: Security & Risk Management' },
  { id: 2, label: 'D2: Asset Security' },
  { id: 3, label: 'D3: Architecture & Engineering' },
  { id: 4, label: 'D4: Network Security' },
  { id: 5, label: 'D5: IAM' },
  { id: 6, label: 'D6: Assessment & Testing' },
  { id: 7, label: 'D7: Security Operations' },
  { id: 8, label: 'D8: Software DevSec' },
];

type SessionCard = FlashcardItem & { isRetest?: boolean };

export function FlashcardsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { tutor } = useAppContext();
  const { isOpen: feedbackOpen, openFeedback, setActiveContext } = useFeedback();
  const lessonSlug = searchParams.get('lesson')?.trim() || undefined;
  const [domainId, setDomainId] = useState<number>(() => {
    const p = Number(searchParams.get('domain'));
    return p >= 1 && p <= 8 ? p : 0;
  });
  const [mode, setMode] = useState<'srs' | 'cram'>('srs');
  const [cards, setCards] = useState<SessionCard[]>([]);
  const [counts, setCounts] = useState({ dueTotal: 0, newTotal: 0 });
  const [todayReviewed, setTodayReviewed] = useState(0);
  const [dailyCardsGoal, setDailyCardsGoal] = useState(25);
  const [justHitGoal, setJustHitGoal] = useState(false);
  const [promotedLesson, setPromotedLesson] = useState<{ slug: string; title: string } | null>(null);
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [tutorOpen, setTutorOpen] = useState(false);
  const shownAtRef = useRef<number>(Date.now());
  const requeueCountsRef = useRef<Map<number, number>>(new Map());
  const localToday = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const lastLocalDateRef = useRef<string>(localToday());

  const loadDeck = useCallback(async () => {
    setLoading(true);
    setIdx(0);
    setFlipped(false);
    setShowHint(false);
    requeueCountsRef.current.clear();
    lastLocalDateRef.current = localToday();
    try {
      const domArg = domainId > 0 ? domainId : undefined;
      if (mode === 'srs') {
        const res = await api.dueFlashcards(domArg, 25, true, lessonSlug);
        setCards(res.items);
        setCounts({ dueTotal: res.dueTotal, newTotal: res.newTotal });
        setTodayReviewed(res.todayReviewed);
        setDailyCardsGoal(res.dailyCardsGoal);
      } else {
        const res = await api.cramFlashcards(domArg, 30, lessonSlug);
        setCards(res.items);
      }
      shownAtRef.current = Date.now();
    } finally {
      setLoading(false);
    }
  }, [domainId, lessonSlug, mode]);

  useEffect(() => {
    void loadDeck();
  }, [loadDeck]);

  useEffect(() => {
    const maybeResetForNewDay = () => {
      if (document.visibilityState !== 'visible') return;
      if (localToday() !== lastLocalDateRef.current) {
        setJustHitGoal(false);
        void loadDeck();
      }
    };
    document.addEventListener('visibilitychange', maybeResetForNewDay);
    window.addEventListener('focus', maybeResetForNewDay);
    return () => {
      document.removeEventListener('visibilitychange', maybeResetForNewDay);
      window.removeEventListener('focus', maybeResetForNewDay);
    };
  }, [loadDeck]);

  const current = cards[idx] ?? null;

  useEffect(() => {
    if (current) {
      setActiveContext({
        entityType: 'flashcard',
        entitySlug: current.slug,
        entityLabel: `D${current.domainId} ${current.subdomainCode} (${current.cardType})`,
      });
    } else {
      setActiveContext(null);
    }
    return () => setActiveContext(null);
  }, [current, setActiveContext]);

  const rateCard = useCallback(
    async (rating: 1 | 2 | 3 | 4) => {
      if (!current) return;
      const elapsed = Date.now() - shownAtRef.current;
      if (mode === 'srs') {
        const prevToday = todayReviewed;
        const outcome = await api.reviewFlashcard(current.id, rating, elapsed);
        setTodayReviewed(outcome.todayReviewed);
        setDailyCardsGoal(outcome.dailyCardsGoal);
        if (prevToday < outcome.dailyCardsGoal && outcome.todayReviewed >= outcome.dailyCardsGoal) {
          setJustHitGoal(true);
        }
        if (outcome.lessonPromoted) {
          setPromotedLesson(outcome.lessonPromoted);
        }

        const isShortTerm =
          (outcome.state === 1 || outcome.state === 3) && outcome.dueInMs <= 15 * 60_000;
        if (isShortTerm) {
          const prevRequeues = requeueCountsRef.current.get(current.id) ?? 0;
          if (prevRequeues < 3) {
            requeueCountsRef.current.set(current.id, prevRequeues + 1);
            const requeued: SessionCard = {
              ...current,
              isNew: false,
              isRetest: true,
              fsrsState: {
                state: outcome.state,
                reps: outcome.reps,
                lapses: outcome.lapses,
                due: outcome.nextDue,
              },
              previews: outcome.previews,
            };
            const offset = rating === 1 ? 4 : 7;
            setCards((prev) => {
              const next = [...prev];
              const insertAt = Math.min(prev.length, idx + 1 + offset);
              next.splice(insertAt, 0, requeued);
              return next;
            });
          }
        }
      }
      setReviewedCount((c) => c + 1);
      setFlipped(false);
      setShowHint(false);
      setIdx((i) => i + 1);
      shownAtRef.current = Date.now();
    },
    [current, idx, mode, todayReviewed],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!current || tutorOpen || feedbackOpen) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        void rateCard(Number(e.key) as 1 | 2 | 3 | 4);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, flipped, rateCard, tutorOpen, feedbackOpen]);

  const dailyGoalMet = todayReviewed >= dailyCardsGoal;
  const dailyGoalPct = Math.min(100, Math.round((todayReviewed / Math.max(1, dailyCardsGoal)) * 100));

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">Flashcards Studio</h1>
            {lessonSlug && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-indigo-700 dark:text-indigo-300">
          <span>
            Practicing lesson flashcards:{' '}
            <strong className="font-mono">{cards[0]?.lessonTitle ?? lessonSlug}</strong>
          </span>
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete('lesson');
              setSearchParams(next);
            }}
            className="inline-flex items-center gap-1 font-semibold hover:underline shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>Clear filter</span>
          </button>
        </div>
      )}

      {promotedLesson && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-emerald-700 dark:text-emerald-300">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
            <span>
              Lesson Mastered ★: <strong>{promotedLesson.title}</strong> — ≥80% of its flashcards are now retained!
            </span>
          </div>
          <button
            type="button"
            onClick={() => setPromotedLesson(null)}
            className="text-emerald-600 dark:text-emerald-300 font-semibold shrink-0 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {mode === 'srs' && (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                  dailyGoalMet
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                    : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                }`}
              >
                {dailyGoalMet && <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>
                  {dailyGoalMet
                    ? `Daily Goal Met (${todayReviewed}/${dailyCardsGoal})`
                    : `Today: ${todayReviewed} / ${dailyCardsGoal}`}
                </span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {mode === 'srs'
              ? (
                  <>
                    {counts.dueTotal} due • {counts.newTotal} new remaining
                    <span className="hidden md:inline"> • Keyboard: Space to flip, 1–4 to rate</span>
                  </>
                )
              : 'Free Cram Mode — review random cards without altering FSRS schedules'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={domainId}
            onChange={(e) => setDomainId(Number(e.target.value))}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium outline-none"
          >
            {DOMAIN_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>

          <div className="flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5 text-xs">
            <button
              onClick={() => setMode('srs')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                mode === 'srs' ? 'bg-indigo-600 text-white' : 'text-slate-500'
              }`}
            >
              FSRS
            </button>
            <button
              onClick={() => setMode('cram')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                mode === 'cram' ? 'bg-indigo-600 text-white' : 'text-slate-500'
              }`}
            >
              Cram
            </button>
          </div>
        </div>
      </div>

      {lessonSlug && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-indigo-700 dark:text-indigo-300">
          <span>
            Practicing lesson flashcards:{' '}
            <strong className="font-mono">{cards[0]?.lessonTitle ?? lessonSlug}</strong>
          </span>
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete('lesson');
              setSearchParams(next);
            }}
            className="inline-flex items-center gap-1 font-semibold hover:underline shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>Clear filter</span>
          </button>
        </div>
      )}

      {promotedLesson && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-emerald-700 dark:text-emerald-300">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
            <span>
              Lesson Mastered ★: <strong>{promotedLesson.title}</strong> — ≥80% of its flashcards are now retained!
            </span>
          </div>
          <button
            type="button"
            onClick={() => setPromotedLesson(null)}
            className="text-emerald-600 dark:text-emerald-300 font-semibold shrink-0 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {mode === 'srs' && (
        <div className="space-y-2">
          <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${dailyGoalMet ? 'bg-emerald-500' : 'bg-indigo-600'}`}
              style={{ width: `${dailyGoalPct}%` }}
            />
          </div>
          {justHitGoal && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-emerald-700 dark:text-emerald-300">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
                <span>
                  Daily flashcard goal reached ({todayReviewed}/{dailyCardsGoal})! You&apos;re done for today—or keep reviewing bonus cards anytime.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setJustHitGoal(false)}
                className="text-emerald-600 dark:text-emerald-300 font-semibold shrink-0 hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center text-sm text-slate-500">Building flashcard deck...</div>
      ) : !current ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-4">
          <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
          <div className="text-lg font-bold">
            {mode === 'srs' && dailyGoalMet ? 'Daily Goal Complete!' : 'Deck Complete!'}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {mode === 'srs' && dailyGoalMet
              ? `You reached ${todayReviewed} / ${dailyCardsGoal} cards today (${reviewedCount} this session).`
              : `You completed ${reviewedCount} cards this session.`}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => void loadDeck()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{dailyGoalMet ? 'Review Bonus Cards' : 'Load More Cards'}</span>
            </button>
            <Link
              to="/exams"
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              Switch to Practice Questions
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Progress */}
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              Card {idx + 1} of {cards.length}
            </span>
            <span className="font-mono">
              D{current.domainId} • {current.subdomainCode} • {current.cardType}
            </span>
          </div>

          {/* Card Body */}
          <div
            onClick={(e) => {
              if (flipped) return;
              if ((e.target as HTMLElement).closest('button, a')) return;
              setFlipped(true);
            }}
            className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 min-h-[280px] sm:min-h-[320px] flex flex-col justify-between shadow-sm ${
              !flipped ? 'cursor-pointer' : ''
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2">
                  {current.isRetest ? (
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                      Re-test
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                      {current.isNew ? 'New Card' : `Review #${(current.fsrsState?.reps ?? 0) + 1}`}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {current.cardType}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openFeedback({
                        category: 'content',
                        entityType: 'flashcard',
                        entitySlug: current.slug,
                        entityLabel: `D${current.domainId} ${current.subdomainCode} (${current.cardType})`,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-400 hover:text-indigo-500 text-xs font-medium"
                    title="Report an issue with this flashcard"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                    <span>Report</span>
                  </button>
                  {tutor.enabled && (
                    <button
                      onClick={() => setTutorOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 text-xs font-semibold"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Tutor</span>
                    </button>
                  )}
                  <Link
                    to={`/learn/${current.lessonSlug}`}
                    className="text-xs text-slate-400 hover:text-indigo-500 truncate max-w-[180px]"
                  >
                    {current.lessonTitle}
                  </Link>
                </div>
              </div>

              <div className="flashcard-front-prose text-lg sm:text-xl font-semibold leading-snug text-slate-900 dark:text-white">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{current.front}</ReactMarkdown>
              </div>

              {current.mnemonicHint && (
                <div className="mt-4">
                  {!showHint ? (
                    <button
                      onClick={() => setShowHint(true)}
                      className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline"
                    >
                      Show mnemonic hint
                    </button>
                  ) : (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                      <span className="font-bold mr-1">Hint:</span>
                      {current.mnemonicHint}
                    </div>
                  )}
                </div>
              )}
            </div>

            {flipped ? (
              <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flashcard-prose text-sm sm:text-base leading-relaxed">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{current.back}</ReactMarkdown>
                </div>
              </div>
            ) : (
              <button
                onClick={() => setFlipped(true)}
                className="mt-8 w-full min-h-[50px] py-3.5 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 transition"
              >
                <Eye className="w-4 h-4" />
                <span>
                  Show Answer <span className="hidden md:inline">(Space)</span>
                </span>
              </button>
            )}
          </div>

          {flipped && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(
                [
                  { rating: 1, label: 'Again', cue: 'Forgot', cls: 'bg-rose-600 hover:bg-rose-500 text-white' },
                  { rating: 2, label: 'Hard', cue: 'Tough', cls: 'bg-amber-600 hover:bg-amber-500 text-white' },
                  { rating: 3, label: 'Good', cue: 'Got it', cls: 'bg-emerald-600 hover:bg-emerald-500 text-white' },
                  { rating: 4, label: 'Easy', cue: 'Instant', cls: 'bg-sky-600 hover:bg-sky-500 text-white' },
                ] as const
              ).map((b) => (
                <button
                  key={b.rating}
                  onClick={() => void rateCard(b.rating)}
                  className={`min-h-[62px] py-2.5 px-2 rounded-xl flex flex-col items-center justify-center transition ${b.cls}`}
                >
                  <span className="text-xs sm:text-sm font-bold leading-tight">
                    {b.rating}. {b.label}
                  </span>
                  <span className="text-[10px] opacity-85 leading-tight mt-0.5">{b.cue}</span>
                  <span className="text-[11px] font-semibold opacity-95 mt-0.5">
                    {mode === 'srs' ? current.previews[String(b.rating) as '1' | '2' | '3' | '4'] : 'Next'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {current && (
        <TutorDrawer
          open={tutorOpen}
          onClose={() => setTutorOpen(false)}
          contextType="flashcard"
          contextId={current.id}
          contextTitle={current.front}
        />
      )}
    </div>
  );
}
