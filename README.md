# 汉字岛 · Kanji Islands

一款离线日语词汇学习应用。搜索一个词，点击其中的汉字展开关联词网，再把想记住的词加入生词本。无需登录，学习数据保存在本机。

[下载安装](https://github.com/yizhiru/kanji-islands/releases/latest) · [开发与构建](docs/development.md) · [Windows 打包](docs/windows-cloud-build.md)

## 查词与练习

- **查词**　输入日语单词、假名或中英文释义，查看读音、音调、释义和标日课次。可导入本地 Yomitan 词典 ZIP。
- **探索词网**　点击汉字展开分支，用图钉固定节点。在「我的词网」保存进度，或导出 PNG。
- **词本练习**　按 N5–N1、标日课次或自定义词本学习。每天默认 20 个新词，卡片评分决定复习时间。语境练习覆盖 N5、N4 全词及 N3、N2、N1 各前 100 词。[练习规则](docs/contextual-practice.md)
- **导入词本**　CSV 表头为 `word,reading,meaning`，只有 `word` 必填。带练习题的词本使用 [JSON 题库格式](skills/kanji-islands-quiz-generator/references/format.md)。

换设备前，在「设置 → 学习数据」导出 JSON 备份。**恢复备份会覆盖本机学习数据和偏好。** 导入的词典和离线语音模型需另行安装。只想合并生词时，请用生词本内的导入功能。

## 日语朗读

单词优先播放 Kanji alive 真人录音。缺少录音的词和例句使用合成语音，长文分段播放。可在词详情循环听读，或在生词本连续跟读。

桌面版默认使用 **VOICEVOX**（约 83 MB），也可选 **Style-Bert-VITS2**（约 1.55 GB）。在「设置 → 日语朗读」调整语速、下载并试听。模型未就绪或合成失败时，自动尝试本机日语语音。旧版模型可在「管理离线语音」中清理。

## 来源与许可

代码采用 [MIT](LICENSE)。内置词典派生数据、音调和词表采用 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。完整署名见应用内「词库与来源」，导入词典遵循各自许可。

- 读音与英文释义来自 Jitendex / [JMdict](https://www.edrdg.org/edrdg/licence.html)，中文释义来自 [Tomoshi（Y1Z）](https://github.com/tomoshi-app/tomoshi-dict-data)。标日课次来自校对词表，释义采用词典解释。
- [Shikken N5–N1 词表](https://shikken.app/en/jlpt-n3-vocabulary-count/) · [Jitendex 音调](https://github.com/stephenmk/stephenmk.github.io/releases/tag/2026.11.23.0) · [Kanji alive 真人录音与例词读音（CC BY 4.0）](https://github.com/kanjialive/kanji-data-media#examples-audio)
- VOICEVOX:四国めたん、VOICEVOX:ずんだもん、VOICEVOX:春日部つむぎ、VOICEVOX:雨晴はう。[模型](https://github.com/VOICEVOX/voicevox_vvm/releases/tag/0.17.1) · [模型条款](https://github.com/VOICEVOX/voicevox_vvm/blob/0.17.1/TERMS.txt) · [四国めたん与ずんだもん](https://zunko.jp/con_ongen_kiyaku.html) · [春日部つむぎ](https://tsumugi-official.studio.site/rule) · [雨晴はう](https://amehau.com/rules/amehare-hau-rule)
- Style-Bert-VITS2 JP-Extra つくよみちゃん（CV 夢前黎）。[模型与许可](https://huggingface.co/neody/sbv2-api-assets) · [声线使用条款](https://tyc.rei-yumesaki.net/about/terms/)
