#!/usr/bin/env python3
"""Extract attested word and reading pairs from the pinned Jitendex MDict ZIP."""

import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import shutil
from tempfile import TemporaryDirectory
import unicodedata
import zipfile

from bs4 import BeautifulSoup
from mdict_utils.base.readmdict import MDX


ROOT = Path(__file__).resolve().parent.parent
REVISION = "2026.11.23.0"
SOURCE = f"https://github.com/stephenmk/stephenmk.github.io/releases/tag/{REVISION}"
SHA256 = "8283b19834233297947ff43e4478ccddc8afb83980d35d227252aa35b1655e69"
KANA = re.compile(r"[ぁ-ゖー]+")
KATAKANA = re.compile(r"[ァ-ヶ]")
MORA = re.compile(r".[ぁぃぅぇぉゃゅょゎ]*")
FORM_CLASSES = {"form-pri", "form-valid", "form-rare", "form-out", "form-irr", "form-old"}


def normalize(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))


def hiragana(text):
    return KATAKANA.sub(lambda char: chr(ord(char[0]) - 0x60), normalize(text))


def forms(article):
    by_reading = defaultdict(set)
    headword = article.select_one(".headline .headword")
    if headword:
        word = normalize("".join(
            str(text) for text in headword.strings if text.parent.name not in {"rt", "rp"}
        ))
        for ruby in headword.find_all("ruby"):
            if ruby.rt:
                ruby.replace_with(ruby.rt.get_text())
        reading = hiragana(headword.get_text())
        if word and KANA.fullmatch(reading):
            by_reading[reading].add(word)

    for header in article.select("tr.forms-header-row"):
        spellings = [normalize(cell.get_text()) for cell in header.find_all("th", recursive=False)]
        spellings = [word for word in spellings if word]
        for row in header.find_parent("table").select("tr.forms-body-row"):
            # MDict can place a sense restriction in the header before the kana.
            written_reading = normalize(row.find_all("th", recursive=False)[-1].get_text())
            reading = hiragana(written_reading)
            if not KANA.fullmatch(reading):
                continue
            cells = row.find_all("td", recursive=False)
            if len(cells) != len(spellings):
                raise ValueError("Jitendex forms table has mismatched spelling and reading columns.")
            for word, cell in zip(spellings, cells):
                if FORM_CLASSES.intersection(cell.get("class", [])):
                    by_reading[reading].add(written_reading if word == "∅" else word)
    return by_reading


def recorded_accents(article):
    for label in article.select(".pronunciation .pronunciation-text"):
        mark = label.select_one("img.accent-symbol, img.heiban-symbol")
        if not mark:
            continue
        # These markers are siblings of the written kana. Do not read the suffix
        # notes, which live outside the pronunciation-text span.
        reading = hiragana(label.get_text())
        before = hiragana("".join(str(node) for node in reversed(list(mark.previous_siblings))))
        if not KANA.fullmatch(reading):
            continue
        if "heiban-symbol" in mark["class"]:
            yield reading, 0
        else:
            morae = MORA.findall(reading)
            count = len(MORA.findall(before))
            if count and "".join(morae[:count]) == before:
                yield reading, count


def extract(dictionary):
    accents = defaultdict(set)
    pronunciations = defaultdict(set)
    kana_aliases = defaultdict(set)
    matched = 0
    unmatched = []
    for key, html in MDX(str(dictionary)).items():
        if html.startswith(b"@@@LINK=@jitendex-"):
            word = normalize(key.decode("utf-8"))
            if KANA.fullmatch(hiragana(word)):
                kana_aliases[word].add(html.removeprefix(b"@@@LINK=").strip())
            continue
        if not key.startswith(b"@jitendex-") or b'class="pronunciation-text"' not in html:
            continue
        article = BeautifulSoup(html.decode("utf-8"), "html.parser")
        pairs = forms(article)
        for reading, position in recorded_accents(article):
            pronunciations[key, reading].add(position)
            words = pairs.get(reading)
            if not words:
                spellings = {word for forms_for_reading in pairs.values() for word in forms_for_reading}
                unmatched.append((key, reading, position, spellings))
                continue
            matched += 1
            for word in words:
                accents[f"{word}\t{reading}"].add(position)

    # Kana search keys may be aliases for several homophones. Only use aliases
    # whose source explicitly resolves to one dictionary entry and the same kana.
    recorded_links = set()
    for word, targets in kana_aliases.items():
        reading = hiragana(word)
        for target in targets:
            positions = pronunciations.get((target, reading))
            if positions:
                recorded_links.add((target, reading))
                if len(targets) == 1:
                    accents[f"{word}\t{reading}"].update(positions)

    # A forms table can omit a reading that explicitly redirects to the same
    # entry. That reading belongs to the written form when there is only one.
    remaining = 0
    for key, reading, position, spellings in unmatched:
        if len(spellings) == 1 and (key, reading) in recorded_links:
            accents[f"{next(iter(spellings))}\t{reading}"].add(position)
            matched += 1
        else:
            remaining += 1
    if not accents:
        raise ValueError("No matching Jitendex pitch accents found.")
    print(f"Matched {matched:,} source annotations; {remaining:,} have no exact spelling/reading pair.")
    return {key: sorted(values) for key, values in sorted(accents.items())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "src/assets/jitendex-pitch.json")
    args = parser.parse_args()
    digest = hashlib.sha256()
    with args.archive.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    if digest.hexdigest() != SHA256:
        raise ValueError(f"Expected the official Jitendex {REVISION} MDict ZIP ({SHA256}).")
    with TemporaryDirectory() as temp, zipfile.ZipFile(args.archive) as archive:
        path = Path(temp) / "jitendex.mdx"
        with archive.open("jitendex/jitendex.mdx") as stream, path.open("wb") as local:
            shutil.copyfileobj(stream, local)
        accents = extract(path)
    metadata = {
        "source": SOURCE,
        "revision": REVISION,
        "attribution": "Stephen Kraus / Jitendex. Derived spelling, reading and pitch accent index.",
        "license": "CC BY-SA 4.0",
        "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
    }
    header = json.dumps(metadata, indent=2).removesuffix("\n}")
    lines = [header + ",", '  "accents": {']
    lines.append(",\n".join(
        f"    {json.dumps(key, ensure_ascii=False)}: {values}" for key, values in accents.items()
    ))
    lines.extend(["  }", "}"])
    args.output.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Wrote {len(accents):,} spelling/reading pairs to {args.output}.")


if __name__ == "__main__":
    main()
