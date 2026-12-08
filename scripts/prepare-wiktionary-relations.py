"""Build offline relations from the pinned Japanese Wiktionary extract."""

from __future__ import annotations

import gzip
import json
import re
from collections import defaultdict
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import NamedTuple

from check_zhwiktionary_coverage import KANA_RE, ROOT, hira, norm, ruby_reading, sha256

ARCHIVE = ROOT / "data/wiktionary-audit/ja-raw.jsonl.gz"
SHA256 = "728782429f82dcb5ed0047672e7ca1ac343c44463a83ce43e45592178a2e7f8d"
SHARDS = 64
SPELLING_TAGS = {"canonical", "kanji", "alternative", "alternative-spelling"}
READING_TAGS = {"canonical", "transliteration"}
CHARACTER_READING_TAGS = {"go-on", "kan-on", "to-on", "kun", "ko-kun", "kan-yo-on"}
REDIRECTS = {"character", "soft-redirect", "hard-redirect"}
EXCLUDED = REDIRECTS | {"romanization", "syllable", "symbol"}
REFERENCE = re.compile(r"([ぁ-ゖァ-ヺー・]+)\s*参照。?")
SINGLE_HAN = re.compile(r"[\u3400-\u9fff\U00020000-\U0003134f]")
RELATION_TYPES = {"synonyms": "syn", "antonyms": "ant"}


class WiktionaryEntry(NamedTuple):
    title: str
    readings: set[str]
    form_readings: dict[str, set[str]]
    links: list[tuple[str, str, str | None]]
    spellings: set[str]


def wiki_index():
    records = []
    spellings = defaultdict(set)
    references = defaultdict(set)
    with gzip.open(ARCHIVE, "rt", encoding="utf-8") as source:
        for line in source:
            entry = json.loads(line)
            if entry.get("lang_code") != "ja":
                continue
            word = norm(entry["word"])
            senses = entry.get("senses", [])
            for sense in senses:
                for link in sense.get("alt_of", []):
                    references[word].add(norm(link["word"]))
                if entry["pos"] in REDIRECTS:
                    for link in sense.get("form_of", []):
                        references[word].add(norm(link["word"]))
                    for gloss in sense.get("glosses", []):
                        if match := REFERENCE.fullmatch(gloss.strip()):
                            references[word].add(norm(match[1]))
            if entry["pos"] in EXCLUDED:
                continue
            definitions = [
                sense for sense in senses if sense.get("glosses")
                and not (sense.get("form_of") or sense.get("alt_of"))
                and "no-gloss" not in sense.get("tags", [])
            ]
            if not definitions:
                continue
            aliases = {word}
            readings = {hira(word)} if KANA_RE.fullmatch(word) else set()
            form_readings = defaultdict(set)
            for form in entry.get("forms", []):
                written = norm(form["form"])
                tags = set(form.get("tags", []))
                if tags & SPELLING_TAGS:
                    aliases.add(written)
                    if reading := ruby_reading(form):
                        form_readings[written].add(reading)
                        readings.add(reading)
                if tags & READING_TAGS and not tags & CHARACTER_READING_TAGS:
                    if KANA_RE.fullmatch(written):
                        readings.add(hira(written))
            links = []
            for scope in [entry, *definitions]:
                for field, kind in RELATION_TYPES.items():
                    for item in scope.get(field, []):
                        written = norm(item["word"])
                        if written and written not in aliases:
                            links.append((kind, written, ruby_reading({**item, "form": item["word"]})))
            for spelling in aliases:
                spellings[spelling].add(len(records))
            records.append(WiktionaryEntry(entry["word"], readings, form_readings, links, aliases))
    return records, spellings, references


def kana_lookup_targets(records, spellings, references, pairs):
    redirects = defaultdict(set)
    for spelling, titles in references.items():
        if spelling not in spellings and len(titles) == 1:
            redirects[next(iter(titles))].add(spelling)

    targets = {}
    for kana, candidates in spellings.items():
        if len(candidates) != 1 or not KANA_RE.fullmatch(kana):
            continue
        reading = hira(kana)
        if (kana, reading) in pairs:
            continue
        record = records[next(iter(candidates))]
        # Use the named Wiktionary entry's spellings. A shared reading alone
        # would also match unrelated entries such as 他界 for たかい.
        matches = {
            spelling for spelling in record.spellings | redirects[kana]
            if (spelling, reading) in pairs
            and reading in (record.form_readings.get(spelling) or record.readings)
        }
        if len(matches) == 1:
            targets[(kana, reading)] = next(iter(matches))
    return targets


def build_shards(records, spellings, references):
    vocabulary = json.loads((ROOT / "data/vocabulary/standard.json").read_bytes())
    # Original Wiktionary revisions resolve known extraction errors and homographs.
    reviews = json.loads(Path(__file__).with_name("wiktionary-relations-reviewed.json").read_bytes())
    reviewed = {
        (spelling, record["reading"]): {key: record[key] for key in ("title", "revision", "items")}
        for record in reviews for spelling in record["spellings"]
    }
    pairs = {
        (norm(entry["word"]), hira(entry["reading_hiragana"]))
        for entry in vocabulary["entries"] if not entry.get("inflection") and entry["reading_hiragana"]
    }
    targets = kana_lookup_targets(records, spellings, references, pairs)
    shards = [{} for _ in range(SHARDS)]
    for spelling, reading in sorted(pairs):
        bucket = shards[sum(map(ord, spelling)) % SHARDS]
        key = f"{spelling}\t{reading}"
        if card := reviewed.get((spelling, reading)):
            bucket[key] = card
            continue
        candidates = spellings.get(spelling)
        if not candidates:
            candidates = set().union(*(spellings.get(name, set()) for name in references.get(spelling, ())))
            if len(candidates) != 1:
                continue
        matches = [
            records[index] for index in candidates
            if reading in (records[index].form_readings.get(spelling) or records[index].readings)
        ]
        if len(matches) != 1:
            continue
        record = matches[0]
        items = {}
        for kind, written, target_reading in record.links:
            # The extract can include individual characters listed as orthography
            # inside a relation. Keep one-character targets with lexical entries.
            if written == spelling or (SINGLE_HAN.fullmatch(written) and not spellings.get(written)):
                continue
            target_reading = target_reading or (hira(written) if KANA_RE.fullmatch(written) else "")
            item = {"word": written, "rel": kind}
            if target_reading:
                item["reading"] = target_reading
            item_key = (kind, written)
            if item_key not in items or "reading" not in items[item_key]:
                items[item_key] = item
        if items:
            bucket[key] = {"title": record.title, "items": list(items.values())}
    for bucket in shards:
        for card in bucket.values():
            for item in card["items"]:
                if target := targets.get((item["word"], item.get("reading"))):
                    item["target"] = target
    return shards


def main():
    if not ARCHIVE.is_file() or sha256(ARCHIVE) != SHA256:
        raise SystemExit(f"需要已校验的 Wiktionary 快照：{ARCHIVE}。见 docs/development.md。")
    shards = build_shards(*wiki_index())
    count = sum(map(len, shards))
    if not count:
        raise SystemExit("Wiktionary 近反义词索引为空。")
    directory = ROOT / "public/word-relations"
    directory.mkdir(parents=True, exist_ok=True)
    for number, shard in enumerate(shards):
        metadata = {
            "source": "jawiktionary",
            "dump": "2026-11-01",
            "license": "https://creativecommons.org/licenses/by-sa/4.0/",
            "attribution": "Japanese Wiktionary contributors",
            "articleBase": "https://ja.wiktionary.org/wiki/",
            "extract": "https://kaikki.org/jawiktionary/rawdata.html",
            "changes": "Explicit relations selected, deduplicated and indexed by spelling and reading. Kana links use confirmed dictionary spellings. Reviewed exceptions use the linked Wiktionary revisions.",
        }
        # Vite can serve an existing shard while another build is running.
        with NamedTemporaryFile("w", encoding="utf-8", dir=directory, delete=False) as output:
            json.dump({**metadata, "entries": shard}, output, ensure_ascii=False, separators=(",", ":"))
        Path(output.name).replace(directory / f"{number}.json")
    print(f"Wiktionary word relations: {count:,} spelling and reading pairs.")


if __name__ == "__main__":
    main()
