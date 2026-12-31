# 墨笺 MarkFlow

一款专注本地写作的 Typora 风格 Markdown 桌面编辑器（Electron + React + Vditor IR + CodeMirror 6）。
所有文档只在本机读写，不联网、不上传、不接入任何云文档或账号体系。

## 功能特性

- **即时渲染（IR）**：默认写作视图，输入 Markdown 语法即时呈现标题、强调、列表、任务清单、引用、表格、代码块、公式（KaTeX）等效果，光标所在行显示源码标记。
- **源代码模式**：基于 CodeMirror 6 的 Markdown 源码编辑，带语法高亮、行号、撤销/重做、查找替换（全部替换在此模式可用）。
- **预览模式**：只读渲染视图，与导出效果保持一致；支持大纲跳转与查找定位。
- **本地资源**：
  - 插入图片（选择 / 拖拽 / 粘贴截图）：自动复制到文档同级的 `assets/` 目录，并以相对路径 `./assets/xxx.png` 写入 Markdown。
  - 插入视频：复制到 `assets/`，生成 `<video src="./assets/xxx.mp4" controls preload="metadata"></video>`。
  - 插入公式：行内公式 `$...$`、块级公式 `$$...$$`，弹窗内实时 KaTeX 预览。
  - 插入表格、超链接、代码块、任务清单、引用、分割线等。
- **文件与工作区**：多标签页、未保存标记与关闭确认、最近文件、打开文件夹（文件树）、新建/重命名/删除/在资源管理器中显示、拖入 `.md` 打开。
- **写作体验**：四套主题（Github / Newsprint / Pixyll / Night）、专注模式（F8）、打字机模式（F9）、大纲侧边栏、缩放、全屏。
- **查找与替换**：`Ctrl+F` 查找（三种视图均可计数与跳转高亮），`Ctrl+H` 查找替换（源代码模式支持替换与全部替换）。
- **导出**：导出独立 HTML（内联样式/字体/图片 data URL）与 PDF（打印引擎生成）。
- **系统集成**：无边框自定义标题栏、单实例锁、文件关联（`.md/.markdown/.mdown/.mkd`）、应用图标与版本信息。
- **自适应标题栏**：窗口拉窄、分屏或高缩放时，标题栏会依次收起模式文字、品牌标识、快捷图标并压缩菜单，右侧最小化/最大化/关闭按钮始终完整可见且不被遮挡；初始窗口尺寸自动限制在屏幕工作区内。

## 快捷键

| 操作 | 快捷键 |
| --- | --- |
| 新建 / 打开文件 / 打开文件夹 | `Ctrl+N` / `Ctrl+O` / `Ctrl+Shift+O` |
| 保存 / 另存为 / 关闭标签页 | `Ctrl+S` / `Ctrl+Shift+S` / `Ctrl+W` |
| 撤销 / 重做 | `Ctrl+Z` / `Ctrl+Y` |
| 查找 / 查找并替换 | `Ctrl+F` / `Ctrl+H` |
| 切换源代码模式 | `Ctrl+/` |
| 加粗 / 斜体 / 删除线 / 行内代码 | `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+X` / `Ctrl+G` |
| 标题 1–6 / 正文 | `Ctrl+Alt+1..6` / `Ctrl+Alt+0` |
| 插入超链接 | `Ctrl+K` |
| 专注模式 / 打字机模式 | `F8` / `F9` |
| 放大 / 缩小 / 重置缩放 | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` |
| 全屏 / 快捷键参考 | `F11` / `F1` |

（macOS 下 `Ctrl` 对应 `Cmd`。）

## 快速开始

环境要求：Node.js 18+，Windows 10/11 x64。

```bash
npm install          # 安装依赖
npm run dev          # 开发模式（Vite 开发服务器 + Electron）
npm start            # 构建渲染层后直接启动桌面应用
npm run typecheck    # TypeScript 类型检查
npm run test:e2e     # Playwright + Electron 端到端冒烟测试（27 个场景）
```

## 打包发布

```bash
npm run pack         # 生成免安装目录版：release/win-unpacked/MarkFlow.exe
npm run dist         # 生成 NSIS 安装包：release/MarkFlow-Setup-1.0.2.exe
```

说明：

- 打包配置在 `package.json` 的 `build` 字段，应用图标为 `build/icon.ico`（含 16–256 多尺寸 PNG 帧）与 `build/icon.png`。
- 由于打包环境下 `rcedit` 修改刚生成的 186MB 可执行文件可能被安全软件瞬时锁定（`Unable to commit changes`），配置中关闭了 electron-builder 内置的 `signAndEditExecutable`，改由 `scripts/post-pack.mjs` 在打包完成后带间隔重试写入图标与版本信息（`pack` / `dist` 脚本已自动串联）；配置代码签名证书后，`post-pack.mjs` 还会在写入图标之后给 `MarkFlow.exe` 签名（见下方“代码签名”）。
- 如果 `release/win-unpacked` 被其他进程（如杀毒扫描或未退出的旧版程序）占用导致打包失败，可换一个输出目录打包，再用 `--prepackaged` 生成安装包，最后把安装包移回 `release/`：

```bash
npx electron-builder --win --x64 --dir -c.directories.output=release-next
node scripts/post-pack.mjs release-next
npx electron-builder --win --x64 --prepackaged release-next/win-unpacked -c.directories.output=release-next
```
- 如修改了 `public/logo.svg`，可重新生成图标：

```bash
npm i --no-save sharp
node scripts/make-icon.mjs
```

### 代码签名（可选，消除“未知发布者” / SmartScreen 提示）

未配置证书时打出的安装包没有数字签名，Windows 会显示“未知发布者”，从网络下载后还可能触发 SmartScreen 的“Windows 已保护你的电脑”。准备受信任的代码签名证书（OV/EV 证书、USB 令牌或云签名服务）后，`scripts/post-pack.mjs` 会在写完图标与版本信息后调用 `scripts/sign-exe.mjs` 给 `MarkFlow.exe` 签名，electron-builder 随后自动给卸载器与 NSIS 安装包签名（`signAndEditExecutable: false` 只关闭内置 rcedit 改写，不影响安装包签名）。

**方式一：PFX/P12 证书（推荐）**

```powershell
$env:CSC_LINK = "D:\certs\markflow-codesign.pfx"   # 也支持 pfx 内容的 base64 或 WIN_CSC_LINK
$env:CSC_KEY_PASSWORD = "证书密码"                  # 也支持 WIN_CSC_KEY_PASSWORD
npm run dist
```

**方式二：证书库中的证书（USB 令牌需先装好驱动并插入）**

在 `package.json` 的 `build.win` 中加入证书指纹（必须是配置项，electron-builder 不读取环境变量里的指纹）：

```json
"certificateSha1": "证书的 40 位 SHA-1 指纹"
```

然后执行 `npm run dist`；`scripts/sign-exe.mjs` 也识别 `build.win.certificateSha1`（或 `WIN_CSC_SHA1` 环境变量）给 `MarkFlow.exe` 签名。

**校验签名**

```powershell
node scripts/sign-exe.mjs --verify release\MarkFlow-Setup-1.0.2.exe
```

也可在 PowerShell 中查看：`Get-AuthenticodeSignature .\release\MarkFlow-Setup-1.0.2.exe | Format-List Status,SignerCertificate`。发布前如需给已生成的文件补签，可直接运行 `node scripts/sign-exe.mjs release\MarkFlow-Setup-1.0.2.exe`。

说明：

- 时间戳服务默认 `http://timestamp.digicert.com`（RFC 3161），网络不稳定时可用环境变量 `WIN_CSC_TIMESTAMP_URL` 换成其他 RFC 3161 地址（如 `http://ts.ssl.com`、`http://timestamp.sectigo.com`）。
- `signtool.exe` 查找顺序：环境变量 `SIGNTOOL_PATH` → Windows SDK → electron-builder 缓存（本机未装 SDK 时使用缓存中的 `winCodeSign-2.6.0\windows-10\x64\signtool.exe` 即可）。
- 只有受信任 CA 颁发的公开证书才会让 Windows 显示有效发布者；自签名证书仍会提示“未知发布者”。
- 新证书（尤其 OV）需要一段时间的下载信誉才能完全消除 SmartScreen 对安装包的拦截，EV 证书或 Azure Trusted Signing 建立信誉更快；Azure Trusted Signing 等云签名服务可通过 electron-builder 的 `win.sign` 钩子或 `win.azureSignOptions` 接入。
- 当前未开启 `build.win.forceCodeSigning`：证书配置缺失时会正常产出未签名包；证书就绪后可在 `build.win` 中加上 `"forceCodeSigning": true`，避免漏签。

## 目录结构

```
electron/
  main.mjs          主进程：窗口、mflow:// 特权协议、文件 IPC、打印/导出、单实例
  preload.cjs       预加载桥（contextIsolation 下暴露 window.desktop）
src/
  App.tsx           应用主状态机：标签页、文件树、菜单、查找替换、导出
  editor/
    ir.ts           Vditor 即时渲染控制器（含待渲染预览补偿、空文档归一化）
    preview.ts      预览渲染（Vditor.preview + 标题锚点）
    source.ts       CodeMirror 6 源代码控制器
  components/       Titlebar / Welcome / Sidebar / FindBar / Modal / 各类弹窗等
  lib/              utils、exportHtml（独立 HTML 导出）等
  styles/           global.css / editor.css（主题变量、860px 版心布局、打印样式）
  theme/            四套主题定义
public/
  logo.svg / vditor/  本地静态资源（Vditor、KaTeX、highlight.js 均由脚本复制）
scripts/
  prepare-assets.mjs  复制 Vditor 静态资源到 public/vditor/dist
  dev.mjs             开发启动脚本
  make-icon.mjs       由 logo.svg 生成 icon.ico / icon.png
  post-pack.mjs       打包后写入图标与版本信息（带重试），并在配置证书时触发签名
  sign-exe.mjs        可执行文件代码签名 / 签名校验（支持 PFX、证书库指纹、signtool 自动查找）
tests/
  e2e.mjs             端到端冒烟测试
  artifacts/          测试截图
```

## 本地资源与协议约定

- 渲染层通过自定义特权协议 `mflow://bundle/` 加载 `dist` 资源，通过 `mflow://doc/` 访问当前文档目录下的相对资源（支持 Range 请求，视频可拖动进度）。
- 文档中的相对路径图片/视频（如 `./assets/pic.png`）在即时渲染、预览、导出中均按当前文档所在目录解析。
- 所有文件读写都经由主进程 IPC 完成，渲染进程不直接持有 Node 权限；删除文件进入系统回收站（`shell.trashItem`）。

## 测试与验证

`npm run test:e2e` 会在临时目录中创建隔离的用户数据与示例工作区，启动真实 Electron 窗口并覆盖 27 个场景：
欢迎页、新建与即时渲染输入、保存、源代码往返、预览渲染、图片/视频/表格/公式插入、查找替换、主题切换、专注/打字机模式、大纲、文件夹打开、侧边栏新建文件、打开未编辑文件不误判为未保存、导出 HTML/PDF、关闭确认、快捷键面板、窗口拉伸/窄宽度下标题栏窗口控制按钮完整性、标题栏空白区域可拖动窗口而标签与按钮仍可点击，以及无控制台报错。

截图自动保存到 `tests/artifacts/`，其中 `20-packaged-app.png` 为打包版 `MarkFlow.exe` 在 680px 窄窗口下的启动验证截图（已确认标题栏右侧按钮完整可见、公式与表格正常渲染）。

## 已知限制

- 替换与全部替换仅在源代码模式可用（即时渲染与预览仅支持查找与高亮定位）。
- PDF 由 Chromium 打印引擎生成（`webContents.printToPDF`），排版与打印样式保持一致，导出耗时随文档长度增加。
- 目前仅提供 Windows x64 打包配置。
