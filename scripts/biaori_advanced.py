"""Add the two advanced volumes to the textbook index using dictionary headwords."""

import json
import re
import sqlite3
from collections import defaultdict
from contextlib import closing
from functools import cache

from check_zhwiktionary_coverage import ROOT, KANA_RE, canonical_surface, hira, norm
from tomoshi_textbook import DATABASE, indexed_headwords
from vocabulary_curation import inflection_for

ADVANCED_PATH = ROOT / "data/biaori/标日高级上下册-合并总词汇表.md"
HEADING = "| 序号 | 词头 | 原表课次 | 备注 | 册次 | 原书印刷页 | PDF 页 |"
VOLUMES = {"高级上册": range(1, 13), "高级下册": range(13, 25)}
SPELLING_CORRECTIONS = {
    "摄取": "摂取", "增税": "増税", "探查機": "探査機", "冷麵": "冷麺",
    "ペこぺこ": "ぺこぺこ", "せつせと": "せっせと", "衝擊的": "衝撃的",
    "强気": "強気", "ドキユメント": "ドキュメント", "全国制霸": "全国制覇",
}


def advanced_rows(path):
    in_table = False
    ordinal = 0
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if line == HEADING:
            in_table = True
            continue
        if not in_table or not line.startswith("|") or re.match(r"\|\s*[-:]", line):
            continue
        number, word, refs, note, volume, book_page, pdf_page = (
            cell.strip() for cell in line.strip("|").split("|")
        )
        ordinal += 1
        if int(number) != ordinal or not word or volume not in VOLUMES:
            raise ValueError(f"标日高级词表第 {ordinal} 行格式错误")
        lessons = []
        for reference in re.split(r"\s*[,，、]\s*", refs):
            match = re.fullmatch(r"(\d+)([※▼]?)", reference)
            if not match or int(match[1]) not in VOLUMES[volume]:
                raise ValueError(f"标日高级词表第 {ordinal} 行课次错误：{refs}")
            lessons.append({"lesson": int(match[1]), "symbol": match[2]})
        yield {"row": ordinal, "original_word": word, "note": note, "volume": volume,
               "book_page": int(book_page), "pdf_page": int(pdf_page), "lessons": lessons}
    if not ordinal:
        raise ValueError("标日高级词表缺少词汇行")


def headwords(original):
    source = norm(original)
    # One standalone example and two formula placeholders have no reliable headword.
    if source.startswith("[例:") or re.fullmatch(r"\$[A-Za-z]+[_^]\{\}\$", source):
        return []
    source = re.sub(r"例:[^\]]+\]$|(?<!\[)CD名\]$|爱称\]$", "", source)
    if source == "吉岡姓":
        source = "吉岡"
    variants = []
    for part in source.split("/"):
        match = re.search(r"\(([^()]+)\)$", part)
        reading = hira(match[1]) if match and KANA_RE.fullmatch(match[1]) else ""
        word = canonical_surface(part)
        variants.append((word, reading))
    return variants


def build_advanced_index(path, entries, senses):
    by_spelling = defaultdict(list)
    by_entry = {}
    for entry in entries:
        word, reading = norm(entry["word"]), entry["reading_hiragana"]
        by_spelling[word].append(entry)
        by_entry.setdefault((entry["jmdict_id"], word, reading), entry)

    groups, links, skipped = {}, {}, []
    with closing(sqlite3.connect(DATABASE.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        @cache
        def dictionary_record(sequence):
            row = db.execute("SELECT data FROM entries WHERE id = ?", (str(sequence),)).fetchone()
            return json.loads(row[0]) if row else None

        def same_senses(original, other):
            return {senses[index]["id"] for index in original["sense_ids"]}.issubset(
                senses[index]["id"] for index in other["sense_ids"]
            )

        @cache
        def dictionary_matches(word, reading):
            exact = [entry for entry in by_spelling[word]
                     if not reading or entry["reading_hiragana"] == reading]
            candidates = {}
            if exact:
                for entry in exact:
                    sequence, kana = entry["jmdict_id"], entry["reading_hiragana"]
                    record = dictionary_record(sequence)
                    forms = (form for item in (record or {}).get("kana", [])
                             if hira(item["text"]) == kana
                             for form in indexed_headwords(record, item))
                    target = next((other for form in forms
                                   if (other := by_entry.get((sequence, norm(form), kana)))
                                   and same_senses(entry, other)), entry)
                    candidates[target["id"]] = target
                if len({norm(target["word"]) for target in candidates.values()}) > 1:
                    return exact
                return list(candidates.values())

            for sequence, in db.execute("SELECT DISTINCT entry_id FROM forms WHERE text = ? ORDER BY entry_id",
                                        (word,)):
                sequence = int(sequence)
                record = dictionary_record(sequence)
                for item in record["kana"]:
                    kana = hira(item["text"])
                    forms = [norm(form) for form in indexed_headwords(record, item)]
                    if word not in forms or (reading and reading != kana):
                        continue
                    target = next((by_entry[sequence, form, kana] for form in forms
                                   if (sequence, form, kana) in by_entry), None)
                    if target:
                        candidates[target["id"]] = target
            return list(candidates.values())

        def resolve(word, reading):
            # A prefix/suffix marker is part of the textbook form, not an independent word.
            if word.startswith("~") or word.endswith("~"):
                return word, [], None, reading
            if form := inflection_for(word):
                surface_reading = form["surface_reading_hiragana"]
                matches = dictionary_matches(norm(form["lemma"]), form["lemma_reading_hiragana"])
                if matches and (not reading or reading == surface_reading):
                    return form["lemma"], matches, form["form"], surface_reading
            matches = dictionary_matches(word, reading)
            if not matches and word.endswith("する") and len(word) > 2:
                stem_reading = reading.removesuffix("する")
                stems = [entry for entry in dictionary_matches(word[:-2], stem_reading)
                         if any("vs" in senses[index]["pos"] for index in entry["sense_ids"])]
                if len({norm(entry["word"]) for entry in stems}) == 1:
                    return norm(stems[0]["word"]), stems, "suru", reading
            if len({norm(entry["word"]) for entry in matches}) == 1:
                return norm(matches[0]["word"]), matches, None, reading
            return word, [], None, reading

        for row in advanced_rows(path):
            variants = headwords(row["original_word"])
            if not variants:
                skipped.append(row["row"])
                continue
            for word, reading in variants:
                if not word:
                    raise ValueError(f"标日高级词表第 {row['row']} 行缺少词头")
                lemma, targets, form, verified_reading = resolve(
                    SPELLING_CORRECTIONS.get(word, word), reading
                )
                group = groups.setdefault(lemma, {"words": [lemma], "level": "高级",
                                                  "lessons": {}, "occurrences": {}})
                group["occurrences"][row["row"]] = row
                source = {"level": "高级", "lessons": row["lessons"]}
                for ref in row["lessons"]:
                    group["lessons"][ref["lesson"], ref["symbol"]] = ref
                readings = {entry["reading_hiragana"] for entry in targets}
                linked_reading = verified_reading or (next(iter(readings)) if len(readings) == 1 else "")
                if form == "suru" and linked_reading and not reading:
                    linked_reading += "する"
                if word == lemma and not linked_reading:
                    continue
                for target in targets:
                    key = (target["id"], word, linked_reading, form)
                    link = links.setdefault(key, {"entryId": target["id"], "word": word,
                                                  "reading": linked_reading, "sources": []})
                    if form:
                        link["form"] = form
                    if source not in link["sources"]:
                        link["sources"].append(source)

    for group in groups.values():
        group["lessons"] = [ref for _, ref in sorted(group["lessons"].items())]
        group["occurrences"] = list(group["occurrences"].values())
    return list(groups.values()), list(links.values()), skipped
