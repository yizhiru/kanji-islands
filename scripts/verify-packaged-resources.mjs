import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as asar from '@electron/asar';
import { digest, resourcePaths } from './cloud-build-data.mjs';

const archive = process.argv[2];
assert(archive, '请提供 app.asar 路径。');
for (const source of resourcePaths) {
  const local = await readFile(source);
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
console.log('安装包中的词库、真人录音、许可和教材 PDF 均已通过校验。');
