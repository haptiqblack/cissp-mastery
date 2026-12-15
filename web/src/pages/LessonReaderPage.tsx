import {
  AlertOctagon,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Layers,
  Lightbulb,
  MessageSquarePlus,
  Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Link, useNavigate, useParams } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import { QuestionStem } from '../components/QuestionStem';
import { TutorDrawer } from '../components/TutorDrawer';
import { useAppContext } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { api, type LessonDetail, type LessonStatus } from '../lib/api';

export function LessonReaderPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { tutor } = useAppContext();
  const { openFeedback, setActiveContext } = useFeedback();
  const [lesson, setLesson] = useState<LessonDetail | null>(null);
  const [notes, setNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, string>>({});
  const [tutorOpen, setTutorOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!slug) return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.getElementById('app-main-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
    setLoading(true);
    setSelectedAnswers({});
    api
      .lessonDetail(slug)
      .then((res) => {
        setLesson(res);
        setNotes(res.notesMarkdown ?? '');
        if (res.status === 'not_started') {
          void api.updateLessonProgress(slug, { status: 'in_progress' });
        }
      })
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => {
    if (lesson) {
      setActiveContext({
        entityType: 'lesson',
        entitySlug: lesson.slug,
        entityLabel: lesson.title,
      });
    } else {
      setActiveContext(null);
    }
    return () => setActiveContext(null);
  }, [lesson, setActiveContext]);

  const setLessonStatus = async (next: LessonStatus) => {
    if (!lesson || updatingStatus) return;
    setUpdatingStatus(true);
    try {
      const res = await api.updateLessonProgress(lesson.slug, { status: next });
      setLesson((prev) =>
        prev
          ? {
              ...prev,
              status: res.status,
              completedAt: res.completedAt,
              flashcardProgress: res.flashcardProgress ?? prev.flashcardProgress,
            }
          : prev,
      );
      return res;
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleMarkReviewedAndNext = async () => {
    if (!lesson) return;
    if (lesson.status === 'not_started' || lesson.status === 'in_progress') {
      await setLessonStatus('reviewed');
    }
    if (lesson.nextLesson) {
      navigate(`/learn/${lesson.nextLesson.slug}`);
    }
  };

  const toggleBookmark = async () => {
    if (!lesson) return;
    const res = await api.updateLessonProgress(lesson.slug, { bookmarked: !lesson.bookmarked });
    setLesson({ ...lesson, bookmarked: res.bookmarked });
  };

  const saveNotes = async () => {
    if (!lesson) return;
    setSavingNotes(true);
    try {
      await api.updateLessonProgress(lesson.slug, { notesMarkdown: notes });
    } finally {
      setSavingNotes(false);
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading concept lesson...</div>;
  }
  if (!lesson) {
    return <div className="py-12 text-center text-sm text-rose-500">Lesson not found.</div>;
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/learn?domain=${lesson.domainId}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-indigo-500"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>
            Domain {lesson.domainId}: {lesson.domainName}
          </span>
        </Link>

        <div className="flex items-center gap-2">
          {tutor.enabled && (
            <button
              onClick={() => setTutorOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-xs font-semibold hover:bg-indigo-500/25 transition"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Ask AI Tutor</span>
            </button>
          )}
          <button
            onClick={() =>
              openFeedback({
                category: 'content',
                entityType: 'lesson',
                entitySlug: lesson.slug,
                entityLabel: lesson.title,
              })
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 hover:text-indigo-500 transition"
            title="Report issue with this lesson"
            aria-label="Report issue with this lesson"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>Report</span>
          </button>
          <button
            onClick={() => void toggleBookmark()}
            className={`p-2 rounded-xl border transition ${
              lesson.bookmarked
                ? 'border-amber-500 bg-amber-500/15 text-amber-500'
                : 'border-slate-200 dark:border-slate-800 text-slate-400 hover:text-slate-600'
            }`}
            title="Bookmark lesson"
          >
            <Bookmark className={`w-4 h-4 ${lesson.bookmarked ? 'fill-amber-500' : ''}`} />
          </button>
          {lesson.status === 'mastered' ? (
            <button
              onClick={() => void setLessonStatus('reviewed')}
              disabled={updatingStatus}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold transition hover:opacity-90"
              title="Auto-promoted via flashcards (click to revert to Reviewed)"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Mastered ★</span>
            </button>
          ) : lesson.status === 'reviewed' ? (
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600/15 text-sky-600 dark:text-sky-300 border border-sky-500/30 text-xs font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                <span>Reviewed ✓</span>
              </span>
              <button
                type="button"
                onClick={() => void setLessonStatus('mastered')}
                disabled={updatingStatus}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-500 hover:text-emerald-500 hover:border-emerald-500/40 transition"
                title="Manually override to Mastered"
              >
                Override: Mastered
              </button>
            </div>
          ) : (
            <button
              onClick={() => void setLessonStatus('reviewed')}
              disabled={updatingStatus}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-xs font-semibold transition"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Mark Reviewed</span>
            </button>
          )}
        </div>
      </div>

      {/* Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400 mb-2">
          <span>Subdomain {lesson.subdomainCode}</span>
          <span>•</span>
          <span>{lesson.estimatedMinutes} min read</span>
          <span>•</span>
          <span>OSG Ch. {lesson.sourceChapters.join(', ')}</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight">{lesson.title}</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-2">{lesson.summary}</p>

        {/* Flashcard Mastery Progress Strip */}
        {lesson.flashcardProgress && lesson.flashcardProgress.total > 0 && (
          <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1 space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Flashcard Mastery: {lesson.flashcardProgress.retained} / {lesson.flashcardProgress.total} retained ({lesson.flashcardProgress.pct}%)
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {lesson.status === 'mastered'
                    ? 'Mastered threshold met'
                    : 'Reach 80% after reviewing to auto-master'}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{
                    width: `${Math.round(
                      (lesson.flashcardProgress.retained / lesson.flashcardProgress.total) * 100,
                    )}%`,
                  }}
                />
                <div
                  className="h-full bg-indigo-500/70 transition-all"
                  style={{
                    width: `${Math.round(
                      (lesson.flashcardProgress.learning / lesson.flashcardProgress.total) * 100,
                    )}%`,
                  }}
                />
              </div>
            </div>
            <Link
              to={`/flashcards?lesson=${lesson.slug}`}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shrink-0 transition"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Practice Lesson Cards</span>
            </Link>
          </div>
        )}

        {/* Think Like a Manager Callout */}
        <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-bold text-xs uppercase tracking-wider mb-1">
            <Lightbulb className="w-4 h-4" />
            <span>Think Like a Manager (CISSP Lens)</span>
          </div>
          <div className="inline-prose text-sm text-slate-800 dark:text-amber-100/90 leading-relaxed">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{lesson.managerMindset}</ReactMarkdown>
          </div>
        </div>

        {/* Main Markdown Lesson */}
        <div className="lesson-prose mt-4">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{lesson.bodyMarkdown}</ReactMarkdown>
        </div>
      </div>

      {/* Exam Traps & Key Takeaways */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-rose-500/25 bg-rose-500/5 p-5">
          <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-bold text-xs uppercase tracking-wider mb-3">
            <AlertOctagon className="w-4 h-4" />
            <span>Common Exam Traps</span>
          </div>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            {lesson.examTraps.map((trap, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-rose-500 font-bold">•</span>
                <div className="inline-prose min-w-0">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{trap}</ReactMarkdown>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-5">
          <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-xs uppercase tracking-wider mb-3">
            <CheckCircle2 className="w-4 h-4" />
            <span>Key Takeaways</span>
          </div>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            {lesson.keyTakeaways.map((k, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-emerald-500 font-bold">✓</span>
                <div className="inline-prose min-w-0">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{k}</ReactMarkdown>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Quick Comprehension Check */}
      {lesson.checkQuestions.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div>
            <h2 className="text-lg font-bold">Comprehension Check</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Test your grasp of this concept with official scenario questions linked to this lesson.
            </p>
          </div>
          {lesson.checkQuestions.slice(0, 3).map((q, idx) => {
            const chosen = selectedAnswers[q.id];
            const revealed = chosen !== undefined;
            return (
              <div
                key={q.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-medium min-w-0 flex-1 flex items-start gap-1.5">
                    <span className="text-indigo-500 font-bold shrink-0">Q{idx + 1}.</span>
                    <QuestionStem stem={q.stem} className="min-w-0 flex-1" />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openFeedback({
                        category: 'content',
                        entityType: 'question',
                        entitySlug: q.slug,
                        entityLabel: `Check Q in ${lesson.title}`,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 hover:text-indigo-500 shrink-0"
                    title="Report an issue with this question"
                  >
                    <MessageSquarePlus className="w-3 h-3" />
                    <span>Report</span>
                  </button>
                </div>
                <div className="grid gap-2">
                  {Object.entries(q.options).map(([letter, text]) => {
                    const isRight = q.correctOption.split(',').includes(letter);
                    const isPicked = chosen === letter;
                    let cls =
                      'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-400';
                    if (revealed) {
                      if (isRight) cls = 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
                      else if (isPicked) cls = 'border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300';
                    }
                    return (
                      <button
                        key={letter}
                        disabled={revealed}
                        onClick={() => setSelectedAnswers((p) => ({ ...p, [q.id]: letter }))}
                        className={`text-left px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm transition ${cls}`}
                      >
                        <span className="font-bold mr-2">{letter}.</span>
                        {text}
                      </button>
                    );
                  })}
                </div>
                {revealed && (
                  <div className="text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                    <span className="font-bold text-emerald-600 dark:text-emerald-400 mr-1">
                      Answer {q.correctOption}:
                    </span>
                    {q.explanation}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Personal Study Notes */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-bold">Personal Study Notes</h2>
          <button
            onClick={() => void saveNotes()}
            disabled={savingNotes}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-500 disabled:opacity-50"
          >
            {savingNotes ? 'Saving...' : 'Save Notes'}
          </button>
        </div>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={4}
          placeholder="Jot down mnemonics, weak spots, or work examples for this lesson..."
          className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-sm outline-none focus:border-indigo-500"
        />
      </div>

      {/* Bottom Lesson Completion & Navigation Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {lesson.prevLesson ? (
            <Link
              to={`/learn/${lesson.prevLesson.slug}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-indigo-400 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="truncate max-w-[180px]">{lesson.prevLesson.title}</span>
            </Link>
          ) : (
            <Link
              to={`/learn?domain=${lesson.domainId}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Curriculum</span>
            </Link>
          )}
          {lesson.flashcardProgress?.total > 0 && (
            <Link
              to={`/flashcards?lesson=${lesson.slug}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 text-xs font-semibold hover:bg-indigo-500/20 transition"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Practice Cards ({lesson.flashcardProgress.retained}/{lesson.flashcardProgress.total})</span>
            </Link>
          )}
        </div>

        <div className="flex items-center justify-end gap-2">
          {lesson.nextLesson ? (
            <button
              type="button"
              onClick={() => void handleMarkReviewedAndNext()}
              disabled={updatingStatus}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold transition disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {lesson.status === 'reviewed' || lesson.status === 'mastered'
                  ? `Next: ${lesson.nextLesson.title}`
                  : 'Mark Reviewed & Next Lesson'}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                void setLessonStatus(
                  lesson.status === 'not_started' || lesson.status === 'in_progress'
                    ? 'reviewed'
                    : lesson.status,
                )
              }
              disabled={updatingStatus || lesson.status === 'reviewed' || lesson.status === 'mastered'}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold transition disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {lesson.status === 'mastered'
                  ? 'Mastered ★'
                  : lesson.status === 'reviewed'
                    ? 'Reviewed ✓'
                    : 'Mark Final Lesson Reviewed'}
              </span>
            </button>
          )}
        </div>
      </div>

      <TutorDrawer
        open={tutorOpen}
        onClose={() => setTutorOpen(false)}
        contextType="lesson"
        contextId={lesson.slug}
        contextTitle={lesson.title}
      />
    </div>
  );
}
