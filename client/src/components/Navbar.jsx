import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Sparkles, BarChart3, ShieldCheck, Moon, Sun, UserRound, ArrowLeft, Maximize2, Minimize2, Download } from 'lucide-react';
import { useFullscreen, usePwaInstall } from '../utils/fullscreen';

const NAV_ITEMS = [
  { to: '/', label: 'Study', icon: Sparkles },
  { to: '/progress', label: 'Progress', icon: BarChart3 },
  { to: '/admin', label: 'Admin', icon: ShieldCheck },
];

export default function Navbar({ learner, onOpenProfile, darkMode, onToggleDark, hideChrome = false }) {
  const { pathname } = useLocation();
  const isAdminRoute = pathname.startsWith('/admin');
  const { isFullscreen, isSupported: fullscreenSupported, toggleFullscreen } = useFullscreen();
  const { canInstall, promptInstall } = usePwaInstall();

  if (hideChrome) return null;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-slate-950/85 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <NavLink to={isAdminRoute ? '/admin' : '/'} className="flex items-center gap-2.5 shrink-0">
            <img
              src="/favicon.svg"
              alt="QuizSpark icon"
              className="h-9 w-9 rounded-xl shadow-sm shrink-0"
            />
            <div className="leading-tight">
              <span className="font-extrabold text-base sm:text-lg tracking-tight bg-gradient-to-r from-indigo-600 via-purple-600 to-sky-500 bg-clip-text text-transparent block">
                QuizSpark
              </span>
              <span className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400">
                {isAdminRoute ? 'Admin Console' : 'Smart MCQ Practice & Tests'}
              </span>
            </div>
          </NavLink>

          {/* Tablet & Desktop Student Navigation (3 clean items, hidden in Admin) */}
          {!isAdminRoute && (
            <nav className="hidden md:flex items-center gap-1 bg-slate-100/90 dark:bg-slate-900 p-1 rounded-xl border border-slate-200/70 dark:border-slate-800">
              {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/'}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition ${
                      isActive
                        ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>
          )}

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {canInstall && (
              <button
                type="button"
                onClick={promptInstall}
                title="Install QuizSpark App"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition shadow-xs"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Install</span>
              </button>
            )}

            {isAdminRoute ? (
              <NavLink
                to="/"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>Student App</span>
              </NavLink>
            ) : (
              learner && (
                <button
                  type="button"
                  onClick={onOpenProfile}
                  title="View or Edit Your Profile"
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition max-w-[140px] sm:max-w-[200px]"
                >
                  <UserRound className="w-4 h-4 text-indigo-500 shrink-0" />
                  <span className="truncate">{learner.name}</span>
                </button>
              )
            )}

            {fullscreenSupported && (
              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
                aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
                className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            )}

            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Toggle dark mode"
              className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Sticky Bottom Navigation (3 clean tabs, hidden in Admin & Focus Mode) */}
      {!isAdminRoute && (
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md pb-[env(safe-area-inset-bottom,0px)]">
          <div className="grid grid-cols-3 h-16">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition ${
                    isActive
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`
                }
              >
                <Icon className="w-5 h-5" />
                <span>{label}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </>
  );
}
