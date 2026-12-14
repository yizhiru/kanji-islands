#!/usr/bin/env python3
"""Build the Jitendex base, Tomoshi additions, and verified textbook overlays.

Identical senses are interned to keep alternate spellings/readings inexpensive.
Word-level lesson membership comes from the proofread textbook indexes.
Individual dictionary readings retain their previously curated source links.
"""
import hashlib
import json
import zipfile

from biaori_lessons import CSV_PATH, load_lesson_index
from biaori_advanced import ADVANCED_PATH, build_advanced_index
from build_vocabulary import ROOT, raw_senses, applies
from check_zhwiktionary_coverage import SOURCES, canonical_surface, hira, sha256
from tomoshi_textbook import DATABASE, DATABASE_SHA256, VERSION, build_tomoshi_textbook
from tomoshi_vocabulary import JMDICT, enrich_vocabulary


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def main():
    inputs = [ROOT / p for p in (
        "data/vocabulary/vocabulary.json", "data/jitendex-en/dictionary.zip",
        "data/jitendex-zh/dictionary.zip", "data/jitendex-en/metadata.json",
        "data/jitendex-zh/metadata.json",
        "scripts/build_standard_dictionary.py", "scripts/tomoshi_vocabulary.py",
        "scripts/build_vocabulary.py", "scripts/check_zhwiktionary_coverage.py",
        "scripts/check_jitendex_coverage.py",
    )]
    inputs.extend([CSV_PATH, ROOT / "scripts/biaori_lessons.py", *(ROOT / f for _, f in SOURCES)])
    inputs.extend([ROOT / "scripts/tomoshi_textbook.py", JMDICT])
    if ADVANCED_PATH.is_file():
        inputs.extend([ADVANCED_PATH, ROOT / "scripts/biaori_advanced.py",
                       ROOT / "scripts/vocabulary_curation.py"])
    if not JMDICT.is_file():
        raise FileNotFoundError(f"JMdict reading reference missing: {JMDICT}. See docs/development.md.")
    if not DATABASE.is_file():
        raise FileNotFoundError(f"Tomoshi {VERSION} database missing: {DATABASE}. See docs/development.md.")
    tomoshi_hash = sha256(DATABASE)
    if tomoshi_hash != DATABASE_SHA256:
        raise ValueError(f"Tomoshi {VERSION} SQLite SHA-256 mismatch: {DATABASE}")
    digest = hashlib.sha256(("".join(sha256(p) for p in inputs) + tomoshi_hash).encode()).hexdigest()
    dest = ROOT / "data/vocabulary/standard.json"
    stamp = dest.with_suffix(".sha256")
    if dest.exists() and stamp.exists() and stamp.read_text() == digest:
        print("Full dictionary cache is current.", flush=True)
        return
    curated = json.loads(inputs[0].read_text())
    lesson_index = load_lesson_index()
    overlays = {}
    for entry in curated["entries"]:
        corrections = {note["review_key"]: note["replacement_word"]
                       for note in entry.get("curation_notes", []) if note.get("replacement_word")}
        for source in entry["sources"]:
            row = lesson_index[source["row_id"]]
            if replacement := corrections.get(source["review_key"]):
                # Preserve the raw evidence in sources, but index the corrected spelling.
                row["words"] = canonical_surface(replacement).split("/")
            if entry["word"] not in row["words"]:
                row["words"].append(entry["word"])
        overlays.setdefault((entry["word"], entry["reading_hiragana"], entry["jmdict_id"]), []).append(entry)
    entries, pool, interned, seen, used = [], [], {}, set(), set()

    def intern(sense):
        key = encode(sense)
        if key not in interned:
            interned[key] = len(pool)
            pool.append(sense)
        return interned[key]

    def add_curated(e, priority=0):
        sources = [{
            "level": s["level"], "lessons": lesson_index[s["row_id"]]["lessons"],
            "original_lessons": s["lessons"], "original_word": s["original_word"],
            "raw_line": s["raw_line"], "pdf_page": s["pdf_page"], "book_page": s["book_page"],
            **({"correction_note": s["correction_note"]} if "correction_note" in s else {}),
        } for s in e["sources"]]
        item = {"id": e["id"], "word": e["word"], "reading_hiragana": e["reading_hiragana"],
                "jmdict_id": e["jmdict_id"], "sense_ids": [intern({k: s[k] for k in
                    ("id", "zh", "en", "pos", "labels", "notes_zh", "notes_en")})
                        for s in e["senses"]],
                "sources": sources, "priority": priority}
        if e.get("inflection"):
            item.update(inflection=e["inflection"], meanings_scope="lemma")
        entries.append(item)
        used.add(e["id"])

    with zipfile.ZipFile(inputs[1]) as en, zipfile.ZipFile(inputs[2]) as zh:
        for path, archive in ((inputs[1], en), (inputs[2], zh)):
            metadata = json.loads(path.with_name("metadata.json").read_text())
            assert sha256(path) == metadata["sha256"]
            assert archive.testzip() is None
        banks = sorted((n for n in en.namelist() if n.startswith("term_bank_") and n.endswith(".json")),
                       key=lambda n: int(n[10:-5]))
        for bank_index, bank in enumerate(banks):
            english, chinese = json.loads(en.read(bank)), json.loads(zh.read(bank))
            assert len(english) == len(chinese), bank
            for et, zt in zip(english, chinese):
                assert (et[0], et[1], et[6]) == (zt[0], zt[1], zt[6]), bank
                if et[6] <= 0:
                    continue  # Redirect rows are not independent dictionary definitions.
                word, reading, sequence = et[0], hira(et[1] or et[0]), et[6]
                key = (word, reading, sequence)
                if key in seen:
                    continue
                seen.add(key)
                priority = et[4]
                if key in overlays:
                    for e in overlays[key]:
                        if e["id"] not in used:
                            add_curated(e, priority)
                    continue
                es, zs = raw_senses(et[5]), raw_senses(zt[5])
                aligned = len(es) == len(zs) and all(
                    (e["pos"], e["restrictions"], e["display_number"]) ==
                    (z["pos"], z["restrictions"], z["display_number"]) for e, z in zip(es, zs))
                ids = []
                for index, sense in enumerate(es):
                    permitted, unsupported = applies(sense["restrictions"], word, et[1] or word, et[5])
                    if not permitted or not sense["glosses"]:
                        continue
                    # An unsupported restriction is retained visibly for manual inspection.
                    notes = sense["notes"] + (["词形／读音限制：" + "；".join(unsupported)] if unsupported else [])
                    ids.append(intern({"id": f"jmdict:{sequence}:sense:{sense['number']}",
                        "zh": zs[index]["glosses"] if aligned else [], "en": sense["glosses"],
                        "pos": sense["pos"], "labels": sense["labels"],
                        "notes_zh": zs[index]["notes"] if aligned else [], "notes_en": notes}))
                if not ids:
                    continue
                entries.append({"id": f"jmdict:{sequence}:{word}:{reading}", "word": word,
                    "reading_hiragana": reading, "jmdict_id": sequence, "sense_ids": ids,
                    "priority": priority})
            if bank_index % 25 == 0:
                print(f"Full dictionary: {bank_index + 1}/{len(banks)} banks", flush=True)
    for e in curated["entries"]:
        if e["id"] not in used:
            add_curated(e)  # Verified inflections and textbook spellings remain available.
    assert used == {e["id"] for e in curated["entries"]}
    # Reviewed textbook links distinguish the sense variants of their original bilingual build.
    # Remove those translations after resolving the links and before installing Tomoshi Chinese.
    legacy_sense_count = len(pool)
    textbook_links = build_tomoshi_textbook(entries, curated["entries"], lesson_index, intern, tomoshi_hash)
    for index in range(legacy_sense_count):
        pool[index]["zh"] = []
        pool[index]["notes_zh"] = []
    enrichment = enrich_vocabulary(entries, pool)
    assert len(entries) == len({e["id"] for e in entries})
    textbook_index = list(lesson_index.values())
    advanced = {}
    if ADVANCED_PATH.is_file():
        rows, links, skipped = build_advanced_index(ADVANCED_PATH, entries, pool)
        textbook_index.extend(rows)
        textbook_links.extend(links)
        advanced = {"advancedTextbookWords": len(rows), "advancedNonHeadwordRows": skipped}
    metadata = {"entryCount": len(entries), "dictionaryEntries": len({e["jmdict_id"] for e in entries}),
        "textbookEntries": len(used), "textbookWords": len({w for row in textbook_index for w in row["words"]}),
        "textbookIndexRows": len(textbook_index),
        "pendingGroups": curated["metadata"]["summary"]["unmatched_groups"] + curated["metadata"]["summary"]["ambiguous_groups"],
        "sourceHash": digest, "tomoshiVersion": VERSION, "chineseVersion": f"Tomoshi {VERSION}",
        "englishVersion": "Jitendex 2026.08.11.0 / JMdict", **enrichment, **advanced}
    result = {"version": 2, "metadata": metadata, "senses": pool, "entries": entries,
              "textbookIndex": textbook_index, "textbookLinks": textbook_links}
    temporary = dest.with_suffix(".json.part")
    temporary.write_text(encode(result))
    temporary.replace(dest)
    stamp.write_text(digest)
    print(encode(metadata), flush=True)


if __name__ == "__main__":
    main()
