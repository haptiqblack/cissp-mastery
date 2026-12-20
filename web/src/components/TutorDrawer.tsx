import { Send, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useAppContext } from '../context/AuthContext';
import { api } from '../lib/api';

interface TutorDrawerProps {
  open: boolean;
  onClose: () => void;
  contextType: 'lesson' | 'flashcard' | 'question' | 'general';
  contextId?: number | string;
  contextTitle: string;
}

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

const QUICK_PROMPTS = [
  'Explain this using the CISSP Manager Mindset',
  'Why are the other options traps?',
  'Give me a real-world enterprise analogy',
  'Quiz me with a harder scenario twist',
];

export function TutorDrawer({
  open,
  onClose,
  contextType,
  contextId,
  contextTitle,
}: TutorDrawerProps) {
  const { tutor } = useAppContext();
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [interactionId, setInteractionId] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Never render when Gemini API Key is not configured
  if (!tutor.enabled || !open) return null;

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setInput('');
    setLoading(true);
    setError(null);

    try {
      const res = await api.askTutor({
        contextType,
        contextId,
        question: trimmed,
        previousInteractionId: interactionId,
      });
      setInteractionId(res.interactionId);
      setMessages((prev) => [...prev, { role: 'assistant', text: res.reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reach Gemini Tutor');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs" onClick={onClose}>
      <aside
        className="w-full max-w-lg h-[100dvh] bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-4 pb-3 border-b border-slate-200 dark:border-slate-800"
          style={{
            paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
            paddingRight: 'max(1rem, env(safe-area-inset-right))',
          }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-semibold text-sm min-w-0">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span className="shrink-0">CISSP AI Tutor</span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-medium bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20 truncate max-w-[165px]">
                {tutor.model}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{contextTitle}</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 && (
            <div className="space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Ask any follow-up about this {contextType}. The tutor is grounded in the exact lesson or
                question you are viewing.
              </p>
              <div className="flex flex-wrap gap-2">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    onClick={() => void sendPrompt(q)}
                    className="text-xs px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition text-left"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`rounded-xl px-3.5 py-2.5 text-sm ${
                m.role === 'user'
                  ? 'ml-8 bg-indigo-600 text-white'
                  : 'mr-4 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 lesson-prose'
              }`}
            >
              {m.role === 'user' ? (
                m.text
              ) : (
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.text}</ReactMarkdown>
              )}
            </div>
          ))}

          {loading && (
            <div className="mr-8 rounded-xl px-3.5 py-2.5 text-sm bg-slate-100 dark:bg-slate-800 text-slate-500 animate-pulse">
              Thinking like a CISSP risk advisor...
            </div>
          )}
          {error && (
            <div className="rounded-xl px-3.5 py-2.5 text-xs bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendPrompt(input);
          }}
          className="px-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
          style={{
            paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
            paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
          }}
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a CISSP follow-up..."
            className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="p-2.5 rounded-xl bg-indigo-600 text-white disabled:opacity-40 hover:bg-indigo-500 transition"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </aside>
    </div>
  );
}
