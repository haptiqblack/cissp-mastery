import { BookOpen, HelpCircle, Layers, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
}

export function SearchModal({ open, onClose }: SearchModalProps) {
  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState<number | undefined>(undefined);
  const [results, setResults] = useState<
    Array<{
      entityType: 'lesson' | 'flashcard' | 'question';
      entityId: number;
      domainId: number;
      slug: string;
      title: string;
      excerpt: string;
    }>
  >([]);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.search(trimmed, domain);
        setResults(res.results);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [query, domain, open]);

  if (!open) return null;

  const handleSelect = (item: (typeof results)[number]) => {
    onClose();
    if (item.entityType === 'lesson') {
      navigate(`/learn/${item.slug}`);
    } else if (item.entityType === 'flashcard') {
      navigate(`/flashcards?domain=${item.domainId}`);
    } else {
      navigate(`/exams?domain=${item.domainId}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      style={{ paddingTop: 'max(3.5rem, env(safe-area-inset-top))' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden max-h-[82dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-5 h-5 text-slate-400 shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search CISSP concepts, Bell-LaPadula, IPsec, SOC 2, ALE..."
            className="w-full bg-transparent text-sm md:text-base outline-none text-slate-900 dark:text-white placeholder:text-slate-400"
          />
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            aria-label="Close search"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 px-4 py-2 border-b border-slate-200/70 dark:border-slate-800/70 overflow-x-auto text-xs">
          <button
            onClick={() => setDomain(undefined)}
            className={`px-2.5 py-1 rounded-full shrink-0 font-medium ${
              domain === undefined
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            All Domains
          </button>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((d) => (
            <button
              key={d}
              onClick={() => setDomain(d)}
              className={`px-2.5 py-1 rounded-full shrink-0 font-medium ${
                domain === d
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              D{d}
            </button>
          ))}
        </div>

        <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {loading && <div className="p-6 text-center text-sm text-slate-500">Searching...</div>}
          {!loading && query.trim().length < 2 && (
            <div className="p-6 text-center text-sm text-slate-500">
              Type at least 2 characters to search across 56 lessons, 640 flashcards, and 2,717 questions.
            </div>
          )}
          {!loading && query.trim().length >= 2 && results.length === 0 && (
            <div className="p-6 text-center text-sm text-slate-500">No matches found for "{query}".</div>
          )}
          {results.map((r) => (
            <button
              key={`${r.entityType}-${r.entityId}`}
              onClick={() => handleSelect(r)}
              className="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition flex items-start gap-3"
            >
              <div className="mt-0.5 shrink-0">
                {r.entityType === 'lesson' && <BookOpen className="w-4 h-4 text-indigo-500" />}
                {r.entityType === 'flashcard' && <Layers className="w-4 h-4 text-emerald-500" />}
                {r.entityType === 'question' && <HelpCircle className="w-4 h-4 text-amber-500" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="uppercase font-semibold">{r.entityType}</span>
                  <span>•</span>
                  <span>Domain {r.domainId}</span>
                </div>
                <div className="font-medium text-sm text-slate-900 dark:text-white truncate">{r.title}</div>
                <div
                  className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2"
                  dangerouslySetInnerHTML={{ __html: r.excerpt }}
                />
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
