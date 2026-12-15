# 开发与构建

需要 Node.js 22.12+、Python 3.10+。仅首次从本地教材 PDF 提取校对词表时需安装 `pypdf`。桌面开发与打包使用目标系统、目标架构的 Python 3.12 和 Rust 1.97.1 或更新版，并需要系统 C/C++ 构建工具。可用 `KANJI_BUILD_PYTHON` 指定 Python 解释器。首次构建需要联网，后续复用 `tmp/speech-runtime/`。Style-Bert-VITS2 推理程序与日语分词词典随安装包发布，直接加载 ONNX Runtime 动态库。VOICEVOX 使用独立的官方运行库，保留其所需的 Open JTalk 分词词典。

桌面版默认选择 VOICEVOX，保留已选的 Style-Bert-VITS2、角色和语速。旧版系统语音、Kokoro 和 Open JTalk 偏好在桌面启动时迁移到 VOICEVOX。模型通过「下载并试听」安装，常规朗读在模型未就绪或合成失败时尝试本机日语语音。网页版仅使用系统合成语音，不改写桌面引擎偏好。旧模型目录仅允许查询占用和确认后删除。[历史语音评测](ja-tts-benchmark.md)

以下本地数据不纳入 Git，克隆后需自行准备。开发、打包和云端构建均无需教材 PDF。

- `data/biaori/标日四册总词汇表.csv`：四册课次索引。构建时逐条对照本地校对词表 `data/biaori/source-rows.json`，保留同词跨课记录和 ※、▼ 标记。仅已核准的词条关联具体读音和义项，其他记录按词头关联教材出处。
- `data/biaori/标日高级上下册-合并总词汇表.md`：高级两册的本地课次索引。提供该文件时，构建会将高级词汇加入「标日」范围。相同词典形汇总课次。原词形、备注和页码保留在本地原表中。没有明确词头的示例和残缺公式保留在原表中。词条释义使用应用已有的词典数据。
- `data/vocabulary/vocabulary.json`：已核对的教材词汇。
- `data/jitendex-en/`：Jitendex 2026.08.11.0 的 `dictionary.zip`、`metadata.json`、`index.json`。
- `data/jitendex-zh/`：原校对流程使用的 v2026.08.11-zh.4 的 `dictionary.zip`、`metadata.json` 和 `index.json`，用于重建教材数据和延续已校对的词形映射。
- `data/jmdict/JMdict.gz`：[EDRDG 的 JMdict XML](https://www.edrdg.org/jmdict/j_jmdict.html)，用于核对 Tomoshi 补充读音的词形和义项限制。当前使用 2026-10-22 快照。
- `data/tomoshi/v2026-11-16/`：从 [Tomoshi v2026-11-16](https://github.com/tomoshi-app/tomoshi-dict-data/releases/tag/v2026-11-16) 下载数据库并解压为 `tomoshi-dict-open.db`，同时保存该标签的 [LICENSE.md](https://github.com/tomoshi-app/tomoshi-dict-data/blob/v2026-11-16/LICENSE.md) 和 [NOTICE.md](https://github.com/tomoshi-app/tomoshi-dict-data/blob/v2026-11-16/NOTICE.md)。构建会校验数据库。更新词典时检查 Tomoshi 发布页和 JMdict 的版本，再更新构建脚本中的固定版本和校验值。
- `data/wiktionary-audit/ja-raw.jsonl.gz` 为近反义词使用的日语 Wiktionary 快照，源转储日期为 2026-11-01。[Kaikki 原始提取文件](https://kaikki.org/jawiktionary/rawdata.html)会滚动更新。升级快照时同步更新 `scripts/prepare-wiktionary-relations.py` 中的日期和 SHA-256，以及 `scripts/prepare-app-data.mjs` 中的署名日期。应用仅分发从明确标注的近反义词提取的本地索引，索引沿用 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。

```sh
npm install
npm run dev       # 桌面开发，支持热更新
npm run dev:web   # 浏览器预览：http://127.0.0.1:5173
```

已有校对词表时直接复用。首次缺少 `source-rows.json` 时，将 `初级词汇表_完整校对文字版.pdf` 和 `中级词汇表_完整校对文字版.pdf` 放在项目根目录，在本地运行 `python3 scripts/extract_biaori.py`。脚本逐页核对并写入 7,687 条带稳定行号的词表记录。之后可以将 PDF 移出项目。请单独备份本地词表。旧版若在 `public/sources/` 留下 PDF 副本，需移出 `public/` 后再构建。

仅在缺少课次 CSV 时从本地校对词表生成。

```sh
python3 scripts/biaori_lessons.py > data/biaori/标日四册总词汇表.csv
```

首次准备真人录音时，构建下载 Kanji alive 的 [例词表](https://raw.githubusercontent.com/kanjialive/kanji-data-media/v2.4/language-data/ka_data.csv) 和 [Opus 录音 ZIP](https://media.kanjialive.com/examples_audio/audio-opus.zip)，校验后缓存至 `data/kanji-alive/`。也可以将这两个文件提前放入缓存目录。生成的本地录音与读音索引随应用发布。

音调索引 `src/assets/jitendex-pitch.json` 随源码提供。重新提取时，在 Python 环境安装 `mdict-utils==1.3.14` 和 `beautifulsoup4`，下载 [Jitendex MDict 2026.11.23.0](https://github.com/stephenmk/stephenmk.github.io/releases/tag/2026.11.23.0)，然后执行 `python3 scripts/extract-jitendex-pitch.py /path/to/jitendex-mdict.zip`。脚本校验 ZIP，并把已明确标注的降调位置转换成拍数。

教材词头的人工复核记录保存在 `scripts/biaori_reviewed_links.tsv`，逐行绑定校对稿原文、词典 ID、读音和义项序号。更新复核记录或活用映射后，运行 `python3 scripts/build_vocabulary.py` 重建本地词库和待核对队列。随后运行 `npm run build`，先按原校对数据构建课次映射，再按 JMdict 条目和英文义项用 Tomoshi 替换中文，生成应用词库。

运行词库以 Jitendex 英文为义项基准。缺少可靠中文对应的义项仍显示英文。补充读音须符合 JMdict 的词形和义项限制，新增条目排在现有读音之后。标为仅供检索的假名只写入搜索别名，已有默认读音继续沿用。生成的 `public/dictionary-notices.txt` 包含来源、处理说明及 Tomoshi 的上游署名和许可。

近反义词按可核对的词形及读音关联日语 Wiktionary。已核对的提取错误和同音词歧义记录在 `scripts/wiktionary-relations-reviewed.json`，每条保留原文的修订号。复核表与生成索引均使用 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。

开发词本功能时，参考 [语境练习开发规则](contextual-practice.md) 中的每日范围、错题复习、出题与交互约定。

## 构建与检查

```sh
npm run build         # 构建
npm start             # 启动已构建的桌面应用
npm run package       # 生成应用目录
npm run dist          # 生成安装包，输出至 release/
npm run typecheck
npm run format:check
npm test
npm run test:e2e
npm run test:desktop  # 需先构建
npm run test:speech   # 需先构建桌面端。用独立临时配置测试首次下载与断网重启
```

Windows 云端打包见 [打包指南](windows-cloud-build.md)。

