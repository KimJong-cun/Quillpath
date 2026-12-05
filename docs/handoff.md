# EIagent 开发交接

先读 [AGENTS.md](../AGENTS.md) 和[项目使用说明](usage.md)，再核对相关源码和测试。[首版需求](requirements.md)记录了 UI-001 至 UI-004 的原始验收场景，其中的候选技术栈属于早期提案。

## Git 提交

`main` 的远程地址指向 `KimJong-cun/EI-agent`。本次为仓库初始化整理，无对应功能需求编号。[.gitignore](../.gitignore) 忽略本地依赖、构建产物、记忆数据、日志和环境配置。使用 `git rm -rn --cached` 预览了待取消跟踪的路径。首次推送需要具有目标仓库写权限的 GitHub 账号。

## 运行与验证

当前 Windows 环境为 Node.js 24.18.0 和 npm 12.2.3。项目使用 React、TypeScript、Vite 和 Electron，依赖版本以 [package-lock.json](../package-lock.json) 为准。新环境可执行 `npm.cmd ci` 安装依赖。若 npm 拦截 Electron 安装脚本且本地缺少 Chromium 二进制，可执行 `node node_modules/electron/install.js`。本次使用已有依赖进行验证。

执行 `npm.cmd run build` 完成类型检查并更新 `dist`。桌面版通过 [EIagent.cmd](../EIagent.cmd) 加载 `dist`，构建后重新打开桌面窗口即可读取新版本。

在项目根目录后台启动浏览器测试依赖的 Vite 服务。测试结束后，如服务由本次测试启动，使用 `Stop-Process -Id $vite.Id` 清理。

```powershell
$vite = Start-Process node -ArgumentList 'node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5173','--strictPort' -WindowStyle Hidden -RedirectStandardOutput vite.log -RedirectStandardError vite-error.log -PassThru
```

| 命令 | 覆盖范围 | 本次结果 |
|---|---|---|
| `npm.cmd run build` | TypeScript 检查和生产构建 | 通过，Vite 提示部分构建产物超过 500 kB |
| `npm.cmd test` | Edge 中验证三栏布局、PDF 标签、翻页与工作空间切换 | 通过 |
| `node tests/providers.mjs` | 用模拟接口验证供应商、模型选项、Markdown 和网页预览入口 | 通过 |
| `node tests/approval.mjs` | 验证文件菜单随权限模式变化和文件列表审批的允许、拒绝分支 | 通过 |
| `node tests/stream.mjs` | 验证 SSE 分块解析、状态更新及传输中断 | 通过 |
| `node tests/desktop-web.mjs` | 构建后启动 Electron，访问真实 PubMed 并验证页面样式和站内导航 | 先前通过，本次未重跑 |

## 功能入口

| 入口 | 职责 |
|---|---|
| [src/main.tsx](../src/main.tsx) | 任务列表、草稿、消息、三栏状态、工作空间、请求取消、工具审批及预览标签 |
| [src/Providers.tsx](../src/Providers.tsx) | 供应商配置、模型参数、请求体组装、工具调用循环 |
| [src/replyStream.ts](../src/replyStream.ts) | SSE 分块读取和回复状态更新 |
| [src/toolAccess.ts](../src/toolAccess.ts) | 权限策略、工具声明和具体执行 |
| [src/ReplyMarkdown.tsx](../src/ReplyMarkdown.tsx)、[src/Reader.tsx](../src/Reader.tsx)、[src/WebReader.tsx](../src/WebReader.tsx) | 回复渲染、PDF 阅读和网页预览 |
| [desktop/main.mjs](../desktop/main.mjs) | Electron 窗口、应用资源协议及隔离的网页视图 |
| [vite.config.mjs](../vite.config.mjs) | Vite 服务及旧版正文提取接口。当前右栏使用 Electron 网页视图或浏览器 iframe |

## 接续事项

- 用户提出考虑将 EI 会议写作技能接入工作台。已定位本机 `ei-writing-assistant:paper-mainline-review` 2.1.0 的 `SKILL.md`，目前仅完成主规则和接入点调研。可以从任务级技能选择、当前模式展示、请求构建处组合规则这三处着手，先确定是否需要支持文档交付。技能的五个模式为选题准备、写作、审核、文档和审核回复。选题确认顺序、审核默认只读以及完整论文默认四页约束都应保留。DOCX 生成与 Word 实测页数需要独立能力及验证。
- 工具审批的现有回归测试覆盖文件列表。桌面文件选择器、覆盖写入及写入过程中的撤权尚待端到端验证。涉及权限的变更，应同时核对工具是否对模型可见、执行时的检查以及实际写入范围。
- 供应商测试使用模拟服务。接入新的真实供应商时，分别验证 `GET /models`、对话、思考等级和工具调用支持情况。
