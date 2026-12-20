import { TUTOR_MODELS } from '@cissp/shared';
import { CheckCircle2, Database, Download, KeyRound, Lock, RefreshCw, Sparkles, Upload } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { FeedbackSettingsSection } from '../components/FeedbackSettingsSection';
import { useAppContext } from '../context/AuthContext';
import { api, type SettingsResponse } from '../lib/api';
import {
  applyAppUpdate,
  checkForAppUpdate,
  getAppUpdateState,
  subscribeAppUpdate,
} from '../lib/appUpdate';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function SettingsPage() {
  const { auth, refreshTutor } = useAppContext();
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [examDate, setExamDate] = useState('');
  const [dailyMins, setDailyMins] = useState(45);
  const [dailyCards, setDailyCards] = useState(25);
  const [weeklyDay, setWeeklyDay] = useState(0);
  const [retention, setRetention] = useState(0.9);
  const [geminiInput, setGeminiInput] = useState('');
  const [savingModel, setSavingModel] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [updateState, setUpdateState] = useState(getAppUpdateState);
  const [reloadingApp, setReloadingApp] = useState(false);

  useEffect(() => subscribeAppUpdate(setUpdateState), []);

  const loadSettings = useCallback(async () => {
    const s = await api.settings();
    setSettings(s);
    setExamDate(s.targetExamDate ?? '');
    setDailyMins(s.dailyMinutesGoal);
    setDailyCards(s.dailyCardsGoal ?? 25);
    setWeeklyDay(s.weeklyExamDay);
    setRetention(s.fsrsRetention);
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const flash = useCallback((msg: string, isError = false) => {
    if (isError) {
      setErrorMsg(msg);
      setStatusMsg(null);
    } else {
      setStatusMsg(msg);
      setErrorMsg(null);
    }
  }, []);

  const saveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.updateSettings({
        targetExamDate: examDate.trim() ? examDate.trim() : null,
        dailyMinutesGoal: dailyMins,
        dailyCardsGoal: dailyCards,
        weeklyExamDay: weeklyDay,
        fsrsRetention: retention,
      });
      await loadSettings();
      flash('Study plan settings saved.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Failed to save settings', true);
    }
  };

  const saveGeminiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.saveTutorKey(geminiInput.trim());
      setGeminiInput('');
      await refreshTutor();
      await loadSettings();
      flash('Gemini AI Tutor enabled and API key encrypted at rest.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Failed to save API key', true);
    }
  };

  const removeGeminiKey = async () => {
    await api.deleteTutorKey();
    await refreshTutor();
    await loadSettings();
    flash('Stored Gemini API key removed.');
  };

  const changeTutorModel = async (nextModel: string) => {
    setSavingModel(true);
    try {
      await api.saveTutorModel(nextModel);
      await Promise.all([refreshTutor(), loadSettings()]);
      flash(`AI Tutor model switched to ${nextModel}.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Failed to update AI Tutor model', true);
    } finally {
      setSavingModel(false);
    }
  };

  const handleImportPack = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const res = await api.importContentPack(parsed);
      await loadSettings();
      flash(`Content pack imported cleanly (${JSON.stringify(res.summary)}).`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Content pack import failed', true);
    } finally {
      e.target.value = '';
    }
  };

  const triggerBackup = async () => {
    const res = await api.createBackup();
    flash(`Snapshot created: ${res.filename} (${Math.round(res.sizeBytes / 1024)} KB).`);
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.authChangePassword(curPw, newPw);
      setCurPw('');
      setNewPw('');
      flash('Password updated successfully.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Password update failed', true);
    }
  };

  if (!settings) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading settings...</div>;
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings &amp; Administration</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Configure exam pacing, FSRS retention, optional Gemini AI Tutor, content updates, and SQLite backups.
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Study Plan & FSRS */}
      <form
        onSubmit={saveSchedule}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
      >
        <h2 className="font-bold text-base">Exam Schedule &amp; FSRS Pacing</h2>
        <div className="grid sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-500 mb-1">Target CISSP Exam Date</label>
            <input
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-500 mb-1">Daily Study Goal (minutes)</label>
            <input
              type="number"
              min={10}
              max={360}
              value={dailyMins}
              onChange={(e) => setDailyMins(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-500 mb-1">Daily Flashcards Goal</label>
            <input
              type="number"
              min={5}
              max={200}
              value={dailyCards}
              onChange={(e) => setDailyCards(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-500 mb-1">Weekly Readiness Exam Day</label>
            <select
              value={weeklyDay}
              onChange={(e) => setWeeklyDay(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-sm"
            >
              {WEEKDAYS.map((day, idx) => (
                <option key={day} value={idx}>
                  {day}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-500 mb-1">
              FSRS Retention Target ({Math.round(retention * 100)}%)
            </label>
            <input
              type="range"
              min={0.82}
              max={0.95}
              step={0.01}
              value={retention}
              onChange={(e) => setRetention(Number(e.target.value))}
              className="w-full mt-2"
            />
          </div>
        </div>
        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
        >
          Save Study Settings
        </button>
      </form>

      {/* Optional Gemini AI Tutor */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-base">
            <Sparkles className="w-4 h-4 text-indigo-500" />
            <span>Optional Gemini AI Tutor</span>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              settings.tutor.enabled
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
            }`}
          >
            {settings.tutor.enabled
              ? `Active (${settings.tutor.source}: ${settings.tutor.keyHint})`
              : 'Disabled (Zero API Cost)'}
          </span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          All lessons, flashcards, and explanations run 100% locally. Add a Gemini API key here (or set
          <code className="mx-1 px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800">GEMINI_API_KEY</code>
          in Unraid) to enable contextual Socratic tutoring powered by{' '}
          <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{settings.tutor.model}</code>.
        </p>

        {(() => {
          const activeModelInfo = TUTOR_MODELS.find((m) => m.id === settings.tutor.model);
          const isEnvManaged = settings.tutor.modelSource === 'env';
          return (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="tutor-model-select"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Active Gemini Model
                </label>
                {isEnvManaged ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                    Env Override
                  </span>
                ) : activeModelInfo ? (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      activeModelInfo.freeTier
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {activeModelInfo.freeTier ? 'Free Tier Eligible' : 'Paid Tier Only'}
                  </span>
                ) : null}
              </div>
              <select
                id="tutor-model-select"
                value={settings.tutor.model}
                disabled={savingModel || isEnvManaged}
                onChange={(e) => void changeTutorModel(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium outline-none focus:border-indigo-500 disabled:opacity-60"
              >
                {!activeModelInfo && (
                  <option value={settings.tutor.model}>
                    {settings.tutor.model} (custom env override)
                  </option>
                )}
                {TUTOR_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} — {m.tier} (${m.inputPer1M.toFixed(2)} in / ${m.outputPer1M.toFixed(2)} out ·{' '}
                    {m.freeTier ? 'Free Tier' : 'Paid only'})
                  </option>
                ))}
              </select>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                {activeModelInfo ? (
                  <>
                    <p>{activeModelInfo.summary}</p>
                    <p>
                      Paid Standard: ${activeModelInfo.inputPer1M.toFixed(2)} input / $
                      {activeModelInfo.outputPer1M.toFixed(2)} output per 1M tokens · ~${activeModelInfo.estPer100TurnsUsd.toFixed(2)}{' '}
                      per 100 tutor turns.
                    </p>
                    {activeModelInfo.pricingNote && (
                      <p className="text-amber-600 dark:text-amber-400">{activeModelInfo.pricingNote}</p>
                    )}
                  </>
                ) : (
                  <p>Using custom model configured via environment variable.</p>
                )}
                {isEnvManaged && (
                  <p className="text-indigo-600 dark:text-indigo-400">
                    Managed by GEMINI_MODEL environment variable.
                  </p>
                )}
              </div>
            </div>
          );
        })()}

        {settings.tutor.source !== 'env' && (
          <form onSubmit={saveGeminiKey} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="password"
                value={geminiInput}
                onChange={(e) => setGeminiInput(e.target.value)}
                placeholder="Paste Gemini API Key (stored AES-256-GCM encrypted)..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={geminiInput.trim().length < 10}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold disabled:opacity-40"
            >
              Save Key
            </button>
            {settings.tutor.source === 'settings' && (
              <button
                type="button"
                onClick={() => void removeGeminiKey()}
                className="px-4 py-2 rounded-xl border border-rose-500/30 text-rose-500 text-xs font-semibold"
              >
                Remove
              </button>
            )}
          </form>
        )}
      </div>

      {/* Content Pack & Backups */}
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Upload className="w-4 h-4 text-indigo-500" />
            <span>Content Pack Sync</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <div>Version: {settings.contentMeta.pack_version ?? 'Not imported'}</div>
            <div>Last Sync: {settings.contentMeta.imported_at ? new Date(settings.contentMeta.imported_at).toLocaleString() : '—'}</div>
          </div>
          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Upload content-pack.json</span>
            <input type="file" accept="application/json,.json" className="hidden" onChange={handleImportPack} />
          </label>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Database className="w-4 h-4 text-emerald-500" />
            <span>SQLite Backups</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Daily automated snapshots are saved to <code className="px-1">/data/backups/</code> with 14-day retention.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => void triggerBackup()}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
            >
              Snapshot Now
            </button>
            <a
              href="/api/admin/backup/latest"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .db</span>
            </a>
          </div>
        </div>
      </div>

      {/* Feedback Inbox, Agent API & GitHub Mirror */}
      <FeedbackSettingsSection
        agentToken={settings.feedback.agentToken}
        github={settings.feedback.github}
        onConfigUpdated={loadSettings}
        onFlash={flash}
      />

      {/* App Version & PWA Updates */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-sm">
            <RefreshCw className="w-4 h-4 text-indigo-500" />
            <span>App Version &amp; Updates</span>
          </div>
          {updateState.updateAvailable ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[11px] font-bold">
              Update available
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Up to date</span>
            </span>
          )}
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1 font-mono">
          <div>Running Build: {updateState.clientBuildId}</div>
          <div>Server Build: {updateState.serverBuildId ?? '—'}</div>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={updateState.checking}
            onClick={async () => {
              const next = await checkForAppUpdate();
              flash(
                next.updateAvailable
                  ? 'Update available — tap Reload App to apply.'
                  : 'App is up to date.',
              );
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${updateState.checking ? 'animate-spin' : ''}`} />
            <span>{updateState.checking ? 'Checking...' : 'Check for Update'}</span>
          </button>
          <button
            type="button"
            disabled={reloadingApp}
            onClick={() => {
              setReloadingApp(true);
              void applyAppUpdate();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50"
          >
            <span>{reloadingApp ? 'Reloading...' : 'Reload App'}</span>
          </button>
        </div>
      </div>

      {/* Security Password Change */}
      {auth?.authEnabled && (
        <form
          onSubmit={changePassword}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3"
        >
          <div className="flex items-center gap-2 font-bold text-sm">
            <Lock className="w-4 h-4 text-slate-400" />
            <span>Change Workspace Password</span>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              type="password"
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              placeholder="Current password"
              required
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs"
            />
            <input
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New password (min 8 chars)"
              minLength={8}
              required
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Update Password
          </button>
        </form>
      )}
    </div>
  );
}
