# EIagent 开发交接

先读 [AGENTS.md](../AGENTS.md) 和[项目使用说明](usage.md)，再核对相关源码和测试。[首版需求](requirements.md)记录了 UI-001 至 UI-004 的原始场景和文件预览的补充验收。

## Git 提交

`main` 的远程地址指向 `KimJong-cun/EI-agent`。本次为仓库初始化整理，无对应功能需求编号。[.gitignore](../.gitignore) 忽略本地依赖、构建产物、记忆数据、日志和环境配置。使用 `git rm -rn --cached` 预览了待取消跟踪的路径。首次推送需要具有目标仓库写权限的 GitHub 账号。

## 运行与验证

当前 Windows 环境为 Node.js 24.18.0 和 npm 12.2.3。项目使用 React、TypeScript、Vite 和 Electron，依赖版本以 [package-lock.json](../package-lock.json) 为准。新环境可执行 `npm.cmd ci` 安装依赖。若 npm 拦截 Electron 安装脚本且本地缺少 Chromium 二进制，可执行 `node node_modules/electron/install.js`。本次使用已有依赖进行验证。

执行 `npm.cmd run build` 完成类型检查并更新 `dist`。桌面版通过 [EIagent.cmd](../EIagent.cmd) 加载 `dist`，构建后重新打开桌面窗口即可读取新版本。

项目只维护 Electron 桌面版。使用 `npm.cmd test` 构建并运行桌面回归和流式回复测试。下表的 Edge 和供应商网页用例记录历史验证结果。

| 命令 | 覆盖范围 | 本次结果 |
|---|---|---|
| `npm.cmd run build` | TypeScript 检查和生产构建 | 通过，Vite 提示部分构建产物超过 500 kB |
| `npm.cmd run check:deps` | 使用 [.dependency-cruiser.cjs](../.dependency-cruiser.cjs) 检查 `src` 和 `desktop` 的循环依赖 | 通过，扫描 42 个模块和 63 条依赖 |
| `npm.cmd test` | 构建、Electron 本地存储和流式回复回归 | 通过 |
| `node tests/workspace.mjs` | Edge 中验证三栏布局、目录按需读取、加载提示、PDF 连续阅读、多格式预览和标签缩放 | 历史通过 |
| `node tests/providers.mjs` | 用模拟接口验证供应商、模型选项、Markdown 和网页预览入口 | 通过 |
| `node tests/approval.mjs` | 验证文件菜单随权限模式变化和文件列表审批的允许、拒绝分支 | 通过 |
| `node tests/write-approval.mjs` | Edge 中使用模拟选择器和真实浏览器文件流，验证覆盖写入和提交前撤权 | 通过 |
| `node tests/stream.mjs` | 验证 SSE 分块解析、状态更新及传输中断 | 通过 |
| `node tests/desktop-web.mjs` | 构建后启动 Electron，访问真实 PubMed 并验证页面样式和站内导航 | 先前通过，本次未重跑 |

## 功能入口

| 入口 | 职责 |
|---|---|
| [src/main.tsx](../src/main.tsx) | 任务列表、草稿、消息、三栏状态、工作空间、请求取消、工具审批及预览标签 |
| [src/WorkspaceTree.tsx](../src/WorkspaceTree.tsx)、[src/workspaceFiles.ts](../src/workspaceFiles.ts) | 按需读取目录、显示文件树并为预览和工具提供文件访问 |
| [src/Providers.tsx](../src/Providers.tsx) | 供应商配置、模型参数、请求体组装、工具调用循环 |
| [src/replyStream.ts](../src/replyStream.ts) | SSE 分块读取和回复状态更新 |
| [src/toolAccess.ts](../src/toolAccess.ts) | 权限策略、工具声明和具体执行 |
| [src/ReplyMarkdown.tsx](../src/ReplyMarkdown.tsx)、[src/Reader.tsx](../src/Reader.tsx)、[src/WebReader.tsx](../src/WebReader.tsx) | 回复渲染、PDF 阅读和网页预览 |
| [src/FilePreview.tsx](../src/FilePreview.tsx)、[src/SourcePreview.tsx](../src/SourcePreview.tsx)、[src/PreviewZoom.tsx](../src/PreviewZoom.tsx) | 多格式文件预览、DOCX 渲染、源码高亮和共享缩放控件 |
| [desktop/main.mjs](../desktop/main.mjs) | Electron 窗口、应用资源协议及隔离的网页视图 |
| [vite.config.mjs](../vite.config.mjs) | Vite 构建、开发服务及旧版正文提取接口。桌面右栏使用 Electron 网页视图 |

## 桌面版数据保存

DATA-001 和 DATA-002 已实现。[desktopStorage.ts](../src/desktopStorage.ts) 使用 IndexedDB 保存对话、草稿、附件和供应商配置。保存供应商时等待写入事务提交，再退出设置界面。旧配置从同一应用数据目录的 Local Storage 自动迁移，旧版会话密钥需重新输入一次。API 密钥仍通过 [preload.cjs](../desktop/preload.cjs) 和 [main.mjs](../desktop/main.mjs) 交给操作系统加密。

`node tests/desktop-storage.mjs` 使用隔离用户目录和模拟供应商，验证了实际退出并重启应用、继续对话、重开 PDF、恢复加密密钥和标记中断回复。`npm.cmd run build`、`npm.cmd run check:deps`、`npm.cmd test` 和 `node tests/providers.mjs` 已通过。升级现有桌面窗口时使用 [EIagent.cmd](../EIagent.cmd) 重新打开应用。

## 接续事项

- DATA-001 和 DATA-002 增加了本地存储打开超时提示和原窗口重试、供应商测试对话与 JSON 备份。[启动入口](../src/main.tsx)、[桌面存储](../src/desktopStorage.ts)及[供应商设置](../src/Providers.tsx)已更新。通过 `npm.cmd test`、`node tests/desktop-storage.mjs` 和 `npm.cmd run check:deps`。桌面回归覆盖超时恢复、模拟认证失败和成功、实际下载 JSON、跳过重复项和移除导入的密钥字段。覆盖使用相同 Electron 入口和隔离数据目录，Windows 批处理启动的现有用户配置待手动复核。
- DATA-002 新增供应商写入成功后会立即出现在设置左栏。桌面回归验证了连续添加两个供应商、重新进入设置、重启后恢复，以及切换后读取各自密钥。隔离测试模拟旧进程仍占用同一个数据目录时，第二个窗口的 IndexedDB 打开请求在五秒内未完成。升级后先关闭所有旧窗口，再通过 [EIagent.cmd](../EIagent.cmd) 启动。
- DATA-002 增加了保存供应商后立即退出再重开的回归测试，并使用测试密钥验证旧配置迁移和加密存储。原版本在隔离数据目录中未复现重启丢失。修改后 `npm.cmd test` 与 `npm.cmd run check:deps` 已通过。通过 [EIagent.cmd](../EIagent.cmd) 重新打开即可使用新版。
- 基础界面补充无既有需求编号。[工作台](../src/main.tsx)增加回复重试和 Markdown 复制、任务重命名与确认删除、示例模式配置入口和预览空状态提示。[布局模块](../src/workspaceLayout.ts)保存栏宽和开关状态，支持恢复默认布局。[桌面存储](../src/desktopStorage.ts)在同一事务中保存任务变更并清理已删除任务的专属附件。通过 `npm.cmd run build`、`npm.cmd run check:deps`、`node tests/basic-ui.mjs`、`node tests/desktop-storage.mjs`、`node tests/workspace.mjs`、`node tests/providers.mjs`、`node tests/approval.mjs`、`node tests/write-approval.mjs` 与 `node tests/stream.mjs`。重新运行 [EIagent.cmd](../EIagent.cmd) 可体验新版。
- 桌面启动白屏优化无既有需求编号。[Electron 入口](../desktop/main.mjs)等待首帧绘制后显示窗口，[HTML 入口](../index.html)在前端加载和本地会话恢复期间显示启动提示。已通过 `npm.cmd run build`、`npm.cmd run check:deps`、`npm.cmd test` 和 `node tests/desktop-storage.mjs`。桌面回归模拟了本地存储读取延迟，验证提示可见且会话恢复后消失。重新通过 [EIagent.cmd](../EIagent.cmd) 打开即可体验，冷启动耗时尚未单独测量。
- Codex `/init` 文档阅读要求无既有需求编号。[仓库钩子](../.codex/hooks.json)通过 [init-docs.mjs](../.codex/hooks/init-docs.mjs) 为原版初始化提示词补充通读开发交接、使用说明和首版需求的步骤。`node --test tests/codex-init.mjs` 与 `npm.cmd run check:deps` 已通过。下一步是在仓库根目录的 Codex CLI 中通过 `/hooks` 信任新增钩子，再运行 `/init` 进行交互验证。
- UI-003、UI-004 的文件预览已通过上表的浏览器回归。目录按需读取使用模拟选择器验证，DOCX 使用含文本和表格的样本文档验证。下一步是在 Electron 中实测原生选目录、大目录加载耗时和实际论文的 DOCX 排版。
- 用户提出考虑将 EI 会议写作技能接入工作台。已定位本机 `ei-writing-assistant:paper-mainline-review` 2.1.0 的 `SKILL.md`，目前仅完成主规则和接入点调研。可以从任务级技能选择、当前模式展示、请求构建处组合规则这三处着手，先确定是否需要支持文档交付。技能的五个模式为选题准备、写作、审核、文档和审核回复。选题确认顺序、审核默认只读以及完整论文默认四页约束都应保留。DOCX 生成与 Word 实测页数需要独立能力及验证。
- 写入授权修复无既有需求编号。[src/Providers.tsx](../src/Providers.tsx) 和 [src/toolAccess.ts](../src/toolAccess.ts) 在提交文件前复核授权，撤权时放弃暂存内容。[回归用例](../tests/write-approval.mjs) 已验证文件内容和后续请求的工具声明。下一步是在 Electron 中用原生选择器验证本地文件的覆盖和撤权。
- 供应商测试使用模拟服务。接入新的真实供应商时，分别验证 `GET /models`、对话、思考等级和工具调用支持情况。
