"""One-time local conversion. No PDF reader is needed for subsequent dictionary builds."""
import json

from check_zhwiktionary_coverage import WORD_TABLE, extract_pdfs


def main():
    rows, audits = extract_pdfs()
    WORD_TABLE.parent.mkdir(parents=True, exist_ok=True)
    temporary = WORD_TABLE.with_suffix(".json.part")
    temporary.write_text(json.dumps({"version": 1, "rows": rows, "audits": audits},
                                   ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temporary.replace(WORD_TABLE)
    print(f"已校验 {len(audits)} 页，保存 {len(rows)} 条本地词表记录至 {WORD_TABLE}")


if __name__ == "__main__":
    main()
