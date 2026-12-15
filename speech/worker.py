"""One offline Japanese synthesizer per process. JSON lines over private stdio."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import traceback

from assets import FILES, install


def emit(**message):
    print(json.dumps(message), flush=True)


def load_voicevox():
    from voicevox_core.blocking import Onnxruntime, OpenJtalk, Synthesizer, VoiceModelFile

    runtime = Path(sys._MEIPASS) / "voicevox-runtime" / Onnxruntime.LIB_RECOMMENDED_VERSIONED_FILENAME
    synthesizer = Synthesizer(
        Onnxruntime.load_once(filename=str(runtime)), OpenJtalk(str(Path("dictionary").resolve())),
        acceleration_mode="CPU", cpu_num_threads=4,
    )
    with VoiceModelFile.open("0.vvm") as model:
        synthesizer.load_voice_model(model)

    def generate(text, style):
        query = synthesizer.create_audio_query(text, style)
        query.speed_scale = 1.0
        return synthesizer.synthesis(query, style)
    return generate


def load_stylebert():
    binary = Path(sys.executable).with_name("sbv2-worker.exe" if sys.platform == "win32" else "sbv2-worker")
    capi = Path(sys._MEIPASS) / "onnxruntime" / "capi"
    pattern = {"win32": "onnxruntime.dll", "darwin": "libonnxruntime.*.dylib"}.get(sys.platform, "libonnxruntime.so.*")
    runtime = next(capi.glob(pattern))

    def start():
        child = subprocess.Popen(
            [str(binary), str(runtime)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            text=True, encoding="utf-8", creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        try:
            if json.loads(child.stdout.readline()) != {"state": "ready"}:
                raise RuntimeError("Style-Bert-VITS2 could not load its models")
        except Exception:
            child.kill()
            child.wait()
            raise
        return child

    child = start()

    def generate(text, _style):
        nonlocal child
        if child.poll() is not None:
            child = start()
        child.stdin.write(json.dumps({"text": text}) + "\n")
        child.stdin.flush()
        response = json.loads(child.stdout.readline(24 * 1024 * 1024))
        if "error" in response:
            raise RuntimeError(response["error"])
        return base64.b64decode(response["wav"], validate=True)

    return generate


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    engine, cache = sys.argv[1:]
    if engine not in FILES:
        raise ValueError("Unknown engine")
    Path(cache).mkdir(parents=True, exist_ok=True)
    os.chdir(cache)
    generate = None
    for line in sys.stdin:
        try:
            request = json.loads(line)
            prepare = request.get("prepare") is True
            text, style = request.get("text"), request.get("style")
            if not prepare and (not isinstance(text, str) or not 0 < len(text.strip()) <= 500):
                raise ValueError("Invalid speech text")
            if generate is None:
                install(engine, lambda done, total: emit(state="downloading", done=done, total=total),
                        allow_download=not prepare)
                generate = load_voicevox() if engine == "voicevox" else load_stylebert()
                emit(state="ready")
            if prepare:
                emit(prepared=True)
            else:
                emit(wav=base64.b64encode(generate(text, style)).decode("ascii"))
        except Exception:
            traceback.print_exc(file=sys.stderr)
            emit(error="朗读失败，请重试。" if generate else "语音资源准备失败，请检查网络和磁盘空间后重试。")


if __name__ == "__main__":
    main()
