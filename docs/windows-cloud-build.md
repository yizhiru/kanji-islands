# Windows 云端打包

使用 GitHub Actions 的 `windows-2025` 环境生成 Windows x64 NSIS 安装包。本机只负责准备运行资源和发起构建，无需安装 Windows 或 Wine。

## 首次配置

需要本机安装 GitHub CLI，并通过 `gh auth login` 登录对本仓库有写权限的账号。Actions 工作流和配套脚本需要提交并推送到默认分支，才能在 GitHub 的 Actions 页面手动触发。工作流默认不会在 push 或 PR 时运行。

本机使用项目现有的完整源数据生成运行词库，再把运行词库、Wiktionary 近反义词索引、许可说明和已校验的 Kanji alive 原始音频与词表加密上传。教材 PDF、校对原表与原始页码留在本地。

```sh
node scripts/cloud-build-data.mjs prepare
node scripts/cloud-build-data.mjs upload yizhiru/kanji-islands
```

`prepare` 会执行 `scripts/prepare-app-data.mjs`，因此需要与本地开发相同的 Python、词典及本地词表。详见[开发与构建](development.md)。从 2.1.0 起，上传和恢复均拒绝旧版含 PDF 的资源包。生成的资源必须与随后推送的应用代码兼容；特别是 v2 全词典资源需要支持 v2 的应用代码，不能与旧版仅支持 v1 的代码混用。

输出位于已被 Git 忽略的 `output/cloud-build/`：

- `build-data.enc`：AES-256-GCM 加密、gzip 压缩的运行资源包。
- `build-data.key`：本地密钥，权限为 `0600`，不要提交或分享。
- `manifest.json`：资源包 SHA-256 和对应草稿发布标签。

`upload` 会创建未发布的 Release 草稿，上传加密资源，并设置以下 Actions 配置：

| 类型     | 名称                          | 用途                               |
| -------- | ----------------------------- | ---------------------------------- |
| Secret   | `WINDOWS_BUILD_DATA_KEY`      | 解密资源包，不写入工作流或命令参数 |
| Variable | `WINDOWS_BUILD_DATA_ASSET_ID` | 同一仓库内的资源附件 ID            |
| Variable | `WINDOWS_BUILD_DATA_SHA256`   | 固定资源包 SHA-256                 |

上传过程可重试，不会覆盖已上传的同名快照。草稿应一直保持未发布状态。运行词库和密钥不加入 Git 历史。最终安装包中的运行词库可被提取，包含教材词头和课次，禁止随包附带 PDF。

本仓库当前是公开仓库，Actions 日志与生成的安装包 artifact 也应视为可被其他有权访问者下载；不要在资源、日志或诊断文件中添加私人资料。

## 发起和下载构建

先将需要打包的代码及工作流提交、推送到 GitHub。云端构建的是选定分支的已提交代码，本机未提交改动不会自动上传。

```sh
gh workflow run windows-build.yml --repo yizhiru/kanji-islands --ref main
gh run list --repo yizhiru/kanji-islands --workflow windows-build.yml --limit 5
gh run watch RUN_ID --repo yizhiru/kanji-islands --exit-status
gh run download RUN_ID --repo yizhiru/kanji-islands --dir release/windows-cloud
```

也可以打开 GitHub 仓库 → Actions → Windows installer → Run workflow。成功后在该次运行的 Artifacts 区域下载安装包与 `SHA256SUMS.txt`。安装包保留 14 天，失败诊断保留 7 天；工作流不会自动创建公开 Release，也不配置 Windows 代码签名。

如需把已测试的 Windows 安装包转存到已有 Release 草稿，可运行 `release-assets.yml`，传入 `installer_run_id` 和 `release_tag`。该流程只接受成功的本仓库 Windows 构建，要求草稿目标提交与构建提交一致；校验 Windows 安装包和已上传的 macOS 附件后生成统一的 `SHA256SUMS.txt`。它只上传草稿附件，正式发布仍单独操作。

流程包括：

1. 获取选定提交的代码，安装 Node.js 24。
2. 下载加密资源、验证外层 SHA-256 与 GCM 认证标签，再按固定文件清单恢复资源。
3. `npm ci`、从资源包恢复的 Kanji alive 音频和词表生成真人录音索引、资源工具检查、TypeScript 检查和单元测试。
4. Vite 构建，electron-builder 生成 Windows x64 NSIS 安装包。
5. 校验打包后词库、题库、真人录音和许可，检查归档内外都没有 PDF，启动已打包的 Windows 应用执行桌面检查。
6. 生成安装包校验和，上传 Actions artifact。

云端直接使用本机已经构建好的运行词库，不运行 `npm run build` 或 `npm test` 中的数据重建步骤，因此无需上传完整上游词典 ZIP。工作流另用 Python 3.12 打包内置语音运行环境，安装桌面版的用户无需安装 Python。`contents: write` 权限用于读取仅对有推送权限身份可见的草稿附件，令牌只传给下载步骤；构建和打包不自动发布内容。

## 更新词库

本机完成词库核对或升级后，重新执行 `prepare` 和 `upload`。新资源使用新的草稿标签和附件 ID，本地密钥复用。上传只更新后续运行的默认资源，不会自动触发构建。请在 Windows 构建和草稿清理均结束后更新资源配置，以免并发操作使用不同的附件和校验值。

Windows 安装包构建成功后，`Clean old Windows build drafts` 会核对当前配置的附件 ID 与 SHA-256，保留当前资源，并删除上传时间更早的 Windows 资源草稿。存在排队或运行中的 Windows 构建、较新的资源草稿或未完成的资源上传时，清理留待下次运行。也可在 Actions 中手动运行这项清理。已发布的版本和安装包会保留。需要保存历史资源时，可以在切换资源前备份本机的加密包和清单。

## 本地验证

```sh
node --test tests/cloud-build-data.test.mjs tests/prune-windows-build-drafts.test.mjs
```

这些检查涵盖资源恢复、排除 PDF、完整性校验，以及旧草稿清理时对当前资源、并发构建和上传的保护。
