#!/usr/bin/env python3
"""Prepare offline word recordings from the published Kanji alive CSV and Opus ZIP."""

import csv
import hashlib
import json
import re
import shutil
import tempfile
import unicodedata
import urllib.request
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "kanji-alive"
OUTPUT = ROOT / "public" / "recordings"
CSV_URL = "https://raw.githubusercontent.com/kanjialive/kanji-data-media/v2.4/language-data/ka_data.csv"
AUDIO_URL = "https://media.kanjialive.com/examples_audio/audio-opus.zip"
CSV_SHA256 = "7b463876a0837bfb1f754a4e1bec43617b62f92b9839bbdf060d6ad0d8dbaf65"
AUDIO_SHA256 = "b3ee4c740d73fa3e97bef85fe3346b30687699e97d36868d5939b6f4ee6338ef"
EXAMPLE = re.compile(r"([^/（）]+)（([ぁ-ゖァ-ヶー]+)）")
KATAKANA = re.compile(r"[ァ-ヶ]")


def sha256(path):
    with path.open("rb") as stream:
        digest = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
        return digest.hexdigest()


def source(name, url, expected):
    path = CACHE / name
    if path.exists() and sha256(path) == expected:
        return path
    print(f"Downloading Kanji alive: {name}", flush=True)
    with tempfile.TemporaryDirectory(dir=CACHE) as temp:
        staged = Path(temp) / name
        with urllib.request.urlopen(url, timeout=60) as response, staged.open("wb") as stream:
            shutil.copyfileobj(response, stream)
        if sha256(staged) != expected:
            raise ValueError(f"Kanji alive SHA-256 mismatch: {name}")
        staged.replace(path)
    return path


def normalize(value):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", value))


def reading_key(value):
    return KATAKANA.sub(lambda m: chr(ord(m[0]) - 0x60), normalize(value))


def prepare():
    CACHE.mkdir(parents=True, exist_ok=True)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    index = OUTPUT / "index.json"
    revision = hashlib.sha256((CSV_SHA256 + AUDIO_SHA256).encode() + Path(__file__).read_bytes()).hexdigest()
    try:
        cached = json.loads(index.read_text(encoding="utf-8"))
        if cached["revision"] == revision and cached["clips"] and all(
            (OUTPUT / f"{clip}.opus").is_file() for clip in cached["clips"].values()
        ):
            print(f"Kanji alive recordings cache is current ({len(cached['clips']):,} word readings).")
            return
    except (FileNotFoundError, ValueError, KeyError, TypeError):
        pass

    data = source("ka_data.csv", CSV_URL, CSV_SHA256)
    archive = source("audio-opus.zip", AUDIO_URL, AUDIO_SHA256)
    clips = {}
    with tempfile.TemporaryDirectory(dir=OUTPUT.parent) as temp:
        staged = Path(temp)
        with data.open(encoding="utf-8-sig", newline="") as stream, zipfile.ZipFile(archive) as audio:
            for row in csv.DictReader(stream):
                for position, (label, _) in enumerate(json.loads(row["examples"])):
                    match = EXAMPLE.fullmatch(label)
                    if not match:
                        # One recording cannot be assigned to every listed alternate reading.
                        continue
                    word, reading = match.groups()
                    key = normalize(word) + "\t" + reading_key(reading)
                    if key in clips:
                        continue
                    name = f"{row['kname']}_06_{chr(ord('a') + position)}.opus"
                    content = audio.read(f"audio-opus/{name}")
                    if not content.startswith(b"OggS") or content[28:36] != b"OpusHead":
                        raise ValueError(f"Invalid Kanji alive Opus recording: {name}")
                    clip = hashlib.sha256(content).hexdigest()[:32]
                    clips[key] = clip
                    (staged / f"{clip}.opus").write_bytes(content)
        if not clips:
            raise ValueError("Kanji alive recording index is empty.")
        manifest = json.dumps({"revision": revision, "clips": clips}, ensure_ascii=False, separators=(",", ":"))
        (staged / index.name).write_text(manifest + "\n", encoding="utf-8")
        for clip in set(clips.values()):
            name = f"{clip}.opus"
            (staged / name).replace(OUTPUT / name)
        (staged / index.name).replace(index)
    print(f"Prepared {len(clips):,} Kanji alive word recordings.")


if __name__ == "__main__":
    prepare()
