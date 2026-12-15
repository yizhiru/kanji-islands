from pathlib import Path
from importlib import metadata
from voicevox_core.blocking import Onnxruntime
import sys
import sysconfig

source = Path(SPECPATH)
voicevox_runtime = source.parent / 'tmp/desktop-tts-build/voicevox-runtime'
# Only runtime code and legal notices belong in the installer.
datas = [(str(source/'NOTICE.txt'), 'licenses')]
for name in ('TERMS.txt', 'third-party-notices.html', 'model-terms.txt'):
    datas.append((str(voicevox_runtime / name), 'licenses/voicevox'))
for directory in (Path(sysconfig.get_path('stdlib')), Path(sys.base_prefix)):
    license_file = directory / 'LICENSE.txt'
    if license_file.is_file():
        datas.append((str(license_file), 'licenses/python'))
        break
for name in ('onnxruntime', 'certifi', 'pyinstaller', 'voicevox_core'):
    dist = metadata.distribution(name)
    for item in dist.files or ():
        if any(word in item.name.lower() for word in ('license', 'notice', 'copying')):
            datas.append((str(dist.locate_file(item)), 'licenses/' + name))
# The Rust worker loads ONNX Runtime directly, without the Python bindings.
pattern = {'win32': 'onnxruntime.dll', 'darwin': 'libonnxruntime.*.dylib'}.get(sys.platform, 'libonnxruntime.so.*')
capi = Path(metadata.distribution('onnxruntime').locate_file('onnxruntime/capi'))
binaries = [
    (str(next(capi.glob(pattern))), 'onnxruntime/capi'),
    (str(voicevox_runtime / Onnxruntime.LIB_RECOMMENDED_VERSIONED_FILENAME), 'voicevox-runtime'),
]
a = Analysis([str(source/'worker.py')], pathex=[str(source)], binaries=binaries, datas=datas,
             excludes=['onnxruntime', 'numpy', 'pip', 'pytest', 'setuptools'])
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name='speech-worker', console=True, upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name='speech-worker', upx=False)
