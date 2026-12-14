import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import * as asar from '@electron/asar';
import { digest, resourcePaths } from './cloud-build-data.mjs';

const archive = process.argv[2];
assert(archive, '请提供 app.asar 路径。');
const quizBooks = [5, 4, 3, 2, 1].map((level) => `public/shikken-n${level}-quiz.json`);
for (const source of [...resourcePaths, ...quizBooks]) {
  const local = await readFile(source);
  if (source.startsWith('public/word-relations/'))
    assert.equal(
      JSON.parse(local).source,
      'jawiktionary',
      '近反义词不是 Wiktionary 快照，请刷新构建资源包。',
    );
  const packed = asar.extractFile(archive, path.normalize(source.replace(/^public\//, 'dist/')));
  assert.equal(digest(packed), digest(local), `安装包资源不匹配：${source}`);
}
for (const name of ['beginner.pdf', 'intermediate.pdf']) {
  const external = await readFile(path.join(path.dirname(archive), 'sources', name));
  const local = await readFile(path.join('public/sources', name));
  assert.equal(digest(external), digest(local), `安装包 PDF 不匹配：${name}`);
}
const index = await readFile('public/recordings/index.json');
assert.equal(
  digest(asar.extractFile(archive, path.join('dist', 'recordings', 'index.json'))),
  digest(index),
  '安装包真人录音索引不匹配。',
);
const recordings = new Set(Object.values(JSON.parse(index).clips));
assert(recordings.size, '真人录音索引为空。');
for (const id of recordings) {
  assert.match(id, /^[a-f0-9]{32}$/);
  const clip = asar.extractFile(archive, path.join('dist', 'recordings', `${id}.opus`));
  assert.equal(digest(clip).slice(0, 32), id, `安装包真人录音不匹配：${id}`);
}
const speech = path.join(path.dirname(archive), 'speech-worker', '_internal');
const speechDirectory = path.dirname(speech);
assert(
  (await readdir(speechDirectory)).some((name) => /^sbv2-worker(?:\.exe)?$/.test(name)),
  '安装包缺少 Style-Bert-VITS2 推理程序。',
);
assert.equal(
  digest(await readFile(path.join(speech, 'licenses', 'stylebert', 'NAIST-JDIC.txt'))),
  digest(await readFile('speech/NAIST-JDIC.txt')),
  '安装包中的 NAIST-JDIC 词典许可不匹配。',
);
const runtime = await readdir(path.join(speech, 'voicevox-runtime'));
assert(
  runtime.some((name) => /^(lib)?voicevox_onnxruntime\b/.test(name)),
  '安装包缺少 VOICEVOX 运行时。',
);
for (const name of ['TERMS.txt', 'third-party-notices.html', 'model-terms.txt']) {
  assert(
    (await readFile(path.join(speech, 'licenses', 'voicevox', name))).length,
    `VOICEVOX 许可为空：${name}`,
  );
}
const packedFiles = [
  ...asar.listPackage(archive),
  ...(await readdir(path.dirname(archive), { recursive: true })),
];
assert(
  !packedFiles.some((name) => /\.(?:vvm|sbv2|onnx)$/i.test(name)),
  '安装包中含有应按需下载的语音模型。',
);
console.log('安装包中的词库、N5–N1 题库、真人录音、教材 PDF 和语音运行时及许可均已通过校验。');
