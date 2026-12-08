// electron-builder beforePack hook, also used by local desktop development.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const build = path.join(root, 'tmp', 'desktop-tts-build');
const output = path.join(root, 'tmp', 'speech-runtime');
const runtime = path.join(output, 'speech-worker');
const extension = process.platform === 'win32' ? '.exe' : '';
const executable = path.join(runtime, `speech-worker${extension}`);
const styleBert = path.join(runtime, `sbv2-worker${extension}`);
const rustSource = path.join(root, 'speech', 'sbv2-worker');
const rustTarget = path.join(build, 'sbv2-target');
const stamp = path.join(output, '.build-key');
const run = (cmd, args, extraEnv = {}) =>
  execFileSync(cmd, args, {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      PYINSTALLER_CONFIG_DIR: path.join(build, 'pyinstaller-cache'),
      ...extraEnv,
    },
  });

function buildStyleBert() {
  const manifest = path.join(rustSource, 'Cargo.toml');
  const env = { CARGO_TARGET_DIR: rustTarget, ORT_SKIP_DOWNLOAD: '1' };
  if (process.platform === 'darwin') {
    const sdk =
      process.env.SDKROOT ||
      execFileSync('xcrun', ['--show-sdk-path'], { encoding: 'utf8' }).trim();
    const headers = path.join(sdk, 'usr', 'include', 'c++', 'v1');
    env.SDKROOT = sdk;
    env.MACOSX_DEPLOYMENT_TARGET = process.env.MACOSX_DEPLOYMENT_TARGET || '12.0';
    if (!process.env.CXXFLAGS && fs.existsSync(headers))
      env.CPATH = [headers, process.env.CPATH].filter(Boolean).join(path.delimiter);
  }
  run('cargo', ['build', '--locked', '--release', '--manifest-path', manifest], env);
  const compiled = path.join(rustTarget, 'release');
  fs.copyFileSync(path.join(compiled, path.basename(styleBert)), styleBert);
  const licenses = path.join(runtime, '_internal', 'licenses', 'stylebert');
  fs.mkdirSync(licenses, { recursive: true });
  fs.copyFileSync(
    path.join(root, 'speech', 'SBV2-CORE-LICENSE.txt'),
    path.join(licenses, 'SBV2-CORE-LICENSE.txt'),
  );
  const host = /^host: (.+)$/m.exec(execFileSync('rustc', ['-vV'], { encoding: 'utf8' }))[1];
  const { packages } = JSON.parse(
    execFileSync(
      'cargo',
      [
        'metadata',
        '--locked',
        '--format-version',
        '1',
        '--manifest-path',
        manifest,
        '--filter-platform',
        host,
      ],
      { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    ),
  );
  for (const pkg of packages) {
    if (!pkg.source) continue;
    const source = path.dirname(pkg.manifest_path);
    const target = path.join(licenses, `${pkg.name}-${pkg.version}`);
    for (const file of fs.readdirSync(source, { withFileTypes: true })) {
      if (!file.isFile() || !/^(license|licence|copying|notice)\b/i.test(file.name)) continue;
      fs.mkdirSync(target, { recursive: true });
      fs.copyFileSync(path.join(source, file.name), path.join(target, file.name));
    }
  }
  const rustBuild = path.join(compiled, 'build');
  for (const folder of fs.readdirSync(rustBuild)) {
    if (!folder.startsWith('jpreprocess-naist-jdic-')) continue;
    const notice = path.join(rustBuild, folder, 'out', 'naist-jdic', 'COPYING');
    if (fs.existsSync(notice)) fs.copyFileSync(notice, path.join(licenses, 'NAIST-JDIC.txt'));
  }
}

function buildSpeech(context) {
  if (
    context &&
    (context.electronPlatformName !== process.platform ||
      require('builder-util').Arch[context.arch] !== process.arch)
  ) {
    throw new Error('Build the speech runtime on the target OS and architecture.');
  }
  const hash = createHash('sha256').update(process.platform + process.arch);
  for (const file of [
    __filename,
    ...['Cargo.toml', 'Cargo.lock', 'src/main.rs'].map((name) => path.join(rustSource, name)),
    ...fs
      .readdirSync(path.join(root, 'speech'), { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => path.join(root, 'speech', e.name))
      .sort(),
  ])
    hash.update(fs.readFileSync(file));
  const key = hash.digest('hex');
  if (
    fs.existsSync(executable) &&
    fs.existsSync(styleBert) &&
    fs.existsSync(stamp) &&
    fs.readFileSync(stamp, 'utf8') === key
  )
    return;
  const venv = path.join(build, 'venv');
  const python = path.join(
    venv,
    ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']),
  );
  if (!fs.existsSync(python)) {
    run(
      process.env.KANJI_BUILD_PYTHON || (process.platform === 'win32' ? 'python' : 'python3.12'),
      ['-m', 'venv', venv],
    );
  }
  run(python, [
    '-c',
    'import sys; assert sys.version_info[:2] == (3, 12), "Use Python 3.12 to build speech"',
  ]);
  run(python, [
    '-m',
    'pip',
    'install',
    '--disable-pip-version-check',
    '-r',
    'speech/requirements.txt',
  ]);
  run(python, ['speech/prepare_voicevox.py', build, process.platform, process.arch]);
  run(python, [
    '-m',
    'PyInstaller',
    '--noconfirm',
    '--distpath',
    output,
    '--workpath',
    path.join(build, 'freeze'),
    'speech/worker.spec',
  ]);
  buildStyleBert();
  fs.writeFileSync(stamp, key);
}
module.exports = buildSpeech;
if (require.main === module) buildSpeech();
