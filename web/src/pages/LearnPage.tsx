import { Bookmark, CheckCircle2, ChevronDown, ChevronRight, Clock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, type DomainInfo, type LessonSummary } from '../lib/api';

export function LearnPage() {
  const [searchParams] = useSearchParams();
  const initialDomain = searchParams.get('domain') ? Number(searchParams.get('domain')) : null;
  const [domains, setDomains] = useState<DomainInfo[]>([]);
  const [lessons, setLessons] = useState<LessonSummary[]>([]);
  const [expanded, setExpanded] = useState<Set<number>>(
    () => new Set(initialDomain ? [initialDomain] : [1]),
  );
  const [filterText, setFilterText] = useState('');
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api.domains(), api.lessons()])
      .then(([d, l]) => {
        setDomains(d);
        setLessons(l);
      })
      .finally(() => setLoading(false));
  }, []);

  const toggleDomain = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading 8-Domain Curriculum...</div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">CISSP Concept Curriculum</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            56 structured lessons covering all 8 ISC2 2024 domains with Manager Mindset callouts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter lessons..."
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs outline-none focus:border-indigo-500"
          />
          <button
            onClick={() => setOnlyBookmarked((p) => !p)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition ${
              onlyBookmarked
                ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Saved</span>
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {domains.map((dom) => {
          const domLessons = lessons.filter((l) => {
            if (l.domainId !== dom.id) return false;
            if (onlyBookmarked && !l.bookmarked) return false;
            if (filterText.trim()) {
              const q = filterText.toLowerCase();
              return (
                l.title.toLowerCase().includes(q) ||
                l.summary.toLowerCase().includes(q) ||
                l.subdomainCode.includes(q)
              );
            }
            return true;
          });

          const isOpen = expanded.has(dom.id) || filterText.trim().length > 0 || onlyBookmarked;
          const domAllLessons = lessons.filter((l) => l.domainId === dom.id);
          const reviewedOrMasteredCount = domAllLessons.filter(
            (l) => l.status === 'reviewed' || l.status === 'mastered',
          ).length;
          const masteredCount = domAllLessons.filter((l) => l.status === 'mastered').length;
          const totalCount = domAllLessons.length;

          if ((filterText.trim() || onlyBookmarked) && domLessons.length === 0) return null;

          return (
            <div
              key={dom.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
            >
              <button
                onClick={() => toggleDomain(dom.id)}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    <span>Domain {dom.id}</span>
                    <span>•</span>
                    <span>{dom.weightPct}% Exam Weight</span>
                    <span>•</span>
                    <span>
                      {reviewedOrMasteredCount}/{totalCount} Reviewed • {masteredCount} Mastered
                    </span>
                  </div>
                  <div className="text-base font-bold mt-0.5 truncate">{dom.name}</div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                    {dom.stats?.masteryScore ?? 0}%
                  </span>
                  {isOpen ? (
                    <ChevronDown className="w-5 h-5 text-slate-400" />
                  ) : (
                    <ChevronRight className="w-5 h-5 text-slate-400" />
                  )}
                </div>
              </button>

              {isOpen && (
                <div className="border-t border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                  {domLessons.map((les) => (
                    <Link
                      key={les.slug}
                      to={`/learn/${les.slug}`}
                      className="flex items-start justify-between gap-4 px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono font-semibold text-indigo-500">
                            {les.subdomainCode}
                          </span>
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {les.estimatedMinutes}m
                          </span>
                          {les.bookmarked && <Bookmark className="w-3 h-3 text-amber-500 fill-amber-500" />}
                        </div>
                        <div className="font-semibold text-sm mt-0.5">{les.title}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                          {les.summary}
                        </div>
                        {les.flashcardProgress && les.flashcardProgress.total > 0 && (
                          <div className="mt-2 max-w-sm space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                              <span>
                                Flashcards: {les.flashcardProgress.retained}/{les.flashcardProgress.total} retained ({les.flashcardProgress.pct}%)
                                {les.flashcardProgress.learning > 0
                                  ? ` • ${les.flashcardProgress.learning} learning`
                                  : ''}
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                              <div
                                className="h-full bg-emerald-500 transition-all"
                                style={{
                                  width: `${Math.round(
                                    (les.flashcardProgress.retained / les.flashcardProgress.total) * 100,
                                  )}%`,
                                }}
                              />
                              <div
                                className="h-full bg-indigo-500/70 transition-all"
                                style={{
                                  width: `${Math.round(
                                    (les.flashcardProgress.learning / les.flashcardProgress.total) * 100,
                                  )}%`,
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="shrink-0 mt-1">
                        {les.status === 'mastered' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Mastered ★
                          </span>
                        ) : les.status === 'reviewed' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400 text-[11px] font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Reviewed ✓
                          </span>
                        ) : les.status === 'in_progress' ? (
                          <span className="inline-flex px-2.5 py-1 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 text-[11px] font-semibold">
                            In Progress
                          </span>
                        ) : (
                          <span className="inline-flex px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 text-[11px] font-medium">
                            Not Started
                          </span>
                        )}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
