import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  GitBranch,
  KeyRound,
  MessageSquarePlus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useFeedback } from '../context/FeedbackContext';
import {
  api,
  type AgentTokenStatus,
  type FeedbackCounts,
  type FeedbackItem,
  type FeedbackStatus,
  type GithubSyncStatus,
} from '../lib/api';

interface FeedbackSettingsSectionProps {
  agentToken: AgentTokenStatus;
  github: GithubSyncStatus;
  onConfigUpdated: () => Promise<void>;
  onFlash: (msg: string, isError?: boolean) => void;
}

const STATUS_TABS: Array<{ id: FeedbackStatus | 'all'; label: string }> = [
  { id: 'open', label: 'Open' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'all', label: 'All' },
];

const CATEGORY_COLORS: Record<string, string> = {
  bug: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
  content: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  ux: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
  idea: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
};

const STATUS_COLORS: Record<string, string> = {
  open: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  in_progress: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
  resolved: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  wont_fix: 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400',
};

export function FeedbackSettingsSection({
  agentToken,
  github,
  onConfigUpdated,
  onFlash,
}: FeedbackSettingsSectionProps) {
  const { openFeedback } = useFeedback();
  const [filterStatus, setFilterStatus] = useState<FeedbackStatus | 'all'>('open');
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [counts, setCounts] = useState<FeedbackCounts>({
    open: 0,
    in_progress: 0,
    resolved: 0,
    wont_fix: 0,
    total: 0,
  });
  const [loadingList, setLoadingList] = useState(true);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'token' | 'env' | null>(null);

  const [ghEnabled, setGhEnabled] = useState(github.enabled);
  const [ghRepo, setGhRepo] = useState(github.repo ?? 'haptiqblack/cissp-mastery');
  const [ghTokenInput, setGhTokenInput] = useState('');
  const [savingGh, setSavingGh] = useState(false);

  useEffect(() => {
    setGhEnabled(github.enabled);
    if (github.repo) setGhRepo(github.repo);
  }, [github]);

  const loadFeedback = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await api.listFeedback(filterStatus);
      setItems(res.items);
      setCounts(res.counts);
    } catch (err) {
      onFlash(err instanceof Error ? err.message : 'Failed to load feedback', true);
    } finally {
      setLoadingList(false);
    }
  }, [filterStatus, onFlash]);

  useEffect(() => {
    void loadFeedback();
  }, [loadFeedback]);

  useEffect(() => {
    const onCreated = () => {
      void loadFeedback();
    };
    window.addEventListener('cissp:feedback-created', onCreated);
    return () => window.removeEventListener('cissp:feedback-created', onCreated);
  }, [loadFeedback]);

  const handleGenerateToken = async () => {
    try {
      const res = await api.generateAgentToken();
      setRevealedToken(res.token);
      await onConfigUpdated();
      onFlash('Agent API token generated. Copy it now — it will not be shown again.');
    } catch (err) {
      onFlash(err instanceof Error ? err.message : 'Failed to generate token', true);
    }
  };

  const handleRevokeToken = async () => {
    try {
      await api.revokeAgentToken();
      setRevealedToken(null);
      await onConfigUpdated();
      onFlash('Agent API token revoked.');
    } catch (err) {
      onFlash(err instanceof Error ? err.message : 'Failed to revoke token', true);
    }
  };

  const copyText = async (text: string, which: 'token' | 'env') => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.readOnly = true;
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        try {
          textarea.select();
          textarea.setSelectionRange(0, text.length);
          const ok = document.execCommand('copy');
          if (!ok) throw new Error('execCommand copy failed');
        } finally {
          document.body.removeChild(textarea);
        }
      }
      setCopiedKey(which);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      onFlash('Clipboard copy failed — copy manually.', true);
    }
  };

  const handleSaveGithub = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGh(true);
    try {
      await api.saveFeedbackGithubConfig({
        enabled: ghEnabled,
        repo: ghRepo.trim(),
        ...(ghTokenInput.trim() ? { token: ghTokenInput.trim() } : {}),
      });
      setGhTokenInput('');
      await onConfigUpdated();
      onFlash('GitHub Issues mirror configuration saved.');
    } catch (err) {
      onFlash(err instanceof Error ? err.message : 'Failed to save GitHub config', true);
    } finally {
      setSavingGh(false);
    }
  };

  const handleClearGithub = async () => {
    try {
      await api.clearFeedbackGithubConfig();
      setGhEnabled(false);
      setGhTokenInput('');
      await onConfigUpdated();
      onFlash('GitHub mirror token cleared.');
    } catch (err) {
      onFlash(err instanceof Error ? err.message : 'Failed to clear GitHub config', true);
    }
  };

  const handleSetStatus = async (id: number, status: FeedbackStatus) => {
    try {
      await api.updateFeedback(id, { status });
      await loadFeedback();
    } catch (err) {
      onFlash(err instanceof Error ? err.message : 'Failed to update status', true);
    }
  };

  const handleDeleteItem = async (id: number) => {
    try {
      await api.deleteFeedback(id);
      await loadFeedback();
    } catch (err) {
      onFlash(err instanceof Error ? err.message : 'Failed to delete feedback', true);
    }
  };

  const handleSyncItemGithub = async (id: number) => {
    try {
      await api.syncFeedbackGithub(id);
      await loadFeedback();
      onFlash(`Feedback #${id} mirrored to GitHub Issues.`);
    } catch (err) {
      onFlash(err instanceof Error ? err.message : 'GitHub mirror failed', true);
    }
  };

  const envSnippet =
    revealedToken && typeof window !== 'undefined'
      ? `FEEDBACK_API_URL=${window.location.origin}\nAGENT_API_TOKEN=${revealedToken}`
      : '';

  return (
    <div className="space-y-6">
      {/* Card 1: Feedback Inbox */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-base">Feedback Inbox</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Track bugs, content fixes, and feature ideas logged from any study screen.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadFeedback()}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-indigo-500"
              title="Refresh feedback list"
            >
              <RefreshCw className={`w-4 h-4 ${loadingList ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => openFeedback()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>New Feedback</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {STATUS_TABS.map((tab) => {
            const count = tab.id === 'all' ? counts.total : counts[tab.id];
            const active = filterStatus === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterStatus(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>

        {loadingList ? (
          <div className="py-6 text-center text-xs text-slate-500">Loading feedback items...</div>
        ) : items.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
            No feedback items in this filter.
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-bold text-slate-500">#{item.id}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase ${
                        CATEGORY_COLORS[item.category] ?? 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {item.category}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        STATUS_COLORS[item.status] ?? 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {item.status.replace('_', ' ')}
                    </span>
                    {item.entityType && item.entitySlug && (
                      <span className="px-2 py-0.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 font-mono text-[11px]">
                        {item.entityType}:{item.entitySlug}
                      </span>
                    )}
                    {item.route && (
                      <span className="text-[11px] text-slate-400 font-mono">{item.route}</span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {new Date(item.createdAt).toLocaleString()}
                  </span>
                </div>

                {item.title && <div className="text-sm font-semibold">{item.title}</div>}
                <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                  {item.message}
                </p>

                {item.hasAttachment && (
                  <div>
                    <a
                      href={`/api/feedback/${item.id}/attachment`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block group"
                      title="Open full screenshot"
                    >
                      <img
                        src={`/api/feedback/${item.id}/attachment`}
                        alt={`Feedback #${item.id} attachment`}
                        className="h-24 w-auto rounded-lg border border-slate-200 dark:border-slate-700 group-hover:opacity-90"
                      />
                    </a>
                  </div>
                )}

                {(item.resolutionNote || item.resolvedCommit) && (
                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 space-y-0.5">
                    <div className="font-semibold flex items-center gap-2">
                      <span>Resolution</span>
                      {item.resolvedCommit && (
                        <code className="px-1.5 py-0.5 rounded bg-emerald-500/15 font-mono text-[11px]">
                          {item.resolvedCommit}
                        </code>
                      )}
                    </div>
                    {item.resolutionNote && <div>{item.resolutionNote}</div>}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <div className="flex items-center gap-2">
                    {item.githubIssueUrl ? (
                      <a
                        href={item.githubIssueUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800 text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
                      >
                        <GitBranch className="w-3 h-3" />
                        <span>GitHub #{item.githubIssueNumber}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      github.enabled && (
                        <button
                          type="button"
                          onClick={() => void handleSyncItemGithub(item.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-indigo-400"
                        >
                          <GitBranch className="w-3 h-3" />
                          <span>Sync to GitHub</span>
                        </button>
                      )
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {item.status !== 'resolved' ? (
                      <button
                        type="button"
                        onClick={() => void handleSetStatus(item.id, 'resolved')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600/25 font-semibold"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Mark Resolved</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleSetStatus(item.id, 'open')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reopen</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteItem(item.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10"
                      title="Delete feedback"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Card 2: Agent API & GitHub Mirror */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
        <div>
          <h2 className="font-bold text-base">Agent Retrieval &amp; GitHub Mirror</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Connect Antigravity directly via the scoped Feedback API token, and optionally mirror issues to GitHub.
          </p>
        </div>

        {/* Agent API Token */}
        <div className="space-y-3 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm">
              <KeyRound className="w-4 h-4 text-indigo-500" />
              <span>Agent API Token (Direct Retrieval)</span>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                agentToken.configured
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
              }`}
            >
              {agentToken.configured
                ? `Active (${agentToken.source}: ${agentToken.hint})`
                : 'Not configured'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Scoped exclusively to <code className="px-1">/api/feedback</code> (cannot access settings, backups, or auth).
          </p>

          {agentToken.source !== 'env' && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleGenerateToken()}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
              >
                {agentToken.configured ? 'Rotate Token' : 'Generate Token'}
              </button>
              {agentToken.configured && (
                <button
                  type="button"
                  onClick={() => void handleRevokeToken()}
                  className="px-3.5 py-2 rounded-xl border border-rose-500/30 text-rose-500 text-xs font-semibold"
                >
                  Revoke
                </button>
              )}
            </div>
          )}

          {revealedToken && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 space-y-2.5 text-xs">
              <div className="font-semibold text-amber-800 dark:text-amber-300">
                Copy this token now — only its SHA-256 hash is stored on the server:
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] break-all">
                  {revealedToken}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(revealedToken, 'token')}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold inline-flex items-center gap-1 shrink-0"
                >
                  {copiedKey === 'token' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'token' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="space-y-1">
                <div className="text-[11px] text-slate-600 dark:text-slate-400">
                  Paste into <code className="px-1">.env.local</code> in your local repo:
                </div>
                <div className="flex items-start gap-2">
                  <pre className="flex-1 px-2.5 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] overflow-x-auto">
                    {envSnippet}
                  </pre>
                  <button
                    type="button"
                    onClick={() => void copyText(envSnippet, 'env')}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    {copiedKey === 'env' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'env' ? 'Copied' : 'Copy .env'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* GitHub Issues Mirror */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm">
              <GitBranch className="w-4 h-4 text-indigo-500" />
              <span>GitHub Issues Mirror (Optional)</span>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                github.enabled
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
              }`}
            >
              {github.enabled
                ? `Enabled (${github.source}: ${github.repo})`
                : github.configured
                  ? `Paused (${github.repo})`
                  : 'Disabled'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Strictly copyright-safe: mirrors only feedback ID, route, entity slug, diagnostics, and your note — never question stems, answers, or book text.
          </p>

          {github.source !== 'env' && (
            <form onSubmit={handleSaveGithub} className="space-y-3">
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={ghEnabled}
                  onChange={(e) => setGhEnabled(e.target.checked)}
                  className="rounded"
                />
                <span>Automatically open &amp; close GitHub Issues on feedback updates</span>
              </label>

              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={ghRepo}
                  onChange={(e) => setGhRepo(e.target.value)}
                  placeholder="haptiqblack/cissp-mastery"
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs outline-none"
                />
                <input
                  type="password"
                  value={ghTokenInput}
                  onChange={(e) => setGhTokenInput(e.target.value)}
                  placeholder={
                    github.tokenHint
                      ? `Stored PAT (${github.tokenHint}) — paste to replace`
                      : 'Fine-grained PAT (Issues: Read & Write)'
                  }
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={savingGh}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-40"
                >
                  {savingGh ? 'Saving...' : 'Save GitHub Mirror'}
                </button>
                {github.configured && (
                  <button
                    type="button"
                    onClick={() => void handleClearGithub()}
                    className="px-3.5 py-2 rounded-xl border border-rose-500/30 text-rose-500 text-xs font-semibold"
                  >
                    Remove PAT
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
