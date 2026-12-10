import { Award, CalendarCheck, Flame, Play, ShieldAlert, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';

const DOMAINS = [
  { id: 1, name: 'D1: Security & Risk Management (16%)' },
  { id: 2, name: 'D2: Asset Security (10%)' },
  { id: 3, name: 'D3: Security Architecture & Engineering (13%)' },
  { id: 4, name: 'D4: Communication & Network Security (13%)' },
  { id: 5, name: 'D5: Identity & Access Management (13%)' },
  { id: 6, name: 'D6: Security Assessment & Testing (12%)' },
  { id: 7, name: 'D7: Security Operations (13%)' },
  { id: 8, name: 'D8: Software Development Security (10%)' },
];

export function ExamHubPage() {
  const [searchParams] = useSearchParams();
  const [domainId, setDomainId] = useState<number>(() => {
    const p = Number(searchParams.get('domain'));
    return p >= 1 && p <= 8 ? p : 1;
  });
  const [domainCount, setDomainCount] = useState(25);
  const [onlyUnseen, setOnlyUnseen] = useState(false);
  const [history, setHistory] = useState<
    Array<{
      id: string;
      mode: string;
      domainFilter: number | null;
      status: string;
      startedAt: string;
      completedAt: string | null;
      questionCount: number;
      targetCount: number;
      scaledScore: number | null;
      passed: boolean | null;
    }>
  >([]);
  const [launching, setLaunching] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    void api.examsList().then(setHistory);
  }, []);

  const launch = async (
    mode: 'quick' | 'domain' | 'weekly' | 'cat' | 'weak_spots',
    opts?: { domainId?: number; questionCount?: number },
  ) => {
    setLaunching(mode);
    try {
      const started = await api.startExam({
        mode,
        domainId: opts?.domainId,
        questionCount: opts?.questionCount,
        onlyUnseen,
      });
      navigate(`/exams/${started.sessionId}`);
    } finally {
      setLaunching(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">CISSP Exam & Testing Center</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          2,717 rationalized scenario questions with strikethrough elimination, IRT adaptive CAT, and FSRS remediation.
        </p>
      </div>

      {/* Mode Launch Cards */}
      <div className="grid md:grid-cols-2 gap-4">
        {/* CAT Simulator */}
        <div className="rounded-2xl border-2 border-indigo-500/40 bg-gradient-to-br from-indigo-600/10 to-purple-600/5 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="px-2.5 py-1 rounded-full bg-indigo-600 text-white text-[11px] font-bold uppercase">
                ISC2 CAT Simulator
              </span>
              <Award className="w-5 h-5 text-indigo-500" />
            </div>
            <h2 className="text-lg font-bold">Full Adaptive CISSP Exam</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
              100–150 adaptive questions • 180-minute timer • Forward-only (no backtracking) • Official 2024
              8-domain weighting • Ends automatically once 95% confidence passes or fails 700/1000.
            </p>
          </div>
          <button
            onClick={() => void launch('cat')}
            disabled={launching !== null}
            className="mt-5 w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition disabled:opacity-50"
          >
            <Play className="w-4 h-4" />
            <span>{launching === 'cat' ? 'Initializing CAT...' : 'Start CISSP CAT Exam'}</span>
          </button>
        </div>

        {/* Weekly Checkpoint */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold uppercase">
                Weekly Benchmark
              </span>
              <CalendarCheck className="w-5 h-5 text-emerald-500" />
            </div>
            <h2 className="text-lg font-bold">Weekly Readiness Exam (60 Qs)</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
              Proportional 8-domain checkpoint exam (72 minutes) with withheld answers until completion so you build real test stamina.
            </p>
          </div>
          <button
            onClick={() => void launch('weekly', { questionCount: 60 })}
            disabled={launching !== null}
            className="mt-5 w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition disabled:opacity-50"
          >
            {launching === 'weekly' ? 'Starting...' : 'Start 60-Q Weekly Exam'}
          </button>
        </div>

        {/* Quick Drill & Weak Spots */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Daily Drills (Instant Rationale)</h2>
            <Zap className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            See official explanations immediately after each answer and auto-enqueue mistakes into your FSRS deck.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => void launch('quick', { questionCount: 15 })}
              disabled={launching !== null}
              className="py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold transition disabled:opacity-50"
            >
              15-Q Mixed Drill
            </button>
            <button
              onClick={() => void launch('weak_spots', { questionCount: 20 })}
              disabled={launching !== null}
              className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-50"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>20-Q Weak Spots</span>
            </button>
          </div>
        </div>

        {/* Domain Deep Dive */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Domain Deep-Dive</h2>
            <Flame className="w-4 h-4 text-sky-500" />
          </div>
          <div className="space-y-2">
            <select
              value={domainId}
              onChange={(e) => setDomainId(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs outline-none"
            >
              {DOMAINS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <div className="flex items-center justify-between gap-3 text-xs">
              <label className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={onlyUnseen}
                  onChange={(e) => setOnlyUnseen(e.target.checked)}
                />
                <span>Unseen questions only</span>
              </label>
              <select
                value={domainCount}
                onChange={(e) => setDomainCount(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs"
              >
                <option value={15}>15 Questions</option>
                <option value={25}>25 Questions</option>
                <option value={50}>50 Questions</option>
              </select>
            </div>
          </div>
          <button
            onClick={() => void launch('domain', { domainId, questionCount: domainCount })}
            disabled={launching !== null}
            className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 transition disabled:opacity-50"
          >
            {launching === 'domain' ? 'Starting...' : `Start Domain ${domainId} Practice`}
          </button>
        </div>
      </div>

      {/* Exam History */}
      {history.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-bold text-sm">
            Recent Exam Sessions
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {history.map((h) => (
              <Link
                key={h.id}
                to={`/exams/${h.id}`}
                className="flex items-center justify-between px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition text-xs sm:text-sm"
              >
                <div>
                  <span className="font-bold uppercase text-indigo-600 dark:text-indigo-400 mr-2">
                    {h.mode}
                  </span>
                  {h.domainFilter && <span className="text-slate-500 mr-2">Domain {h.domainFilter}</span>}
                  <span className="text-slate-500">
                    {h.questionCount} Qs • {new Date(h.startedAt).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 font-semibold">
                  {h.status === 'in_progress' ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-xs">
                      Resume
                    </span>
                  ) : (
                    <>
                      <span>{h.scaledScore ?? 0}/1000</span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs ${
                          h.passed
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {h.passed ? 'PASS' : 'REVIEW'}
                      </span>
                    </>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
