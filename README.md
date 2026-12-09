# 汉字岛 · Kanji Islands

词汇成岛，汉字相连。一款离线日语词汇探索应用。

[下载安装](https://github.com/yizhiru/kanji-islands/releases/latest) · [开发与构建](docs/development.md) · [Windows 打包](docs/windows-cloud-build.md)

## 功能

- 点击汉字展开词网，支持分支管理、自动折叠、撤回与重做。
- 搜索单词、假名及中英文释义，可切换标准词库和标日词库。
- 释义按中文、日文、英文排列，可分别折叠，并显示词典名。
- 导入本地 Yomitan 词典 ZIP，补充中文与日文释义；不内置或自动下载明镜。
- 生词本保存在本机，候选词和词网展开默认按 Shikken N5、N4、N3、N2、N1、标日、其他排序。候选列表可以拖动调整前六项，也可以选择生词优先。搜索建议在同等匹配程度下使用相同词库顺序；提供单词复制、单词与日文例句朗读。
- 在「生词本 → 开始练习」逐词自测。点击单词听读音，按需显示假名或释义，熟悉后可移出生词本。
- 词详情和练习中已揭示的假名会用圆圈数字标注音调。数字表示第几拍后降调，⓪ 表示平板型。
- 「词本练习」可直接选择「我的生词本」，有收藏时默认选中。练习按词本自动续接，默认每天 20 词，可以调整。已背、待背和移除记录按词本保存在本机。进入练习页后，点顶部的「查看词本进度」可以筛选或搜索单词。点「从本词本移除」可跳过已熟悉的词，也可以立即撤回。

自定义 CSV 的第一行为 `word,reading,meaning`，其中只有 `word` 必填。应用提供可下载的示例，支持同一词形的不同读音。词本可以包含内置词库以外的词，填写假名和释义即可朗读和核对。

选择「N5 核心词汇」或「N4 核心词汇」并进入练习页后，可以在页顶切换「卡片复习」和「语境练习」。切换时保留两边的当前位置和未提交答案，同一词本会记住上次使用的模式。两种模式共用按词进度。全词题库随应用提供，也可以通过「导入词本或题库」导入自定义 JSON 题库，再从「选择词本」进入练习。语境练习支持按大类练习或交错出题。搭配填空在句子上方显示中文提示，点扬声器图标时优先播放真人录音，录音不可用时使用合成音。[题库 JSON 格式](skills/kanji-islands-quiz-generator/references/format.md)

无需登录。上次的词网、生词本与导入词典保存在本机。单词优先播放随应用提供的 Kanji alive 真人录音，按词形和读音匹配。缺少录音的单词和日文例句使用合成语音。桌面版默认使用已安装的系统日语语音。在「设置 → 日语朗读 → 朗读引擎」可选 VOICEVOX、Kokoro（jf_alpha）、Open JTalk（Mei）或 Style-Bert-VITS2 JP-Extra（つくよみちゃん）。安装包自带运行环境。首次合成或点击「下载并试听」时，对应引擎的资源下载量约为 83 MB、373 MB、25 MB 和 1.55 GB，之后可离线朗读。VOICEVOX 的四个角色共用同一个模型，下载一次即可切换角色试听。

Style-Bert-VITS2 声线为つくよみちゃん（CV 夢前黎）。声线与日语 DeBERTa 模型从 Hugging Face 按需下载。[模型来源与许可](https://huggingface.co/neody/sbv2-api-assets) · [声线使用条款](https://tyc.rei-yumesaki.net/about/terms/)

VOICEVOX:四国めたん、VOICEVOX:ずんだもん、VOICEVOX:春日部つむぎ、VOICEVOX:雨晴はう。模型来自 [VOICEVOX 官方发布](https://github.com/VOICEVOX/voicevox_vvm/releases/tag/0.17.1)，适用 [模型条款](https://github.com/VOICEVOX/voicevox_vvm/blob/0.17.1/TERMS.txt) 及各角色的音源条款。[四国めたん与ずんだもん](https://zunko.jp/con_ongen_kiyaku.html) · [春日部つむぎ](https://tsumugi-official.studio.site/rule) · [雨晴はう](https://amehau.com/rules/amehare-hau-rule)

[日语朗读引擎实测对比](docs/ja-tts-benchmark.md)

## 数据与许可

内置默认假名与英文释义来自 JMdict / Jitendex，中文释义和备注来自 Tomoshi。中文按 JMdict 条目和英文义项对齐。缺少可靠对应时显示英文。标日课次来自已核对的教材词汇表，词典释义不等于教材原文。

输入教材写法可查到对应词典形，详情列出教材写法和课次。Tomoshi 的异读经 JMdict 核对词形和义项后显示在对应释义旁，「仅供检索」的假名用于查词。少量专有名词来自 Tomoshi / JMnedict，应用标明实际来源。词典数据采用 CC BY-SA 4.0。 [Tomoshi（Y1Z）数据来源](https://github.com/tomoshi-app/tomoshi-dict-data) · [EDRDG 许可](https://www.edrdg.org/edrdg/licence.html)

N5–N1 练习使用 Shikken 整理的 7,743 条参考词汇，保留原表顺序、读音、英文释义和文件头署名。词表由 Shikken 提供，词形、读音与英文释义来自 EDRDG / JMdict，均采用 CC BY-SA 4.0。同形异读保留为独立词卡。练习时，词形、读音和英文释义都匹配到对应义项才显示中文，否则显示原表英文。[Shikken N5–N1 词表](https://shikken.app/en/jlpt-n3-vocabulary-count/) · [EDRDG 许可](https://www.edrdg.org/edrdg/licence.html) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

代码采用 [MIT](LICENSE)，内置词典派生数据采用 CC BY-SA 4.0。用户导入词典遵循各自许可；完整署名与许可见应用内“词库与来源”。

真人录音与例词读音数据来自 [Kanji alive](https://github.com/kanjialive/kanji-data-media#examples-audio)，采用 CC BY 4.0。

音调来自 [Jitendex MDict 2026.11.23.0](https://github.com/stephenmk/stephenmk.github.io/releases/tag/2026.11.23.0)，采用 CC BY-SA 4.0，按词形和读音匹配。
