"""Install only the selected voice's pinned data files in the user's cache."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import ssl
import tarfile
import tempfile
from time import monotonic, time
from urllib.request import urlopen

import certifi

KOKORO = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231"
MEI = "https://raw.githubusercontent.com/r9y9/pyopenjtalk/0f0fc44e782a8134cd9a51d80b57b48a7c95bb80/pyopenjtalk/htsvoice"
VOICEVOX_MODELS = "https://github.com/VOICEVOX/voicevox_vvm/releases/download/0.17.1"
SBV2_MODELS = "https://huggingface.co/neody/sbv2-api-assets/resolve/595cc201719ee2315251f6418ea1616135a2a5ca"
OPEN_JTALK_DICTIONARY = (
    "dictionary.tar.gz", "https://github.com/r9y9/open_jtalk/releases/download/v1.11.1/open_jtalk_dic_utf_8-1.11.tar.gz",
    23646843, "fe6ba0e43542cef98339abdffd903e062008ea170b04e7e2a35da805902f382a",
)
# Local name, immutable URL, compressed/download size, SHA-256.
FILES = {
    "kokoro": [
        ("kokoro.onnx", f"{KOKORO}/onnx/model.onnx", 325532232, "8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb"),
        ("jf_alpha.bin", f"{KOKORO}/voices/jf_alpha.bin", 522240, "56b479360aad9f367aeb8cef908f9201cf48b4555e488c5f4590c9dfcd978bb6"),
        ("tokenizer.json", f"{KOKORO}/tokenizer.json", 3497, "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34"),
        ("dictionary.tar.gz", "https://files.pythonhosted.org/packages/55/2b/8cf7514cb57d028abcef625afa847d60ff1ffbf0049c36b78faa7c35046f/unidic-lite-1.0.8.tar.gz", 47356746, "db9d4572d9fdd4d00a97949d4b0741ec480ee05a7e7e2e32f547500dae27b245"),
    ],
    "openjtalk": [
        ("mei.htsvoice", f"{MEI}/mei_normal.htsvoice", 862503, "f3be49a6838904a6c218790b64e07c3e83c1886e995dca284b413caab19184de"),
        OPEN_JTALK_DICTIONARY,
    ],
    "voicevox": [
        ("0.vvm", f"{VOICEVOX_MODELS}/0.vvm", 59308488, "ecd35374d4182cd883cba5040376f7f888cc6ba248b1c2f4cea07cdb34bb1318"),
        OPEN_JTALK_DICTIONARY,
    ],
    "stylebert": [
        ("deberta.onnx", f"{SBV2_MODELS}/deberta/deberta.onnx", 1319259586, "b69bbb15b777a544d760d020dc55e316f658016775316ebd429f7e5fcccd00d4"),
        ("tokenizer.json", f"{SBV2_MODELS}/deberta/tokenizer.json", 430981, "21a17e4d0032739e82dc60f155b4ae37e94519103e0d399657fdd249ec3e7905"),
        ("tsukuyomi.sbv2", f"{SBV2_MODELS}/model/tsukuyomi.sbv2", 231162487, "db58ba0a94a65c845bcadaa598e43d05ac97ee52f3560e6e9c397c274c68a70c"),
    ],
}
PREFIX = {
    "kokoro": "unidic-lite-1.0.8/unidic_lite/dicdir",
    "openjtalk": "open_jtalk_dic_utf_8-1.11",
    "voicevox": "open_jtalk_dic_utf_8-1.11",
}


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def download(url, part, checksum, size=None, progress=None):
    context = ssl.create_default_context()
    context.load_verify_locations(certifi.where())
    hasher = hashlib.sha256()
    with urlopen(url, timeout=45, context=context) as source, part.open("wb") as out:
        received, last = 0, 0
        while block := source.read(256 * 1024):
            received += len(block)
            if size is not None and received > size:
                raise ValueError("Unexpected download size")
            out.write(block)
            hasher.update(block)
            if progress and monotonic() - last >= 0.3:
                progress(received)
                last = monotonic()
    if hasher.hexdigest() != checksum or (size is not None and received != size):
        raise ValueError("Downloaded file failed its integrity check")


def install(engine, progress, allow_download=True):
    files = FILES[engine]
    total = sum(size for _, _, size, _ in files)
    done = 0
    prefix = PREFIX.get(engine)
    directory = Path("dictionary")
    receipt = Path("ready.json")
    if prefix:
        directory.mkdir(exist_ok=True)
    # Recover uncommitted files left by a power loss or a killed worker.
    for leftover in Path(".").glob("prepare-*"):
        if leftover.is_dir() and time() - leftover.stat().st_mtime > 86400:
            shutil.rmtree(leftover, ignore_errors=True)
    with tempfile.TemporaryDirectory(prefix=f"prepare-{os.getpid()}-", dir=".") as staging:
        stage = Path(staging)
        for name, url, size, checksum in files:
            dest = Path(name)
            if not (dest.is_file() and dest.stat().st_size == size and digest(dest) == checksum):
                if not allow_download:
                    raise ValueError("Cached speech resource is missing or invalid")
                progress(done, total)
                part = stage / name
                download(url, part, checksum, size, lambda received: progress(done + received, total))
                os.replace(part, dest)
            done += size

        # Only extract immediate dictionary data files from the verified archive.
        # The UniDic source distribution also contains Python files outside dicdir.
        if not prefix:
            temp = stage / "ready.json"
            temp.write_text("{}")
            os.replace(temp, receipt)
            return
        try:
            inventory = json.loads(receipt.read_text())
            required = {"sys.dic", "unk.dic", "matrix.bin", "char.bin"}
            if required <= inventory.keys() and all(
                Path(n).name == n and digest(directory / n) == checksum
                for n, checksum in inventory.items()
            ):
                return
        except (FileNotFoundError, ValueError, AttributeError, TypeError):
            pass
        progress(total, total)
        inventory = {}
        with tarfile.open("dictionary.tar.gz", "r|gz") as archive:
            for member in archive:
                path = PurePosixPath(member.name)
                if not member.isfile() or str(path.parent) != prefix:
                    continue
                part = stage / path.name
                with part.open("wb") as out:
                    shutil.copyfileobj(archive.extractfile(member), out)
                os.replace(part, directory / path.name)
                inventory[path.name] = digest(directory / path.name)
        if not {"sys.dic", "unk.dic", "matrix.bin", "char.bin"} <= inventory.keys():
            raise ValueError("Dictionary is incomplete")
        temp = stage / "ready.json"
        temp.write_text(json.dumps(inventory))
        os.replace(temp, receipt)
