import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export function splitQuestionScenario(stem: string): { scenario: string | null; prompt: string } {
  const m = stem.match(/^\*\*Scenario:\*\*\s*([\s\S]+?)\n\n([\s\S]+)$/);
  if (!m) {
    return { scenario: null, prompt: stem };
  }
  return { scenario: m[1].trim(), prompt: m[2].trim() };
}

export function QuestionStem({
  stem,
  className = '',
}: {
  stem: string;
  className?: string;
}) {
  const { scenario, prompt } = splitQuestionScenario(stem);

  return (
    <div className={className}>
      {scenario && (
        <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/5 dark:bg-indigo-950/25 p-3.5 mb-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-1">
            Scenario
          </div>
          <div className="exam-prose text-xs sm:text-sm font-normal text-slate-700 dark:text-slate-300">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{scenario}</ReactMarkdown>
          </div>
        </div>
      )}
      <div className="exam-prose">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{prompt}</ReactMarkdown>
      </div>
    </div>
  );
}
