import { expect, test, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

const title = '本地测试双解词典';
const words = [
  ['発表', 'はっぴょう'],
  ['発音', 'はつおん'],
  ['発展', 'はってん'],
  ['研究する', 'けんきゅうする'],
  ['土曜日', 'どようび'],
  ['食べる', 'たべる'],
  ['平均', 'へいきん'],
  ['平均', 'へいぎん'],
];
const node = (name: string, content: unknown[]) => ({ tag: 'div', data: { class: name }, content });
function glossary(
  word: string,
  ja: string,
  zh: string,
  types = '名',
  example = '結果を発表する。',
) {
  return [
    {
      type: 'structured-content',
      content: node('mjrhsjcd-entry', [
        node('head', [word, node('type', [types])]),
        node('def1', [
          node('num', [word === '発展' ? '◯ ' : '①']),
          node('def2', [ja, { tag: 'span', lang: 'zh', content: zh }]),
          ...(word === '発表' && ja === '発表の日本語説明。'
            ? [node('exam', [example, { tag: 'span', lang: 'zh', content: '公布结果。' }])]
            : []),
        ]),
        ...(word === '発表' && ja === '発表の日本語説明。'
          ? [
              node('def1', [
                node('num', ['②']),
                node('def2', [
                  '第二の説明。',
                  { tag: 'span', lang: 'zh', content: '第二个释义。' },
                ]),
                {
                  tag: 'span',
                  content: [
                    '用法说明',
                    node('exam', [
                      '第二の例文。',
                      { tag: 'span', lang: 'zh', content: '第二个例句。' },
                    ]),
                  ],
                },
              ]),
            ]
          : []),
      ]),
    },
  ];
}
const term = (
  word: string,
  reading: string,
  seq: number,
  ja: string,
  zh: string,
  types?: string,
  example?: string,
) => [word, reading, '', '', 0, glossary(word, ja, zh, types, example), seq, ''];
const pack = (rows: unknown[], name = title, targetLanguage = 'zh') =>
  Buffer.from(
    zipSync(
      {
        'index.json': strToU8(
          JSON.stringify({
            title: name,
            revision: 'test-1',
            format: 3,
            sequenced: true,
            sourceLanguage: 'ja',
            targetLanguage,
          }),
        ),
        'term_bank_1.json': strToU8(JSON.stringify(rows)),
      },
      { mtime: new Date(2020, 0, 1) },
    ),
  );
const standardPack = () =>
  pack([
    term('発表', 'はっぴょう', 1, '発表の日本語説明。', '导入的中文释义。'),
    term('発表', 'べつよみ', 2, '違う読みの説明。', '错误读音不能出现'),
    term('発音', 'はつおん', 3, '発音の日本語説明。', ''),
    term('発展', 'はってん', 4, '', '仅有中文释义。'),
    term('研究', 'けんきゅう', 5, '研究の日本語説明。', '研究的中文说明。', '名・他サ変'),
    term('土曜日', 'どようび', 6, '', ''),
    term('土曜', 'どよう', 7, '土曜の日本語説明。', '星期六。'),
  ]);
async function settings(page: Page) {
  await page.getByRole('button', { name: '设置', exact: true }).click();
}
async function close(page: Page) {
  await page.getByRole('button', { name: '关闭设置', exact: true }).click();
}
async function importPack(page: Page, buffer = standardPack()) {
  await page
    .getByLabel('导入 Yomitan 词典', { exact: true })
    .setInputFiles({ name: 'dictionary.zip', mimeType: 'application/zip', buffer });
}
async function select(page: Page, word: string) {
  await page.getByRole('combobox', { name: '输入起始词' }).fill(word);
  await page.getByRole('button', { name: '开始探索', exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await page.route('**/vocabulary.json', (route) =>
    route.fulfill({
      json: {
        version: 1,
        metadata: { entryCount: words.length, pendingGroups: 0 },
        entries: words.map(([word, reading], i) => ({
          id: `e:${i}`,
          word,
          reading_hiragana: reading,
          jmdict_id: word === '平均' ? 1583870 : i,
          meanings_zh: [`内置中文${word}`],
          meanings_en: [`builtin English ${word}`],
          references: '初级1',
          sources: [{ level: '初级', lessons: [{ lesson: 1, symbol: '' }], original_word: word }],
          senses: [
            {
              id: `s:${word}`,
              zh: [`内置中文${word}`],
              en: [`builtin English ${word}`],
              pos: ['n'],
              notes_zh: [],
              notes_en: [],
              labels: [],
            },
          ],
        })),
      },
    }),
  );
  await page.goto('/');
});

test('speaks expanded Meikyo examples using the matched entry and displays the original text', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        constructor(public text: string) {}
      },
    });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [{ lang: 'ja-JP', localService: true }],
        cancel() {},
        addEventListener() {},
        removeEventListener() {},
        speak(utterance: SpeechSynthesisUtterance) {
          document.documentElement.dataset.spoken = utterance.text;
        },
      },
    });
  });
  await page.reload();
  const exampleTerm = (
    word: string,
    reading: string,
    seq: number,
    heading: string,
    text: string,
    types = '名',
  ) => [
    word,
    reading,
    '',
    '',
    0,
    [
      {
        type: 'structured-content',
        content: node('mjrhsjcd-entry', [
          node('head', [heading, node('type', [types])]),
          node('def1', [node('def2', ['意味。']), node('exam', [text])]),
        ]),
      },
    ],
    seq,
    '',
  ];
  await settings(page);
  await importPack(
    page,
    pack([
      exampleTerm('研究', 'けんきゅう', 1, 'けん‐きゅう［研究］', '課題を～する。', '名・他サ変'),
      exampleTerm('食べる', 'たべる', 2, 'た・べる［食べる］⟨他下一⟩', '肉は～が魚は～・べない。'),
      [
        '土曜日',
        'どようび',
        '',
        '',
        0,
        [
          {
            type: 'structured-content',
            content: node('mjrhsjcd-entry', [node('def1', ['⇨土曜'])]),
          },
        ],
        3,
        '',
      ],
      exampleTerm('土曜', 'どよう', 4, 'ど‐よう［土曜］', '締切は～です。'),
    ]),
  );
  await expect(page.locator('.user-dictionary strong')).toHaveText(title);
  await close(page);

  for (const [word, original, spoken] of [
    ['研究する', '課題を～する。', '課題を研究する。'],
    ['食べる', '肉は～が魚は～・べない。', '肉は食べるが魚は食べない。'],
    ['土曜日', '締切は～です。', '締切は土曜です。'],
  ]) {
    await select(page, word);
    await expect(page.locator('.imported-example .imported-original')).toHaveText(original);
    await page.getByRole('button', { name: `朗读例句 ${original}` }).click();
    await expect(page.locator('html')).toHaveAttribute('data-spoken', spoken);
  }
});

test('imports locally, uses language priorities in both scopes, persists, disables and deletes', async ({
  page,
}) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://127.0.0.1:5173') && !r.url().startsWith('blob:'))
      external.push(r.url());
  });
  await settings(page);
  await importPack(page);
  await expect(page.locator('.user-dictionary strong')).toHaveText(title);
  await close(page);
  const meanings = page.locator('.meaning-section');
  await expect(meanings).toContainText('导入的中文释义。');
  await expect(meanings).toContainText('発表の日本語説明。');
  await expect(meanings).toContainText('結果を発表する。');
  const senses = meanings.locator('.imported-sense');
  await expect(senses).toHaveCount(2);
  await expect(senses.locator('.imported-sense-title')).toHaveText(['释义 1', '释义 2']);
  await expect(meanings).not.toContainText(/①|②/);
  await expect(senses.nth(0).locator('.imported-definition > p')).toHaveText([
    '発表の日本語説明。',
    '导入的中文释义。',
  ]);
  await expect(senses.nth(0).locator('.imported-example > p')).toHaveText([
    '結果を発表する。',
    '公布结果。',
  ]);
  await expect(senses.nth(1).locator('.imported-example > p')).toHaveText([
    '第二の例文。',
    '第二个例句。',
  ]);
  await expect(meanings).not.toContainText('内置中文発表');
  await expect(meanings).not.toContainText('错误读音不能出现');
  await expect(meanings).toContainText('builtin English 発表');
  await expect(meanings.locator('h4')).toHaveText(['词典释义', '英文释义']);
  await expect(meanings.locator('.definition-source').first()).toContainText(title);
  for (const [language, text] of [
    ['词典释义', '导入的中文释义。'],
    ['英文释义', 'builtin English 発表'],
  ]) {
    const summary = meanings.locator('summary').filter({ hasText: language });
    await summary.click();
    await expect(
      meanings.locator('.imported-block p, .english-gloss').filter({ hasText: text }),
    ).toBeHidden();
    await expect(summary).toBeVisible();
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(
      meanings.locator('.imported-block p, .english-gloss').filter({ hasText: text }),
    ).toBeVisible();
  }

  await page.getByRole('button', { name: '标日', exact: true }).click();
  await expect(meanings).toContainText('导入的中文释义。');
  await select(page, '発音');
  await expect(meanings).toContainText('内置中文発音');
  await expect(meanings).toContainText('発音の日本語説明。');
  await select(page, '発展');
  await expect(meanings).toContainText('仅有中文释义。');
  await expect(meanings.locator('.imported-sense-title')).toHaveCount(0);
  await expect(meanings).not.toContainText('◯');
  await expect(meanings.getByRole('heading', { name: '日文释义' })).toHaveCount(0);
  await select(page, '研究する');
  await expect(meanings).toContainText('研究的中文说明。');
  await expect(meanings).toContainText('サ变词「研究」');
  await page.reload();
  await expect(meanings).toContainText('研究的中文说明。');
  await select(page, '発表');
  await expect(meanings).toContainText('导入的中文释义。');
  await settings(page);
  await page.getByRole('checkbox', { name: `启用词典${title}` }).uncheck();
  await close(page);
  await expect(meanings).toContainText('内置中文発表');
  await expect(meanings).not.toContainText('発表の日本語説明。');
  await settings(page);
  await page.getByRole('checkbox', { name: `启用词典${title}` }).check();
  await close(page);
  await expect(meanings).toContainText('导入的中文释义。');
  await settings(page);
  await page.getByRole('button', { name: `删除词典${title}` }).click();
  await expect(page.locator('.user-dictionary')).toHaveCount(0);
  await close(page);
  await expect(meanings).toContainText('内置中文発表');
  expect(external).toEqual([]);
});

test('toggles built-in meanings independently without hiding imported dictionaries', async ({
  page,
}) => {
  const meanings = page.locator('.meaning-section');
  const chinese = page.getByRole('switch', { name: '显示内置中文释义' });
  const english = page.getByRole('switch', { name: '显示内置英文释义' });
  await expect(meanings).toContainText('内置中文発表');
  await expect(meanings).toContainText('builtin English 発表');

  await settings(page);
  await expect(chinese).toBeChecked();
  await expect(english).toBeChecked();
  await chinese.uncheck();
  await close(page);
  await expect(meanings).not.toContainText('内置中文発表');
  await expect(meanings).toContainText('builtin English 発表');

  await settings(page);
  await chinese.check();
  await english.uncheck();
  await close(page);
  await expect(meanings).toContainText('内置中文発表');
  await expect(meanings).not.toContainText('builtin English 発表');

  await settings(page);
  await chinese.uncheck();
  await close(page);
  await expect(meanings).toContainText('内置中文和英文释义已关闭。');
  await page.reload();

  await settings(page);
  await expect(chinese).not.toBeChecked();
  await expect(english).not.toBeChecked();
  await importPack(page);
  await expect(page.locator('.user-dictionary strong')).toHaveText(title);
  await importPack(
    page,
    pack(
      [['発表', 'はっぴょう', '', '', 0, ['Imported English definition.'], 1, '']],
      '本地测试英文词典',
      'en',
    ),
  );
  await expect(page.locator('.user-dictionary strong')).toHaveText(['本地测试英文词典', title]);
  await close(page);
  await expect(meanings).toContainText('导入的中文释义。');
  await expect(meanings).toContainText('発表の日本語説明。');
  await expect(meanings).toContainText('Imported English definition.');
  await expect(meanings).not.toContainText('builtin English 発表');
  await expect(meanings).not.toContainText('内置中文発表');
});

test('rejects broken packages without replacing the saved dictionary and escapes imported content', async ({
  page,
}) => {
  await settings(page);
  await importPack(page);
  await expect(page.locator('.user-dictionary strong')).toHaveText(title);
  await importPack(page, Buffer.from('not a zip'));
  await expect(page.getByRole('status').filter({ hasText: 'ZIP' })).toBeVisible();
  await expect(page.locator('.user-dictionary')).toHaveCount(1);
  await importPack(page);
  await expect(page.getByRole('status').filter({ hasText: '已经导入' })).toBeVisible();
  const hostile = '<img src="https://example.invalid/x" onerror="window.bad=1">';
  await importPack(
    page,
    pack([term('発表', 'はっぴょう', 1, '安全な日本語', hostile)], '自定义测试词典'),
  );
  await expect(page.locator('.user-dictionary')).toHaveCount(2);
  await close(page);
  await expect(page.locator('.meaning-section')).toContainText(hostile);
  await expect(page.locator('.meaning-section img, .meaning-section script')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { bad?: number }).bad)).toBeUndefined();
});

test('describes both scopes and actual definition sources concisely', async ({ page }) => {
  await page.getByRole('button', { name: '关于', exact: true }).click();
  const about = page.getByRole('dialog', { name: '关于汉字岛' });
  await expect(about).toContainText('标准词库：');
  await expect(about).toContainText('标日词库：');
  await expect(about).toContainText('词典释义不等于教材原文');
  await expect(about.locator('p').filter({ hasText: /^中文释义：/ })).toContainText('内置来源为');
  await expect(about.locator('p').filter({ hasText: /^英文释义：/ })).toHaveText(
    '英文释义：Jitendex / JMdict。',
  );
  await expect(about.getByText('日文：', { exact: true })).toHaveCount(0);
  await expect(about).toContainText('不内置或自动下载明镜');
});

test('offers licensed dictionary sources without a Meikyo download link', async ({ page }) => {
  await settings(page);
  const help = page.locator('.dictionary-help');
  await help.locator('summary').click();
  await expect(help.getByRole('link')).toHaveCount(4);
  await expect(help).toContainText('无需解压或购买 API');
  await expect(help).toContainText('明镜词典需用户自行取得');
  await expect(help.getByRole('link', { name: '维基词典下载' })).toHaveAttribute(
    'href',
    'https://yomidevs.github.io/wiktionary-to-yomitan/download/',
  );
  await expect(help.getByRole('link', { name: 'Jitendex 下载' })).toHaveAttribute(
    'href',
    'https://jitendex.org/pages/downloads.html',
  );
  await expect(help.getByRole('link', { name: /明镜/ })).toHaveCount(0);
});

test('chooses sources per language and follows only unambiguous explicit references', async ({
  page,
}) => {
  const reference = [
    '土曜日',
    'どようび',
    '',
    '',
    0,
    [
      {
        type: 'structured-content',
        content: node('mjrhsjcd-entry', [node('head', ['土曜日']), node('def1', ['⇨土曜'])]),
      },
    ],
    6,
    '',
  ];
  await settings(page);
  await importPack(
    page,
    pack([
      term('発表', 'はっぴょう', 1, '旧日文', '第一本的中文'),
      reference,
      term('土曜', 'どよう', 7, '土曜の意味。', '星期六。'),
    ]),
  );
  await expect(page.locator('.user-dictionary')).toHaveCount(1);
  await importPack(page, pack([term('発表', 'はっぴょう', 1, '第二本的日文', '')], '第二本词典'));
  await expect(page.locator('.user-dictionary')).toHaveCount(2);
  await close(page);
  const meanings = page.locator('.meaning-section');
  await expect(meanings).toContainText('第一本的中文');
  await expect(meanings).toContainText('第二本的日文');
  await expect(
    meanings
      .locator('.meaning-language')
      .filter({ hasText: '第一本的中文' })
      .locator('.definition-source'),
  ).toHaveText(title);
  await expect(
    meanings
      .locator('.meaning-language')
      .filter({ hasText: '第二本的日文' })
      .locator('.definition-source'),
  ).toHaveText('第二本词典');
  await select(page, '土曜日');
  await expect(meanings).toContainText('参照「土曜」');
  await expect(meanings).toContainText('星期六。');
});

test('plays the first clip while synthesizing the next, resumes on failure and discards stale audio', async ({
  page,
}) => {
  const first = '明日の朝は早く起きて図書館まで行きます。';
  const second = '駅の近くで友達と待ち合わせをします。';
  const third = '昼ご飯の後は家に帰ってゆっくり休むつもりです。';
  const example = first + second + third;
  await page.addInitScript(
    ({ second }) => {
      localStorage.setItem('kanji-islands.speech-engine', 'voicevox');
      const log = (item: string) => {
        document.documentElement.dataset.events =
          (document.documentElement.dataset.events ?? '') + item;
      };
      Object.defineProperty(window, 'islands', {
        value: {
          localSpeechStatus: async () => ({
            voicevox: { state: 'ready' },
            stylebert: { state: 'missing' },
          }),
          onLocalSpeechStatus: () => () => {},
          async synthesizeLocal(_engine: string, text: string) {
            log('合成' + text);
            if (text === second) {
              await new Promise<void>((resolve, reject) => {
                window.addEventListener('resolve-clip', () => resolve(), { once: true });
                window.addEventListener('reject-clip', () => reject(new Error()), { once: true });
              });
            }
            return new ArrayBuffer(44);
          },
        },
      });
      Object.defineProperty(window, 'Audio', {
        value: class {
          playbackRate = 0;
          onended?: () => void;
          async play() {
            log('播放' + this.playbackRate);
            window.addEventListener('end-clip', () => this.onended?.(), { once: true });
          }
          pause() {}
          removeAttribute() {}
        },
      });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: class {
          constructor(public text: string) {}
        },
      });
      Object.defineProperty(window, 'speechSynthesis', {
        value: {
          getVoices: () => [{ lang: 'ja-JP', localService: true }],
          cancel() {},
          addEventListener() {},
          removeEventListener() {},
          speak(utterance: SpeechSynthesisUtterance) {
            log('系统' + utterance.text);
            queueMicrotask(() => utterance.onend?.({} as SpeechSynthesisEvent));
          },
        },
      });
    },
    { second },
  );
  await page.reload();
  const row = term('発表', 'はっぴょう', 1, '発表の日本語説明。', '公布。', '名', example);
  await settings(page);
  await importPack(page, pack([row]));
  await expect(page.locator('.user-dictionary strong')).toHaveText(title);
  await close(page);
  const read = page.getByRole('button', { name: '朗读例句 ' + example });
  const events = page.locator('html');
  const signal = (name: string) =>
    page.evaluate((event) => window.dispatchEvent(new Event(event)), name);
  const start = '合成' + first + '播放1合成' + second;
  await read.click();
  await expect(events).toHaveAttribute('data-events', start);
  await signal('resolve-clip');
  await signal('end-clip');
  await expect(events).toHaveAttribute('data-events', start + '播放1合成' + third);
  await signal('end-clip');
  await expect(events).toHaveAttribute('data-events', start + '播放1合成' + third + '播放1');
  await signal('end-clip');

  await page.evaluate(() => delete document.documentElement.dataset.events);
  await read.click();
  await signal('reject-clip');
  await expect(events).toHaveAttribute('data-events', start);
  await signal('end-clip');
  await expect(events).toHaveAttribute('data-events', start + '系统' + second + '系统' + third);

  await page.evaluate(() => delete document.documentElement.dataset.events);
  await read.click();
  await signal('end-clip');
  await page.getByRole('button', { name: '朗读例句 第二の例文。' }).click();
  await signal('resolve-clip');
  await signal('end-clip');
  await expect(events).toHaveAttribute('data-events', start + '合成第二の例文。播放1');
});

test('keeps reading-specific imported definitions separate and merges shared fallback senses', async ({
  page,
}) => {
  await settings(page);
  await importPack(page, pack([term('平均', 'へいぎん', 1, '別の読み。', '仅用于第二种读音。')]));
  await expect(page.locator('.user-dictionary strong')).toHaveText(title);
  await close(page);
  await select(page, '平均');
  const groups = page.locator('.entry-meanings');
  await expect(groups.filter({ hasText: 'へいぎん' })).toContainText('仅用于第二种读音。');
  await expect(groups.filter({ hasText: 'へいきん' })).toContainText('内置中文平均');
  await expect(groups.filter({ hasText: 'へいきん' })).not.toContainText('仅用于第二种读音。');
  await settings(page);
  await importPack(
    page,
    pack(
      [
        term('平均', 'へいきん', 1, '同じ意味。', '共同释义。'),
        term('平均', 'へいぎん', 1, '同じ意味。', '共同释义。'),
      ],
      '共用词典',
    ),
  );
  await expect(page.locator('.user-dictionary strong').first()).toHaveText('共用词典');
  await close(page);
  await expect(groups.locator('.imported-definition')).toHaveText(/共同释义/);
});
