import React from 'react';
import { CheckCircle2, XCircle, Lightbulb, Tag } from 'lucide-react';

const OPTIONS = [
  { key: 'A', field: 'option_a' },
  { key: 'B', field: 'option_b' },
  { key: 'C', field: 'option_c' },
  { key: 'D', field: 'option_d' },
];

export default function McqCard({
  mcq,
  questionNumber,
  totalQuestions,
  selectedOption,
  result, // { is_correct, correct_option, explanation } when revealed
  onSelect,
  disabled = false,
}) {
  const metaParts = [
    mcq.unit && mcq.unit !== 'General Unit' ? mcq.unit : null,
    mcq.chapter,
    mcq.unit_topic && mcq.unit_topic !== 'General' ? mcq.unit_topic : null,
  ].filter(Boolean);

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-sm p-4 sm:p-6 md:p-7 transition">
      {/* Compact Header Metadata Row */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 mb-3.5">
        {typeof questionNumber === 'number' && (
          <span className="shrink-0 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 px-2.5 py-0.5 text-xs font-bold">
            Q{questionNumber}
            {totalQuestions ? ` / ${totalQuestions}` : ''}
          </span>
        )}
        {metaParts.length > 0 && (
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 leading-snug">
            {metaParts.join(' · ')}
          </span>
        )}
        {Array.isArray(mcq.tags) && mcq.tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 ml-auto">
            {mcq.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300"
              >
                <Tag className="w-2.5 h-2.5 text-indigo-500 shrink-0" />
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Question Stem */}
      <h2 className="text-base sm:text-lg md:text-xl font-semibold text-slate-900 dark:text-white leading-relaxed mb-4 sm:mb-5">
        {mcq.question_text}
      </h2>

      {/* 4 Options — Touch-friendly on mobile, clean stack on tablet/desktop */}
      <div className="space-y-2.5 sm:space-y-3">
        {OPTIONS.map(({ key, field }) => {
          const isSelected = selectedOption === key;
          const isCorrectChoice = result && result.correct_option === key;
          const isWrongSelection = result && isSelected && !result.is_correct;

          let cardClass =
            'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-indigo-400 dark:hover:border-indigo-500 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30 text-slate-800 dark:text-slate-100';

          if (result) {
            if (isCorrectChoice) {
              cardClass =
                'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-100 ring-1 ring-emerald-500/30';
            } else if (isWrongSelection) {
              cardClass =
                'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-950 dark:text-rose-100 ring-1 ring-rose-500/30';
            } else {
              cardClass =
                'border-slate-200/70 dark:border-slate-800/70 bg-slate-50/40 dark:bg-slate-900/40 text-slate-500 dark:text-slate-400 opacity-75';
            }
          } else if (isSelected) {
            cardClass =
              'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-950 dark:text-indigo-100 ring-2 ring-indigo-500/30';
          }

          return (
            <button
              key={key}
              type="button"
              disabled={disabled || Boolean(result)}
              onClick={() => onSelect?.(key)}
              className={`w-full min-h-[50px] text-left rounded-xl border p-3 sm:p-4 flex items-start gap-3 transition ${cardClass}`}
            >
              <span
                className={`shrink-0 h-7 w-7 rounded-lg flex items-center justify-center text-xs font-bold mt-0.5 ${
                  isCorrectChoice
                    ? 'bg-emerald-600 text-white'
                    : isWrongSelection
                    ? 'bg-rose-600 text-white'
                    : isSelected
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {key}
              </span>
              <span className="flex-1 text-sm sm:text-base leading-snug">{mcq[field]}</span>
              {isCorrectChoice && <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />}
              {isWrongSelection && <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />}
            </button>
          );
        })}
      </div>

      {/* Explanation Panel */}
      {result && (
        <div className="mt-4 sm:mt-5 rounded-xl border border-indigo-200/80 dark:border-indigo-900/70 bg-indigo-50/60 dark:bg-indigo-950/30 p-3.5 sm:p-4 animate-pop-in">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-indigo-800 dark:text-indigo-300 mb-1">
            <Lightbulb className="w-4 h-4 shrink-0" />
            <span>
              {result.is_correct ? 'Correct!' : `Correct Answer: Option ${result.correct_option}`}
            </span>
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            {result.explanation || 'No explanation provided for this question yet.'}
          </p>
        </div>
      )}
    </div>
  );
}
