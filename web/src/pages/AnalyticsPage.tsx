import { AlertTriangle, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CartesianGrid,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, type AnalyticsOverview, type WeeklyDigest } from '../lib/api';

export function AnalyticsPage() {
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [weekly, setWeekly] = useState<WeeklyDigest | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    Promise.all([api.analyticsOverview(), api.analyticsWeekly()])
      .then(([o, w]) => {
        setOverview(o);
        setWeekly(w);
      })
      .finally(() => setLoading(false));
  }, []);

  const drillWeakSpots = async () => {
    const started = await api.startExam({ mode: 'weak_spots', questionCount: 20 });
    navigate(`/exams/${started.sessionId}`);
  };

  if (loading || !overview || !weekly) {
    return <div className="py-12 text-center text-sm text-slate-500">Computing mastery analytics...</div>;
  }

  const radarData = overview.domains.map((d) => ({
    domain: d.code,
    mastery: d.masteryScore,
    accuracy: d.examAccuracyPct,
  }));

  const scoreTrend = [...overview.examHistory]
    .filter((e) => e.scaledScore !== null)
    .reverse()
    .map((e, i) => ({
      name: `#${i + 1} ${e.mode.toUpperCase()}`,
      score: e.scaledScore ?? 0,
    }));

  const activityMap = new Map(overview.activityHeatmap.map((d) => [d.date, d]));
  const last84Days: Array<{ date: string; mins: number }> = [];
  const base = new Date();
  for (let i = 83; i >= 0; i--) {
    const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
    const d = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    last84Days.push({ date: d, mins: activityMap.get(d)?.minutesStudied ?? 0 });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mastery & Weekly Readiness</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Composite score: 20% lessons + 30% FSRS memory retrievability + 50% exam accuracy.
          </p>
        </div>
        <div className="px-4 py-2 rounded-2xl bg-indigo-600 text-white text-sm font-bold">
          Overall Readiness: {overview.overallReadinessScore}%
        </div>
      </div>

      {/* Weekly Digest */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-base">
            <TrendingUp className="w-5 h-5 text-indigo-500" />
            <span>Weekly Review ({weekly.periodStart} → {weekly.periodEnd})</span>
          </div>
          <button
            onClick={() => void drillWeakSpots()}
            className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
          >
            Drill Weak Spots (20 Qs)
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-400">Minutes Studied</div>
            <div className="text-xl font-bold mt-1">{weekly.currentWeek.minutesStudied}m</div>
            <div className="text-slate-500 mt-0.5">Prev: {weekly.previousWeek.minutesStudied}m</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-400">Flashcards Reviewed</div>
            <div className="text-xl font-bold mt-1">{weekly.currentWeek.cardsReviewed}</div>
            <div className="text-slate-500 mt-0.5">Prev: {weekly.previousWeek.cardsReviewed}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-400">Questions Answered</div>
            <div className="text-xl font-bold mt-1">{weekly.currentWeek.questionsAnswered}</div>
            <div className="text-slate-500 mt-0.5">Prev: {weekly.previousWeek.questionsAnswered}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-400">7-Day Accuracy</div>
            <div className="text-xl font-bold mt-1">{weekly.currentWeek.accuracyPct}%</div>
            <div className="text-slate-500 mt-0.5">Prev: {weekly.previousWeek.accuracyPct}%</div>
          </div>
        </div>

        <div className="text-xs text-slate-600 dark:text-slate-300 bg-indigo-500/10 border border-indigo-500/20 rounded-xl px-3.5 py-2.5">
          <strong>Next Recommended Focus:</strong> {weekly.recommendedAction}
        </div>
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="font-bold text-sm mb-3">8-Domain Mastery Radar</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData}>
                <PolarGrid stroke="#334155" strokeOpacity={0.35} />
                <PolarAngleAxis dataKey="domain" tick={{ fontSize: 12 }} />
                <Radar
                  name="Mastery %"
                  dataKey="mastery"
                  stroke="#6366f1"
                  fill="#6366f1"
                  fillOpacity={0.35}
                />
                <Tooltip />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="font-bold text-sm mb-3">Exam Score Progression (700 Passing Target)</h2>
          {scoreTrend.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-xs text-slate-500">
              Complete an exam or weekly checkpoint to plot your score trajectory.
            </div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={scoreTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" strokeOpacity={0.25} />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 1000]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <ReferenceLine y={700} stroke="#10b981" strokeDasharray="4 4" label="700 Pass" />
                  <Line type="monotone" dataKey="score" stroke="#6366f1" strokeWidth={2.5} dot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Weakest Subdomains & 12-Week Activity Grid */}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center gap-2 font-bold text-sm mb-3">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            <span>Weakest Subdomains (Min 2 Attempts)</span>
          </div>
          {overview.weakestSubdomains.length === 0 ? (
            <p className="text-xs text-slate-500">Answer practice questions to surface weak subdomains.</p>
          ) : (
            <div className="space-y-2.5">
              {overview.weakestSubdomains.map((s) => (
                <div
                  key={s.subdomainCode}
                  className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950"
                >
                  <div className="min-w-0 pr-3">
                    <span className="font-mono font-bold text-indigo-500 mr-2">{s.subdomainCode}</span>
                    <span className="text-slate-700 dark:text-slate-300">{s.subdomainName}</span>
                  </div>
                  <span className="font-bold shrink-0">
                    {s.accuracyPct}% ({s.correct}/{s.answered})
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="font-bold text-sm mb-3">12-Week Consistency Heatmap</h2>
          <div className="grid grid-cols-12 gap-1.5">
            {last84Days.map((d) => {
              const cls =
                d.mins >= 45
                  ? 'bg-emerald-500'
                  : d.mins >= 20
                    ? 'bg-emerald-500/65'
                    : d.mins > 0
                      ? 'bg-emerald-500/30'
                      : 'bg-slate-100 dark:bg-slate-800';
              return (
                <div
                  key={d.date}
                  title={`${d.date}: ${d.mins} min`}
                  className={`aspect-square rounded-sm ${cls}`}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
