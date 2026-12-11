import {
  AlertOctagon,
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  Lightbulb,
  MessageSquarePlus,
  Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Link, useParams } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import { TutorDrawer } from '../components/TutorDrawer';
import { useAppContext } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { api, type LessonDetail } from '../lib/api';

export function LessonReaderPage() {
  const { slug } = useParams<{ slug: string }>();
  const { tutor } = useAppContext();
  const { openFeedback } = useFeedback();
  const [lesson, setLesson] = useState<LessonDetail | null>(null);
  const [notes, setNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, string>>({});
  const [tutorOpen, setTutorOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!slug) return;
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

  const toggleMastered = async () => {
    if (!lesson) return;
    const next = lesson.status === 'mastered' ? 'in_progress' : 'mastered';
    const res = await api.updateLessonProgress(lesson.slug, { status: next });
    setLesson({ ...lesson, status: res.status as LessonDetail['status'] });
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
          <button
            onClick={() => void toggleMastered()}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
              lesson.status === 'mastered'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{lesson.status === 'mastered' ? 'Mastered' : 'Mark Mastered'}</span>
          </button>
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

        {/* Think Like a Manager Callout */}
        <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-bold text-xs uppercase tracking-wider mb-1">
            <Lightbulb className="w-4 h-4" />
            <span>Think Like a Manager (CISSP Lens)</span>
          </div>
          <p className="text-sm text-slate-800 dark:text-amber-100/90 leading-relaxed">
            {lesson.managerMindset}
          </p>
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
                <span>{trap}</span>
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
                <span>{k}</span>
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
                  <div className="text-sm font-medium">
                    <span className="text-indigo-500 font-bold mr-1.5">Q{idx + 1}.</span>
                    {q.stem}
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
