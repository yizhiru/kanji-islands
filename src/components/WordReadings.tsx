import { Fragment } from 'react';
import { pitchAccents } from '../core/pitchAccent';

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
              </Fragment>
            ))}
          </span>
        ) : (
          reading
        )}
      </Fragment>
    );
  });
}
