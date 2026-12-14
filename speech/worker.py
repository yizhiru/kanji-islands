"""One offline Japanese synthesizer per process. JSON lines over private stdio."""
from contextlib import redirect_stdout
import base64
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import traceback
import wave

from assets import FILES, install


def emit(**message):
    print(json.dumps(message), flush=True)


def load_openjtalk():
    # This dedicated HTS process uses the vanilla frontend. Disable the optional
    # ONNX reading predictor which pyopenjtalk-plus otherwise loads at import.
    sys.modules["onnxruntime"] = None
    with redirect_stdout(sys.stderr):
        from pyopenjtalk import OpenJTalk, HTSEngine, run_frontend
    front = OpenJTalk(dn_mecab=b"dictionary")
    voice = HTSEngine(b"mei.htsvoice")

    def generate(text):
        labels = front.make_label(run_frontend(text, jtalk=front, use_vanilla=True))
        voice.set_speed(0.9)
        return voice.synthesize(labels) / 32768, voice.get_sampling_frequency()
    return generate


def load_kokoro():
    import numpy as np
    import onnxruntime as ort
    from fugashi import Tagger
    from misaki.cutlet import Cutlet, HEPBURN

    # Cutlet's default constructor selects a system dictionary. Supply the exact
    # same UniDic Lite dictionary as the benchmark, using the downloaded path.
    class LocalCutlet(Cutlet):
        def __init__(self):
            self.tagger = Tagger("-r dictionary/mecabrc -d dictionary")
            self.table = dict(HEPBURN)
            self.exceptions = {}

    frontend = LocalCutlet()
    vocab = json.loads(Path("tokenizer.json").read_text(encoding="utf-8"))["model"]["vocab"]
    styles = np.fromfile("jf_alpha.bin", dtype="<f4").reshape(-1, 1, 256)
    ort.disable_telemetry_events()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    session = ort.InferenceSession("kokoro.onnx", sess_options=options, providers=["CPUExecutionProvider"])

    def generate(text):
        pieces = []
        for sentence in re.split(r"(?<=[。！？!?])", text):
            if not sentence.strip():
                continue
            phonemes, _ = frontend(sentence)
            tokens = [vocab[c] for c in phonemes.strip() if c in vocab]
            # Reserve two padding tokens in the model's 512-token context.
            for offset in range(0, len(tokens), 510):
                part = tokens[offset:offset + 510]
                feeds = dict(input_ids=np.array([[0, *part, 0]], dtype=np.int64),
                             style=styles[len(part)], speed=np.array([0.9], dtype=np.float32))
                pieces.append(session.run(None, feeds)[0].reshape(-1))
        if not pieces:
            raise ValueError("No pronounceable text")
        return np.concatenate(pieces), 24000
    return generate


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
        query.speed_scale = 0.9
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


def wav_bytes(samples, rate):
    import numpy as np
    if not samples.size or samples.size > 8_000_000 or not np.isfinite(samples).all():
        raise ValueError("Invalid waveform")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        wav.writeframes(np.clip(np.rint(samples * 32768), -32768, 32767).astype("<i2").tobytes())
    return buf.getvalue()


def load_engine(engine):
    if engine == "voicevox":
        return load_voicevox()
    if engine == "stylebert":
        return load_stylebert()
    generate = load_openjtalk() if engine == "openjtalk" else load_kokoro()
    return lambda text, _style: wav_bytes(*generate(text))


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
                generate = load_engine(engine)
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
