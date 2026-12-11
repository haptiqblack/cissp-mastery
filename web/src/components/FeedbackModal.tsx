import {
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileWarning,
  ImagePlus,
  Lightbulb,
  MessageSquarePlus,
  Palette,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { FeedbackPreset } from '../context/FeedbackContext';
import { api, type FeedbackCategory, type FeedbackEntityType } from '../lib/api';
import { collectDiagnostics } from '../lib/diagnostics';

interface FeedbackModalProps {
  open: boolean;
  preset: FeedbackPreset | null;
  onClose: () => void;
}

const CATEGORIES: Array<{
  id: FeedbackCategory;
  label: string;
  icon: typeof Bug;
  placeholder: string;
}> = [
  {
    id: 'bug',
    label: 'Bug',
    icon: Bug,
    placeholder: 'What broke or behaved unexpectedly? What did you expect instead?',
  },
  {
    id: 'content',
    label: 'Content Issue',
    icon: FileWarning,
    placeholder: 'Typo, confusing explanation, wrong answer key, or weak distractor?',
  },
  {
    id: 'ux',
    label: 'UI / UX',
    icon: Palette,
    placeholder: 'Layout issue, mobile spacing, contrast, or navigation tweak...',
  },
  {
    id: 'idea',
    label: 'Feature Idea',
    icon: Lightbulb,
    placeholder: 'What study workflow or improvement would help most?',
  },
];

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const CONTENT_QUICK_REASONS = [
  'Formatting off',
  'Unclear wording',
  'Needs more explanation',
  'Answer / distractor issue',
  'Typo / grammar',
] as const;

function readFileAsAttachment(file: File): Promise<{
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  filename: string;
  dataBase64: string;
  previewUrl: string;
}> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_MIME.has(file.type)) {
      reject(new Error('Only PNG, JPEG, or WebP images are supported.'));
      return;
    }
    if (file.size > MAX_BYTES) {
      reject(new Error('Screenshot must be 5 MB or smaller.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      resolve({
        mimeType: file.type as 'image/png' | 'image/jpeg' | 'image/webp',
        filename: file.name || 'screenshot.png',
        dataBase64: base64,
        previewUrl: result,
      });
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export function FeedbackModal({ open, preset, onClose }: FeedbackModalProps) {
  const location = useLocation();
  const [category, setCategory] = useState<FeedbackCategory>('bug');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [selectedReasons, setSelectedReasons] = useState<string[]>([]);
  const [entityType, setEntityType] = useState<FeedbackEntityType | null>(null);
  const [entitySlug, setEntitySlug] = useState<string | null>(null);
  const [entityLabel, setEntityLabel] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<{
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
    filename: string;
    dataBase64: string;
    previewUrl: string;
  } | null>(null);
  const [showContext, setShowContext] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedInfo, setSubmittedInfo] = useState<{
    id: number;
    githubIssueUrl?: string;
    githubIssueNumber?: number;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setCategory(preset?.category ?? 'bug');
    setTitle(preset?.title ?? '');
    setMessage('');
    setSelectedReasons([]);
    setEntityType(preset?.entityType ?? null);
    setEntitySlug(preset?.entitySlug ?? null);
    setEntityLabel(preset?.entityLabel ?? null);
    setAttachment(null);
    setShowContext(false);
    setErrorMsg(null);
    setSubmittedInfo(null);
  }, [open, preset]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const route = `${location.pathname}${location.search}`;
  const diagnostics = collectDiagnostics();
  const activeCat = CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0];

  const handleImageFile = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const parsed = await readFileAsAttachment(file);
      setAttachment(parsed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not attach image');
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleImageFile(file);
          return;
        }
      }
    }
  };

  const toggleReason = (reason: string) => {
    setSelectedReasons((prev) =>
      prev.includes(reason) ? prev.filter((r) => r !== reason) : [...prev, reason],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedMsg = message.trim();
    if (trimmedMsg.length < 3 && selectedReasons.length === 0) {
      setErrorMsg('Select a quick reason or enter at least a short note (3+ characters).');
      return;
    }
    const finalTitle =
      title.trim() ||
      (selectedReasons.length > 0 ? selectedReasons.join(' • ').slice(0, 140) : '');
    const finalMessage =
      selectedReasons.length > 0 && trimmedMsg
        ? `[${selectedReasons.join(', ')}]\n\n${trimmedMsg}`
        : selectedReasons.length > 0
          ? `Quick report: ${selectedReasons.join(', ')}`
          : trimmedMsg;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await api.createFeedback({
        category,
        title: finalTitle,
        message: finalMessage,
        route,
        entityType,
        entitySlug,
        entityLabel,
        attachment: attachment
          ? {
              mimeType: attachment.mimeType,
              filename: attachment.filename,
              dataBase64: attachment.dataBase64,
            }
          : null,
      });
      setSubmittedInfo({
        id: res.item.id,
        githubIssueUrl: res.githubSync.issueUrl,
        githubIssueNumber: res.githubSync.issueNumber,
      });
      window.dispatchEvent(new CustomEvent('cissp:feedback-created', { detail: res.item }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit feedback');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        onPaste={handlePaste}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 font-bold text-sm">
            <MessageSquarePlus className="w-4 h-4 text-indigo-500" />
            <span>Send App Feedback</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close feedback modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {submittedInfo ? (
          <div className="p-6 text-center space-y-4">
            <CheckCircle2 className="w-11 h-11 text-emerald-500 mx-auto" />
            <div>
              <div className="text-base font-bold">Feedback #{submittedInfo.id} Saved</div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Stored in your local feedback queue so it can be retrieved and addressed in Antigravity.
              </p>
              {submittedInfo.githubIssueUrl && (
                <p className="text-xs mt-2">
                  Mirrored to GitHub:{' '}
                  <a
                    href={submittedInfo.githubIssueUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Issue #{submittedInfo.githubIssueNumber}
                  </a>
                </p>
              )}
            </div>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="px-5 pt-5 space-y-4 overflow-y-auto"
            style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
          >
            {/* Category Pills */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {CATEGORIES.map(({ id, label, icon: Icon }) => {
                const active = category === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setCategory(id)}
                    className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-600 text-white'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:border-indigo-400'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Attached Study Entity Badge */}
            {entityType && entitySlug && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-indigo-500/25 bg-indigo-500/10 text-xs">
                <div className="min-w-0 truncate">
                  <span className="font-bold uppercase text-indigo-600 dark:text-indigo-400 mr-1.5">
                    {entityType}
                  </span>
                  <span className="font-mono text-slate-700 dark:text-slate-200">{entitySlug}</span>
                  {entityLabel && (
                    <span className="text-slate-500 dark:text-slate-400 ml-1.5">
                      • {entityLabel}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEntityType(null);
                    setEntitySlug(null);
                    setEntityLabel(null);
                  }}
                  className="text-slate-400 hover:text-slate-600 shrink-0"
                  title="Detach study item"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Quick Content Reasons */}
            {(category === 'content' || entityType !== null) && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Quick reasons (optional — tap to include)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CONTENT_QUICK_REASONS.map((reason) => {
                    const selected = selectedReasons.includes(reason);
                    return (
                      <button
                        key={reason}
                        type="button"
                        onClick={() => toggleReason(reason)}
                        className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition ${
                          selected
                            ? 'border-indigo-500 bg-indigo-600/15 text-indigo-600 dark:text-indigo-300'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:border-indigo-400'
                        }`}
                      >
                        {reason}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              <input
                type="text"
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Short summary (optional)"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs outline-none focus:border-indigo-500"
              />
              <textarea
                autoFocus
                required={selectedReasons.length === 0}
                rows={4}
                maxLength={4000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={activeCat.placeholder}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-sm outline-none focus:border-indigo-500"
              />
            </div>

            {/* Screenshot Upload / Paste */}
            <div className="space-y-2">
              {attachment ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={attachment.previewUrl}
                      alt="Screenshot preview"
                      className="w-14 h-14 object-cover rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{attachment.filename}</div>
                      <div className="text-[11px] text-slate-500">{attachment.mimeType}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachment(null)}
                    className="p-2 rounded-lg text-rose-500 hover:bg-rose-500/10"
                    title="Remove screenshot"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-indigo-400"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Attach screenshot</span>
                  </button>
                  <span className="text-[11px] text-slate-400">or paste image (Ctrl+V) • max 5 MB</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      void handleImageFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </div>
              )}
            </div>

            {/* Auto-captured Diagnostics Preview */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60">
              <button
                type="button"
                onClick={() => setShowContext((s) => !s)}
                className="w-full flex items-center justify-between px-3 py-2 text-[11px] font-medium text-slate-500"
              >
                <span>
                  Auto-attached context: <code className="text-indigo-500">{route || '/'}</code> •{' '}
                  {diagnostics.viewport}
                  {diagnostics.recentErrors.length > 0
                    ? ` • ${diagnostics.recentErrors.length} error(s)`
                    : ''}
                </span>
                {showContext ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {showContext && (
                <div className="px-3 pb-2.5 text-[11px] text-slate-500 space-y-1 border-t border-slate-200 dark:border-slate-800 pt-2">
                  <div>Route: {route || '/'}</div>
                  <div>
                    Viewport: {diagnostics.viewport} • PWA:{' '}
                    {diagnostics.isStandalonePwa ? 'standalone' : 'browser'}
                  </div>
                  <div>Recent errors captured: {diagnostics.recentErrors.length}</div>
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || (message.trim().length < 3 && selectedReasons.length === 0)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-40"
              >
                {submitting ? 'Sending...' : 'Submit Feedback'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
