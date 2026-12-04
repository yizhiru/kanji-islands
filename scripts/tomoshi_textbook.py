"""Build textbook search links using the pinned Tomoshi headwords and readings."""

import json
import sqlite3
from collections import defaultdict
from contextlib import closing

from check_zhwiktionary_coverage import ROOT, hira, norm, sha256

VERSION = "v2026-11-16"
DATABASE = ROOT / "data" / "tomoshi" / VERSION / "tomoshi-dict-open.db"
DATABASE_SHA256 = "86d95f8f0760ce6cc8505c467c6b5613010a3ba8a0ea4c9e9427eb521f0e29bc"


def indexed_headwords(record, kana):
    """Order applicable dictionary headwords as exported by Tomoshi."""
    kanji = [form for form in record["kanji"] if "search-only kanji form" not in form["info"]]
    restrictions = set(kana["restricted_to"])
    words = [form["text"] for form in kanji if not restrictions or form["text"] in restrictions]
    kana_only = any("usually written using kana alone" in tag
                    for sense in record["senses"] for tag in sense["misc"])
    return [kana["text"], *words] if kana_only else [*words, kana["text"]]


def forms_for_reading(record, reading):
    return list(dict.fromkeys(form for kana in record["kana"] if hira(kana["text"]) == reading
                              for form in indexed_headwords(record, kana)))


def build_tomoshi_textbook(entries, curated, lesson_index, intern, digest):
    if digest != DATABASE_SHA256:
        raise ValueError(f"Tomoshi {VERSION} SQLite SHA-256 mismatch: {DATABASE}")
    by_pair = {(norm(e["word"]), e["reading_hiragana"], e["jmdict_id"]): e for e in entries}
    by_spelling = {key[0] for key in by_pair}
    links = {}
    linked_rows = set()
    with closing(sqlite3.connect(DATABASE.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        records = {}

        def record(sequence):
            if sequence not in records:
                row = db.execute("SELECT data FROM entries WHERE id = ?", (str(sequence),)).fetchone()
                records[sequence] = json.loads(row[0]) if row else None
            return records[sequence]

        def link(target, word, reading, lesson, form=None):
            key = (target["id"], word, reading, form)
            item = links.setdefault(key, {"entryId": target["id"], "word": word, "reading": reading,
                                          "sources": []})
            if form:
                item["form"] = form
            if lesson not in item["sources"]:
                item["sources"].append(lesson)

        def new_proper_name(sequence, word, reading, entry):
            # JMnedict entries use name categories instead of JMdict form/reading sense limits.
            raw = db.execute("SELECT data FROM zh_defs WHERE entry_id = ?", (str(sequence),)).fetchone()
            chinese = json.loads(raw[0])["senses"] if raw else {}
            senses = []
            for index, sense in enumerate(entry["senses"]):
                en = [g["text"] for g in sense["glosses"] if g["lang"] == "eng"]
                if not en:
                    continue
                translation = chinese.get(str(index), {})
                senses.append(intern({
                    "id": f"jmdict:{sequence}:sense:{index + 1}",
                    "zh": [g["text"] for g in translation.get("glosses", [])], "en": en,
                    "pos": ["n"], "labels": sense["misc"],
                    "notes_zh": [translation["notes"]] if translation.get("notes") else [],
                    "notes_en": [sense["notes"]] if sense["notes"] else [],
                }))
            if not senses:
                return None
            target = {"id": f"jmdict:{sequence}:{word}:{reading}", "word": word,
                      "reading_hiragana": reading, "jmdict_id": sequence, "sense_ids": senses,
                      "dictionarySource": "tomoshi"}
            entries.append(target)
            by_pair[(norm(word), reading, sequence)] = target
            return target

        for item in curated:
            sequence = item["jmdict_id"]
            entry = record(sequence)
            if not entry:
                continue
            form = item.get("inflection")
            matches = [(m["word"], hira(m["reading"])) for m in item["dictionary_matches"]
                       if m["jmdict_id"] == sequence]
            if form:
                matches = [(form["lemma"], hira(form["lemma_reading_hiragana"]))]
            elif not item.get("derivation"):
                matches.sort(key=lambda m: (norm(m[0]) != norm(item["word"]), m[1] != item["reading_hiragana"]))
            for anchor, reading in matches:
                ordered = forms_for_reading(entry, reading)
                if norm(anchor) not in {norm(word) for word in ordered}:
                    continue
                exact = by_pair.get((norm(anchor), reading, sequence))
                # Preserve the exact reviewed sense set when the preferred spelling has restricted senses.
                if exact is None:
                    continue
                target = next((candidate for word in ordered
                               if (candidate := by_pair.get((norm(word), reading, sequence)))
                               and set(exact["sense_ids"]).issubset(candidate["sense_ids"])), exact)
                if target["id"] == item["id"] and target["word"] == item["word"]:
                    continue
                for source in item["sources"]:
                    row_id = source["row_id"]
                    lesson = lesson_index[row_id]
                    link(target, item["word"], item["reading_hiragana"],
                         {"level": lesson["level"], "lessons": lesson["lessons"]},
                         form["form"] if form else item.get("derivation"))
                    linked_rows.add(row_id)
                break

        # Tomoshi indexes some textbook spellings that Jitendex only carries under another spelling,
        # plus a small set of proper names. Keep all supported dictionary candidates for a spelling.
        for row_id, row in lesson_index.items():
            if row_id in linked_rows or any(norm(word).strip("~〜") in by_spelling for word in row["words"]):
                continue
            lesson = {"level": row["level"], "lessons": row["lessons"]}
            for word in row["words"]:
                query = norm(word).strip("~〜")
                for sequence, in db.execute("SELECT DISTINCT entry_id FROM forms WHERE text = ? ORDER BY entry_id",
                                            (query,)):
                    sequence = int(sequence)
                    entry = record(sequence)
                    for kana in entry["kana"]:
                        reading = hira(kana["text"])
                        ordered = indexed_headwords(entry, kana)
                        if norm(query) not in {norm(text) for text in ordered}:
                            continue
                        target = next((candidate for text in ordered
                                       if (candidate := by_pair.get((norm(text), reading, sequence)))), None)
                        if target is None and sequence >= 5000000:
                            target = new_proper_name(sequence, ordered[0], reading, entry)
                        if target:
                            link(target, word, "", lesson)

    return list(links.values())
