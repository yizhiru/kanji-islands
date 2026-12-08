# 汉字岛题库 JSON v1

将成品保存为 UTF-8 JSON。顶层字段为 `format: "kanji-islands-quiz-book"`、`version: 1`、`name`、`source`、`cards`。`source` 使用可直接显示的署名文本。内置 Shikken 词源保留词表级别及 Shikken、EDRDG/JMdict、CC BY-SA 4.0。`cards` 数组按词本顺序排列，每项为 `{ "word": "変える", "reading": "かえる", "meaning": "改变", "questions": [...] }`。同一词形和读音只出现一次。应用根据词本进度和用户设定的每日词量选词，参见 [语境练习开发规则](../../../docs/contextual-practice.md)。

每题都有 `type`、`prompt`（中文作答要求）、`explanation`（答后显示）。题面日文使用 `text`。`＿` 可以标出空位。表里的类型名称用于 JSON。

| `type` | 额外字段 | 说明 |
| --- | --- | --- |
| `gloss` | `text`, `answers`, 可选 `hint` | 在 `text` 中用一个 `＿＿` 标空，`answers` 为可接受的日文答案数组。将作答要求写进 `prompt`，中文释义写进 `hint`。答案含词卡的 `word` 或 `reading` 时，应用提供「播放读音」按钮，优先播放匹配的真人录音，录音不可用时使用合成音。 |
| `relation` | `text`, `answers` | 题面给关系和锚词，答案含目标词。 |
| `verb-pair` | `text`, `answers` | 题面给已知一侧，答案为目标词。 |
| `reading` | `text`, `choices`, `answer` | 三或四个不同的假名选项，正确答案为其中一项。 |
| `nuance` | `text`, `choices`, `answer` | 两到三个词，语体或感情色彩提供明确区别。 |
| `correction` | `chunks`, `error`, `choices`, `answer` | `chunks` 为按原顺序可点击的句块数组，`error` 为错误块从 0 开始的下标。`answer` 是替换该块的选项。 |
| `morpheme` | `text`, `choices`, `answer` | 词干、整词中文释义及可选后项或词缀。 |
| `collocation` | `text`, `choices`, `answer` | 保留目标单词，挖空助词或搭配成分。 |
| `scramble` | `translation`, `chunks`, 可选 `alternatives` | `prompt` 只写作答要求。`translation` 单独写中文句意。`chunks` 按参考答案顺序储存，长度 4–5。`alternatives` 是其他正确的下标排列数组。 |
| `matching` | `pairs` | 4–5 组 `{ "word": "...", "match": "..." }`，两侧分别唯一。每组题放在其中一个词的 `questions` 中。 |

新题库使用 `gloss` 表达带发音提示的搭配填空。旧版 `audio` 记录仍可导入，与同词、同句、答案相同的 `gloss` 合并。单独的旧听音题会用词卡释义生成中文提示。
