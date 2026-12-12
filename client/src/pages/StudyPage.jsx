import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Database,
  Flag,
  Flame,
  Home,
  Play,
  RotateCcw,
  Send,
  Tag,
  Trophy,
  X,
} from 'lucide-react';
import { api } from '../api';
import McqCard from '../components/McqCard';
import StreakCelebration, { isStreakMilestone } from '../components/StreakCelebration';

const PRESET_COUNTS = [10, 20, 30, 50];

function formatDuration(totalSec) {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export default function StudyPage({ learner, onUpdateLearner, onFocusModeChange }) {
  const location = useLocation();
  const [meta, setMeta] = useState({
    total_mcqs: 0,
    books: [],
    units: [],
    chapters: [],
    topics: [],
    tags: ['Past Paper', 'General', 'Book Question'],
  });

  // Flow stages: 'mode' -> 'assigned' | ('filters' -> 'count') -> 'session' -> 'results'
  const [stage, setStage] = useState('mode');
  const [mode, setMode] = useState('practice'); // 'practice' | 'test'

  // Published / Assigned tests from Admin
  const [publishedData, setPublishedData] = useState({ tests: [], pending_count: 0 });
  const [activePublishedTitle, setActivePublishedTitle] = useState('');

  // Filter selections
  const [book, setBook] = useState('ALL');
  const [unit, setUnit] = useState('ALL');
  const [chapter, setChapter] = useState('ALL');
  const [topic, setTopic] = useState('ALL');
  const [selectedTags, setSelectedTags] = useState([]);
  const [matchingCount, setMatchingCount] = useState(0);
  const [loadingCount, setLoadingCount] = useState(false);

  // Count & Timer (available for BOTH Practice & Self-Test!)
  const [countMode, setCountMode] = useState('20'); // '10'|'20'|'30'|'50'|'ALL'|'CUSTOM'
  const [customCount, setCustomCount] = useState('');
  const [timerType, setTimerType] = useState('none'); // 'none' | 'per_q' | 'total'
  const [secPerQ, setSecPerQ] = useState(60);
  const [totalMin, setTotalMin] = useState('30');
  const [starting, setStarting] = useState(false);
  const [setupError, setSetupError] = useState('');

  // Active session state
  const [sessionId, setSessionId] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState({});
  const [practiceResults, setPracticeResults] = useState({});
  const [flagged, setFlagged] = useState({});
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Timing & Streaks
  const [elapsedSec, setElapsedSec] = useState(0);
  const [remainingSec, setRemainingSec] = useState(null);
  const [streak, setStreak] = useState(learner?.current_streak || 0);
  const [maxSessionStreak, setMaxSessionStreak] = useState(0);
  const [sessionRunStreak, setSessionRunStreak] = useState(0);
  const [celebrationStreak, setCelebrationStreak] = useState(null);

  // Final Scorecard
  const [results, setResults] = useState(null);
  const [reviewFilter, setReviewFilter] = useState('all');

  useEffect(() => {
    onFocusModeChange?.(stage === 'session' || stage === 'results');
  }, [stage, onFocusModeChange]);

  useEffect(() => {
    return () => onFocusModeChange?.(false);
  }, [onFocusModeChange]);

  useEffect(() => {
    if (learner) setStreak(learner.current_streak || 0);
  }, [learner]);

  useEffect(() => {
    api
      .getMeta()
      .then((m) => {
        setMeta(m);
        setMatchingCount(m.total_mcqs || 0);
      })
      .catch(() => {});
  }, []);

  // Load published tests for notifications
  useEffect(() => {
    if (stage === 'mode' || stage === 'assigned') {
      api
        .getPublishedTests()
        .then((res) => setPublishedData(res))
        .catch(() => {});
    }
  }, [stage, learner]);

  // Support jumping straight from ProgressPage "Practice This Topic"
  useEffect(() => {
    if (location.state?.practiceChapter) {
      setMode('practice');
      setBook('ALL');
      setUnit('ALL');
      setChapter(location.state.practiceChapter);
      setTopic(location.state.practiceTopic || 'ALL');
      setSelectedTags([]);
      setStage('count');
    }
  }, [location.state]);

  // Live bank count update
  useEffect(() => {
    let cancelled = false;
    setLoadingCount(true);
    api
      .countMcqs({
        book,
        unit,
        chapter,
        unit_topic: topic,
        tags: selectedTags.join(','),
      })
      .then((res) => {
        if (!cancelled) setMatchingCount(res.count);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingCount(false);
      });
    return () => {
      cancelled = true;
    };
  }, [book, unit, chapter, topic, selectedTags]);

  // Cascading filter lists: Book -> Unit -> Chapter -> Topic (hides empty levels for the selected Book)
  const { filteredBooks, filteredUnits, filteredChapters, filteredTopics } = useMemo(() => {
    const combos = Array.isArray(meta.combinations) ? meta.combinations : [];
    if (combos.length === 0) {
      return {
        filteredBooks: (meta.books || []).filter((x) => x.count > 0),
        filteredUnits: (meta.units || []).filter((x) => x.count > 0),
        filteredChapters: (meta.chapters || []).filter((x) => x.count > 0),
        filteredTopics: (meta.topics || []).filter((x) => x.count > 0),
      };
    }

    const aggregate = (rows, key) => {
      const map = new Map();
      for (const r of rows) {
        const val = String(r[key] || '').trim();
        if (!val) continue;
        map.set(val, (map.get(val) || 0) + Number(r.count || 0));
      }
      return [...map.entries()]
        .filter(([, c]) => c > 0)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => a.name.localeCompare(b.name));
    };

    const byBook = book === 'ALL' ? combos : combos.filter((r) => r.book === book);
    const byUnit = unit === 'ALL' ? byBook : byBook.filter((r) => r.unit === unit);
    const byChapter = chapter === 'ALL' ? byUnit : byUnit.filter((r) => r.chapter === chapter);

    return {
      filteredBooks: aggregate(combos, 'book'),
      filteredUnits: aggregate(byBook, 'unit'),
      filteredChapters: aggregate(byUnit, 'chapter'),
      filteredTopics: aggregate(byChapter, 'unit_topic'),
    };
  }, [meta, book, unit, chapter]);

  // Session clock & countdown timer (for BOTH Practice & Test!)
  useEffect(() => {
    if (stage !== 'session') return;
    const interval = setInterval(() => {
      setElapsedSec((s) => s + 1);
      setRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) return 0;
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [stage]);

  // Auto-finish if countdown hits 0
  useEffect(() => {
    if (stage === 'session' && remainingSec === 0 && !submitting) {
      if (mode === 'test') handleFinishTest(true);
      else handleFinishPractice(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remainingSec]);

  function toggleTag(t) {
    setSelectedTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  }

  function computeInitialSeconds(qCount) {
    if (timerType === 'per_q') return qCount * (Number(secPerQ) || 60);
    if (timerType === 'total') {
      const mins = Math.max(1, Number(totalMin) || 30);
      return mins * 60;
    }
    return null;
  }

  function startSessionFromQuestions(qList, targetMode, newSessionId = null, customDurationSec = undefined, titleLabel = '') {
    setQuestions(qList);
    setSessionId(newSessionId);
    setActivePublishedTitle(titleLabel);
    setCurrentIdx(0);
    setAnswers({});
    setPracticeResults({});
    setFlagged({});
    setShowCancelModal(false);
    setElapsedSec(0);
    setSessionRunStreak(0);
    setMaxSessionStreak(0);
    setResults(null);
    setReviewFilter('all');
    const initialSec = customDurationSec !== undefined ? customDurationSec : computeInitialSeconds(qList.length);
    setRemainingSec(initialSec);
    setStage('session');
  }

  async function handleStartSession(e) {
    e?.preventDefault();
    setSetupError('');

    const countValue =
      countMode === 'ALL'
        ? 'ALL'
        : countMode === 'CUSTOM'
        ? Number(customCount)
        : Number(countMode);

    if (countValue !== 'ALL' && (!countValue || countValue < 1 || countValue > 500)) {
      setSetupError('Please choose between 1 and 500 MCQs, or select All.');
      return;
    }

    setStarting(true);
    try {
      if (mode === 'practice') {
        const data = await api.getPracticeMcqs({
          book,
          unit,
          chapter,
          unit_topic: topic,
          tags: selectedTags.join(','),
          limit: String(countValue),
        });
        if (!data.mcqs || data.mcqs.length === 0) {
          throw new Error('No MCQs match those filters yet.');
        }
        startSessionFromQuestions(data.mcqs, 'practice', null);
      } else {
        const data = await api.startTest({
          count: countValue,
          book,
          unit,
          chapter,
          unit_topic: topic,
          tags: selectedTags,
        });
        startSessionFromQuestions(data.questions, 'test', data.session.id);
      }
    } catch (err) {
      setSetupError(err.message);
    } finally {
      setStarting(false);
    }
  }

  async function handleStartPublishedTest(pt) {
    setStarting(true);
    try {
      const data = await api.startPublishedTest(pt.id);
      setMode('test');
      const limitSec = data.published_test.time_limit_min > 0 ? data.published_test.time_limit_min * 60 : null;
      startSessionFromQuestions(data.questions, 'test', data.session.id, limitSec, data.published_test.title);
    } catch (err) {
      alert(err.message);
    } finally {
      setStarting(false);
    }
  }

  async function handleSelectOption(mcq, opt) {
    if (mode === 'test') {
      setAnswers((prev) => ({ ...prev, [mcq.id]: opt }));
      return;
    }

    if (practiceResults[mcq.id] || submitting) return;
    setAnswers((prev) => ({ ...prev, [mcq.id]: opt }));
    setSubmitting(true);
    try {
      const res = await api.submitPracticeAnswer({
        mcq_id: mcq.id,
        selected_option: opt,
      });
      setPracticeResults((prev) => ({ ...prev, [mcq.id]: res }));
      setStreak(res.current_streak);

      if (res.is_correct) {
        const nextRun = sessionRunStreak + 1;
        setSessionRunStreak(nextRun);
        setMaxSessionStreak((m) => Math.max(m, nextRun));
        if (isStreakMilestone(nextRun)) {
          setCelebrationStreak(nextRun);
        }
      } else {
        setSessionRunStreak(0);
        setCelebrationStreak(null);
      }

      if (learner && onUpdateLearner) {
        onUpdateLearner({
          ...learner,
          current_streak: res.current_streak,
          best_streak: res.best_streak,
        });
      }
    } catch (err) {
      alert(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function handleFinishPractice(auto = false) {
    setShowCancelModal(false);
    const review = questions
      .filter((q) => practiceResults[q.id])
      .map((q) => ({
        ...q,
        selected_option: answers[q.id],
        is_correct: practiceResults[q.id].is_correct,
        correct_option: practiceResults[q.id].correct_option,
        explanation: practiceResults[q.id].explanation,
      }));

    if (review.length === 0) {
      if (auto) alert('Time is up!');
      setStage('mode');
      return;
    }

    const correctCount = review.filter((r) => r.is_correct).length;
    const total = review.length;
    const accuracy = Math.round((correctCount / total) * 100);

    const chapMap = {};
    for (const r of review) {
      if (!chapMap[r.chapter]) chapMap[r.chapter] = { chapter: r.chapter, total: 0, right: 0 };
      chapMap[r.chapter].total++;
      if (r.is_correct) chapMap[r.chapter].right++;
    }

    setResults({
      mode: 'practice',
      total_questions: total,
      correct_count: correctCount,
      wrong_count: total - correctCount,
      accuracy,
      best_streak_in_session: maxSessionStreak,
      time_taken: elapsedSec,
      chapter_breakdown: Object.values(chapMap).map((c) => ({
        ...c,
        accuracy: Math.round((c.right / c.total) * 100),
      })),
      review,
    });
    setStage('results');

    if (accuracy >= 70) {
      confetti({ particleCount: 70, spread: 65, origin: { y: 0.25 }, disableForReducedMotion: true });
    }
  }

  async function handleFinishTest(auto = false) {
    setShowCancelModal(false);
    const answeredList = Object.entries(answers).map(([mcq_id, selected_option]) => ({
      mcq_id: Number(mcq_id),
      selected_option,
    }));

    if (answeredList.length === 0) {
      if (auto) {
        setStage('mode');
        return;
      }
      alert('Please answer at least one question before submitting your exam.');
      return;
    }

    const flaggedCount = Object.values(flagged).filter(Boolean).length;
    if (!auto && (answeredList.length < questions.length || flaggedCount > 0)) {
      const ok = window.confirm(
        `Answered ${answeredList.length}/${questions.length} questions` +
          (flaggedCount > 0 ? ` (${flaggedCount} flagged)` : '') +
          `. Submit exam now?`
      );
      if (!ok) return;
    }

    setSubmitting(true);
    try {
      const data = await api.submitTest(sessionId, answeredList);
      setResults({
        mode: 'test',
        title: activePublishedTitle,
        ...data,
        best_streak_in_session: data.max_streak_in_test,
        time_taken: elapsedSec,
      });
      setStage('results');
      if (data.accuracy >= 70 || data.max_streak_in_test >= 3) {
        confetti({ particleCount: 80, spread: 70, origin: { y: 0.25 }, disableForReducedMotion: true });
      }
    } catch (err) {
      alert(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function handleRetryWrong() {
    if (!results) return;
    const missed = results.review.filter((r) => !r.is_correct);
    if (missed.length === 0) return;
    setMode('practice');
    startSessionFromQuestions(missed, 'practice', null, null);
  }

  const firstName = learner?.name ? learner.name.split(' ')[0] : '';
  const nextPendingTest = publishedData.tests.find((t) => !t.my_attempt);

  /* =========================================================================
   * STEP 1: WELCOME, TEST NOTIFICATIONS & STUDY MODE SELECTION
   * ======================================================================= */
  if (stage === 'mode') {
    return (
      <div className="max-w-3xl mx-auto space-y-5">
        {/* Live Test Notification Banner if Admin published a new test */}
        {nextPendingTest && (
          <div className="rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 text-white p-4 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-amber-100">
                  New Test Assigned {publishedData.pending_count > 1 ? `(${publishedData.pending_count} pending)` : ''}
                </div>
                <div className="font-bold text-sm sm:text-base">{nextPendingTest.title}</div>
                <div className="text-xs text-amber-50 mt-0.5">
                  {nextPendingTest.question_count} MCQs ·{' '}
                  {nextPendingTest.time_limit_min > 0 ? `${nextPendingTest.time_limit_min} min` : 'Untimed'}
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={starting}
              onClick={() => handleStartPublishedTest(nextPendingTest)}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-white text-amber-700 font-extrabold px-4 py-2 text-xs sm:text-sm hover:bg-amber-50 transition"
            >
              <Play className="w-4 h-4 shrink-0" />
              Start Test
            </button>
          </div>
        )}

        <div className="text-center sm:text-left space-y-1">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            {firstName ? `Welcome, ${firstName}!` : 'Welcome to QuizSpark'}
          </h1>
          <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400">
            Choose how you want to study today ({meta.total_mcqs.toLocaleString()} MCQs in bank).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Practice Mode */}
          <button
            type="button"
            onClick={() => {
              setMode('practice');
              setStage('filters');
            }}
            className="group text-left rounded-2xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 hover:border-indigo-500 dark:hover:border-indigo-500 p-5 shadow-sm hover:shadow-md transition flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <div className="h-11 w-11 rounded-2xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition">
                  Practice
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Instant answer reveal, explanations, streak cheers, and optional timer.
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400">
              <span>Choose Topics</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition" />
            </div>
          </button>

          {/* Custom Self-Test */}
          <button
            type="button"
            onClick={() => {
              setMode('test');
              setStage('filters');
            }}
            className="group text-left rounded-2xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 hover:border-amber-500 dark:hover:border-amber-500 p-5 shadow-sm hover:shadow-md transition flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <div className="h-11 w-11 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <ClipboardCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition">
                  Self-Test
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Build your own timed exam with question flagging and final grading.
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-600 dark:text-amber-400">
              <span>Configure Test</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition" />
            </div>
          </button>

          {/* Assigned / Live Tests from Admin */}
          <button
            type="button"
            onClick={() => setStage('assigned')}
            className="group relative text-left rounded-2xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 hover:border-emerald-500 dark:hover:border-emerald-500 p-5 shadow-sm hover:shadow-md transition flex flex-col justify-between gap-4"
          >
            {publishedData.pending_count > 0 && (
              <span className="absolute top-4 right-4 rounded-full bg-rose-600 text-white px-2 py-0.5 text-[10px] font-extrabold">
                {publishedData.pending_count} New
              </span>
            )}
            <div className="space-y-3">
              <div className="h-11 w-11 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition">
                  Assigned Tests
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Official tests published by your instructor ({publishedData.tests.length} active).
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
              <span>View Tests</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition" />
            </div>
          </button>
        </div>
      </div>
    );
  }

  /* =========================================================================
   * ASSIGNED TESTS LIST (Published by Admin)
   * ======================================================================= */
  if (stage === 'assigned') {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setStage('mode')}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Home
          </button>
          <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
            {publishedData.tests.length} Active Test(s)
          </span>
        </div>

        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
          Assigned Tests
        </h1>

        {publishedData.tests.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
            No assigned tests published right now. Try Practice or Self-Test!
          </div>
        ) : (
          <div className="space-y-3">
            {publishedData.tests.map((pt) => (
              <div
                key={pt.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-bold text-base text-slate-900 dark:text-white">{pt.title}</h2>
                    {pt.my_attempt ? (
                      <span className="rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 text-[11px] font-bold">
                        Completed: {pt.my_attempt.correct_count}/{pt.my_attempt.total_questions} ({pt.my_attempt.accuracy}%)
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 px-2.5 py-0.5 text-[11px] font-bold">
                        Pending
                      </span>
                    )}
                  </div>
                  {pt.description && <p className="text-xs text-slate-500">{pt.description}</p>}
                  <div className="text-xs font-medium text-slate-500">
                    {pt.question_count} MCQs ·{' '}
                    {pt.time_limit_min > 0 ? `${pt.time_limit_min} min limit` : 'Untimed'}
                  </div>
                </div>

                {pt.my_attempt ? (
                  <div className="shrink-0 flex flex-col sm:items-end gap-1.5">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" /> Submitted
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('practice');
                        setBook(pt.book || 'ALL');
                        setUnit(pt.unit || 'ALL');
                        setChapter(pt.chapter || 'ALL');
                        setTopic(pt.unit_topic || 'ALL');
                        setSelectedTags(Array.isArray(pt.tags) ? pt.tags : []);
                        setStage('count');
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold px-3.5 py-2 text-xs hover:bg-indigo-100 transition"
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      Practice Similar Topics
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={starting}
                    onClick={() => handleStartPublishedTest(pt)}
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2.5 text-sm transition"
                  >
                    <Play className="w-4 h-4 shrink-0" />
                    Start Test
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  /* =========================================================================
   * STEP 2: CHOOSE BOOKS, UNITS, CHAPTERS, TOPICS & MULTI-TAGS
   * ======================================================================= */
  if (stage === 'filters') {
    return (
      <div className="max-w-2xl mx-auto">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-5 sm:p-7 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStage('mode')}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                mode === 'test'
                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                  : 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
              }`}
            >
              {mode === 'test' ? 'Self-Test · Step 2 of 3' : 'Practice · Step 2 of 3'}
            </span>
          </div>

          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
              Select Categories &amp; Tags
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Leave any dropdown on &ldquo;All&rdquo; to include everything across the bank.
            </p>
          </div>

          <div className="rounded-xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-900/70 px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-indigo-900 dark:text-indigo-200">
              <Database className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Matching MCQs in Bank</span>
            </div>
            <span className="shrink-0 rounded-lg bg-indigo-600 text-white px-2.5 py-1 text-xs sm:text-sm font-extrabold">
              {loadingCount ? '...' : `${matchingCount.toLocaleString()} MCQs`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {filteredBooks.length > 0 && (
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">Book</label>
                <select
                  value={book}
                  onChange={(e) => {
                    setBook(e.target.value);
                    setUnit('ALL');
                    setChapter('ALL');
                    setTopic('ALL');
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-medium"
                >
                  <option value="ALL">All Books</option>
                  {filteredBooks.map((b) => (
                    <option key={b.name} value={b.name}>
                      {b.name} ({b.count})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {filteredUnits.length > 0 && (
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">Unit</label>
                <select
                  value={unit}
                  onChange={(e) => {
                    setUnit(e.target.value);
                    setChapter('ALL');
                    setTopic('ALL');
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-medium"
                >
                  <option value="ALL">All Units</option>
                  {filteredUnits.map((u) => (
                    <option key={u.name} value={u.name}>
                      {u.name} ({u.count})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {filteredChapters.length > 0 && (
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">Chapter</label>
                <select
                  value={chapter}
                  onChange={(e) => {
                    setChapter(e.target.value);
                    setTopic('ALL');
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-medium"
                >
                  <option value="ALL">All Chapters</option>
                  {filteredChapters.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.count})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {filteredTopics.length > 0 && (
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">Topic</label>
                <select
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-medium"
                >
                  <option value="ALL">All Topics</option>
                  {filteredTopics.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name} ({t.count})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" /> Tags (Select one or multiple)
              </label>
              {selectedTags.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedTags([])}
                  className="text-xs font-semibold text-indigo-600 hover:underline"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedTags([])}
                className={`rounded-full px-3.5 py-1.5 text-xs sm:text-sm font-semibold border transition ${
                  selectedTags.length === 0
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                All Tags
              </button>
              {meta.tags.map((t) => {
                const active = selectedTags.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => toggleTag(t)}
                    className={`rounded-full px-3.5 py-1.5 text-xs sm:text-sm font-semibold border transition ${
                      active
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {t}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            disabled={matchingCount === 0}
            onClick={() => setStage('count')}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold py-3.5 text-sm sm:text-base transition"
          >
            <span>{matchingCount === 0 ? 'No MCQs Match These Filters' : 'Continue to Count & Timer'}</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>
    );
  }

  /* =========================================================================
   * STEP 3: QUESTION COUNT & TIMER (Untimed / Per-Question / Total Minutes)
   * ======================================================================= */
  if (stage === 'count') {
    return (
      <div className="max-w-2xl mx-auto">
        <form
          onSubmit={handleStartSession}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-5 sm:p-7 space-y-6"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStage('filters')}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Categories
            </button>
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                mode === 'test'
                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                  : 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
              }`}
            >
              Step 3 of 3
            </span>
          </div>

          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
              How many MCQs do you want?
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              {matchingCount.toLocaleString()} MCQs available in bank for your selection.
            </p>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {PRESET_COUNTS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setCountMode(String(n));
                    setCustomCount('');
                  }}
                  className={`rounded-xl border py-3 text-sm font-bold transition ${
                    countMode === String(n)
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
                  }`}
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setCountMode('ALL');
                  setCustomCount('');
                }}
                className={`col-span-2 sm:col-span-1 rounded-xl border py-3 text-sm font-bold transition ${
                  countMode === 'ALL'
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
                }`}
              >
                All ({matchingCount})
              </button>
            </div>

            <input
              type="number"
              min={1}
              max={500}
              value={customCount}
              onChange={(e) => {
                setCustomCount(e.target.value);
                setCountMode(e.target.value ? 'CUSTOM' : '20');
              }}
              placeholder="Or enter any custom number (e.g., 15, 30, 75)..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-4 py-2.5 text-sm"
            />
          </div>

          {/* Flexible Timer Options (for BOTH Practice & Self-Test) */}
          <div className="space-y-3">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" /> Timer (Optional)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'none', label: 'Untimed' },
                { id: 'per_q', label: 'Per MCQ' },
                { id: 'total', label: 'Total Minutes' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTimerType(t.id)}
                  className={`rounded-xl border py-2.5 text-xs sm:text-sm font-bold transition ${
                    timerType === t.id
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {timerType === 'per_q' && (
              <div className="grid grid-cols-3 gap-2">
                {[30, 60, 90].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSecPerQ(s)}
                    className={`rounded-xl border py-2 text-xs font-bold transition ${
                      secPerQ === s
                        ? 'border-amber-500 bg-amber-500 text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {s} sec / MCQ
                  </button>
                ))}
              </div>
            )}

            {timerType === 'total' && (
              <div className="flex flex-wrap items-center gap-2">
                {[15, 30, 40, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTotalMin(String(m))}
                    className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                      totalMin === String(m)
                        ? 'border-amber-500 bg-amber-500 text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {m} min
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={totalMin}
                  onChange={(e) => setTotalMin(e.target.value)}
                  placeholder="Custom min"
                  className="w-28 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold"
                />
              </div>
            )}
          </div>

          {setupError && (
            <p className="text-sm text-rose-600 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl px-4 py-2.5">
              {setupError}
            </p>
          )}

          <button
            type="submit"
            disabled={starting || matchingCount === 0}
            className={`w-full inline-flex items-center justify-center gap-2 rounded-xl text-white font-semibold py-3.5 text-base shadow-sm transition disabled:opacity-50 ${
              mode === 'test'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            <Play className="w-5 h-5 shrink-0" />
            {starting ? 'Starting...' : mode === 'test' ? 'Start Self-Test' : 'Start Practice'}
          </button>
        </form>
      </div>
    );
  }

  /* =========================================================================
   * STEP 4: ACTIVE SESSION — DISTRACTION-FREE FOCUS MODE
   * ======================================================================= */
  if (stage === 'session') {
    const q = questions[currentIdx];
    const answeredCount = Object.keys(answers).length;
    const practiceRightCount = Object.values(practiceResults).filter((r) => r.is_correct).length;
    const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

    return (
      <div className="max-w-2xl mx-auto space-y-4">
        {mode === 'practice' && (
          <StreakCelebration
            streak={celebrationStreak}
            learnerName={learner?.name}
            totalRight={practiceRightCount}
            onDismiss={() => setCelebrationStreak(null)}
          />
        )}

        {/* Single Slim Sticky Focus Header */}
        <header className="sticky top-0 z-30 -mx-4 sm:-mx-6 px-4 sm:px-6 -mt-3 sm:-mt-5 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
          <div className="h-14 flex items-center justify-between gap-2">
            {/* Left: Cancel */}
            <button
              type="button"
              onClick={() => {
                if (answeredCount === 0) setStage('mode');
                else setShowCancelModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:border-rose-400 hover:text-rose-600 dark:hover:text-rose-400 transition shrink-0"
            >
              <X className="w-4 h-4 shrink-0" />
              <span>Cancel</span>
            </button>

            {/* Center: Mode Pill + Timer (shown for BOTH Practice and Test!) */}
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide shrink-0 ${
                  mode === 'test' ? 'bg-amber-500 text-white' : 'bg-indigo-600 text-white'
                }`}
              >
                {activePublishedTitle ? 'Assigned' : mode === 'test' ? 'Test' : 'Practice'}
              </span>
              {remainingSec !== null && (
                <span
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-extrabold shrink-0 ${
                    remainingSec <= 60
                      ? 'bg-rose-600 text-white animate-pulse'
                      : 'bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  {formatDuration(remainingSec)}
                </span>
              )}
            </div>

            {/* Right: Streak & Right (Practice) OR Flag (Test) */}
            <div className="flex items-center gap-1.5 shrink-0">
              {mode === 'practice' ? (
                <>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    {practiceRightCount}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-orange-50 dark:bg-orange-950/50 border border-orange-200 dark:border-orange-900 px-2.5 py-1 text-xs font-bold text-orange-600 dark:text-orange-300">
                    <Flame className="w-3.5 h-3.5 shrink-0" />
                    {sessionRunStreak}
                  </span>
                </>
              ) : (
                q && (
                  <button
                    type="button"
                    onClick={() => setFlagged((f) => ({ ...f, [q.id]: !f[q.id] }))}
                    className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold border transition ${
                      flagged[q.id]
                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5 shrink-0" />
                    <span>{flagged[q.id] ? 'Flagged' : 'Flag'}</span>
                  </button>
                )
              )}
            </div>
          </div>

          <div className="-mx-4 sm:-mx-6 h-1 bg-slate-200/70 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                mode === 'test' ? 'bg-amber-500' : 'bg-indigo-600'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </header>

        {q && (
          <McqCard
            mcq={q}
            questionNumber={currentIdx + 1}
            totalQuestions={questions.length}
            selectedOption={answers[q.id] || null}
            result={mode === 'practice' ? practiceResults[q.id] || null : null}
            onSelect={(opt) => handleSelectOption(q, opt)}
            disabled={submitting}
          />
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            disabled={currentIdx === 0}
            onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 sm:px-5 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" /> Previous
          </button>

          {currentIdx < questions.length - 1 ? (
            <button
              type="button"
              onClick={() => setCurrentIdx((i) => i + 1)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-5 sm:px-6 py-2.5 text-sm transition"
            >
              <span>Next</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => (mode === 'test' ? handleFinishTest(false) : handleFinishPractice(false))}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-5 sm:px-6 py-2.5 text-sm transition"
            >
              <Send className="w-4 h-4 shrink-0" />
              <span>{mode === 'test' ? 'Submit Test' : 'Finish & Score'}</span>
            </button>
          )}
        </div>

        {showCancelModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Leave this {mode === 'test' ? 'test' : 'session'}?
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  You&apos;ve answered {answeredCount} of {questions.length} questions so far.
                </p>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => (mode === 'test' ? handleFinishTest(true) : handleFinishPractice(false))}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2.5 text-sm transition"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  {mode === 'test' ? 'Submit & View Score' : 'Finish & View Score'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowCancelModal(false);
                    setStage('mode');
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold py-2.5 text-sm hover:bg-rose-100 dark:hover:bg-rose-950/70 transition"
                >
                  <X className="w-4 h-4 shrink-0" />
                  Cancel &amp; Go Home
                </button>
                <button
                  type="button"
                  onClick={() => setShowCancelModal(false)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  Keep Studying
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  /* =========================================================================
   * STEP 5: POLISHED END-OF-SESSION SCORECARD
   * ======================================================================= */
  const acc = results?.accuracy || 0;
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (acc / 100) * circumference;

  const tier =
    acc >= 85
      ? { label: 'Mastered', color: 'text-emerald-400', msg: 'Outstanding command of the material!' }
      : acc >= 65
      ? { label: 'Strong Run', color: 'text-sky-300', msg: 'Great work—review the missed questions to hit 100%.' }
      : { label: 'Keep Building', color: 'text-amber-300', msg: 'Every missed explanation makes you sharper next round.' };

  const filteredReview = (results?.review || []).filter((item) => {
    if (reviewFilter === 'wrong') return !item.is_correct;
    if (reviewFilter === 'flagged') return Boolean(flagged[item.id]);
    return true;
  });

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <header className="sticky top-0 z-30 -mx-4 sm:-mx-6 px-4 sm:px-6 -mt-3 sm:-mt-5 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="h-14 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setStage('mode')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition"
          >
            <Home className="w-4 h-4 shrink-0" />
            <span>Back to Home</span>
          </button>
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
            {results.title || (results.mode === 'test' ? 'Test Results' : 'Practice Results')}
          </span>
        </div>
      </header>

      <div className="rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-950 to-purple-950 text-white p-6 sm:p-8 shadow-xl">
        <div className="flex flex-col sm:flex-row items-center gap-6">
          <div className="relative h-32 w-32 shrink-0 flex items-center justify-center">
            <svg className="h-32 w-32 -rotate-90" viewBox="0 0 120 120">
              <circle cx="60" cy="60" r={radius} stroke="rgba(255,255,255,0.15)" strokeWidth="10" fill="none" />
              <circle
                cx="60"
                cy="60"
                r={radius}
                stroke={acc >= 75 ? '#34d399' : acc >= 50 ? '#fbbf24' : '#fb7185'}
                strokeWidth="10"
                strokeLinecap="round"
                fill="none"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-all duration-700"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-3xl font-extrabold">{acc}%</span>
              <span className="text-[10px] uppercase tracking-widest text-indigo-200 font-semibold">Score</span>
            </div>
          </div>

          <div className="flex-1 text-center sm:text-left space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold">
              <Trophy className={`w-3.5 h-3.5 ${tier.color}`} />
              <span>{tier.label}</span>
              <span className="text-indigo-200">· {results.mode === 'test' ? 'Test' : 'Practice'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold">
              {results.correct_count} out of {results.total_questions} Right
            </h1>
            <p className="text-sm text-indigo-200">{tier.msg}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
          <div className="rounded-2xl bg-white/10 p-3.5">
            <div className="text-xs text-indigo-200">Right</div>
            <div className="text-xl font-extrabold text-emerald-300">{results.correct_count}</div>
          </div>
          <div className="rounded-2xl bg-white/10 p-3.5">
            <div className="text-xs text-indigo-200">Wrong</div>
            <div className="text-xl font-extrabold text-rose-300">{results.wrong_count}</div>
          </div>
          <div className="rounded-2xl bg-white/10 p-3.5">
            <div className="text-xs text-indigo-200">Best Streak</div>
            <div className="text-xl font-extrabold text-amber-300">{results.best_streak_in_session || 0}</div>
          </div>
          <div className="rounded-2xl bg-white/10 p-3.5">
            <div className="text-xs text-indigo-200">Time Taken</div>
            <div className="text-xl font-extrabold">{formatDuration(results.time_taken || 0)}</div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {results.wrong_count > 0 && (
          <button
            type="button"
            onClick={handleRetryWrong}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold px-4 py-2.5 text-sm shadow-sm transition"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            {activePublishedTitle
              ? `Practice ${results.wrong_count} Missed Questions (Unscored)`
              : `Retry ${results.wrong_count} Missed Questions`}
          </button>
        )}
        <button
          type="button"
          onClick={() => setStage('mode')}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-4 py-2.5 text-sm shadow-sm transition"
        >
          <Home className="w-4 h-4 shrink-0" />
          Back to Home
        </button>
      </div>

      {results.chapter_breakdown?.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
          <h2 className="text-base sm:text-lg font-bold mb-4">Chapter Strength Breakdown</h2>
          <div className="space-y-3">
            {results.chapter_breakdown.map((c) => (
              <div key={c.chapter}>
                <div className="flex items-center justify-between text-sm mb-1">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{c.chapter}</span>
                  <span className="font-bold text-slate-600 dark:text-slate-300">
                    {c.right}/{c.total} ({c.accuracy}%)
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
        </div>
      )}

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Answer Review</h2>
          <div className="flex gap-2">
            {[
              { id: 'all', label: `All (${results.review.length})` },
              { id: 'wrong', label: `Wrong Only (${results.wrong_count})` },
              ...(results.mode === 'test'
                ? [{ id: 'flagged', label: `Flagged (${Object.values(flagged).filter(Boolean).length})` }]
                : []),
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setReviewFilter(tab.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold border transition ${
                  reviewFilter === tab.id
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredReview.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500">
            No questions in this filter!
          </div>
        ) : (
          filteredReview.map((item, idx) => (
            <McqCard
              key={item.id}
              mcq={item}
              questionNumber={idx + 1}
              totalQuestions={filteredReview.length}
              selectedOption={item.selected_option}
              result={{
                is_correct: item.is_correct,
                correct_option: item.correct_option,
                explanation: item.explanation,
              }}
              disabled
            />
          ))
        )}
      </div>
    </div>
  );
}
