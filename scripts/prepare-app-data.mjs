import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const script of [
  'build_standard_dictionary.py',
  'prepare-recordings.py',
  'prepare-wiktionary-relations.py',
]) {
  execFileSync(process.env.PYTHON || 'python3', [path.join(root, 'scripts', script)], {
    cwd: root,
    stdio: 'inherit',
  });
}
const source = JSON.parse(
  await readFile(path.join(root, 'data/vocabulary/vocabulary.json'), 'utf8'),
);
const raw = await readFile(path.join(root, 'data/vocabulary/standard.json'));
const dataset = JSON.parse(raw);
const out = path.join(root, 'public');
const tomoshi = dataset.metadata.tomoshiVersion;
const tomoshiDirectory = path.join(root, 'data/tomoshi', tomoshi);
const [tomoshiNotice, tomoshiLicense, archiveLicense] = await Promise.all([
  readFile(path.join(tomoshiDirectory, 'NOTICE.md'), 'utf8'),
  readFile(path.join(tomoshiDirectory, 'LICENSE.md'), 'utf8'),
  readFile(path.join(root, 'node_modules/fflate/LICENSE'), 'utf8'),
]);
await mkdir(out, { recursive: true });
await writeFile(
  path.join(out, 'dictionary-notices.txt'),
  [
    '汉字岛 / Kanji Islands — Dictionary attribution',
    'Dictionary-derived content: CC BY-SA 4.0. Application code: MIT.',
    `Chinese definitions and sense notes: Tomoshi (Y1Z), ${tomoshi}. Extracted from zh_defs and matched to Jitendex by JMdict entry and English gloss. Example translations are omitted.`,
    'Synonym and antonym data: Japanese Wiktionary contributors. Each card links to the source page and its contributor history. Used under CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/. The distributed relation dataset is also CC BY-SA 4.0.',
    'Japanese Wiktionary dump: 2026-11-01, extracted by Wiktextract, distributed by Kaikki, https://kaikki.org/jawiktionary/rawdata.html. Kanji Islands selected explicitly labelled relations, removed duplicates and indexed them by spelling and reading. Kana links use confirmed dictionary spellings. Reviewed entries were corrected against the linked Wiktionary revisions.',
    'English: Stephen Kraus / Jitendex. Japanese dictionary: EDRDG / JMdict.',
    'Spelling and reading data: Tomoshi (Y1Z) and EDRDG (JMdict and JMnedict), CC BY-SA 4.0. Kanji Islands derives textbook and reading lookup links, verifies additional readings against JMdict, and extracts selected proper-name definitions.',
    `Tomoshi source: https://github.com/tomoshi-app/tomoshi-dict-data/releases/tag/${tomoshi}`,
    'Tomoshi data license: https://creativecommons.org/licenses/by-sa/4.0/',
    'JMnedict documentation: https://www.edrdg.org/enamdict/enamdict_doc.html',
    'Pitch accents: Stephen Kraus / Jitendex MDict 2026.11.23.0, CC BY-SA 4.0. Pitch drop markers were converted to mora positions and indexed by spelling and reading.',
    'Pitch accent source: https://github.com/stephenmk/stephenmk.github.io/releases/tag/2026.11.23.0',
    'Native word recordings and example reading data: Kanji alive, CC BY 4.0. Original Opus recordings are included unchanged. The example data is used to build a spelling and reading index.',
    'Source: https://github.com/kanjialive/kanji-data-media',
    'Audio source: https://media.kanjialive.com/examples_audio/audio-opus.zip',
    'License: https://creativecommons.org/licenses/by/4.0/',
    'Source: https://github.com/stephenmk/stephenmk.github.io/releases/tag/2026.08.11.0',
    source.metadata.resources.jitendex_en?.attribution ?? '',
    '\nTOMOSHI DATA LICENSE\n',
    tomoshiLicense,
    '\nTOMOSHI DATA NOTICE\n',
    tomoshiNotice,
    '\nAPPLICATION DEPENDENCY: fflate (local ZIP import)\n',
    archiveLicense,
  ].join('\n\n'),
);
await writeFile(path.join(out, 'vocabulary.json'), raw);
// Browser preview can also inspect the exact source pages; production ships these locally.
await mkdir(path.join(out, 'sources'), { recursive: true });
await Promise.all(
  [
    ['初级词汇表_完整校对文字版.pdf', 'beginner.pdf'],
    ['中级词汇表_完整校对文字版.pdf', 'intermediate.pdf'],
  ].map(([from, to]) => copyFile(path.join(root, from), path.join(out, 'sources', to))),
);
console.log(
  `Prepared ${dataset.metadata.entryCount.toLocaleString()} dictionary entries (${(raw.length / 1e6).toFixed(1)} MB), including verified textbook tags.`,
);
