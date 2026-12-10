import React, { useEffect } from 'react';
import confetti from 'canvas-confetti';
import { Flame, Sparkles, Trophy, X } from 'lucide-react';

/**
 * Milestones that trigger Gemini / NotebookLM-style celebratory bars:
 * 3, 5, 10, 15, 20, 25, 30, 40, 50, and every +10 thereafter.
 */
export function isStreakMilestone(streak) {
  if (!streak || streak < 3) return false;
  if ([3, 5, 10, 15, 20, 25, 30].includes(streak)) return true;
  return streak > 30 && streak % 10 === 0;
}

function getMilestoneMessage(streak, learnerName) {
  const firstName = learnerName ? learnerName.split(' ')[0] : 'Champion';
  if (streak === 3) {
    return {
      title: `3 in a row, ${firstName}!`,
      subtitle: 'Great start — nice momentum.',
      gradient: 'from-sky-500 via-indigo-500 to-purple-500',
    };
  }
  if (streak === 5) {
    return {
      title: `5 straight, ${firstName}!`,
      subtitle: 'Sharp focus — keep it rolling.',
      gradient: 'from-indigo-500 via-purple-500 to-fuchsia-500',
    };
  }
  if (streak === 10) {
    return {
      title: `10 in a row, ${firstName}!`,
      subtitle: 'Unstoppable double-digit streak.',
      gradient: 'from-amber-500 via-orange-500 to-rose-500',
    };
  }
  if (streak === 15) {
    return {
      title: `15 straight correct!`,
      subtitle: `Impressive precision, ${firstName}.`,
      gradient: 'from-emerald-500 via-teal-500 to-cyan-500',
    };
  }
  return {
    title: `${streak} in a row, ${firstName}!`,
    subtitle: 'Legendary consistency!',
    gradient: 'from-violet-600 via-fuchsia-500 to-amber-500',
  };
}

export default function StreakCelebration({ streak, learnerName, totalRight, onDismiss }) {
  useEffect(() => {
    if (!streak || !isStreakMilestone(streak)) return;

    confetti({
      particleCount: streak >= 10 ? 70 : 40,
      spread: streak >= 10 ? 70 : 55,
      origin: { y: 0.2 },
      colors: ['#6366f1', '#a855f7', '#0ea5e9', '#10b981', '#f59e0b'],
      disableForReducedMotion: true,
    });

    const timer = setTimeout(() => {
      onDismiss?.();
    }, 4200);
    return () => clearTimeout(timer);
  }, [streak, onDismiss]);

  if (!streak || !isStreakMilestone(streak)) return null;

  const info = getMilestoneMessage(streak, learnerName);

  // Flexbox full-width wrapper guarantees perfect horizontal centering on 320px–2560px screens
  // without colliding with child CSS transform animations.
  return (
    <div className="fixed inset-x-0 top-[70px] z-50 flex justify-center px-3 pointer-events-none">
      <div className="pointer-events-auto w-full max-w-sm animate-pop-in">
        <div className={`p-[1.5px] rounded-full bg-gradient-to-r ${info.gradient} shadow-xl`}>
          <div className="rounded-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-3.5 py-2 flex items-center gap-2.5">
            <div
              className={`shrink-0 h-8 w-8 rounded-full bg-gradient-to-br ${info.gradient} flex items-center justify-center text-white shadow-sm`}
            >
              {streak >= 10 ? (
                <Trophy className="w-4 h-4" />
              ) : streak >= 5 ? (
                <Flame className="w-4 h-4" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
            </div>

            <div className="flex-1 min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  {info.title}
                </span>
                {typeof totalRight === 'number' && (
                  <span className="shrink-0 text-[10px] font-bold rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5">
                    {totalRight} ✓
                  </span>
                )}
              </div>
              <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 truncate">
                {info.subtitle}
              </p>
            </div>

            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close celebration"
              className="shrink-0 rounded-full p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
