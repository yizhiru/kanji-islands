"""Export Tomoshi's visible Simplified Chinese word relations."""

import json
import sqlite3
from contextlib import closing
from collections import Counter

from tomoshi_textbook import DATABASE, ROOT, VERSION, indexed_headwords

TABLE = "word_relations_analysis"


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def main():
    counts = Counter()
    cards = []
    with closing(sqlite3.connect(DATABASE.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        rows = db.execute(f"""
            SELECT r.entry_id, r.data, e.data
            FROM {TABLE} r JOIN entries e ON e.id = r.entry_id
            WHERE r.locale = 'zh-CN'
            ORDER BY r.entry_id
        """)
        for entry_id, raw, raw_entry in rows:
            analysis = json.loads(raw)
            items = analysis["items"]
            counts.update(item["rel"] for item in items)
            entry = json.loads(raw_entry)
            first_reading = entry["kana"][0]
            cards.append({
                "entry_id": int(entry_id),
                "word": indexed_headwords(entry, first_reading)[0],
                "readings": [kana["text"] for kana in entry["kana"]],
                "pivot_formality": analysis["pivot_formality"],
                "summary": analysis["summary"],
                "items": items,
            })

    directory = ROOT / "output" / "tomoshi-word-relations"
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / f"tomoshi-word-relations-{VERSION}-zh-CN.json"
    metadata = {
        "source": "Tomoshi (Y1Z), JMdict (EDRDG)",
        "release": f"https://github.com/tomoshi-app/tomoshi-dict-data/releases/tag/{VERSION}",
        "license": "https://creativecommons.org/licenses/by-sa/4.0/",
        "locale": "zh-CN",
        "table": TABLE,
        "extraction": "Exported visible items only. Headword and readings joined from entries.",
        "counts": {"cards": len(cards), "syn": counts["syn"], "ant": counts["ant"]},
    }
    with target.open("w", encoding="utf-8") as output:
        output.write('{"metadata":' + compact(metadata) + ',\n"entries":[\n')
        output.write(",\n".join(map(compact, cards)))
        output.write("\n]}\n")
    print(f"Exported {target.relative_to(ROOT)}")
    print(f"Tomoshi word relations: {len(cards):,} entries, {counts['syn']:,} synonyms, "
          f"{counts['ant']:,} antonyms.")


if __name__ == "__main__":
    main()
