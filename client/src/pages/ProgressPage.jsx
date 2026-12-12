import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Flame,
  Play,
  Target,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { api } from '../api';

export default function ProgressPage({ learner }) {
  const navigate = useNavigate();
  const historyRef = useRef(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attemptFilter, setAttemptFilter] = useState('all'); // 'all' | 'right' | 'wrong'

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

  function jumpToFilter(filter) {
    setAttemptFilter(filter);
    setTimeout(() => {
      historyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }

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

  const { summary, chapters, needs_improvement = [], recent_tests, attempts = [] } = data;

  const filteredAttempts = attempts.filter((a) => {
    if (attemptFilter === 'right') return a.is_correct;
    if (attemptFilter === 'wrong') return !a.is_correct;
    return true;
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
          {data.learner.name}&apos;s Progress
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Age {data.learner.age} · {data.learner.gender} · Tap Right or Accuracy cards to filter your answers
        </p>
      </div>

      {/* Responsive KPI Cards (Total Right & Accuracy/Wrong are clickable filters!) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <button
          type="button"
          onClick={() => jumpToFilter('right')}
          className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 p-4 sm:p-5 transition group"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              Total Right
            </span>
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 opacity-0 group-hover:opacity-100 transition">
              Filter →
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-2">
            {summary.total_right}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">of {summary.total_attempted} attempted</div>
        </button>

        <button
          type="button"
          onClick={() => jumpToFilter('wrong')}
          className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-rose-400 p-4 sm:p-5 transition group"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-2">
              <Target className="w-4 h-4 text-indigo-500 shrink-0" />
              Accuracy
            </span>
            <span className="text-[10px] text-rose-600 dark:text-rose-400 opacity-0 group-hover:opacity-100 transition">
              View Wrong →
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-2">
            {summary.accuracy}%
          </div>
          <div className="text-xs text-rose-500 font-medium mt-0.5">{summary.total_wrong} wrong (tap to review)</div>
        </button>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Flame className="w-4 h-4 text-orange-500 shrink-0" />
            Best Streak
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-orange-500 mt-2">
            {summary.best_streak}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Current: {summary.current_streak}</div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Award className="w-4 h-4 text-purple-500 shrink-0" />
            Tests Completed
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-2">
            {summary.tests_completed}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Full graded sessions</div>
        </div>
      </div>

      {/* Needs Improvement / Weak Topics Recommendations */}
      {needs_improvement.length > 0 && (
        <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/60 p-5 sm:p-6 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
              Needs Improvement
            </h2>
            <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
              Topics below 75% accuracy
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {needs_improvement.map((t) => (
              <div
                key={`${t.chapter}-${t.unit_topic}`}
                className="rounded-xl bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-800 p-3.5 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="text-xs font-bold text-rose-600 dark:text-rose-400">
                    {t.accuracy}% accuracy · {t.wrong_count} missed
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                    {t.unit_topic !== 'General' ? t.unit_topic : t.chapter}
                  </div>
                  <div className="text-xs text-slate-500 truncate">{t.chapter}</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    navigate('/', {
                      state: {
                        practiceChapter: t.chapter,
                        practiceTopic: t.unit_topic,
                      },
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold py-2 px-3 transition"
                >
                  <Play className="w-3.5 h-3.5 shrink-0" />
                  Practice This Topic
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unit / Chapter Mastery & Recent Tests */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
            <TrendingUp className="w-5 h-5 text-indigo-500 shrink-0" />
            Unit / Unit / Chapter Mastery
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
            <p className="text-sm text-slate-500">No completed tests yet. Try a Self-Test or Assigned Test!</p>
          ) : (
            <div className="space-y-3">
              {recent_tests.map((t) => (
                <div
                  key={t.id}
                  className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {t.published_test_title || t.chapter_filter || 'All Chapters (Full Book)'}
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

      {/* Attempted Questions History (Filterable: All / Right / Wrong) */}
      <div
        ref={historyRef}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              Attempted Questions Review
            </h2>
            <p className="text-xs text-slate-500">Showing your latest {attempts.length} answers</p>
          </div>
          <div className="flex gap-2">
            {[
              { id: 'all', label: `All (${attempts.length})` },
              { id: 'right', label: `Right (${attempts.filter((a) => a.is_correct).length})` },
              { id: 'wrong', label: `Wrong (${attempts.filter((a) => !a.is_correct).length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAttemptFilter(tab.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold border transition ${
                  attemptFilter === tab.id
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredAttempts.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center">No questions in this filter yet.</p>
        ) : (
          <div className="space-y-3">
            {filteredAttempts.map((a) => (
              <div
                key={a.attempt_id}
                className={`rounded-xl border p-4 space-y-2 ${
                  a.is_correct
                    ? 'border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                    : 'border-rose-200/80 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500">
                    {a.chapter} {a.unit_topic && a.unit_topic !== 'General' ? `· ${a.unit_topic}` : ''}
                  </span>
                  {a.is_correct ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Right ({a.selected_option})
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-400 shrink-0">
                      <XCircle className="w-3.5 h-3.5" /> Picked {a.selected_option} · Ans {a.correct_option}
                    </span>
                  )}
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{a.question_text}</p>
                {!a.is_correct && a.explanation && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 bg-white/70 dark:bg-slate-900/60 rounded-lg p-2.5">
                    {a.explanation}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
