import React, { useEffect, useState } from 'react';
import { Award, CheckCircle2, Flame, Target, TrendingUp } from 'lucide-react';
import { api } from '../api';

export default function ProgressPage({ learner }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!learner) return;
    setLoading(true);
    api
      .getLearnerProgress()
      .then((res) => {
        setData(res);
        setError('');
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [learner]);

  if (!learner) {
    return (
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-slate-500">
        Create your profile first to see your personal progress.
      </div>
    );
  }

  if (loading) {
    return <div className="p-8 text-center text-slate-500">Loading your progress...</div>;
  }

  if (error || !data) {
    return <div className="p-8 text-center text-rose-500">{error || 'Could not load progress.'}</div>;
  }

  const { summary, chapters, recent_tests } = data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
          {data.learner.name}&apos;s Progress
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Age {data.learner.age} · {data.learner.gender}
        </p>
      </div>

      {/* Responsive KPI Cards: 2 cols on mobile, 4 cols on tablet/desktop */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            Total Right
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-2">
            {summary.total_right}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">of {summary.total_attempted} attempted</div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Target className="w-4 h-4 text-indigo-500" />
            Accuracy
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-2">
            {summary.accuracy}%
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{summary.total_wrong} wrong</div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Flame className="w-4 h-4 text-orange-500" />
            Best Streak
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-orange-500 mt-2">
            {summary.best_streak}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Current: {summary.current_streak}</div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Award className="w-4 h-4 text-purple-500" />
            Tests Completed
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-2">
            {summary.tests_completed}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Full graded sessions</div>
        </div>
      </div>

      {/* Chapter Mastery & Recent Tests (Stacked on mobile/tablet, 2-col on desktop) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
            <TrendingUp className="w-5 h-5 text-indigo-500" />
            Chapter-Wise Mastery
          </h2>
          {chapters.length === 0 ? (
            <p className="text-sm text-slate-500">
              Start practicing or take a test to see your chapter mastery bars here.
            </p>
          ) : (
            <div className="space-y-4">
              {chapters.map((c) => (
                <div key={c.chapter}>
                  <div className="flex items-center justify-between text-sm mb-1.5 gap-2">
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {c.chapter}
                    </span>
                    <span className="text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 shrink-0">
                      {c.right_count}/{c.attempted} ({c.accuracy}%)
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        c.accuracy >= 75 ? 'bg-emerald-500' : c.accuracy >= 50 ? 'bg-amber-500' : 'bg-rose-500'
                      }`}
                      style={{ width: `${c.accuracy}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mb-4">
            Recent Test History
          </h2>
          {recent_tests.length === 0 ? (
            <p className="text-sm text-slate-500">No completed tests yet. Try the Take Test tab!</p>
          ) : (
            <div className="space-y-3">
              {recent_tests.map((t) => (
                <div
                  key={t.id}
                  className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {t.chapter_filter || 'All Chapters (Full Book)'}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {t.tag_filter ? `${t.tag_filter} · ` : ''}
                      {new Date(t.completed_at).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-extrabold text-indigo-600 dark:text-indigo-400">
                      {t.correct_count}/{t.total_questions}
                    </div>
                    <div className="text-xs font-semibold text-slate-500">{t.accuracy}%</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
