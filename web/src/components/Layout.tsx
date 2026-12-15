import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Home,
  Layers,
  LogOut,
  MessageSquarePlus,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAppContext } from '../context/AuthContext';
import { FeedbackProvider, useFeedback } from '../context/FeedbackContext';
import {
  applyAppUpdate,
  getAppUpdateState,
  subscribeAppUpdate,
} from '../lib/appUpdate';
import { BrandLogo } from './BrandLogo';
import { SearchModal } from './SearchModal';

const NAV_ITEMS = [
  { to: '/', label: 'Today', icon: Home, end: true },
  { to: '/learn', label: 'Learn', icon: BookOpen },
  { to: '/flashcards', label: 'Flashcards', icon: Layers },
  { to: '/exams', label: 'Exams', icon: ClipboardCheck },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Layout() {
  return (
    <FeedbackProvider>
      <LayoutShell />
    </FeedbackProvider>
  );
}

function LayoutShell() {
  const { auth, theme, toggleTheme, logout } = useAppContext();
  const { openFeedback } = useFeedback();
  const [searchOpen, setSearchOpen] = useState(false);
  const [updateState, setUpdateState] = useState(getAppUpdateState);
  const [dismissedBuildId, setDismissedBuildId] = useState<string | null>(null);
  const [applyingUpdate, setApplyingUpdate] = useState(false);

  useEffect(() => subscribeAppUpdate(setUpdateState), []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="h-[100dvh] md:h-auto md:min-h-[100dvh] overflow-hidden md:overflow-visible flex flex-col md:flex-row bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop / iPad Sidebar */}
      <aside
        className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 'env(safe-area-inset-bottom)',
          paddingLeft: 'env(safe-area-inset-left)',
        }}
      >
        <div className="flex items-center gap-2.5 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <BrandLogo className="w-10 h-10 shrink-0" />
          <div>
            <div className="font-bold text-sm tracking-tight">CISSP Mastery</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">2024 Exam Prep</div>
          </div>
        </div>

        <div className="p-3">
          <button
            onClick={() => setSearchOpen(true)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400 hover:border-indigo-500/50 transition"
          >
            <span className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5" />
              Quick search...
            </span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-[10px] font-mono">
              Ctrl K
            </kbd>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 space-y-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <button
            onClick={() => openFeedback()}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-indigo-600 dark:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 transition"
          >
            <MessageSquarePlus className="w-4 h-4 shrink-0" />
            <span>Send Feedback</span>
          </button>
          <div className="flex items-center justify-between gap-2">
            <button
              onClick={toggleTheme}
              className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            {auth?.authEnabled && (
              <button
                onClick={() => void logout()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header
        className="md:hidden shrink-0 z-30 flex items-center gap-3 pb-2.5 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm"
        style={{
          paddingTop: 'max(0.625rem, env(safe-area-inset-top))',
          paddingLeft: 'max(1rem, env(safe-area-inset-left))',
          paddingRight: 'max(1rem, env(safe-area-inset-right))',
        }}
      >
        <div className="flex items-center gap-2 shrink-0">
          <BrandLogo className="w-7 h-7 shrink-0" />
          <span className="font-bold text-sm">CISSP Mastery</span>
        </div>
        <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 shrink-0" />
        <div className="flex items-center gap-1">
          <button
            onClick={() => openFeedback()}
            className="p-2 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Send Feedback"
            title="Send Feedback"
          >
            <MessageSquarePlus className="w-5 h-5" />
          </button>
          <button
            onClick={() => setSearchOpen(true)}
            className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Search"
          >
            <Search className="w-5 h-5" />
          </button>
          <button
            onClick={toggleTheme}
            className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main
        id="app-main-scroll"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain md:overflow-visible md:pl-64 pb-6 md:pb-8 md:pt-[env(safe-area-inset-top)] md:pr-[env(safe-area-inset-right)]"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-7">
          {updateState.updateAvailable && dismissedBuildId !== updateState.serverBuildId && (
            <div className="mb-5 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 dark:bg-emerald-950/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm font-medium text-emerald-800 dark:text-emerald-200">
                <RefreshCw className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>A newer version of CISSP Mastery is available.</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={applyingUpdate}
                  onClick={() => {
                    setApplyingUpdate(true);
                    void applyAppUpdate();
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition disabled:opacity-60"
                >
                  {applyingUpdate ? 'Updating...' : 'Update Now'}
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedBuildId(updateState.serverBuildId)}
                  className="p-1.5 rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 transition"
                  aria-label="Dismiss update banner"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          <Outlet />
        </div>
      </main>

      {/* Mobile Bottom Nav */}
      <nav
        className="md:hidden shrink-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm grid grid-cols-6"
        style={{
          paddingBottom: 'env(safe-area-inset-bottom)',
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
      >
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center min-h-[54px] py-2 text-[11px] font-medium ${
                isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'
              }`
            }
          >
            <Icon className="w-5 h-5 mb-0.5" />
            <span className="truncate">{label}</span>
          </NavLink>
        ))}
      </nav>

      <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
