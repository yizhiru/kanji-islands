import type { QuizCoverage } from '../core/quizSources';

export function QuizCoverageSummary({ covered, total }: Pick<QuizCoverage, 'covered' | 'total'>) {
  return (
    <p className="library-note quiz-coverage">
      语境题库覆盖{' '}
      <strong>
        {covered.toLocaleString()} / {total.toLocaleString()} 词
      </strong>
      {covered < total && <> · 未覆盖的 {(total - covered).toLocaleString()} 词可用卡片复习</>}
    </p>
  );
}
