"""Align Tomoshi Chinese glosses and verify alternate readings against JMdict."""

import gzip
import json
import sqlite3
import unicodedata
import xml.etree.ElementTree as ET
from collections import defaultdict
from contextlib import closing

from check_zhwiktionary_coverage import ROOT, hira, norm
from tomoshi_textbook import DATABASE

JMDICT = ROOT / "data/jmdict/JMdict.gz"
SEARCH_ONLY = "search-only kana form"
XML_LANG = "{http://www.w3.org/XML/1998/namespace}lang"


def gloss_key(glosses):
    return tuple(sorted({" ".join(unicodedata.normalize("NFKC", text).casefold().split())
                         for text in glosses if text.strip()}))


def english_keys(glosses):
    """Recognize both complete gloss sets and gloss sets without explicit explanatory items."""
    texts = [text for text, _ in glosses]
    core = [text for text, kind in glosses if kind != "expl"]
    return {key for key in (gloss_key(texts), gloss_key(core)) if key}


def translation_index(senses, translations):
    values = {}
    ambiguous = set()
    for number, sense in enumerate(senses):
        translation = translations.get(str(number), {})
        keys = english_keys([(g["text"], g.get("gloss_type")) for g in sense["glosses"]
                             if g["lang"] == "eng"])
        for key in keys:
            if key in values:
                ambiguous.add(key)
            values[key] = translation
    return {key: value for key, value in values.items() if key not in ambiguous}


def source_sense_index(entries, senses):
    index = defaultdict(set)
    for entry in entries:
        for sense_id in entry["sense_ids"]:
            sense = senses[sense_id]
            index[gloss_key(sense["en"])].add(sense["id"])
    return index


def verified_aliases(candidates):
    with gzip.open(JMDICT) as source:
        parser = ET.iterparse(source, events=("start", "end"))
        _, root = next(parser)
        for event, entry in parser:
            if event != "end" or entry.tag != "entry":
                continue
            sequence = int(entry.findtext("ent_seq"))
            if sequence in candidates:
                yield sequence, entry
            root.clear()


def applicable_xml_senses(entry, word, kana):
    for sense in entry.findall("sense"):
        spellings = {norm(v.text) for v in sense.findall("stagk")}
        readings = {hira(v.text) for v in sense.findall("stagr")}
        if (spellings and word not in spellings) or (readings and kana not in readings):
            continue
        yield english_keys([(g.text, g.get("g_type")) for g in sense.findall("gloss")
                            if g.text and g.get(XML_LANG, "eng") == "eng"])


def verified_reading_forms(entry):
    kanji = {norm(v.text) for v in entry.findall("k_ele/keb")}
    index = defaultdict(set)
    for item in entry.findall("r_ele"):
        original = item.findtext("reb")
        kana = hira(original)
        flags = {v.text for v in item.findall("re_inf")}
        partitions = {norm(r.text) for r in item.findall("re_restr")}
        written = (partitions or kanji) if item.find("re_nokanji") is None else set()
        for word in written | {norm(original)}:
            index[word, kana].add(SEARCH_ONLY in flags)
    return index


def enrich_vocabulary(entries, senses):
    by_id = defaultdict(list)
    existing = set()
    existing_readings = set()
    spellings = {}
    for entry in entries:
        if entry.get("dictionarySource") == "tomoshi":
            continue
        by_id[entry["jmdict_id"]].append(entry)
        word, kana = norm(entry["word"]), entry["reading_hiragana"]
        existing.add((word, kana))
        existing_readings.add((word, kana.replace("・", "")))
        spellings.setdefault(word, entry["word"])

    candidates = {}
    with closing(sqlite3.connect(DATABASE.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        rows = db.execute("""
            SELECT e.id, e.data, z.data FROM entries e LEFT JOIN zh_defs z ON e.id = z.entry_id
        """)
        for entry_id, data, payload in rows:
            sequence = int(entry_id)
            if sequence not in by_id:
                continue
            record = json.loads(data)
            originals = by_id[sequence]
            if payload:
                translated = translation_index(record["senses"], json.loads(payload)["senses"])
                index = source_sense_index(originals, senses)
                for sense_id in {sid for item in originals for sid in item["sense_ids"]}:
                    sense = senses[sense_id]
                    key = gloss_key(sense["en"])
                    translation = translated.get(key) if len(index[key]) == 1 else None
                    if translation:
                        sense["zh"] = [g["text"] for g in translation.get("glosses", [])]
                        if note := translation.get("notes"):
                            sense["notes_zh"] = [note]

            pairs = defaultdict(set)
            written = {norm(form["text"]) for form in record["kanji"]}
            for item in record["kana"]:
                kana = hira(item["text"])
                allowed_spellings = {norm(w) for w in item["restricted_to"]} or written
                for word in (allowed_spellings | {norm(item["text"])}) & spellings.keys():
                    pairs[word, kana].add(SEARCH_ONLY in item["info"])
            pairs = {pair: flags for pair, flags in pairs.items()
                     if True in flags or pair not in existing}
            if pairs:
                candidates[sequence] = pairs

    additions = []
    for sequence, xml in verified_aliases(candidates):
        originals = by_id[sequence]
        verified = verified_reading_forms(xml)
        senses_by_key = source_sense_index(originals, senses)
        source_by_id = {}
        for item in originals:
            for sid in item["sense_ids"]:
                source_by_id.setdefault(senses[sid]["id"], sid)

        for (word, kana), tomoshi_flags in sorted(candidates[sequence].items()):
            xml_flags = verified.get((word, kana))
            if not xml_flags:
                continue
            search_only = False not in tomoshi_flags or False not in xml_flags
            matched = []
            for keys in applicable_xml_senses(xml, word, kana):
                hits = set().union(*(senses_by_key[key] for key in keys))
                if len(hits) == 1:
                    matched.append(source_by_id[next(iter(hits))])
            if not matched:
                continue
            if search_only:
                # A legacy reading already covers this lookup and keeps its original priority.
                if any(norm(item["word"]) == word and item["reading_hiragana"] == kana
                       for item in originals):
                    continue
                applicable = {senses[sid]["id"] for sid in matched}
                for item in originals:
                    if norm(item["word"]) == word and any(
                        senses[sid]["id"] in applicable for sid in item["sense_ids"]
                    ):
                        item.setdefault("searchReadings", set()).add(kana)
                continue
            if (word, kana.replace("・", "")) in existing_readings:
                continue
            spelling = spellings[word]
            additions.append({
                "id": f"jmdict:{sequence}:{spelling}:{kana}",
                "word": spelling, "reading_hiragana": kana, "jmdict_id": sequence,
                "sense_ids": list(dict.fromkeys(matched)), "supplementalReading": "tomoshi",
            })

    # Keep the source entry order and the existing primary reading. A normalized spelling can have
    # several exported spellings; use one supplement per dictionary entry and kana.
    added = set()
    for item in additions:
        key = item["jmdict_id"], norm(item["word"]), item["reading_hiragana"]
        if key not in added:
            entries.append(item)
            added.add(key)
    for entry in entries:
        if "searchReadings" in entry:
            entry["searchReadings"] = sorted(entry["searchReadings"])
    return {
        "englishOnlyEntries": sum(not any(senses[sid]["zh"] for sid in e["sense_ids"]) for e in entries),
        "tomoshiChineseSenses": sum(bool(s["zh"]) for s in senses),
        "tomoshiReadingEntries": len(added),
        "searchOnlyReadingMatches": len({(norm(e["word"]), r)
                                         for e in entries for r in e.get("searchReadings", [])}),
    }
