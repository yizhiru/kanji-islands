import { Fragment } from 'react';
import { pitchAccents, pitchSteps } from '../core/pitchAccent';

function PitchCurve({ reading, accent }: { reading: string; accent: number }) {
  const steps = pitchSteps(reading, accent);
  if (!steps.length) return null;
  const points = steps.map(({ high }, i) => [5 + i * 12, high ? 5 : 17]);
  const detail = steps.map(({ kana, high }) => kana + (high ? '高' : '低')).join('、');
  return (
    <span title={detail}>
      <svg
        className="pitch-curve"
        aria-hidden="true"
        width={steps.length * 12}
        height="22"
        viewBox={'0 0 ' + steps.length * 12 + ' 22'}
      >
        <polyline
          points={points.map((p) => p.join(',')).join(' ')}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        />
        {points.map(([x, y], i) => (
          <circle
            key={i}
            cx={x}
            cy={y}
            r="2.7"
            stroke="currentColor"
            fill={i === points.length - 1 ? 'var(--paper)' : 'currentColor'}
          />
        ))}
      </svg>
    </span>
  );
}
function PitchNumber({ accent }: { accent: number }) {
  const description = accent === 0 ? '音调 0，平板型' : `音调 ${accent}，第 ${accent} 拍后降调`;
  return (
    <span
      className="pitch-number"
      lang="zh-CN"
      role="img"
      aria-label={description}
      title={`Jitendex MDict · ${description}`}
    >
      {accent}
    </span>
  );
}

export function WordReadings({ word, readings }: { word: string; readings: readonly string[] }) {
  return readings.map((reading, index) => {
    const accents = pitchAccents(word, reading);
    return (
      <Fragment key={reading}>
        {index > 0 && ' / '}
        {accents.length ? (
          <span className="pitch-reading">
            {reading}
            {accents.map((accent) => (
              <Fragment key={accent}>
                {' '}
                <PitchNumber accent={accent} />
                <PitchCurve reading={reading} accent={accent} />
              </Fragment>
            ))}
          </span>
        ) : (
          <span className="plain-reading">{reading}</span>
        )}
      </Fragment>
    );
  });
}
