import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pruneWindowsBuildDrafts } from '../scripts/prune-windows-build-drafts.mjs';

function draft(id, day, digit) {
  const sha256 = digit.repeat(64);
  return {
    id,
    draft: true,
    tag_name: `windows-build-data-${sha256.slice(0, 16)}`,
    assets: [
      {
        id: id + 100,
        name: 'build-data.enc',
        state: 'uploaded',
        digest: `sha256:${sha256}`,
        created_at: `2026-12-0${day}T00:00:00Z`,
      },
    ],
  };
}

const old = draft(1, 1, 'a');
const current = draft(2, 2, 'b');
const newer = draft(3, 3, 'c');
const config = { assetId: String(current.assets[0].id), sha256: 'b'.repeat(64) };

function repository(releases, { runs = [{ status: 'completed' }], confirm } = {}) {
  const remaining = new Map(releases.map((release) => [release.id, release]));
  const removed = [];
  const api = (endpoint, args) => {
    if (endpoint.startsWith('actions/workflows/windows-build.yml/runs?'))
      return [{ workflow_runs: [] }, { workflow_runs: runs }];
    if (endpoint.startsWith('releases?')) return [[], [...remaining.values()]];
    const match = /^releases\/(\d+)$/.exec(endpoint);
    assert.ok(match, `Unexpected endpoint ${endpoint}`);
    const id = Number(match[1]);
    const release = remaining.get(id);
    assert.ok(release, `Unknown release ${id}`);
    if (!args.length) return confirm ? confirm(release) : release;
    assert.deepEqual(args, ['--method', 'DELETE']);
    removed.push(id);
    remaining.delete(id);
  };
  return { api, removed };
}

test('deletes only older resource drafts and leaves the current draft and published releases', () => {
  const unrelated = { ...draft(4, 1, 'd'), tag_name: 'v2.1.0' };
  const published = { ...draft(5, 1, 'e'), draft: false };
  const anotherOld = draft(6, 1, 'f');
  const { api, removed } = repository([old, current, unrelated, published, anotherOld]);
  assert.deepEqual(pruneWindowsBuildDrafts(api, config).deleted, [
    old.tag_name,
    anotherOld.tag_name,
  ]);
  assert.deepEqual(removed, [old.id, anotherOld.id]);
  assert.deepEqual(pruneWindowsBuildDrafts(api, config), { deleted: [] });
});

test('waits for active builds and newer or unfinished resource uploads', () => {
  const cases = [
    repository([old, current], { runs: [{ status: 'queued' }] }),
    repository([old, current], { runs: [{ status: 'in_progress' }] }),
    repository([old, current, newer]),
    repository([old, current, { ...newer, assets: [] }]),
  ];
  for (const { api, removed } of cases) {
    assert.ok(pruneWindowsBuildDrafts(api, config).skipped);
    assert.deepEqual(removed, []);
  }
});

test('requires both the configured asset ID and hash to match a valid draft', () => {
  const { api, removed } = repository([old, current]);
  assert.throws(() => pruneWindowsBuildDrafts(api, { ...config, sha256: 'a'.repeat(64) }), /匹配/);
  assert.throws(() => pruneWindowsBuildDrafts(api, { ...config, assetId: '999' }), /匹配/);
  assert.deepEqual(removed, []);
});

test('skips deletion if the candidate has become public since listing', () => {
  const { api, removed } = repository([old, current], {
    confirm: (release) => ({ ...release, draft: false }),
  });
  assert.ok(pruneWindowsBuildDrafts(api, config).skipped);
  assert.deepEqual(removed, []);
});
