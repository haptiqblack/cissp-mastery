import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Flag,
  Layers,
  MessageSquarePlus,
  Sparkles,
  Strikethrough,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Link, useParams } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import { QuestionStem } from '../components/QuestionStem';
import { TutorDrawer } from '../components/TutorDrawer';
import { useAppContext } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { api, type ExamQuestion, type ExamReviewItem, type ExamSessionDetail } from '../lib/api';

function formatClock(totalSec: number): string {
  const s = Math.max(0, totalSec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function ExamRunnerPage() {
  const { id } = useParams<{ id: string }>();
  const { tutor } = useAppContext();
  const { openFeedback, setActiveContext } = useFeedback();
  const [session, setSession] = useState<ExamSessionDetail | null>(null);
  const [currentQ, setCurrentQ] = useState<ExamQuestion | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [eliminated, setEliminated] = useState<string[]>([]);
  const [flagged, setFlagged] = useState(false);
  const [instantFeedback, setInstantFeedback] = useState<{
    isCorrect: boolean;
    correctOption: string;
    explanation: string;
    nextQuestion: ExamQuestion | null;
    sessionCompleted: boolean;
  } | null>(null);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'missed' | 'flagged'>('all');
  const [tutorTarget, setTutorTarget] = useState<{ id: number; title: string } | null>(null);
  const [enqueuedMsg, setEnqueuedMsg] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const questionStartRef = useRef<number>(Date.now());

  const loadSession = useCallback(async () => {
    if (!id) return;
    const data = await api.examDetail(id);
    setSession(data);
    setCurrentQ(data.currentQuestion);
    const elapsed = Math.floor((Date.now() - Date.parse(data.startedAt)) / 1000);
    setSecondsLeft(Math.max(0, data.timeLimitSec - elapsed));
    questionStartRef.current = Date.now();
  }, [id]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    if (!session || session.status !== 'in_progress') return;
    const timer = setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [session?.status]);

  useEffect(() => {
    if (session?.status === 'in_progress' && currentQ) {
      setActiveContext({
        entityType: 'question',
        entitySlug: currentQ.slug,
        entityLabel: `D${currentQ.domainId} ${currentQ.subdomainCode} (${currentQ.source})`,
      });
    } else {
      setActiveContext(null);
    }
    return () => setActiveContext(null);
  }, [session?.status, currentQ, setActiveContext]);

  const toggleChoice = (letter: string) => {
    if (instantFeedback || !currentQ) return;
    if (currentQ.isMultiSelect) {
      setSelected((prev) => (prev.includes(letter) ? prev.filter((x) => x !== letter) : [...prev, letter]));
    } else {
      setSelected([letter]);
    }
  };

  const toggleEliminate = (e: React.MouseEvent, letter: string) => {
    e.stopPropagation();
    if (instantFeedback) return;
    setEliminated((prev) => (prev.includes(letter) ? prev.filter((x) => x !== letter) : [...prev, letter]));
    setSelected((prev) => prev.filter((x) => x !== letter));
  };

  const handleSubmitAnswer = async () => {
    if (!session || !currentQ || selected.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      const timeSpentSec = Math.max(1, Math.round((Date.now() - questionStartRef.current) / 1000));
      const res = await api.submitExamAnswer(session.id, {
        questionId: currentQ.id,
        selectedOption: [...selected].sort().join(','),
        flagged,
        eliminatedOptions: eliminated,
        timeSpentSec,
      });

      if (res.explanation !== null && res.isCorrect !== null && res.correctOption !== null) {
        // Practice modes show immediate rationale
        setInstantFeedback({
          isCorrect: res.isCorrect,
          correctOption: res.correctOption,
          explanation: res.explanation,
          nextQuestion: res.nextQuestion,
          sessionCompleted: res.sessionStatus === 'completed',
        });
      } else if (res.sessionStatus === 'completed') {
        await loadSession();
      } else {
        setCurrentQ(res.nextQuestion);
        setSelected([]);
        setEliminated([]);
        setFlagged(false);
        setSession((prev) =>
          prev
            ? { ...prev, questionCount: res.answeredCount, thetaEstimate: res.thetaEstimate }
            : prev,
        );
        questionStartRef.current = Date.now();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleContinueAfterFeedback = async () => {
    if (!instantFeedback) return;
    if (instantFeedback.sessionCompleted || !instantFeedback.nextQuestion) {
      setInstantFeedback(null);
      await loadSession();
      return;
    }
    setCurrentQ(instantFeedback.nextQuestion);
    setInstantFeedback(null);
    setSelected([]);
    setEliminated([]);
    setFlagged(false);
    setSession((prev) => (prev ? { ...prev, questionCount: prev.questionCount + 1 } : prev));
    questionStartRef.current = Date.now();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.getElementById('app-main-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFinishEarly = async () => {
    if (!session) return;
    await api.finishExam(session.id);
    await loadSession();
  };

  const handleRemediateMissed = async () => {
    if (!session) return;
    const res = await api.remediateExam(session.id);
    setEnqueuedMsg(`Added ${res.enqueuedCount} missed/flagged question(s) to your FSRS remediation queue.`);
  };

  if (!session) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading exam session...</div>;
  }

  // COMPLETED REVIEW SCREEN
  if (session.status === 'completed') {
    const correctCount = session.answers.filter((a) => a.isCorrect).length;
    const filteredAnswers: ExamReviewItem[] = session.answers.filter((a) => {
      if (reviewFilter === 'missed') return !a.isCorrect;
      if (reviewFilter === 'flagged') return a.flagged;
      return true;
    });

    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <div
          className={`rounded-2xl border p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            session.passed
              ? 'border-emerald-500/30 bg-emerald-500/10'
              : 'border-rose-500/30 bg-rose-500/10'
          }`}
        >
          <div>
            <div className="text-xs font-bold uppercase tracking-wider opacity-80">
              {session.mode.toUpperCase()} Result
            </div>
            <h1 className="text-2xl font-bold mt-1">
              {session.passed ? 'PASSING SCORE ACHIEVED' : 'BELOW PASSING THRESHOLD'}
            </h1>
            <p className="text-sm mt-1 opacity-90">
              Scaled Score: <strong>{session.scaledScore ?? 0} / 1000</strong> (700 required) •{' '}
              {correctCount} / {session.answers.length} correct (
              {session.answers.length > 0 ? Math.round((correctCount / session.answers.length) * 100) : 0}%)
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => void handleRemediateMissed()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Add Missed to SRS</span>
            </button>
            <Link
              to="/exams"
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              Exam Center
            </Link>
          </div>
        </div>

        {enqueuedMsg && (
          <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
            {enqueuedMsg}
          </div>
        )}

        <div className="flex items-center gap-2">
          {(['all', 'missed', 'flagged'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setReviewFilter(f)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold capitalize transition ${
                reviewFilter === f
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {f} (
              {f === 'all'
                ? session.answers.length
                : f === 'missed'
                  ? session.answers.filter((a) => !a.isCorrect).length
                  : session.answers.filter((a) => a.flagged).length}
              )
            </button>
          ))}
        </div>

        <div className="space-y-4">
          {filteredAnswers.map((a, idx) => (
            <div
              key={a.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  {a.isCorrect ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-500" />
                  )}
                  <span className="font-bold">Q{idx + 1}</span>
                  <span className="text-slate-400">
                    Domain {a.domainId} ({a.subdomainCode})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openFeedback({
                        category: 'content',
                        entityType: 'question',
                        entitySlug: a.slug,
                        entityLabel: `D${a.domainId} ${a.subdomainCode} (${a.source})`,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-indigo-500 font-medium"
                    title="Report an issue with this question"
                  >
                    <MessageSquarePlus className="w-3 h-3" />
                    <span>Report</span>
                  </button>
                  <Link
                    to={`/learn/${a.lessonSlug}`}
                    className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
                  >
                    Review Concept →
                  </Link>
                  {tutor.enabled && (
                    <button
                      onClick={() => setTutorTarget({ id: a.id, title: a.stem.slice(0, 80) })}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 font-semibold"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Explain</span>
                    </button>
                  )}
                </div>
              </div>

              <QuestionStem stem={a.stem} className="text-sm font-medium" />

              <div className="grid gap-1.5 text-xs">
                {Object.entries(a.options).map(([letter, txt]) => {
                  const isRight = a.correctOption.split(',').includes(letter);
                  const isPicked = a.selectedOption?.split(',').includes(letter);
                  let cls = 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300';
                  if (isRight) cls = 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-medium';
                  else if (isPicked) cls = 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300';
                  return (
                    <div key={letter} className={`px-3 py-2 rounded-lg border flex items-start justify-between gap-2 ${cls}`}>
                      <div className="flex items-start gap-1.5 min-w-0">
                        <span className="font-bold shrink-0">{letter}.</span>
                        <div className="inline-prose min-w-0">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{txt}</ReactMarkdown>
                        </div>
                      </div>
                      {a.isMultiSelect && (isRight || isPicked) && (
                        <div className="flex items-center gap-1 shrink-0 text-[10px] font-bold uppercase">
                          {isPicked && (
                            <span
                              className={`px-1.5 py-0.5 rounded ${
                                isRight
                                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              Your pick
                            </span>
                          )}
                          {isRight && !isPicked && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                              Correct
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300 space-y-1">
                <div className="font-bold text-indigo-600 dark:text-indigo-400">Rationale</div>
                <div className="exam-prose">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{a.explanation}</ReactMarkdown>
                </div>
              </div>
            </div>
          ))}
        </div>

        {tutorTarget && (
          <TutorDrawer
            open={true}
            onClose={() => setTutorTarget(null)}
            contextType="question"
            contextId={tutorTarget.id}
            contextTitle={tutorTarget.title}
          />
        )}
      </div>
    );
  }

  // ACTIVE QUESTION RUNNER
  if (!currentQ) {
    return (
      <div className="py-12 text-center space-y-3">
        <p className="text-sm text-slate-500">No remaining questions in this session.</p>
        <button
          onClick={() => void handleFinishEarly()}
          className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold"
        >
          Complete &amp; Score Exam
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Top Runner Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
        <div className="flex items-center gap-3 text-xs font-semibold">
          <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white uppercase">
            {session.mode}
          </span>
          <span>
            Question {session.questionCount + 1}
            {session.mode === 'cat' ? ' (100–150)' : ` of ${session.targetCount}`}
          </span>
          {session.mode === 'cat' && (
            <span className="hidden sm:inline text-slate-400">Forward-Only Adaptive</span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-mono font-semibold text-slate-600 dark:text-slate-300">
            <Clock className="w-4 h-4 text-indigo-500" />
            <span>{formatClock(secondsLeft)}</span>
          </div>
          <button
            onClick={() => void handleFinishEarly()}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            End Exam
          </button>
        </div>
      </div>

      {/* Question Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          {currentQ.isMultiSelect ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 font-semibold">
              Multi-Select: Choose all that apply ({selected.length} selected)
            </span>
          ) : (
            <span>Select the BEST answer</span>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                openFeedback({
                  category: 'content',
                  entityType: 'question',
                  entitySlug: currentQ.slug,
                  entityLabel: `D${currentQ.domainId} ${currentQ.subdomainCode} (${currentQ.source})`,
                })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-indigo-500 text-xs font-semibold transition"
              title="Report an issue with this question"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>Report</span>
            </button>
            <button
              onClick={() => setFlagged((f) => !f)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold transition ${
                flagged
                  ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-400'
                  : 'border-slate-200 dark:border-slate-800 text-slate-500'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              <span>{flagged ? 'Flagged' : 'Flag'}</span>
            </button>
          </div>
        </div>

        <QuestionStem
          stem={currentQ.stem}
          className="text-base sm:text-lg font-medium text-slate-900 dark:text-white"
        />

        <div className="space-y-2.5">
          {Object.entries(currentQ.options).map(([letter, text]) => {
            const isElim = eliminated.includes(letter);
            const isSel = selected.includes(letter);
            const isRight = instantFeedback?.correctOption.split(',').includes(letter);

            let cardCls =
              'border-slate-200 dark:border-slate-800 hover:border-indigo-400 bg-slate-50/50 dark:bg-slate-950/50';
            if (instantFeedback) {
              if (isRight) cardCls = 'border-emerald-500 bg-emerald-500/15';
              else if (isSel) cardCls = 'border-rose-500 bg-rose-500/15';
            } else if (isSel) {
              cardCls = 'border-indigo-600 bg-indigo-600/10 ring-1 ring-indigo-500';
            }

            return (
              <div
                key={letter}
                onClick={() => toggleChoice(letter)}
                className={`flex items-start justify-between gap-3 min-h-[52px] p-3.5 rounded-xl border cursor-pointer transition ${cardCls}`}
              >
                <div className={`text-sm flex-1 flex items-start gap-2.5 min-w-0 ${isElim ? 'line-through opacity-45' : ''}`}>
                  {currentQ.isMultiSelect && (
                    <span
                      aria-hidden="true"
                      className={`w-4 h-4 mt-1 rounded border flex items-center justify-center shrink-0 transition ${
                        instantFeedback
                          ? isRight
                            ? 'border-emerald-500 bg-emerald-500 text-white'
                            : isSel
                              ? 'border-rose-500 bg-rose-500 text-white'
                              : 'border-slate-300 dark:border-slate-700'
                          : isSel
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                      }`}
                    >
                      {(isSel || (instantFeedback && isRight)) && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  )}
                  <span className="font-bold text-indigo-600 dark:text-indigo-400 shrink-0 leading-relaxed">
                    {letter}.
                  </span>
                  <div className="inline-prose min-w-0 flex-1">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
                  </div>
                </div>
                {!instantFeedback && (
                  <button
                    type="button"
                    onClick={(e) => toggleEliminate(e, letter)}
                    title="Strikethrough / eliminate option"
                    className={`p-1.5 rounded-lg border text-xs shrink-0 transition ${
                      isElim
                        ? 'border-amber-500 bg-amber-500/15 text-amber-600'
                        : 'border-transparent text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Strikethrough className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {instantFeedback && (
          <div
            className={`rounded-xl border p-4 space-y-2 ${
              instantFeedback.isCorrect
                ? 'border-emerald-500/30 bg-emerald-500/10'
                : 'border-rose-500/30 bg-rose-500/10'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm">
                {instantFeedback.isCorrect ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span className="text-emerald-700 dark:text-emerald-300">
                      {currentQ.isMultiSelect
                        ? `Correct! (${instantFeedback.correctOption})`
                        : 'Correct!'}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    <span className="text-rose-700 dark:text-rose-300">
                      Incorrect — Your answer: {[...selected].sort().join(',') || '—'} • Correct:{' '}
                      {instantFeedback.correctOption}
                    </span>
                  </>
                )}
              </div>
              {tutor.enabled && (
                <button
                  onClick={() => setTutorTarget({ id: currentQ.id, title: currentQ.stem.slice(0, 80) })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Ask AI Tutor</span>
                </button>
              )}
            </div>
            <div className="exam-prose text-xs sm:text-sm text-slate-700 dark:text-slate-200">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{instantFeedback.explanation}</ReactMarkdown>
            </div>
          </div>
        )}

        <div className="flex justify-end pt-1">
          {!instantFeedback ? (
            <button
              onClick={() => void handleSubmitAnswer()}
              disabled={selected.length === 0 || submitting}
              className="w-full sm:w-auto min-h-[46px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition disabled:opacity-40"
            >
              {submitting ? 'Submitting...' : session.mode === 'cat' ? 'Submit & Next' : 'Submit Answer'}
            </button>
          ) : (
            <button
              onClick={() => void handleContinueAfterFeedback()}
              className="w-full sm:w-auto min-h-[46px] px-6 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold"
            >
              {instantFeedback.sessionCompleted ? 'View Exam Summary' : 'Next Question →'}
            </button>
          )}
        </div>
      </div>

      {tutorTarget && (
        <TutorDrawer
          open={true}
          onClose={() => setTutorTarget(null)}
          contextType="question"
          contextId={tutorTarget.id}
          contextTitle={tutorTarget.title}
        />
      )}
    </div>
  );
}
