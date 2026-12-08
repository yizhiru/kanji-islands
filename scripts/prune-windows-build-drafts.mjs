import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const resourceTag = /^windows-build-data-[a-f0-9]{16}$/;
const checksum = /^[a-f0-9]{64}$/;
const pagination = ['--paginate', '--slurp'];

function resourceSnapshot(release) {
  if (!Number.isSafeInteger(release.id) || release.id < 1 || release.assets?.length !== 1) return;
  const [asset] = release.assets;
  if (
    asset.name !== 'build-data.enc' ||
    asset.state !== 'uploaded' ||
    !Number.isSafeInteger(asset.id) ||
    asset.id < 1 ||
    !asset.digest?.startsWith('sha256:')
  )
    return;
  const sha256 = asset.digest.slice(7);
  const uploadedAt = Date.parse(asset.created_at);
  if (
    !checksum.test(sha256) ||
    release.tag_name !== `windows-build-data-${sha256.slice(0, 16)}` ||
    !Number.isFinite(uploadedAt)
  )
    return;
  return { id: release.id, tag: release.tag_name, assetId: String(asset.id), sha256, uploadedAt };
}

export function pruneWindowsBuildDrafts(api, { assetId, sha256 }) {
  if (!/^[1-9]\d*$/.test(assetId) || !checksum.test(sha256))
    throw new Error('当前 Windows 构建资源的附件 ID 或 SHA-256 无效。');

  const deleted = [];
  const deletedIds = new Set();
  while (true) {
    const builds = api('actions/workflows/windows-build.yml/runs?per_page=100', pagination);
    if (builds.some((page) => page.workflow_runs.some((run) => run.status !== 'completed')))
      return { deleted, skipped: '有 Windows 构建正在运行或排队。' };

    const snapshots = api('releases?per_page=100', pagination)
      .flat()
      .filter((release) => release.draft === true && resourceTag.test(release.tag_name))
      .map(resourceSnapshot);
    const current = snapshots.find(
      (snapshot) => snapshot?.assetId === assetId && snapshot.sha256 === sha256,
    );
    if (!current) throw new Error('找不到与当前 Windows 构建配置匹配的资源草稿。');

    // A later or incomplete snapshot may be in the middle of being activated.
    if (
      snapshots.some(
        (snapshot) =>
          !snapshot || (snapshot !== current && snapshot.uploadedAt >= current.uploadedAt),
      )
    )
      return { deleted, skipped: '发现更新的或未上传完成的资源草稿。' };

    const candidate = snapshots.find(
      (snapshot) => snapshot.id !== current.id && !deletedIds.has(snapshot.id),
    );
    if (!candidate) return { deleted };
    const endpoint = `releases/${candidate.id}`;
    const release = api(endpoint, []);
    const confirmed = release.draft === true && resourceSnapshot(release);
    if (confirmed?.assetId !== candidate.assetId || confirmed.sha256 !== candidate.sha256)
      return { deleted, skipped: '待删除的草稿已变化。' };
    api(endpoint, ['--method', 'DELETE']);
    deletedIds.add(candidate.id);
    deleted.push(candidate.tag);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const repository = process.env.GITHUB_REPOSITORY ?? '';
    if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('缺少有效的 GitHub 仓库名称。');
    const api = (endpoint, args) => {
      const response = execFileSync('gh', ['api', `repos/${repository}/${endpoint}`, ...args], {
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        timeout: 60_000,
      }).trim();
      return response ? JSON.parse(response) : undefined;
    };
    const { deleted, skipped } = pruneWindowsBuildDrafts(api, {
      assetId: process.env.WINDOWS_BUILD_DATA_ASSET_ID ?? '',
      sha256: process.env.WINDOWS_BUILD_DATA_SHA256 ?? '',
    });
    for (const tag of deleted) console.log(`已删除旧资源草稿 ${tag}`);
    if (skipped) console.log(`暂缓清理。${skipped}`);
    else console.log(`清理完成，共删除 ${deleted.length} 份旧资源草稿。`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
