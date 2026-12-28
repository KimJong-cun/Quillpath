# Quillpath 开发交接

PKG-001 · v0.1.10：package.json 和 package-lock.json 已升版。npm.cmd run package:win -- --config.directories.output=release/v0.1.10、npm.cmd run check:deps、node tests/packaged-updates.mjs release/v0.1.10/win-unpacked 通过。全新配置显示 0.1.10，PPT、图标通过。未签名安装器 157231777 字节，SHA-512 与 latest.yml 一致。下一步核验 GitHub Release 和旧版升级。

A07/A17（文件变更体验，未发布）：desktop/agent-files.mjs、workspace.mjs、preload.cjs 和 src/workspaceFiles.ts、main.tsx、style.css、Providers.tsx、agentWorkspace.ts、toolAccess.ts 接入临时目录、自动保存、折叠批量审阅、比较/另存与会话内撤销恢复。旧冲突项无快照时仍需重新提交。新增落盘快照在 .eiagent/history/，重启不恢复操作票据。仅覆盖受管提交，不提供任意程序的删除拦截。

验证：npm.cmd run build、npm.cmd run check:deps（141 模块、358 依赖）、node tests/ 下 agent-workspace、agent-delivery、paper-delivery、research-word 各 .mjs 通过。research-desktop 等待已移除的权限模式控件超时；write-approval 请求 127.0.0.1:5173 被拒绝。后续需迁移历史权限/手动保留用例并补测完整套件。

A07/A17（未发布）：desktop/agent-files.mjs 将送审快照与程序工作目录分离，src/main.tsx 摘要显示快照路径。tests/agent-workspace.mjs 复现工作副本改写导致保留失败；修复后 node tests/agent-workspace.mjs、node tests/agent-delivery.mjs、node_modules/.bin/tsc --noEmit 通过。下一步桌面实测；旧冲突项无快照，需重新送审。

## 科研执行与产物核验（用户需求，未编号，未发布）

新增 desktop/wdi.mjs、src/researchEvidence.ts、tests/research-pipeline.mjs 和 tests/research-word.mjs。desktop/public-data.mjs、agent-files.mjs、workspace.mjs、main.mjs 与 src/agentWorkspace.ts、workspaceFiles.ts、desktopStorage.ts、toolAccess.ts、Providers.tsx、researchGraph.ts、research.ts、paper.ts、experimentDesign.ts 及提示词接入 WDI、工作副本传递、DOI 和定页交付。保留用户旧图谱与文件。

验证：npm.cmd run build、npm.cmd run check:deps（141 模块、358 依赖）通过；node tests/ 下 research-pipeline（WDI_DIR 指向本机归档，复核 142×13 和实际 8 页）、public-data、subagent、agent-tree、agent-workspace、phase6、research、review-limit、research-word、paper-delivery、study-tree 各 .mjs 通过。Node 实际联网 WDI 合并 1846 行，Crossref 回查 2023–2026 年 15 项。research-word 模型响应为测试桩，Python 和 Word 实际运行，从 1 页修订至 2 页后进入待保留。下一步用真实模型在隔离工作区验证完整课题、模板自动适配与图文审查；未打包。

占位草稿（未编号）：补充占位样本扰动依据、派生指标重算及异常平滑检查，更新 src/prompts/data.md 的授权降级、按计算结果写稿和手动替换交接要求。node tests/public-data.mjs、node tests/subagent.mjs 通过。尚需单独实现草稿调度与文末高亮，正式数据门槛不变。

## 三角色调度（未编号，未发布）

主 Agent 调度科研（research：文献、设计、写作、排版）、实验（experiment：数据、代码、统计、制图）、审稿（reviewer：独立只读核验）。设计与数据准备是技能，不再单设角色。新公开实证图谱建议先取样再设计，不自动改写已确认图谱。 src/subagent.ts、Providers.tsx、agentWorkspace.ts、researchGraph.ts、experimentDesign.ts、StudyPanel.tsx、flow.ts 和 prompts；保留旧角色输入映射。npm.cmd run build、npm.cmd run check:deps 和 node tests/{subagent,agent-tree,public-data,review-limit,phase6,agent-workspace,study-tree,paper-delivery}.mjs 各项通过。下一步真实模型验证先采样；未处理旧图谱缺原表问题。

## 科研审核上限与简化方案（未编号，未发布）

用户确认按审核项默认两次含首审，设置可调 1–5；最后一轮同时审查简化备选，不以模拟代替实证。src/main.tsx、Providers.tsx、researchGraph.ts、experimentDesign.ts、paper.ts、agentWorkspace.ts：合并兼容的设计预审，数据助手只读补证，修订后复审。src/workspaceFiles.ts、desktop/agent-files.mjs 修复隐藏目录导致交付找不到副本和实验数据无法保留。node tests/review-limit.mjs、public-data、subagent、phase6、agent-tree、agent-workspace、study-tree、paper-delivery、desktop-preview 各 .mjs 通过；npm.cmd run build、npm.cmd run check:deps 通过。旧图谱内存副本核对 r3 合并 r4，不改磁盘。下一步真实模型续跑验证数据可得性。

## 未编号 · 年鉴原表采集（未发布）

desktop/public-data.mjs、src/agentWorkspace.ts、toolAccess.ts、prompts/data.md、tests/public-data.mjs：支持按出版年和目录表名获取 JPG，返回来源与 SHA-256，保存待保留副本。先前 404 的 2024 表图顺序重测均已成功，实际查看 2-5、3-9、16-37 表头；未进行整表 OCR。node tests/public-data.mjs、npm.cmd run build、npm.cmd run check:deps 通过。下一步跨年数值与口径核验。

## 科研数据助手升级（未编号，未发布）

desktop/public-data.mjs、workspace.mjs、src/agentWorkspace.ts、toolAccess.ts、workspaceFiles.ts、Providers.tsx、experimentDesign.ts、prompts/data.md、main.tsx、execution.ts：data 子任务新增 public_data 与 save_dataset，数据副本可审阅；模拟需确认，不能通过正式数据节点。预审可按已授权范围查年鉴目录。tests/public-data.mjs 从缺模块、缺工具和缺年份映射到通过，覆盖接口、模拟、权限和图谱。实测国家统计局 2024 年鉴目录、世界银行 CHN 人口 4 行、HF 检索和拆分及 demo1 两行；年鉴目录部分表链接实测 404，不能当作数值。node tests/public-data.mjs、subagent、agent-tree、phase6、activity、study-tree 各 .mjs 测试及 npm.cmd run build、npm.cmd run check:deps 通过。下一步验证具体省级指标来源与跨年可比性，未打包。

## 未编号 · 实验预审补证零查询修复（未发布）

src/experimentDesign.ts、Providers.tsx、tests/subagent.mjs：从旧预审记录恢复意见，已识别的公开数据范围先补查再设计，区分无合规词和搜索空结果。node tests/subagent.mjs 改前检索次数断言失败，改后与 node tests/phase6.mjs、npm.cmd run build、npm.cmd run check:deps 通过。只读使用当前 r3/d1 范围实测 Exa 两次，模拟设计与复审均收到来源，未核实原始面板或调用真实模型。下一步重启源码版后续跑。

## 实验预审自动补证（未编号，未发布）

src/experimentDesign.ts、researchGraph.ts、Providers.tsx：用户允许预审前按已确认的下游公开数据范围查来源、候选覆盖，禁止提前执行正式数据节点。评审提出合规关键词时每次设计执行最多补查一次、两条查询，修订后独立复审。tests/subagent.mjs 改前 BLOCKED 直接失败，改后 Exa/浏览器模拟、越界、取消、复审失败通过。node tests/phase6.mjs、npm.cmd run build、npm.cmd run check:deps 通过。只读检查当前 r3 能定位 d1；未改旧图谱。下一步实际联网验证。

## UI-001/002 右栏视图与子任务 Markdown（未发布）

src/main.tsx、ReplyActivity.tsx、workbench.css、subagent.ts：科研右栏固定预览、子任务、科研图谱，切换保留文件和选中子任务，复用回复 Markdown，完成后保留已有 3000 字符预览。tests/agent-card.mjs 改前缺标题且完成后丢预览；tests/study-tree.mjs 改用实际失败弹窗验收。npm.cmd run build、npm.cmd run check:deps 及 node tests/ 下 agent-card、study-tree、activity、subagent、agent-tree、desktop-preview、browser-sharing 的 .mjs 用例通过。下一步随版本打包。

## 主任务 Windows 提醒（未编号，未发布）

desktop/main.mjs、preload.cjs、src/desktopStorage.ts、main.tsx、Providers.tsx：用户确认仅主任务完成和失败提醒，Windows 通知与提示音独立，默认均开启。node tests/task-alerts.mjs 改前找不到开关，改后通过（Electron 拦截通知与蜂鸣，验证成功、失败、四种组合与重载）。npm.cmd run build、npm.cmd run check:deps 通过。下一步安装版实测 Windows 横幅、点击和实际音效。

## UI-001 实验预审失败提示（未发布）

src/execution.ts、StudyPanel.tsx、main.tsx、ReplyActivity.tsx、researchGraph.css：解析实验预审与阶段复核失败，图谱与任务摘要均可查看原因。node tests/activity.mjs 改前长文本断言失败，改后通过。临时 Playwright 组件验证实验预审弹窗两种宽度、滚动与关闭；node tests/phase6.mjs、npm.cmd run build、npm.cmd run check:deps 通过。下一步用实际科研任务验收自动弹出。

## UI-001 科研复核提示（未发布）

src/StudyPanel.tsx、src/main.tsx、src/researchGraph.css：阶段复核未通过时居中弹窗，图谱可重看，恢复旧项目不自动弹出。临时 Playwright 组件测试核对 1280/360 宽度居中、背景虚化、17px 长文滚动、Esc 和按钮关闭。npm.cmd run build、npm.cmd run check:deps 通过。下一步随版本打包。

## WEB-001/002 工具失败与运行中切换（未发布）

src/main.tsx、Providers.tsx：运行中刷新联网方式，拒绝过期搜索和跨共享页调用。toolAccess.ts、execution.ts、ReplyActivity.tsx：补齐控制工具名称，安全显示科研依赖、格式与共享错误。tests/activity.mjs 改前缺少科研名称，tests/browser-sharing.mjs 改前旧请求仍发送；改后两项、node tests/phase6.mjs、npm.cmd run build、npm.cmd run check:deps 通过。临时任务切换测试按实际清空预览行为核验。下一步随版本打包，历史失败原因无法还原。

## WS-001 科研目录精简（未发布）

desktop/project.mjs 复用空目录初始化，desktop/workspace.mjs 隐藏根目录 .eiagent。旧目录不删。node tests/phase6.mjs 改前多出八个目录，改后通过；node tests/desktop-preview.mjs、npm.cmd run check:deps 通过。下一步随版本打包。

## 选中行垃圾桶（未编号，未发布）

src/style.css、src/workbench.css：工作空间及任务选中、悬停或键盘聚焦时垃圾桶为红色。node tests/rail-layout.mjs src --header 改前颜色断言失败，改后三主题及 npm.cmd run build 通过。下一步随版本打包。

## UI-001/002 工作台全局精修（未发布）

src/main.tsx、src/workbench.css：空任务提供 PDF、文档和快捷操作入口；紧凑侧栏、栏头、消息、输入区和设置，统一预览空态及焦点样式。tests/workbench-polish.mjs 改前缺少入口，改后 npm.cmd run build、node tests/workbench-polish.mjs、node tests/narrow-ui.mjs、node tests/workbench.mjs、node tests/agent-card.mjs、node tests/rail-layout.mjs src --header 及 Vite preview 下 node tests/basic-ui.mjs 通过。Edge 三主题、360–1440px、含 1.25 DPR，截图 release/workbench-polish/。下一步桌面实机复核再打包。

## 工作空间切换菜单紧凑化（未编号，未发布）

src/style.css、tests/rail-layout.mjs：菜单按内容取宽，最大 320px，行高 31px，路径常规字重，保留垃圾桶热区。改前 420px 超出验收上限；改后 node tests/rail-layout.mjs src --header 三主题和 200/270/340px 侧栏通过，npm.cmd run build、node tests/workspace-restart.mjs 通过。CSS 解析器对原有第 459 行 :has(> textarea:focus) 报错，构建正常。下一步随新版打包；已发布的 0.1.8 未包含此调整。

## 0.1.8 最终包：逐行垃圾桶（未编号、PKG-001/002）

src/main.tsx、style.css、docs/usage.md：工作空间列表每行直接移除，弹窗核对路径，不再二次选择；任务垃圾桶常驻。更新相关选择器用例。src/Reader.tsx 修复小数滚动导致进度超过 1、重启页码复位，翻页立即保存。改前 workspace-restart 找不到垃圾桶、preview-restart 重启回第一页。改后 preview-restart、workspace-restart、temporary-workspace、workspace-tasks、clear-memory、updates、release-clean、rail-layout src --header、npm.cmd run build、npm.cmd run check:deps 通过。

本次最终构建目录 release/v0.1.8-trash（取代下方未公开的初稿），electron-builder 使用本机 Electron 39.8.10 ZIP 及本轮准备的运行时。node tests/packaged-updates.mjs release/v0.1.8-trash/win-unpacked 和打包版工作空间移除/恢复验证通过。安装器 157211360 字节、未签名，SHA-512 匹配 latest.yml。下一步验证线上附件与实际升级。

## Quillpath 0.1.8 工作空间移除与打包（未编号、PKG-001/002）

src/main.tsx、desktopStorage.ts、style.css：从下拉菜单选择并确认移除，仅隐藏对应工作空间，保留文件和对话，重开恢复。更新 docs/usage.md、package.json、package-lock.json。tests/workspace-restart.mjs 改前找不到移除项，改后通过取消、移除、重载及重开草稿回归。temporary-workspace、workspace-tasks、updates、release-clean、npm.cmd run check:deps 通过。

npm.cmd run package:win -- --config.directories.output=release/v0.1.8 和 node tests/packaged-updates.mjs release/v0.1.8/win-unpacked 通过，全新配置启动显示 0.1.8，PPT 和图标通过。安装器 157209784 字节，与 latest.yml 的 SHA-512 一致，未签名。下一步核验 GitHub 三个附件及实际升级。

## 桌面临时任务独立目录与缓存清理（未编号）

用户确认选择清空整个临时目录（含未下载的交付文件），保留对话、原文件和正式项目。desktop/workspace.mjs、preload.cjs、coding.mjs、office/session.mjs、src/workspaceFiles.ts、main.tsx：按任务分配用户数据目录下的 temporary-workspaces，按需落盘；复用导入、文件树、工具与交付审阅。清理前二次确认，停止临时程序、移除临时 Office 暂存并使原目录句柄失效。详见 docs/usage.md。

改前 tests/temporary-workspace.mjs 找不到临时文件栏。改后 npm.cmd run build、npm.cmd run check:deps 和 tests/ 下 temporary-workspace、clear-memory、workspace-restart、desktop-storage、workspace-tasks、workspace-ownership、coding、agent-stop 八个 Node 脚本通过。Electron 隔离测试配置使用模拟模型，验证真实 Markdown 落盘、切换与重载、导入副本、清理取消和确认、目录链接外的原稿保留。本轮未清理用户实际数据，未实测 Office 生成及图片服务。下一步打包后复测安装版。

## 自动授权、Exa、流式预览与计划收尾（未编号）

src/main.tsx、toolAccess.ts、browserTools.ts：默认全部同意，移除模式选择，手动停止共享后同页禁止自动恢复。src/webSearch.ts、Providers.tsx、execution.ts：默认采用 pi-web-access 同款 Exa MCP 搜索，兼容已存联网偏好。计划根据执行进展重新提醒，无进展保留部分答复。src/replyStream.ts、subagent.ts、ReplyActivity.tsx：首段及时刷新，子任务增量预览。同步 docs/usage.md。

改前 tests/web-regression.mjs 复现全部同意仍弹窗。npm.cmd run build、npm.cmd run check:deps 通过。node tests/ 下 web-regression、flow-loop、stream、agent-card、browser-sharing、agent-tree、subagent、agent-delivery、workbench 通过，desktop-storage 改为读取 active-draft 后复测通过，basic-ui 在 Vite preview 通过。源码桌面版 IndexedDB 读取已启用配置，muze gpt-6-luna 真实 SSE 返回 HTTP 200；独立测试调用 requestReply，仅授权搜索，实际调用 Exa 成功并返回 MDN 来源。未做全套回归；部分旧测试依赖已移除的权限选择器，需要迁移。未重新打包。

## 子 Agent 停止确认与验收（未编号）

src/agentWorkspace.ts、src/subagent.ts、src/Providers.tsx、docs/usage.md：同一程序复用停止请求，确认退出再交接；失败或超时 10 秒则阻止本轮后续委派。tests/agent-stop.mjs 修复前复现 B 提前启动，修复后延迟、异常、仍运行、超时、迟到启动、真实本地 Node 子进程六项通过。npm.cmd run build、npm.cmd run check:deps 及 node tests/ 下 agent-stop、subagent、agent-tree、agent-workspace、agent-delivery、context-resources、agent-memory、coding、agent-card 九个 .mjs 脚本通过。日志 .codex/accept-agent/final-results.log。未调用真实供应商，下一步真实模型端到端验证。

## 子 Agent 生命周期第三阶段（未编号）

src/subagent.ts、src/Providers.tsx、src/flow.ts：reviewer 强制 none、不加载供应商自定义提示词及 Skill，完成即关闭。普通角色仍可续用。同步 docs/usage.md、docs/agent-lifecycle.md。tests/subagent.mjs 改前复现 reviewer 返回 ready=true；改后 node tests/subagent.mjs、node tests/agent-tree.mjs、node tests/context-resources.mjs、node tests/agent-workspace.mjs、npm.cmd run build、npm.cmd run check:deps 通过。未实测真实供应商；显式材料、追加指令和可读文件不保证盲评。下一步接入主 Agent 成果验收与证据记录。

## 子 Agent 生命周期第二阶段（未编号）

src/subagent.ts、src/Providers.tsx、src/flow.ts、src/main.tsx：新增 continue_agent、close_agent。同一回复保留一个待命实例，沿用消息、工具记录、工作稿及资源；新任务开始时自动替换。结构化论文任务完成后关闭。同步 docs/usage.md、docs/agent-lifecycle.md。tests/subagent.mjs 改前缺少 ready，改后 node tests/subagent.mjs、node tests/agent-tree.mjs、node tests/agent-workspace.mjs、node tests/agent-delivery.mjs、npm.cmd run build、npm.cmd run check:deps 通过。未验证真实供应商。下一步强制隔离独立评审上下文。

## 子 Agent 生命周期第一阶段（未编号）

src/subagent.ts、src/Providers.tsx、src/flow.ts：仅主 Agent 可委派，每次回复共享一个执行名额，按提交顺序调度，停止后等清理结束再释放。同步 docs/usage.md、docs/agent-lifecycle.md。tests/subagent.mjs 改前复现三个同时运行；改后 node tests/subagent.mjs、node tests/agent-tree.mjs、npm.cmd run check:deps、npm.cmd run build 通过。未实测真实供应商。下一步实现待命、继续和关闭，当前完成即释放。

## 2026-12-18 子任务卡片与右栏详情（未编号）

src/ReplyActivity.tsx、main.tsx、style.css、workbench.css：卡片移出默认折叠的任务过程，右栏复用预览区域。tests/agent-card.mjs 改用 Vite preview 与 Edge 模拟委派，改前卡片隐藏，改后通过；npm.cmd run build、npm.cmd run check:deps、node tests/agent-tree.mjs 通过。已检查三主题截图。下一步补充实际上下文和验收事件，未验证真实供应商。

## 2026-12-18 子 Agent UI 首版卡片（未编号）

src/ReplyActivity.tsx 与 src/style.css 将旧的子 Agent 树改为可折叠执行卡片：显示阶段、状态、耗时、模型、Token、步骤进度、成果数量和停止操作；保留嵌套记录兼容及旧字段。支持窄窗口换行和三种主题。未接入新的生命周期接口、右栏详情或真实验收状态。

npm.cmd run build、npm.cmd run check:deps 通过。新增 tests/agent-card.mjs 的初步脚本未完成验证，未计入通过测试。下一步先在 Vite preview/真实工作台复测卡片，再接右栏详情。

## 2026-12-18 子 Agent 生命周期设计（未编号）

[架构与流程图](agent-lifecycle.md)记录已确认方向：单活动子实例、按需复用、独立评审强制隔离。已回读标题和章节，未验证图形渲染，未改运行逻辑。下一步讨论现有工作台交互。

## 2026-12-16 智能体定时进度汇报（未编号）

src/main.tsx、execution.ts、WorkbenchControls.tsx、ReplyActivity.tsx、workbench.css 和 docs/usage.md 增加每次任务独立的 30 秒状态快照、最新汇报和历史列表。npm.cmd run build、node tests/progress-reports.mjs、node tests/workbench.mjs 通过。Edge 模拟时钟覆盖第 30 和 60 秒、完成、切换任务及手动停止。未重新打包，下次验证 Windows 后台计时。

## 2026-12-16 窄窗口、模型菜单及公式显示（未编号）

0.1.6 已在 KimJong-cun/Quillpath 发布并校验三个附件。以下调整仅在本地。src/main.tsx、workbench.css 在宽度小于 820 CSS 像素时改用单栏切换，宽屏限制侧栏最小宽度，模型菜单复用主题选择器。ReplyMarkdown.tsx 兼容反斜线括号公式。更新 docs/usage.md 和 tests/{basic-ui,providers,reply-math,narrow-ui}.mjs。npm.cmd run build、node tests/reply-math.mjs、node tests/narrow-ui.mjs 及 Vite preview 下 node tests/basic-ui.mjs、node tests/providers.mjs 通过。Edge 截图 release/narrow.png。下次打包后验证 Windows 缩放和真实对话。

## 2026-12-16 PKG-001、PKG-002 安装优化及 GitHub 在线更新（新增需求未编号）

0.1.6 在 electron-builder.yml、scripts/installer.nsh、scripts/release-clean.mjs、scripts/pack-icons.py 启用 ASAR、图标归档、内容检查及滚动进度。desktop/main.mjs、preload.cjs、updater.mjs、src/Updates.tsx、main.tsx、desktopStorage.ts 接入 electron-updater。Python、VBS 和 OCR 清单走解包路径。差分模式内部 7z 强制 normal。release/Quillpath-0.1.6 仅含三个发布文件，未上传，未签名。

npm.cmd run build、npm.cmd run check:deps、node tests/updates.mjs、node tests/release-clean.mjs、node tests/desktop-storage.mjs 通过。使用已有 .package-runtime/runtime 及缓存 Electron 39.8.10 ZIP 调用 electron-builder --win nsis --x64 --publish never。7za 提示内嵌归档后有额外数据，解出 2050 个文件与 win-unpacked 逐一比对一致。node tests/packaged-updates.mjs release/audit016 通过，关闭 OCR 下载，临时目录已清理。下一步验证真实安装进度、耗时、旧版数据保留及签名。KimJong-cun/Quillpath 匿名查询 404，待公开可读后验证差分升级与回退。

## 2026-12-16 英文品牌改名（未编号）

主界面、窗口、提示文案及使用说明改用 Quillpath。入口 Quillpath.cmd，保留原启动脚本兼容既有快捷方式。涉及 index.html、src/main.tsx、Providers.tsx、WebReader.tsx、OfficePagination.tsx、desktop/main.mjs、init-workspace.mjs、office/excel-com.ps1、electron-builder.yml、README.md 和 docs/usage.md。应用 ID、协议、存储键、目录及历史版本记录不变。npm.cmd run build、node tests/workbench.mjs、node tests/desktop-storage.mjs、Vite preview 下 node tests/workspace.mjs 通过。未打包，发布前需验证安装版升级。

## 2026-12-16 UI-001 至 UI-008、IMG-002、AGENT-002 主界面

src/main.tsx、WorkbenchControls.tsx、TaskResults.tsx、workbench.css 调整三栏、输入区、任务分组和成果入口。Providers.tsx、subagent.ts、ReplyActivity.tsx 增加极简白色和运行时子任务控制。Reader.tsx、FilePreview.tsx、ReplyMarkdown.tsx、flow.ts 支持 PDF 双页和工作区引用跳页、图片交互和公式放大复制。保留暖色浅色、暖灰夜间及原有用户选择。用法见 docs/usage.md。

npm.cmd run build、npm.cmd run check:deps、node tests/rail-layout.mjs src --header、node tests/workbench.mjs 通过。Vite preview 下分别执行 node tests/basic-ui.mjs、node tests/providers.mjs、node tests/workspace.mjs 通过。逐项运行 node tests/<名称>.mjs，workspace-output、clipboard-images、desktop-preview、desktop-storage、agent-tree、subagent、flow-loop、flow、auto-context、agent-delivery、paper-delivery、word-approval-restart、reply-math 通过。workspace-output 曾在并行测试时等待目录超时，单独及最终串行复测通过。三种主题的模拟任务截图见 .math-review/workbench-{warm,night,white}.png。下一步实测真实模型给出的 PDF 引用和包含多级书签的长文档。未生成安装包。

## 2026-12-16 AGENT-002 运行中补充、子模型设置及 IMG-002 居中

src/main.tsx、desktopStorage.ts、Providers.tsx、flow.ts 支持按任务保存运行中的文字和图片补充，在主模型下一次请求按序交付。未启动的工具由模型重新判断。供应商可设置子 Agent 默认模型，留空继承，显式委派参数优先。src/FilePreview.tsx 和 style.css 让图片在右栏居中。用法见 docs/usage.md。

npm.cmd run build、npm.cmd run check:deps 通过。Vite preview 下 node tests/providers.mjs 通过。逐项运行 node tests/<名称>.mjs，clipboard-images、subagent、flow、flow-loop、auto-context、agent-tree、stream、usage-total、word-approval-restart、desktop-preview 均通过。覆盖连续追加、默认与显式模型、同批未执行工具及大图居中缩放。使用模拟供应商，下一步验证真实模型的委派决策。

## 2026-12-16 IMG-002 对话图片沿用右侧预览栏

src/ChatImages.tsx、src/main.tsx 和 src/style.css 接入现有 FilePreview，按任务和图片对象复用标签，移除草稿图片时关闭对应标签。见 docs/usage.md。tests/clipboard-images.mjs 改前复现右栏未打开。npm.cmd run build、node tests/clipboard-images.mjs、npm.cmd run check:deps 通过，覆盖收起后打开、同名图切换、发送、移除和重启后预览。下一步可用实际大尺寸截图检查窄栏阅读体验。

## 2026-12-16 大括号和学科公式测试（未编号）

tests/reply-math.mjs 增加 16 个独立公式和 1 个行内集合，node tests/reply-math.mjs 通过。node .math-review/subjects.mjs 使用 Edge 检查 1160 和 320 像素视口，窄屏 4 个公式可局部滚动，无纵向裁切。截图见 .math-review/subjects.png。下一步用真实模型验证流式输出。

## 2026-12-16 统一对话公式（未编号）

src/Providers.tsx 的公共提示词统一要求双美元符号，src/ReplyMarkdown.tsx 关闭单美元符号解析，移除旧格式转换。详见 docs/usage.md。旧消息不迁移。npm.cmd run build 通过。node tests/reply-math.mjs、node tests/auto-context.mjs、node tests/stream.mjs、node tests/clipboard-images.mjs 均通过。开发页面首次加载超时，改用 Vite preview 运行 node tests/providers.mjs 通过，验证模拟请求和两种公式排版。下一步用真实模型检查格式遵循情况和流式未闭合公式的显示。

## 2026-12-15 对话公式渲染（本次需求未编号）

src/ReplyMarkdown.tsx 使用 remark-math、rehype-katex 和 KaTeX 渲染回复，src/replyMath.css 限制长公式滚动范围。依赖见 package.json 和 package-lock.json。node tests/reply-math.mjs、npm.cmd run check:deps、npm.cmd run build 均通过。Edge 验证截图公式和窄屏滚动。下一步在桌面端实测模型流式回复。

## 2026-12-15 阶段五 R05、R06、R10、R11、R12

src/research.ts、paper.ts、Providers.tsx、main.tsx、workspaceFiles.ts、src/aris/paper-write 和 result-to-claim 接入 Crossref 检索、候选方案、引用筛选和推论检查。desktop/experiment.mjs 与 desktop/workspace.mjs 提供内置 CPU 对照实验。用法见[文献调研与实验](usage.md#文献调研与实验)。

npm.cmd run check:deps、npm.cmd run build 通过。逐项运行 node tests/<名称>.mjs，research、research-desktop、paper-delivery、context-resources、agent-tree、agent-workspace、agent-delivery、subagent、auto-context、flow、flow-loop、agent-memory、clear-memory、codex-import、desktop-storage、tool-limit、request-timeout、stream、usage-total、word-approval-restart 均通过。新增测试验证错误 DOI、标题、重复、断网、零结果、缺失基线、比较方向、过度推论与只读拦截。种子 42 首次注入缺失特征，第二次重建成功，逐样本复算 MSE 分别为 1.200499 和 0.012086，与无故障运行一致。

node release/phase5/live.mjs 实际查询 Deep learning，八条 DOI 和题名回查通过。桌面端模型使用模拟响应。尚未验证真实模型写作质量或打包发行。下一步阶段六 R14，先验证进程隔离再开放无人值守实验。

## 2026-12-15 阶段三和四 A08、A09、A10、A15、R01、R02、R07、R09、R04、R03、R08

入口见 [使用说明](usage.md#依据已有材料写论文)。src/resources.ts、Providers.tsx、ProviderSkills.tsx 和 desktop/codex-import.mjs 支持按需加载、回查和卸载。src/paper.ts、src/aris/、desktop/aris/、desktop/research.mjs 实现 ARIS 写作、校验和复审。main.tsx、toolAccess.ts、documents.ts、desktopStorage.ts、workspaceFiles.ts、desktop/preload.cjs 和 desktop/workspace.mjs 连接工作区、版本核对及交付。上游固定到 676f77f，按 MIT 保留许可，适配五个工作流提示，复用原版 evidence_check.py。

npm.cmd run check:deps 和 npm.cmd run build 通过。逐项执行 node tests/<名称>.mjs，context-resources、paper-delivery、agent-tree、agent-workspace、agent-delivery、subagent、auto-context、flow、flow-loop、agent-memory、clear-memory、codex-import、desktop-storage、tool-limit、request-timeout、stream、usage-total、word-approval-restart 通过。providers.mjs 在本地 Vite 预览服务上通过。旧测试已区分系统调度与历史消息，更新 Skill 目录及悬停操作断言。

模拟模型配合真实 Python 校验和 Electron 桌面。两份同名文件中仅指定稿被读取，99 与表中 15 不符被退回，第二轮通过；材料变动阻止交付，三轮拒绝保留未通过状态。未使用真实供应商验证研究质量，未重打安装包。下一步阶段五 R05 文献检索与筛选。

## 2026-12-15 阶段二 A06、A07、A11、A12、A13、A16、A17

在 src/subagent.ts、Providers.tsx、flow.ts、execution.ts、ReplyActivity.tsx、main.tsx、style.css 实现独立计划、分支取消、父子身份、嵌套和总量限制。src/agentWorkspace.ts、toolAccess.ts、officeTools.ts、workspaceFiles.ts、documentComparisons.ts 与 desktop/agent-files.mjs、workspace.mjs、workspace-paths.mjs、preload.cjs 负责副本、版本校验、工具归属和交付。子任务仅在交付文档/ 及其子目录对 Word 和 Markdown 发起稿件审阅。其他副本由主任务用 write_document.source_copy 交付。详见[使用说明](usage.md)和[规划](agent-roadmap.md)。

npm.cmd run check:deps 与 npm.cmd run build 通过。逐项运行 node tests/<名称>.mjs，agent-workspace、agent-tree、agent-delivery、subagent、auto-context、flow、flow-loop、tool-limit、stream、usage-total、request-timeout、browser-sharing、office-ui、word-approval-restart 均通过。此前 agent-delivery 复现中间稿被提前拦截及主任务未能交付副本，两处均已回归。使用模拟模型和本地桌面测试，未验证真实供应商长任务。工作目录隔离不提供进程沙箱，普通文本待审列表未跨重启持久化。

下一步 A08 Skills 渐进加载，先验证初始目录摘要、正文按需加载与禁用过滤。

## 2026-12-15 阶段一 A03、A01、A02、A04、A05、A14

`src/subagent.ts` 实现动态队列、同步等待、单次领取和预算。落地于 `src/Providers.tsx` 的主子请求共享并发、时间及 Token 用量，按委派时刻选择上下文、角色和同供应商模型。`src/flow.ts` 更新调度提示，`src/main.tsx` 将预算信号传入 Word 审批。参见 [使用说明](usage.md) 与 [开发规划](agent-roadmap.md)。

`node tests/subagent.mjs` 首次复现 A 挂起导致 D 等待，修复后混合调度、角色隔离、快照和预算用例通过。依次以 node 执行 tests 下的 auto-context.mjs、flow.mjs、flow-loop.mjs、tool-limit.mjs、request-timeout.mjs、stream.mjs、usage-total.mjs 均通过。`npm.cmd run check:deps` 和 `npm.cmd run build` 通过。`node tests/word-approval-restart.mjs` 初次失败于回复期间的保留按钮断言，按现有 readyForReview 规则改为检查落盘、回复中隐藏及重启后可审阅，复跑通过。

模型请求使用模拟服务，尚未进行真实供应商长任务验证。下一步 A06 独立 Flow 与 A07 工作目录，先做审批归属和副本冲突测试再扩大工具范围。

## 2026-12-15 A01–A18、R01–R15 开发规划

见 [基础 Agent 与 ARIS 开发规划](agent-roadmap.md)。本轮仅更新 docs/agent-roadmap.md 和 docs/handoff.md。已用 python release/plan1215/test.py . 核对 18 项基础能力、15 项科研能力、六阶段、交接链接和 UTF-8。功能验收尚未执行。

下一步从 A03 开始，在 tests/subagent.mjs 复现空闲并发名额未复用，再调整 src/subagent.ts 并回归。

## 2026-12-12 WTM-004、WTM-006 侧栏简化

src/main.tsx、src/style.css、src/taskOwnership.ts：旧版待归属记录转到临时对话，不自动关联目录。移动入口放在「任务操作」内，搜索按需展开，未开项目不显示空文件区。已更新使用说明和设计文档。

已验证 npm.cmd run build、npm.cmd run check:deps，及 tests 下 sidebar、workspace-tasks、workspace-restart、workspace-ownership、desktop-storage、preview-restart 用例。下一步为迁移备份恢复入口与后台队列。

## 2026-12-12 WTM-002 跨重启预览

src/main.tsx 与 src/previewSession.ts 按桌面项目身份保存相对路径、当前标签、阅读位置与缩放。恢复时通过已授权目录重新查找文件，不恢复网页会话或临时附件。不可读路径显示提示；存储不可用时不阻塞聊天。

验证：npm.cmd run build、npm.cmd run check:deps、node tests/preview-restart.mjs、node tests/desktop-preview.mjs、node tests/workspace-restart.mjs、node tests/workspace-tasks.mjs。新增用例从两标签、PDF 第 2 页重启，恢复后移除 PDF 再重启，保留文本标签并提示缺失路径。下一步：迁移备份恢复入口和后台队列。

## 2026-12-12 工作空间与任务管理首轮实施（WTM-001 至 WTM-009）

已实施范围见 [方案与交付边界](workspace-tasks.md) 和 [使用说明](usage.md)。src/main.tsx、src/taskOwnership.ts、src/desktopStorage.ts、src/workspaceFiles.ts、src/style.css 负责归属、草稿与预览现场、审批、任务状态、成果和项目记忆；desktop/workspace.mjs、desktop/preload.cjs 只按原生选择器确认过的目录身份恢复。不明旧任务进入待归属，旧记录及 PDF 备份留在 IndexedDB history。临时对话沿用本地持久化，未迁移实际用户目录。

验证：npm.cmd test（含构建和 9 组回归）、npm.cmd run check:deps、node --experimental-strip-types tests/workspace-ownership.mjs、node tests/workspace-restart.mjs、node tests/workspace-tasks.mjs 通过。tests/document-tools.mjs 显式验证切换后不能沿用临时工作稿；tests/workspace-output.mjs 覆盖切回原项目审批、同路径交付冲突、项目记忆隔离和分支。构建仍有分块体积警告。未生成新安装包。

下一步：补跨重启预览位置、迁移备份恢复入口和后台队列，确认目录重关联和待审副本保留策略。

## 2026-12-12 工作空间与任务管理方案记录（实施前）

已记录[改造方案](workspace-tasks.md)，仅涉及文档。已核对九项验收编号、链接和 UTF-8 回读，未实施或测试运行时功能。下一步确认临时对话留存、目录重关联和待审恢复范围，再编写 P0 归属、切换、隔离与迁移测试。

## v0.1.4 Windows x64 打包

执行 `npm.cmd run package:win` 成功，产物为 `release/EIagent-Setup-0.1.4-x64.exe`，167,416,037 字节，SHA-256 为 `315bb7efffa2550e0a98cc0b93455d2691581c80862a4afc203c2f1407140d94`。包含 IMG-003 与 UI-005 的更新。本次未执行干净系统安装测试，安装程序无代码签名。

## 回复中的思考文字（UI-005）

供应商返回字符串形式的 `reasoning_content` 或 `reasoning` 时，对话在正文上方显示「思考」折叠区。流式响应逐段更新，普通 JSON 响应收到整包后显示。生成时默认展开，结束后可从历史回复重开。相关实现位于 src/replyStream.ts、src/Providers.tsx、src/main.tsx、src/desktopStorage.ts 和 src/style.css。

`node tests/stream.mjs`、`tsc --noEmit` 和 `npm.cmd run check:deps` 已通过。`node tests/providers.mjs` 中的思考文字展开断言已通过，整个脚本随后在第 164 行重新加载页面时超时。后续接入真实供应商时核对其返回字段及流式支持。

先读 [AGENTS.md](../AGENTS.md) 和[项目使用说明](usage.md)，再核对相关源码和测试。[需求与验收](requirements.md)记录了 DOC-001 至 DOC-007 的文档处理方案，以及现有界面和本地存储的验收条件。

## 图片扩展设置与本机导入（IMG-003）

Skills 预览新增「用于图片扩展」。src/ProviderSkills.tsx 与 src/Providers.tsx 将所选 Skill 交给图片扩展，主进程复用凭据过滤后填入草稿，点击「保存图片扩展」后生效。构建、依赖检查和 `node tests/image-tools.mjs` 通过，覆盖跳转、说明填入和凭据过滤。

图片扩展移入设置侧栏。src/ImageExtension.tsx 将本机导入、连接与工具、可展开的 Skill 与参数分组，启用与保存置于底部。desktop/local-image-config.mjs 复用 desktop/codex-import.mjs 的 Skill 扫描并读取 Codex、Claude Code 的用户和工作区配置。desktop/image-extension.mjs 在用户选择并读取工具时才连接，stdio 环境变量由系统加密保存。

已运行 `npm.cmd run build`、`npm.cmd run check:deps`、`node tests/codex-import.mjs` 和 `node tests/image-tools.mjs`。图片回归覆盖 Codex 与 Claude Code 导入、凭据过滤、stdio 环境变量、模拟出图及重启预览。已在本机扫描确认 `muzeai-image` 和 `micu-image` 可发现。真实服务出图待验证，只有命令行入口的 Skill 需要额外 MCP 适配器。

## 工作空间用途与交付路径（WS-001、WS-002）

新工作空间初始显示参考资料和交付文档。桌面导入支持批量选取、拖入文件和逐项指定用途。多份相关交付由 Agent 从首次生成起传入相同的 `delivery_folder`；已交付文件沿原路径续改。入口见 desktop/workspace.mjs、desktop/workspace-paths.mjs 和 src/toolAccess.ts。

验证通过：`npm.cmd test`、`npm.cmd run build`、`npm.cmd run check:deps`，以及最终构建的 desktop-preview、workspace-output 和启用本机 Excel 的 office-ui。覆盖拖放导入、同批文件不同用途、Word 审批保存到子目录、Excel 与 PPT 共用任务目录及交付链接定位。

2026 年 12 月 11 日，执行 npm.cmd run package:win 并输出至 release/clean-x64。打包版 office-ui 启用本机 Excel 后通过。核对安装资源未包含真实测试使用的 API 密钥或测试工作空间。

Windows x64 安装实测（PKG-002）。0.1.1 精简包静默安装耗时 218.3 秒，安装后运行 office-ui 并启用本机 Excel，验证 Excel 和 PPT 审批及同目录交付。静默卸载后安装目录和卸载注册项已清除。测试使用本机 Python 跳过 OCR 下载。

Word 差异审阅的默认 Cambria 字体列表优先使用 Times New Roman 显示英文，并将 SimSun 提前用于中文回退，减少中文衬线正文混入无衬线回退字形。变更保存在 two-pane.patch。DocumentPanel 的 16 项测试及 npm.cmd run build 通过。

## 首次启动空白任务（DATA-001）

2026 年 12 月 10 日，[启动入口](../src/main.tsx)改为在全新配置下显示空白「新任务」、选择工作空间和配置模型入口。未配置模型时发送会打开设置并保留草稿。两份预置 PDF 已移至测试样本目录。[存储迁移](../src/desktopStorage.ts)清除旧版内置示例的正文与附件引用，保留真实记录、草稿、PDF 及审阅关联索引。

[桌面存储回归](../tests/desktop-storage.mjs)验证了干净启动、旧示例迁移、真实附件预览与重启续聊。启用 `EIAGENT_TEST_WORD=1` 的 `npm.cmd test`、`npm.cmd run check:deps`、`node tests/basic-ui.mjs`、`node tests/workspace.mjs` 均通过。源码版用 [EIagent.cmd](../EIagent.cmd) 启动。

## 交付稿续改与审阅颜色（DOC-006、DOC-007）

2026 年 12 月 10 日，[文档保存流程](../src/main.tsx)为内置工具首次交付的文件记录来源。同一任务再次批准时，[桌面工作区](../desktop/workspace.mjs)核对磁盘版本，写回原交付路径，并刷新对话链接和已打开的预览。导入底稿、关联的已有文档和来源未标记的旧交付稿沿用任务副本。

[Word 审阅](../demos/docx-diff/two-pane.patch)按实际提交的决定记录全部接受、部分接受或全部拒绝。对话中的状态随任务保存。打开存档比较时保留最终状态。全部拒绝和放弃建议时保留原版。代码写入与待审文件卡片按批准或拒绝显示绿、红两色。

使用真实 Agent `gpt-6.2-sol` 在隔离工作区从参考资料生成与续改巡检 Word。已核对审阅前无输出、两轮保存和对话标记、文件链接、左栏选中和重启后的磁盘新版及本轮存档。源码版重开 [EIagent.cmd](../EIagent.cmd) 即可使用。

`node tests/workspace-output.mjs` 验证部分接受的内容与标记、全部拒绝、冲突时保留磁盘文件、已有底稿保护和重启后的续改。启用 `EIAGENT_TEST_WORD=1` 的 `npm.cmd test`、`npm.cmd run check:deps` 与 `node tests/office-tools.mjs` 通过。Word 补丁在干净上游工作树中通过应用检查。

## 对话中的交付文件预览链接（UI-008）

[工作区文件树](../src/WorkspaceTree.tsx)随对话链接展开祖先目录，在目标行加载后定位。视口外或被固定标题遮挡的目标会滚到左栏可见区域中部，接近列表边界时滚到可达位置。点击文件也会打开右侧预览。[样式](../src/style.css)在暖色与夜间模式下用底色、加粗文字和陶土色图标标记当前项，并让待审文件改动栏与输入框等宽、对齐，在长列表时限制高度。[桌面用例](../tests/workspace-output.mjs)覆盖自动打开左栏、多级目录、长目录滚动、标题遮挡或手动折叠后的重复定位、跨文件切换高亮，以及宽窄窗口中待审栏对齐与按钮可见性。重开 [EIagent.cmd](../EIagent.cmd) 即可使用。

2026 年 12 月 10 日，`npm.cmd test` 与 `npm.cmd run check:deps` 通过，暖色和夜间模式的选中效果已通过桌面截图检查。

[路径识别](../src/replyWorkspacePaths.ts)按当前桌面工作区核对回复中的本机路径。绝对文件夹路径下自动列出该目录的文件，点击文件名打开右侧预览。新回复记录生成时的工作区。旧回复可以用指向当前工作区的有效绝对路径确定归属，再识别同一条回复里的简写路径。重开 [EIagent.cmd](../EIagent.cmd) 后原对话即可显示链接。

[工作区工具](../src/toolAccess.ts)将成功列出或读取的已有工作区文件接入回复预览，并要求回答文件位置时逐篇给出相对路径链接。[桌面用例](../tests/workspace-output.mjs)覆盖六个带空格的 DOCX 文件名、纯文本目录路径、键盘展开、重启后的旧回复和其他工作区同名文件。`npm.cmd test` 与 `npm.cmd run check:deps` 已通过。另在隔离桌面会话中按反馈截图构造历史消息，对「电网6篇」中的六份真实 Word 逐篇打开并检查了预览。

[回复 Markdown](../src/ReplyMarkdown.tsx)依据任务中已登记的工作区路径显示文件链接，支持文件名、相对路径、内联代码及 Markdown 链接。路径记录随对话保存。点击后复用工作区文件树的右栏预览入口。切换到其他工作区或文件移动后会显示提示。同名文件优先匹配本条回复的文件记录，其余无法消歧的名称需使用完整相对路径。

Word、Markdown 及 Office 待审稿在保留写盘后登记，文本代码和配图在写入后登记。程序已生成的标准文档及 `output_files` 声明并查到的其他输出也可从回复预览。[工作区回归](../tests/workspace-output.mjs)覆盖代码键盘打开、CSV 链接、中文 Word 写盘前后、重启、同名工作区和删除行为。`npm.cmd test`、`npm.cmd run check:deps` 及 `node tests/office-ui.mjs` 已通过。后续安装包由当前源码重新构建。

## 新工作区文档保存与目录分类（WS-004、DOC-007、OFFICE-003、IMG-001）

旧版在新工作区保留新建 DOCX 后只保存任务工作稿，独立的 [Electron 回归](../tests/workspace-output.mjs)在读取 `交付文档/新建.docx` 时得到 `ENOENT`。修复后，[文档工具](../src/toolAccess.ts)记录待审交付路径，[桌面工作区](../desktop/workspace.mjs)在保留后将最终内容保存到绑定的工作区。保留前和撤销后没有最终文件，同名冲突保留磁盘已有文件。保留成功后，回复卡片和左侧文件树显示交付稿路径。

Agent 按用途优先查询 `参考资料/`、`代码/` 和 `交付文档/`。标准工作区的文本写入以及程序声明的新交付稿检查创建路径。已有项目保留原目录兼容性。PowerPoint 和 Excel 待审副本保留到 `交付文档/`，新生成的配图保存到 `交付文档/图片/`。工作区文件查找路径和保存时点见[项目使用说明](usage.md)。

`npm.cmd test` 和 `npm.cmd run check:deps` 已通过。新工作区回归核对了中文正文、审批状态和相对路径、文件树、撤销、只读、切换工作区、同名保护、参考资料优先查阅与代码写入。`node tests/office-tools.mjs` 和 `node tests/office-ui.mjs` 覆盖 PowerPoint 的生成、同名保护、逐页预览和保存，Excel 专项环境开关未启用。后续制作安装包时由源码重新构建。

## GitHub 仓库使用说明（PKG-001、DOC-004）

[仓库首页 README](../README.md)说明 Windows x64 安装包下载、首次联网安装 OCR、模型供应商配置及源码启动。已按 UTF-8 回读 README，核对 6 个仓库内链接与构建命令，并用 GitHub API 确认 `v0.1.1` 已正式发布且安装包可下载。后续版本沿用最新正式版的下载入口。

## 首次联网安装 OCR（DOC-004、PKG-001）

[Windows 打包准备](../scripts/prepare-win-runtime.ps1)保留 Office 所需的嵌入式 Python 和 pip。[OCR 扩展](../desktop/ocr-extension.mjs)首次启动时后台下载识别依赖和模型，准备完成后才把扩展移到用户数据目录中的正式位置。[PDF 工具栏](../src/Reader.tsx)显示安装阶段和失败重试，完成后自动启用「转为 Word」。

构建、依赖检查、桌面预览及扩展状态测试通过。使用打包版和空用户数据目录验证了断网失败、恢复联网后重试、下载模型和两页中文扫描 PDF 导出，核对了可编辑表格及原文件字节。NSIS 安装包已生成在 `release/EIagent-Setup-0.1.0-x64.exe`，体积由 530,404,402 字节降为 273,739,652 字节。下一步可在独立 Windows 环境走一遍安装向导。

GitHub 更新使用 `v0.1.1`。[应用清单](../package.json)、[依赖锁定文件](../package-lock.json)和[使用说明](usage.md)已同步版本号。`npm.cmd run package:win` 生成 `release/EIagent-Setup-0.1.1-x64.exe`，大小为 273,739,621 字节，SHA-256 为 `51dbdb047434dd2b911b651682fa08d42bccf659722c57aad5172de6a9614f61`。实测 `npm.cmd run check:deps`、OCR 扩展、桌面存储、预览、浏览器共享、文档工具及 Word 审阅恢复通过。发布附件使用 Release 草稿。按 PKG-001，正式发布前需在干净的 Windows 环境验证安装、启动、DOCX 审阅和导出。

## 文档和代码审阅标记（DOC-006）

DOC-006 打开对话中的文档对比后自动标记「已查看」。Word 段落决定同步到[对应卡片](../src/main.tsx)，全部接受为绿、部分处理为黄、全部拒绝为红。审阅决定随任务保存，由 [Word 审阅](../src/DocumentReview.tsx)重新载入。构建和桌面文档回归通过，验证了全部接受标记及重开后的恢复。重启源码版即可查看。

文档应用或放弃后在原回复显示「已审阅」及处理结果。授权文本、Office 待审副本的保留或撤销，以及逐次确认的工作区代码写入，按发起工具的回复保存处理结果。自动写入没有用户审阅标记。构建、授权文本回归及桌面文档回归通过，验证了文档应用、代码写入确认及代码标记的重启恢复。

## Anthropic 风格的暖色界面（UI-005、UI-007）

UI-007 按反馈略微降低夜间 Word 审阅窗外框、工具栏和侧栏的陶土色饱和度。样式位于 [工作台](../src/style.css)和 [Word 审阅补丁](../demos/docx-diff/two-pane.patch)。构建及桌面文档回归通过，验证了工具栏、高亮深色文字和白色纸面。补丁的 CSS 部分通过反向应用检查。下一步是在桌面端确认色调。

UI-007 按反馈降低夜间模式的棕调，工作台和 Word 审阅改用略偏冷的中性灰，陶土色保留给主要操作。构建、基础界面和桌面预览回归通过，PDF 白纸及 Word 原色保持。

UI-007 增加浅棕灰底板和陶土色控件的暖灰夜间模式，可在通用设置切换，选择随重启恢复。夜间配色应用到工作台、设置和内嵌 Word 审阅工具栏，PDF 与 Word 文档保持白纸及原有文字颜色。构建、基础界面、启用 Word 的桌面预览和常规文档审阅回归通过。

2026 年 12 月 10 日，参考 Awesome Design MD 的 Anthropic 条目调整[工作台](../src/style.css)、设置、菜单、预览工具栏、图片扩展和[内嵌 Word 审阅](../demos/docx-diff/two-pane.patch)。按用户确认，暖色是唯一的浅色外观。旧色调偏好不再参与渲染，PDF 和 Word 预览保留文档原色。

按反馈加暖背景、侧栏和预览底板，主操作使用陶土色，并加大对话标题、采用燕麦色圆角预览标签。内嵌 Word 审阅同步配色。本轮通过构建、基础界面和桌面文件预览回归，查看了工作台和设置截图。

UI-001、UI-002 三栏改为与窗口同底色的工作空间侧栏、独立圆角对话面板和独立圆角预览面板。拖拽手柄在栏间留缝内显示，窄窗口缩小留缝和圆角。构建、基础界面及桌面网页共享回归通过，检查了 1440 × 900 和 480 × 660 的三栏截图。

`npm.cmd run build`、`node tests/basic-ui.mjs`、`node tests/browser-sharing.mjs`、`node tests/image-tools.mjs` 和启用 `EIAGENT_TEST_WORD=1` 的 `node tests/desktop-preview.mjs` 通过。检查了桌面与窄屏工作台，以及 Word 双栏审阅截图。源码桌面版可退出后通过 [EIagent.cmd](../EIagent.cmd) 重开。

## 文档迭代对比和上下文圆环（DOC-006、AGENT-003）

DOC-006 修复长对话中文档卡片撑出窗口底部空白的问题。将隐藏目录文字的定位限制在[卡片内部](../src/style.css)。构建与桌面文档回归通过，验证长对话不会产生外层滚动。重启源码版即可查看。

DOC-006 将对话里的文档对比入口改为紧凑卡片，按对话栏宽度并排或换行，悬停可查看完整路径。修改见 [卡片渲染](../src/main.tsx)和 [样式](../src/style.css)。构建及 [桌面文档回归](../tests/document-tools.mjs)通过，验证了两种栏宽的排列和现有对比入口。重启源码桌面版即可查看。

2026 年 12 月 10 日，[工作台](../src/main.tsx)通过[文档快照](../src/documentComparisons.ts)为工作区脚本修改的 Word、Markdown 和 PDF 保存原稿及改良稿。覆盖文件从写入前的快照取原稿，另存或导出用工具参数里的路径配对，亦可使用本轮唯一读取的同格式文档。缺原稿时，模型通过程序状态工具补报路径。长时间运行的程序按声明的输出路径读取结果。对比随任务保存，旧任务可以在[文档迭代](../src/DocumentIteration.tsx)手动选择两份文件。工作稿建议继续用原审批流程，处理后的回复保留本轮对比。

[供应商设置](../src/Providers.tsx)按模型保存上下文窗口。所有模型统一默认 500,000 token，手动设置优先，清空后恢复默认值。[输入区圆环](../src/ContextUsage.tsx)显示下一次输入的估算用量，并呈现供应商回传的上一轮总量。圆环和 `/compact` 可请求摘要，后续发送用摘要替换已压缩的历史。上下文窗口用于估算，实际请求容量由供应商决定。

[桌面文档回归](../tests/document-tools.mjs)覆盖后台脚本另存、覆盖、漏报补配对、Word/PDF 双栏预览、已放弃建议，以及手动补选后磁盘原稿变动时的重启回看。[供应商回归](../tests/providers.mjs)覆盖默认值、模型级覆盖、压缩失败后重试、保留草稿、圆环和 `/compact`。启用 `EIAGENT_TEST_WORD=1` 的 `npm.cmd test`、`node tests/providers.mjs`、`node tests/basic-ui.mjs` 和 `npm.cmd run check:deps` 均通过。查看了实际 Word 双栏和窄栏圆环截图。源码版退出后用 [EIagent.cmd](../EIagent.cmd) 重开可加载构建，现有安装包沿用原版本。

DOC-006 首次生成 Word 的对比已修复。[内置文档工具](../src/documents.ts)沿用建议中的空白底稿，审阅结束时由[工作台](../src/main.tsx)保存前后两份文件。[脚本对比](../src/documentComparisons.ts)为标记为新建的 `.docx` 复用空白 Word 生成逻辑。`npm.cmd run build`、`npm.cmd run check:deps` 和启用 `EIAGENT_TEST_WORD=1` 的 `node tests/document-tools.mjs` 通过。回归验证脚本生成和内置工具新建两条路径的回复入口、双栏对比和重启回看。源码版退出后用 [EIagent.cmd](../EIagent.cmd) 重开。

AGENT-003 默认值修正移除了模型列表 `context_length` 对窗口估算的影响。`node tests/providers.mjs` 先复现手动填写模型 ID 时窗口显示「未知」，修正后通过，覆盖模型列表加载、旧配置重载、模型级覆盖和清空恢复。`npm.cmd run build` 通过。重新运行 [EIagent.cmd](../EIagent.cmd) 可加载源码构建。

AGENT-003 参考本机 VS Code Codex 扩展 `26.1201.41126` 的设置，移除「历史上下文（字符）」和按字符截断的逻辑。同一任务沿用前文或压缩摘要，旧配置中的字符上限停止生效。`node tests/providers.mjs` 验证设置中没有旧字段、旧上限为 `0` 的配置仍传入上一轮问答，以及压缩行为。`node tests/basic-ui.mjs`、`npm.cmd run build` 和 `npm.cmd run check:deps` 均通过。重新运行 [EIagent.cmd](../EIagent.cmd) 可加载源码构建。

## Agent 连续工具调用（AGENT-002）

2026 年 12 月 10 日，[模型工具循环](../src/Providers.tsx)取消单条回复最多 8 批的限制。每批执行完后继续将结果交回模型，直到模型返回答复、用户停止或模型请求失败。每批 16 个工具的校验、单次模型请求的 90 秒超时及 Word 审批恢复沿用现有实现。当前仍通过供应商的 Chat Completions 接口传递历史，尚未接入同轮自动上下文压缩。

[Electron 回归](../tests/word-approval-restart.mjs)使用本机模拟模型。旧版在第 8 批复现上限错误。改动后验证 20 批结果全部回传、最终答复正常显示，并在另一轮第 20 批结果回传后点击停止，确认执行中断。设置 `EIAGENT_TEST_WORD=1` 后运行 `npm.cmd test` 通过，`npm.cmd run check:deps` 通过。源码桌面版退出后用 `EIagent.cmd` 重开可加载本次构建，已发布的安装版需重新打包。

## Windows 完整依赖安装包（PKG-002）

以下为 12 月 10 日的旧包记录。12 月 11 日的精简包已移除 Pi for Excel，安装包内的 Office 运行目录只含 PPT Master 和 Python。旧方案将可分发的 OCR、PPT Master 和 Pi for Excel 运行依赖随 Windows x64 安装包交付。[打包命令](../package.json)通过[运行环境准备脚本](../scripts/prepare-win-runtime.ps1)把嵌入式 Python 3.13、OCR 轮子依赖和六项模型、PPT Master 官方 Skill 目录、Pi 编译产物和加载项运行依赖交给 [electron-builder](../electron-builder.yml)。Vite 编译进前端产物的库列为构建依赖。使用者无需自行安装 Node.js、Python 或 Git 来使用这些包内功能。

桌面版通过[运行环境路径](../desktop/runtime-paths.mjs)使用安装包内资源。PPT 内容生成和 OCR 转换使用嵌入式 Python。Excel 使用本机 Excel 和 Office.js，证书仅在目标电脑上经用户确认后生成。Word 精确分页和 PPT 分页预览分别使用本机 Word 和 PowerPoint。

启用 `EIAGENT_TEST_WORD=1` 的 `npm.cmd test` 与 `npm.cmd run check:deps` 通过。打包应用在清除 Node.js、Python 及 Office 外部运行环境路径后，通过了[中文 PDF 转 Word](../tests/pdf-to-word.mjs)、[Office 桌面工具](../tests/office-ui.mjs)、[浏览器](../tests/browser-sharing.mjs)和 [Word 审批恢复](../tests/word-approval-restart.mjs)验证。OCR 使用空缓存和包内模型，Office 用本机 Excel 验证公式计算、用 PowerPoint 验证预览。

实际 NSIS 安装与卸载均成功，安装目录含中文和空格。首次安装版 OCR 验证发现 Paddle 原生推理无法读取含中文的绝对模型路径。[OCR 调用](../desktop/pdf-to-word.mjs)改为以包内模型目录为子进程工作目录，并传入相对模型路径。使用指向打包应用的中文目录联接再次运行 `node tests/pdf-to-word.mjs`（`EIAGENT_TEST_OCR=1`，`EIAGENT_TEST_EXECUTABLE` 指向该目录），转换成功，耗时 17.2 秒。

中文目录下的 `node tests/office-ui.mjs`、`node tests/browser-sharing.mjs`、`node tests/word-approval-restart.mjs` 同样通过。修复后的打包目录使用 `electron-builder --win nsis --x64 --publish never --prepackaged release/win-unpacked` 重新生成 `release/EIagent-Setup-0.1.0-x64.exe`，退出码为 0，文件大小为 530,404,402 字节（约 506 MiB），SHA-512 与发布元数据一致。应用展开后约 1.75 GiB，包含 77,512 个文件。最终修订包尚未再次执行完整的 NSIS 安装卸载，干净 Windows 虚拟机与首次 Excel 证书信任流程也尚未验证。安装程序未签名。

2026 年 12 月 10 日，将完整安装包发布到 [GitHub v0.1.0 Release](https://github.com/KimJong-cun/EI-agent/releases/tag/v0.1.0)。GitHub API 确认安装包大小为 530,404,402 字节，SHA-256 与本地安装包一致，发布状态为正式版本。安装包包含本地尚未提交的改动，Release 源代码归档对应发布时的远程 main 提交 `6d6903d`，该差异已注明于发布说明。

## 网页缩放与审批（WEB-003）

[网页预览](../src/WebReader.tsx)用 Electron 页面缩放适配预览栏宽度，工具栏可选固定比例。共享时显示彩色描边。[桌面入口](../desktop/main.mjs)为每次公开搜索创建独立会话。[工作台](../src/main.tsx)只对预期的 Bing 结果页自动开启共享，其他网页继续走共享审批。[工具策略](../src/toolAccess.ts)自动放行搜索、读取已共享网页和滚动，填写、点击及共享已有标签需要确认。

参考 [VS Code 浏览器工具](https://code.visualstudio.com/docs/agents/run/browser-tools)的独立会话和已有页面授权，以及 [OpenCode 权限](https://opencode.ai/docs/permissions/)和 [Claude Code 权限](https://code.claude.com/docs/en/permissions)按动作区分自动放行与人工确认的规则。相关 GitHub 项目分别为 [microsoft/vscode](https://github.com/microsoft/vscode)、[anomalyco/opencode](https://github.com/anomalyco/opencode)和 [anthropics/claude-code](https://github.com/anthropics/claude-code)。

2026 年 12 月 9 日，`npm.cmd run build`、`node tests/browser-sharing.mjs`、`npm.cmd run check:deps` 和启用 `EIAGENT_TEST_WORD=1` 的 `npm.cmd test` 通过。桌面回归检查了自动与手动缩放、共享描边、独立 Cookie、跳转授权、拒绝点击、只读模式和撤回。另用本地模拟模型打开并读取了真实 Bing 搜索结果，期间没有审批卡。重开桌面版可使用。

2026 年 12 月 10 日，[工作台](../src/main.tsx)和[网页预览](../src/WebReader.tsx)将搜索等待和网页审批绑定到当前预览状态。离开搜索页或加载失败会立即结束该次工具调用。撤回共享或离开已共享标签会取消原页面的待确认操作。[桌面回归](../tests/browser-sharing.mjs)增加慢搜索、加载失败、审批期间撤回与切标签、切回后恢复手动缩放，以及窄栏缩放入口检查。启用 `EIAGENT_TEST_WORD=1` 的 `npm.cmd test` 和 `npm.cmd run check:deps` 均通过。查看了实际 Electron 共享描边截图。本轮网页与模型响应使用本地模拟。重开桌面版可使用。

## 联网方式与界面色调（WEB-002）

[通用设置](../src/Providers.tsx)提供联网方式和浅色、暖色切换。[工作台](../src/main.tsx)在本机保存两项偏好。默认搜索由[工具策略](../src/toolAccess.ts)打开内置浏览器中的 Bing 结果页，共享方式见 WEB-003。原生搜索调用当前供应商的 Responses `web_search`，并把摘要与来源交回本轮工具循环。供应商兼容性错误记入执行记录。

2026 年 12 月 9 日，`node tests/browser-sharing.mjs`、`node tests/basic-ui.mjs`、`npm.cmd run check:deps` 和启用 `EIAGENT_TEST_WORD=1` 的 `npm.cmd test` 通过。回归覆盖两种搜索路径、撤回权限、供应商不支持时的错误、重启恢复偏好与窄窗口设置，搜索请求使用本地模拟。重开桌面版可在「设置 → 通用」调整。

## 内置浏览器共享（WEB-001）

[网页预览](../src/WebReader.tsx)复用桌面版网页标签，用户可以从工具栏主动共享，也可以在对话中同意 Agent 的共享请求。共享限于当前任务、当前标签和同源网页。切换标签、任务、关闭预览栏或跨站跳转时撤回共享。预览栏开启时，切换标签保留原网页状态。

[桌面浏览器工具](../desktop/browser.mjs)只连接工作台的网页实例，在隔离环境中读取页面文字和元素，并按引用执行点击、填入或滚动。[工具策略](../src/toolAccess.ts)把请求共享、读取及操作接入原有的权限、审批与执行记录。「只读」保留网页读取。网页读取结果发送给该轮请求的模型供应商。

2026 年 12 月 9 日，`node tests/browser-sharing.mjs`、`npm.cmd run check:deps` 和启用 `EIAGENT_TEST_WORD=1` 的 `npm.cmd test` 通过。回归使用本地网页及模拟供应商，覆盖拒绝、授权、实时填入和点击、滚动、只读、撤回、跨站、任务和标签切换，以及暖色窄栏。重启桌面版即可使用。

## 工作台滚动条与文档原色（UI-007）

UI-002 的空预览启动按需加载 PDF 解析库。[预览](../src/Reader.tsx)和[正文读取](../src/fileReading.ts)首次使用 PDF 时加载同一模块。主脚本由 1,033.61 kB 降至 699.41 kB。构建、依赖检查、基础界面、桌面预览和桌面文档回归通过。重启源码版即可加载构建。

UI-002 启动时右侧预览为空，示例 PDF 可从左侧文件栏或对话附件手动打开。修改见 [工作台](../src/main.tsx)。构建、桌面预览、基础界面和工作空间回归通过。重启源码版即可查看。

[共享滚动条样式](../src/scrollbars.css)为工作台和 [Word 快速预览](../src/FilePreview.tsx)提供窄滑块和透明轨道，有内容溢出时显示。高对比度模式使用系统滚动条。[工作台样式](../src/style.css)移除了文档染色，[阅读组件](../src/Reader.tsx)复用 PDF 与 PPT 的纸面样式，并在滚动只更新页码时复用页面节点。

2026 年 12 月 9 日，`node tests/basic-ui.mjs`、`node tests/workspace.mjs`、`node tests/office-ui.mjs`、`npm.cmd run check:deps` 和启用 `EIAGENT_TEST_WORD=1` 的 `npm.cmd test` 通过。检查了浅色和暖色窄栏、滚轮和拖动、PDF 白色纸面，以及 Word 快速预览中的原始字体颜色。

清理了 `.codex` 中 6 份旧测试日志、本轮临时日志和截图，并关闭本轮验证用的 Vite 进程。

## 回复代码块复制（UI-006）

[回复渲染](../src/ReplyMarkdown.tsx)在每个代码块上方添加独立的复制入口，保留代码缩进和空行。按钮原位短暂显示「已复制」。整条回复的 Markdown 复制复用同一剪贴板实现。

2026 年 12 月 9 日，`node tests/basic-ui.mjs`、`npm.cmd test` 和 `npm.cmd run check:deps` 通过。检查了两段代码的剪贴板内容、键盘触发、提示恢复和暖色窄栏。

## 对话输入区（UI-005）

[对话输入区](../src/main.tsx)将编辑区放在附件、权限和模型工具上方。[样式](../src/style.css)用外框显示输入焦点，工具按栏宽换行并在右侧固定发送。供应商名称显示在[模型控件](../src/Providers.tsx)的悬停提示中。「历史上限」保留按字符限制历史消息的设置。

2026 年 12 月 9 日，运行 `node tests/basic-ui.mjs`、`node tests/providers.mjs` 和 `npm.cmd run check:deps`。验证了输入焦点、窄栏换行、发送、权限选择和模型参数保存。

## PowerPoint 预览（OFFICE-004）

[桌面导出](../desktop/office/preview-ppt.mjs)使用本机 PowerPoint 从临时只读副本生成静态 PDF，完成后清理临时文件。转换串行执行，文件监听重复请求相同内容时共享本次导出。[阅读组件](../src/Reader.tsx)复用页面绘制与缩放，在演示模式下逐页显示并提供原始 `.pptx` 下载。[工作台](../src/main.tsx)从项目文件及待审区打开演示。待审稿按工作区与任务校验，保留、撤销或删除任务后关闭相应标签。

当前预览覆盖 Windows 桌面版的静态 `.pptx`，需要本机 Microsoft PowerPoint。2026 年 12 月 9 日，运行 `node tests/office-ui.mjs` 和 `node tests/office-tools.mjs`，验证五页中文演示的待审与工作区预览、缩放、暖色窄栏、权限隔离和原文件字节。

设置 `EIAGENT_TEST_WORD=1` 后运行 `npm.cmd test`，完整回归通过，包含损坏 PPTX、Word 分页和常规 PDF 预览。既有桌面剪贴板断言中途出现空值，最终完整重跑通过。

## Excel 和 PowerPoint（OFFICE-001 至 OFFICE-003）

[Office 工具声明](../src/officeTools.ts)接入现有工具循环和执行记录。[桌面会话](../desktop/office/session.mjs)按工作区及任务隔离副本。Excel 通过 desktop/office/excel-com.ps1 调用本机桌面 Excel，执行概览、区域读取、单元格写入和公式填充。含宏、外部连接、嵌入对象或加载项的工作簿需另存普通 XLSX。PPT Master 使用 Quick Generate 检查和导出新演示，已有演示走原生往返流程。双方复用对话区的审批与「待审文件改动」，在用户保留后另存，冲突时保留磁盘原文件。

[安装脚本](../scripts/install-office-tools.ps1)准备 PPT Master 运行环境。源码版默认查项目内 `.office-runtime/`，也可由 `EIAGENT_OFFICE_RUNTIME` 指定外置运行目录。精简版 Windows x64 安装包内嵌 PPT Master。关闭应用会收尾本次 Office 副本，待审 Office 文件应在关闭前保留，历史执行记录仍按会话存储。

2026 年 12 月 11 日，启用 EIAGENT_TEST_EXCEL 后，office-tools 和打包版 office-ui 测试均通过，覆盖公式回读、待审副本、布尔和零值摘要、审批交付以及对话链接定位文件。

2026 年 12 月 9 日，运行 `npm.cmd test`、`npm.cmd run check:deps`、`$env:EIAGENT_TEST_EXCEL='1'; node tests/office-tools.mjs` 和 `$env:EIAGENT_TEST_EXCEL='1'; node tests/office-ui.mjs`。使用本机 Excel 验证读取原始实验数据、公式保存和计算值回读，使用 PPT Master 验证关联汇报的 5 页原生文字及指定页修改。桌面版用本机模拟供应商验证工具声明、只读、审批、待审摘要、保留另存及执行记录。开发证书和两项上游运行环境已通过安装脚本复验。

## Agent 执行记录（AGENT-001）

[工具循环](../src/Providers.tsx)按模型轮次和批次位置记录每次调用。每次重试追加一次尝试，Word 审批恢复则更新原来的调用。[记录类型](../src/execution.ts)保存工具、状态、时间和简要失败原因。[回复面板](../src/ReplyActivity.tsx)在当前回复中显示记录，兼容旧消息的阶段文字。

[对话存储](../src/desktopStorage.ts)通过 IndexedDB 保存执行记录，重启时将未结束的回复标为中断。需要审批的 Word 调用由已有 LangGraph 检查点恢复。待审稿、审批消费标记和工具成功状态在同一次对话事务中保存。

2026 年 12 月 9 日，设置 `EIAGENT_TEST_WORD=1` 后运行 `npm.cmd test` 通过，`npm.cmd run check:deps` 与 `node tests/basic-ui.mjs` 通过。已查看浅色和暖色窄栏的实际执行记录。后续可通过 [桌面重启用例](../tests/word-approval-restart.mjs)复验工具状态、历史重试及审批恢复。

## Word 审批断点恢复（DOC-005）

已在 [package.json](../package.json) 和锁文件中安装 LangGraph.js 1.7.7 与 SQLite 检查点包 1.1.1。Windows x64 源码环境可在安装依赖后运行 `node node_modules/electron-builder/cli.js install-app-deps --platform win32 --arch x64`，为当前 Electron 准备 SQLite 原生模块。

桌面进程通过 [word-approval.mjs](../desktop/word-approval.mjs) 把任务 ID 用作 LangGraph 的 `thread_id`，将 Word 建议的待审批调用及本轮工具上下文存入应用数据目录的 `word-approvals.sqlite`。审批节点通过 `interrupt()` 暂停，通过 `Command` 接收决定。[模型工具循环](../src/Providers.tsx)从该调用继续，[工作台](../src/main.tsx)复用审批卡并校验当前权限、供应商、工作区和稿件状态。待审稿与审批消费标记在同一次 IndexedDB 保存中提交，提交后清理检查点。此阶段的恢复范围是需要审批的 Word 建议。

2026 年 12 月 9 日，[重启回归](../tests/word-approval-restart.mjs)在源码桌面版及 Electron Builder 生成的 Windows x64 解包程序上通过。用本机模拟供应商验证了恢复原审批参数、批准后只产生一份待审稿、批准已保存但页面尚未生成时继续执行、拒绝、切换到只读和磁盘原稿变更。设置 `EIAGENT_TEST_WORD=1` 后运行 `npm.cmd test` 通过，`npm.cmd run check:deps` 通过。

## 工作台外观

DATA-002 的设置加入独立 [Skills 页面](../src/ProviderSkills.tsx)。本机 Skill 可搜索、预览、按供应商启停，保存时把 Skill 文本和自定义提示词分别存储，对话请求时组合。已启用的 Skill 文件移除后，也能从设置中看见并停用。旧版直接追加的正文仍由用户在提示词里管理。已启用 Skill 纳入供应商备份。

UI-001、UI-002 的工作台使用直线分栏、浅色和暖色实底、小圆角控件。侧栏以行式导航展示任务，预览与对话工具栏减少描边。设置改为左侧栏目导航、右侧内容与固定底栏。重新打开桌面版后可从「设置 → Skills」使用。

通过 `npm.cmd test`、`npm.cmd run check:deps`、`node tests/basic-ui.mjs`、`node tests/providers.mjs` 和 `node tests/codex-import.mjs`。桌面回归使用模拟模型验证搜索、预览、多选、重载恢复和停用后请求内容。已查看浅色、暖色以及窄窗口的实际界面。

`src/main.tsx` 和 `src/style.css` 恢复实色界面，外观只保留浅色和暖色，旧深色配置启动时回退到浅色。暖色降低了工作台和设置的亮度与饱和度。基础界面回归通过，已查看暖色工作台和设置截图。

## 文档审阅浮窗（DOC-002）

2026 年 12 月 9 日，用户取消 Word 的固定前置自检。DOCX 内容核对和实际分页检查按当次任务要求执行。

内嵌 Word 审阅从宿主接收浅色或暖色外观，选区按钮、修改弹窗和工具栏用实色，暖色纸面和差异高亮使用低饱和配色。嵌入版由工作台统一切换主题，独立 docx-diff 演示保留自己的主题设置。源码已同步到 `two-pane.patch`。

Word 差异审阅支持在原稿或 AI 改良稿的同一段内选中文字，通过「让 AI 修改」提交指令。嵌入审阅页在 `demos/docx-diff/source/src/App.tsx` 获取选区，经 `src/DocumentReview.tsx` 的同源消息传给任务对话。`src/main.tsx` 和 `src/toolAccess.ts` 将文档工具限制在该建议的选中片段，生成的新改良稿仍与原稿比较。工具审批留在任务对话，拒绝或生成失败时保留旧建议。桌面回归使用模拟模型验证了选区提交、拒绝后重试、删除和草稿保留。后续可用真实论文检查复杂版式中可精确编辑的选区。

同步滚动会在段落内容或版面变化后重新测量位置，两栏可滚动范围不同也能对齐顶部和底部，横向滚动不会触发纵向联动。Word 改动列表可拖动左侧分隔条调宽，浮窗可从标题栏最大化并恢复之前的尺寸。构建、依赖检查、scrollSync 单测和启用 Word 分页的桌面回归通过。

Word 双栏可拖动中间分隔条调整宽度，支持方向键及双击恢复等宽。浮窗右下角增加常显缩放手柄并支持双击恢复默认尺寸。相关样式和审阅源码已同步到 [docx-diff 补丁](../demos/docx-diff/two-pane.patch)。构建、依赖检查和启用 Word 分页的桌面回归通过，验证了鼠标拖动、键盘调宽、窗口限位和双击复位，并查看了拖动后的实际界面。

移除 [文档迭代](../src/DocumentIteration.tsx) 的底部编辑区。新建、修改和工具审批统一在[任务对话](../src/main.tsx)处理。「返回任务对话」会聚焦消息输入框。浮窗正文占满可用高度，收紧 Word 工具栏并突出「应用建议」。内嵌样式已同步到 [docx-diff 补丁](../demos/docx-diff/two-pane.patch)。

`npm.cmd run build`、`npm.cmd run check:deps` 和启用 `EIAGENT_TEST_WORD=1` 的 `node tests/document-tools.mjs` 通过。回归覆盖返回对话后聚焦、保留对话草稿、发送新建请求并授权，以及文档审阅、分页预览和导出。使用回归样稿查看了默认和缩小后的浮窗。

## 项目清理

2026 年 12 月 9 日，清理 48 个日志、6 张演示截图及两个独立演示构建目录，释放约 33.78 MiB。Word 审阅构建源码、分页和文本审阅运行时依赖仍在。执行 `npm.cmd run check:deps` 通过。

## PDF 转 Word

DOC-004 在 [PDF 预览](../src/Reader.tsx)加入「转为 Word」。[桌面转换入口](../desktop/pdf-to-word.mjs)调用本机 [PaddleOCR 脚本](../desktop/pdf-to-word.py)，用 PP-StructureV3 导出各页后合并为一个 DOCX，并在转换完成后显示保存对话框。Python 环境按[使用说明](usage.md#pdf-转-word)配置。

PDF 预览已移除原 PDF 下载箭头。模型下载条采用当前模型文件的下载百分比，识别条采用已完成页数。加载缓存模型时显示准备状态。下载日志解析回归覆盖下载百分比及解压阶段切换。

2026 年 12 月 9 日，用户确认 DOC-004 统一使用轻量模型，移除快速/完整模式切换。修改 desktop/pdf-to-word.py、desktop/pdf-to-word.mjs、desktop/preload.cjs、src/desktopStorage.ts、src/Reader.tsx 和 tests/pdf-to-word.mjs。采用 PP-DocLayout-M、PP-OCRv5_mobile_det、PP-OCRv5_mobile_rec、PP-LCNet_x1_0_textline_ori、SLANet_plus，合计约 58 MiB。表格复用整页 OCR 结果，禁用逐单元格重复识别、独立公式识别与区域分析。已下载全部所需模型并删除八个完整版大模型缓存，释放 1707.64 MiB。

本轮 `npm.cmd run build`、`node tests/pdf-to-word.mjs`、`npm.cmd run check:deps` 通过。设置 `EIAGENT_TEST_OCR=1` 后运行 `node tests/pdf-to-word.mjs`，清理缓存前后均通过实际两页扫描 PDF 转换，耗时约 13 秒，核对中文正文、可编辑表格、英文单元格、源文件字节及识别进度。删除后未重新下载大模型。复杂论文的版面与公式仍需验证，Agent 自动复核尚未接入。

## Windows 安装包

PKG-001 使用 [electron-builder 配置](../electron-builder.yml)生成 Windows x64 安装程序。执行 `npm.cmd run package:win`，产物位于 `release/EIagent-Setup-0.1.0-x64.exe`。安装包包含 Electron、工作台、Word 双栏审阅和供 Windows 脚本宿主调用的分页脚本。AI 功能由使用者配置模型，精确分页调用本机 Microsoft Word。

`npm.cmd run package:win` 和 `npm.cmd run check:deps` 已通过。通过安装程序将应用装到含中文及空格的临时路径，在已安装的程序上运行 [文档回归](../tests/document-tools.mjs)，验证启动、DOCX 审阅、导出和本机 Word 分页，随后验证卸载。安装程序当前无代码签名。下一步在没有 Node.js、Codex 和 Office 的干净 Windows 环境补验。

## Codex EI 写作插件

2026 年 12 月 8 日，作者确认 EI 写作 Agent 继续在 Codex 插件内运行，首条流程为选题。该项无 EIagent 桌面端需求编号。已从安装缓存还原原本地市场的插件源码，位置为 `paper-mainline-review-marketplace`，并安装 `ei-writing-assistant@paper-tools-local` 2.2.0。

插件中的 `scripts/topic_flow.py`、`hooks/hooks.json` 和选题模式规则共同处理候选题批次、作者确认、四列 Excel 和最终定题。选题资料分析、候选理由和定题后的工程或数据方案仍由 Codex 执行。Excel 和状态位于使用时的工作目录 `.codex/ei-topic-flow`。

在插件根目录执行 `python -m unittest discover -s tests -p test_topic_flow.py`，源包和安装包各通过 4 项测试。技能结构校验通过。直接调用安装包中的 Windows 钩子命令验证 PowerShell 和 CMD 都能处理模拟确认消息，并完成 Excel 导出和定题。 `codex plugin list --marketplace paper-tools-local` 显示 2.2.0 已安装并启用。EIagent 的 `npm.cmd run check:deps` 通过。尚未在交互会话中信任选题钩子并以真实选题完成一轮。下次在 Codex 使用 `/hooks` 检查并信任该插件的 `UserPromptSubmit` 钩子。

## 开发状态

DATA-002 在[供应商设置](../src/Providers.tsx)加入本机 Codex 配置和 Skill 扫描入口。[桌面导入](../desktop/codex-import.mjs)使用 `smol-toml` 读取当前模型供应商，将可用的 API 密钥交给原有系统加密存储。更改地址会清除待导入密钥。Skill 从本机用户目录和插件缓存扫描，选中后可把说明文本加入系统提示词。通过 `npm.cmd test`、`npm.cmd run check:deps` 和 `node tests/codex-import.mjs`。本机配置已验证能识别模型、地址和密钥，实际供应商的 Chat Completions 接口未联调。

DOC-002 在[任务输入框上方](../src/main.tsx)列出待审文件，每份可独立保留或撤销。Word 和 Markdown 复用现有审阅与工作稿保存流程。授权文本由 [工具](../src/toolAccess.ts)生成当次会话内的待审稿，保留时核验权限及磁盘内容后写入。通过 `npm.cmd test`、`npm.cmd run check:deps` 和 `node tests/write-approval.mjs`。桌面文档回归覆盖多文件列表、差异入口和保留撤销，文本回归使用模拟选择器和浏览器文件流验证保留、撤销、磁盘冲突及写入期间撤权。原生桌面选档仍待实测。

DOC-002 的[文档迭代浮窗](../src/DocumentIteration.tsx)支持在右下角拖动或按方向键调整宽高。[布局样式](../src/style.css)将尺寸限制在工作台可见范围，并让 Word 审阅区随浮窗缩放。尺寸在本次打开期间生效。通过 `npm.cmd test`，桌面文档回归验证拖动缩小和放大、浮窗位置及 Word 审阅区联动。另在 Electron 中验证手柄的方向键缩放。

DATA-002 的对话输入栏将已识别的 token 上限放在「模型」标签旁，未识别时仅在供应商设置中显示「未知」。改动位于 [模型控件](../src/Providers.tsx)和[样式](../src/style.css)。通过 `npm.cmd run build` 和 `node tests/providers.mjs`，覆盖切换模型时显示及隐藏上限。

DATA-002 的[供应商设置](../src/Providers.tsx)在「获取模型」时读取模型列表的 `context_length`，保存并按当前模型在设置和对话区显示 token 上限。缺失或无效时显示「未知」，更换地址时清除旧结果。历史消息继续按既有字符设置截取。通过 `node tests/providers.mjs` 和 `npm.cmd test`，覆盖模型切换、重载恢复、模型列表刷新、地址更换和连续对话截取。供应商回归使用模拟接口，实际供应商未联调。

DOC-002 修复工作区文档被外部编辑后继续使用旧副本的问题。[文档状态](../src/documents.ts)按工作区、相对路径和文件内容核对磁盘版本。[任务对话和工作稿预览](../src/main.tsx)随磁盘修改刷新，已应用卡片可切换到本轮存档。[文档工具](../src/toolAccess.ts)重新读取磁盘新版，审阅阶段发现原文件更新时保留待审建议并提示冲突。独立导入仍使用任务内副本。

运行 `$env:EIAGENT_TEST_WORD='1'; npm.cmd test` 和 `npm.cmd run check:deps` 通过。桌面回归覆盖 Word 与 Markdown 外部编辑、文件删除和恢复、待审期间的外部更新、Agent 基于新版继续编辑、应用退出期间的外部编辑，以及源文件保持不变。追加旧数据用例后重新运行 `node tests/document-tools.mjs` 通过，验证升级前只保存相对路径的卡片在重启后仍可查看磁盘版和本轮存档。

UI-003 和 DOC-002 在 [文件预览](../src/FilePreview.tsx)和 [文档审阅](../src/DocumentReview.tsx)接入「Word 分页预览」。桌面端复用[文件差异演示的 Word 转 PDF](../demos/file-diff/word-pdf.mjs)，只读打开临时 DOCX 副本，使用本机 Word 生成打印版式。文件预览保留原有快速预览入口，审阅支持在原稿与当前审阅结果之间切换，返回后保留接受和拒绝决定。已同步 [docx-diff 补丁](../demos/docx-diff/two-pane.patch)。

设置 `$env:EIAGENT_TEST_WORD='1'` 后运行 `npm.cmd test` 通过，使用本机 Word 验证显式分页符生成两页、PDF 页面可绘制、源文件字节一致、审阅切换保留决定及 Word 不可用时的提示与返回。依赖检查、docx-diff 类型检查和补丁反向校验通过。用户反馈所用的 DOCX 尚未逐页对照。

IMG-002 支持在任务消息框粘贴剪贴板图片。[图片组件](../src/ChatImages.tsx)提供缩略图与移除操作。[模型请求](../src/Providers.tsx)将用户图片编码为 Chat Completions 的图片输入。桌面版将图片草稿和已发送图片保存在对应任务。通过 `npm.cmd run build`、`npm.cmd run check:deps` 和 [剪贴板图片回归](../tests/clipboard-images.mjs)，覆盖图文发送、纯图片发送、移除、重启恢复与基于图片追问。模型端使用模拟供应商。

WS-003 在「项目文件」右侧增加手动刷新。桌面版通过 [工作空间监听](../desktop/workspace.mjs) 合并磁盘变动通知，更新当前工作区的文件树和对应文件预览。刷新保留已展开目录。通过 `npm.cmd run build`、`npm.cmd run check:deps` 和 [桌面预览回归](../tests/desktop-preview.mjs)。回归覆盖关闭通知时的手动刷新、子目录自动新增和删除，以及打开的文件被修改后预览重新读取。

DOC-002 的 Word 迭代审阅用黄色高亮待审文字。段落卡片中的改动片段按行显示，长内容可以滚动查看。已更新 [docx-diff 补丁](../demos/docx-diff/two-pane.patch)。Word 审阅构建、类型检查、依赖检查和桌面文档回归通过。回归验证卡片文字、双栏改动高亮及普通文字背景，并继续检查按段落接受、拒绝和导出。

DOC-002 的桌面 Word 审阅按段落合并文字改动。接受、拒绝和撤销同一段的改动只需操作一张卡片，预览保留每处差异标记。源码改动已纳入 [docx-diff 补丁](../demos/docx-diff/two-pane.patch)。通过 `npm.cmd run build:word-review`、`node tests/document-tools.mjs`、docx-diff 类型检查和 `npm.cmd run check:deps`，并验证补丁可应用到上游基线。桌面回归检查同段多处修改的接受、拒绝、撤销，以及保留原段同时接受另一段的导出结果。

IMG-001 增加「图片扩展」。[配置界面](../src/ImageExtension.tsx)导入图片 Skill 并选择一个 MCP 工具。[Electron 接入](../desktop/image-extension.mjs)支持 Streamable HTTP 和本地 stdio，生成的图片写入工作空间 `图片/`。[工具授权](../src/toolAccess.ts)沿用现有模式，图片入口保存在对应回复中。[图片回归](../tests/image-tools.mjs)通过，覆盖两种模拟 MCP、参数映射、审批、同名保护及重启预览。构建、`npm.cmd run check:deps`、桌面预览、文档工具和流式回复回归通过。两次 `npm.cmd test` 在桌面存储测试的剪贴板断言处停止，实际读到空字符串，后续测试已单独执行。真实 MICU 服务待实测。

WS-002 在桌面工作空间左栏添加按类型导入。底稿、模板、参考资料和本地开源库分别保存至 `文档底稿/`、`模板/`、`参考资料/`、`代码/开源库/`。[初始化脚本](../desktop/init-workspace.mjs)与桌面端共用[复制逻辑](../desktop/workspace-import.mjs)，同名跳过，开源库复制保留源码和许可证并跳过 `.git`、`node_modules` 和链接。`npm.cmd test`、`npm.cmd run check:deps` 通过。命令行实测同一次初始化导入四种类型。重启桌面版后可从左栏使用。

DOC-002 的 Word 工具按目标结构选择编辑方式。[文档处理](../src/documents.ts)标记可整段替换、可尝试精确替换及表格内的段落，[工具定义](../src/toolAccess.ts)引导 Agent 根据意图选择。精确替换要求匹配唯一并位于同一格式和链接范围内。结果沿用文档审阅流程。 `npm.cmd test` 通过，[桌面文档回归](../tests/document-tools.mjs)验证表格和混合格式文本、加粗及链接保留，以及拒绝无匹配或跨格式的操作。模型端使用模拟接口。本轮未新增第三方编辑引擎，图片、页眉页脚及复杂字段编辑待扩展。

WS-001 接入[工作空间初始化脚本](../desktop/init-workspace.mjs)。桌面版手动选择空目录时自动创建交付文档、代码、模板和参考资料目录，各写入中文 `README.md`。脚本也可独立运行，并可补齐只包含预置目录及说明的工作空间。已有项目文件和自定义说明得以保留。`npm.cmd test` 和 `npm.cmd run check:deps` 均通过，另用临时目录验证了命令行入口、补齐目录和重复运行。退出并重新启动 EIagent 后，使用「更改工作空间」选择空目录即可使用。

DOC-002 支持同一任务同时保留多份待审文档。Agent 可继续打开并修改其他工作区文件。任务对话在对应回复列出各份文件，文档迭代浮窗可切换待审文件。应用或放弃只处理所选文件。重新打开工作区文件会继续使用任务里的已应用版本，原文件保持原样。[文档回归](../tests/document-tools.mjs)验证了同一轮两份 DOCX、独立审阅、重用工作稿、源文件字节保留和重启后恢复两份建议。 `npm.cmd test` 和 `npm.cmd run check:deps` 均通过。桌面版退出后重新启动即可加载新版。

DOC-002 的桌面 Word 审阅已使用简体中文，覆盖同步滚动、改动导航、逐条和批量决定、统计、目录、比较设置、比较范围、下载和快捷键帮助。界面文案按 `eiagent` 构建模式选择，独立 docx-diff 演示使用英文。原稿、改良稿和差异片段照原文显示，底层引擎错误详情保留原始信息。 `npm.cmd test` 通过，最后一轮补充后复跑 `npm.cmd run build:word-review`、`node tests/document-tools.mjs`、`npm.cmd run check:deps` 和 docx-diff 类型检查均通过。现有审阅窗口可在关闭后重新打开，或退出桌面版后重新启动。

DOC-002 排查旧 DOCX 审阅界面，截图对应的 Electron 进程于 10:54 启动，早于 11:10 生成的双栏审阅构建。启动器的单实例机制会唤起现有窗口。于 11:23 正常关闭旧进程并重新启动，`node tests/document-tools.mjs` 通过，覆盖重启后恢复待审 DOCX 并打开 docx-diff 双栏。用户的论文未纳入此回归。

DOC-002 保留已处理的对话文件行，显示「已应用」或「已放弃」，可重新打开该轮保留的文件版本，重启后仍可查看。待审 Word 在[工作台浮窗](../src/DocumentReview.tsx)载入[融合演示使用的 docx-diff](../demos/docx-diff/source/src/App.tsx)，直接显示原稿、AI 改良稿和逐项审阅列表。应用时保存审阅结果，接受其余未处理的修改。关闭浮窗会保留待审建议，逐条决定在再次打开时重置。Markdown 继续使用融合演示的文本审阅组件。工作台构建会从现有 `demos/docx-diff/source` 生成 Word 审阅页面和运行时，新开发环境还需按该演示的说明安装其开发依赖。

`npm.cmd test`、`npm.cmd run check:deps` 和 `npm.cmd --prefix demos/docx-diff/source run typecheck` 均通过。Electron 回归覆盖已审文件重开及重启恢复、双栏审阅、拒绝整段替换、部分接受和拒绝后写回工作稿，以及原始文件字节保留。复杂双栏论文的 Word 分页仍待实测。

DOC-002 参考 VS Code Agent 的文件审阅入口，将[任务对话](../src/main.tsx)中的「审阅文档建议」改为可整行点击的待审文件，显示文件名和待审状态，打开后使用现有文档迭代浮窗。`npm.cmd test` 通过，[文档回归](../tests/document-tools.mjs)核对 Word 和 Markdown 文件名、待审状态、Enter 打开及 Esc 返回焦点。重新打开桌面版即可使用。

DOC-002 的「审阅文档建议」改为显示在[任务对话](../src/main.tsx)中生成该建议的回复下方，点击打开文档迭代浮窗。待审建议会保存对应回复的位置，旧记录缺少位置时使用最近一条助手回复。`npm.cmd test` 通过，[文档回归](../tests/document-tools.mjs)覆盖聊天和浮窗生成建议、后续聊天时入口位置不变、应用或放弃后移除入口、重启后从原回复打开审阅。重新打开桌面版即可使用。

Agent 文件读取支持工作区相对路径和桌面本机绝对路径。[文本读取](../src/fileReading.ts)处理任意扩展名的纯文本、DOCX 正文和 PDF 文本层。文件列表可按相对路径片段筛选。读取参考文件后，当前迭代稿仍可继续编辑。 `npm.cmd test` 和 `npm.cmd run check:deps` 通过，Electron 用例覆盖未知扩展名、二进制拒读、UTF-16、长文本续读、工作区内外的 Word、PDF、拒绝审批和稿件保留。

DOC-002 支持从工作空间切换文档底稿。目录工具按相对目录及格式筛选，Agent 可将指定的 DOCX 或 Markdown 副本设为工作稿，并读取最近一次切换前的稿件。Electron 回归构造了 501 个无关文件，覆盖定向定位、路径校验、拒绝切换、保留原 Markdown 作为修订参考、编辑 Word 以及核对源文件字节。 `npm.cmd test` 和 `npm.cmd run check:deps` 通过。

DOC-002 的文档迭代已接入[工作台浮窗](../src/DocumentIteration.tsx)。顶部入口使用应用内模态层，同一任务内可导入模板、提交要求、审批工具、查看差异和应用建议。关闭后可继续从正文工具栏打开待审建议，已应用工作稿也可在原预览栏查看。 `npm.cmd test` 和 `npm.cmd run check:deps` 均通过。Electron 回归覆盖浮窗层级、工具审批、Esc 关闭重开、聊天草稿保留和 Word、Markdown 的审阅下载。

2026 年 12 月 8 日，DOC-001 至 DOC-003 基础版已接入桌面工作台。[文档处理](../src/documents.ts)负责 Markdown 和 DOCX 导入及生成建议，[Agent 工具](../src/toolAccess.ts)复用现有权限，[审阅面板](../src/DocumentReview.tsx)复用[融合演示差异组件](../demos/fused-diff/text-review.js)。当前任务保存已应用的工作稿和待审建议。Word 编辑通过 JavaScript 更新正文 XML，保留模板中的表格、节属性及其他文件部分。整份建议可应用或放弃。

`npm.cmd test` 通过，包含 Electron 真机窗口上的新建、两种模板导入、段落样式识别、多轮修改、下载、只读、越界段落及重启恢复。[文档回归](../tests/document-tools.mjs)使用模拟模型接口和构造的 Word 模板。 `npm.cmd run check:deps`、融合演示入口的 `--verify`、浏览器工具审批与写入撤权回归均通过。真实复杂双栏论文的分页和格式仍待 Word 实测。

2026 年 12 月 6 日，作者确认文档处理方向并暂缓开发。DOC-001 至 DOC-003 采用 DOCX Template Translator 分析样稿和检查输出，采用 SuperDoc 编辑工作稿和导出。论文的选题、论证、结构和写作顺序由作者自行决定。 [文档处理需求](requirements.md#已确认的文档处理方向)

恢复开发后，先用一份真实双栏会议论文跑通导入、分轮补稿和 Word 导出。采用需求表中的验收条件检查多轮编辑和版式。方案目前为设计阶段。

2026 年 12 月 7 日，增加 DOC-002 的独立对比演示。[演示入口](../demos/docx-diff/打开演示.cmd)复用 docx-diff 的官方发布构建和一对中文样稿。执行 `node demos/docx-diff/demo.mjs --verify`，验证浏览器识别 4 条改动、点击改动定位、接受其中 1 条以及两份输入文件字节保持一致。真实双栏论文的对比效果待验证。

DOC-002 演示启动改由 Windows 分配本地端口。原端口 4198 落在系统排除范围内，绑定时复现 `EACCES`。通过 `& '.\demos\docx-diff\打开演示.cmd' --verify` 验证批处理入口、4 条改动和输入文件字节校验。

DOC-002 演示采用左右两栏，左栏保留原稿，右栏随审阅决定更新 AI 改良稿。[演示说明](../demos/docx-diff/README.md)记录重建步骤，[上游补丁](../demos/docx-diff/two-pane.patch)保留界面改动。docx-diff 构建、类型检查、`npm.cmd run check:deps` 和批处理入口的 `--verify` 验证均通过。Edge 回归检查了拒绝新增段落、恢复表格原值、撤销拒绝、接受摘要改写、Word 导出及输入文件字节。下一步用真实双栏论文验证。

DOC-002 的[文件差异演示](../demos/file-diff/README.md)用 `demos/file-diff/word-engine.js` 接入 docx-diff 的 Docxodus 13.0.0，用 `word-review.js` 显示表格、格式和红绿审阅结果，用 `word-pdf.mjs` 和 `word-pdf.vbs` 调用本机 Word 分页。代码和其他文本沿用 jsdiff。执行 `& '.\demos\file-diff\打开演示.cmd' --verify`，Edge 验证了正文标绿、拒绝表格改动后恢复原值并标红、撤销、字号和列宽说明、分栏和页边距的接受与恢复、分页符接受时两页和拒绝时一页、两份输入文件字节保持一致，以及代码、JSON、自选 YAML 和二进制提示。执行 `npm.cmd run check:deps` 通过，扫描 50 个模块和 80 条依赖。下一步用真实双栏论文检查复杂版式及样式继承。

DOC-002 的 Word 和文本审阅共用 `demos/file-diff/review-ui.js` 中的卡片、按钮和状态文案。共用样式定义差异和结果的红绿配色，Word 左栏的版式差异预览默认折叠。执行演示入口的 `--verify`，验证 Word 和代码卡片的样式、拒绝色及撤销，并重新生成两种截图。依赖检查通过。下一步仍以真实论文验证复杂版式。

DOC-002 新增[多文件融合演示](../demos/fused-diff/README.md)。左侧文件列表切换 Word、TypeScript 和 JSON，中间与右侧分别显示差异和审阅结果。切换文件保留本次审阅决定。新目录复用 `demos/file-diff` 的审阅组件和分页服务。执行 `& '.\demos\fused-diff\打开演示.cmd' --verify` 验证切换、状态保留、红色一致和 Word 分页。原 `file-diff` 的 `--verify` 和 `npm.cmd run check:deps` 均通过。下一步可用真实论文替换内置 Word 样稿。

DOC-002 多文件融合演示在 `demos/fused-diff/word-preview.js` 直接使用 docx-diff 的 `DocumentPanel` 显示 Word 差异与审阅结果。融合演示 `--verify` 验证了原生面板、表格、接受标绿、拒绝标红以及从 Word 分页切回文档。原文件差异演示 `--verify` 与 `npm.cmd run check:deps` 均通过。

DOC-002 按确认改用 `demos/docx-diff/source/dist` 的完整 Word 审阅页面及 `demos/docx-diff` 的原稿、AI 建议稿。融合演示 `--verify` 验证了原稿和改良稿面板、原工具栏、Word 表格接受与拒绝、切换保留和撤销、两份样稿字节，以及 TypeScript 与 JSON 的审阅。依赖检查通过。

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

- Agent 教学第二课已确认交付条件，无既有需求编号。首查后完成两轮补查再交付，第一轮补查证据已齐时也继续。已回读[教学大纲](../agent-learning/教学大纲.md)并检查文档差异。下一课设计任务状态与恢复。

- Agent 教学第一课已确认部分交付规则，无既有需求编号。补查两轮后仍只有两篇相关论文时，交付两篇候选文献并标明证据缺口。已回读[教学大纲](../agent-learning/教学大纲.md)并检查文档差异。下一课可沿此分支推演工具调用循环。

- Agent 课程改为架构设计与纸面推演，无既有需求编号。[教学大纲](../agent-learning/教学大纲.md)记录职责划分、工具调用循环、状态与恢复、人工确认、验收和框架选型。已回读大纲并检查文档差异。下一课推演工具调用循环。

- Agent 教学第一课，无既有需求编号。[课程大纲](../agent-learning/教学大纲.md)和 [第一课演示](../agent-learning/lesson-01/demo.ts)位于独立学习目录。执行 `node agent-learning/lesson-01/demo.ts` 得到两条去重记录和一条缺 DOI 的记录。`node --test agent-learning/lesson-01/literature.test.ts` 通过两项测试，`npm.cmd run check:deps` 通过桌面模块依赖检查。下一课在整理函数外接入模拟工具调用循环。

- DATA-001 和 DATA-002 增加了本地存储打开超时提示和原窗口重试、供应商测试对话与 JSON 备份。[启动入口](../src/main.tsx)、[桌面存储](../src/desktopStorage.ts)及[供应商设置](../src/Providers.tsx)已更新。通过 `npm.cmd test`、`node tests/desktop-storage.mjs` 和 `npm.cmd run check:deps`。桌面回归覆盖超时恢复、模拟认证失败和成功、实际下载 JSON、跳过重复项和移除导入的密钥字段。覆盖使用相同 Electron 入口和隔离数据目录，Windows 批处理启动的现有用户配置待手动复核。
- DATA-002 新增供应商写入成功后会立即出现在设置左栏。桌面回归验证了连续添加两个供应商、重新进入设置、重启后恢复，以及切换后读取各自密钥。隔离测试模拟旧进程仍占用同一个数据目录时，第二个窗口的 IndexedDB 打开请求在五秒内未完成。升级后先关闭所有旧窗口，再通过 [EIagent.cmd](../EIagent.cmd) 启动。
- DATA-002 增加了保存供应商后立即退出再重开的回归测试，并使用测试密钥验证旧配置迁移和加密存储。原版本在隔离数据目录中未复现重启丢失。修改后 `npm.cmd test` 与 `npm.cmd run check:deps` 已通过。通过 [EIagent.cmd](../EIagent.cmd) 重新打开即可使用新版。
- 基础界面补充无既有需求编号。[工作台](../src/main.tsx)增加回复重试和 Markdown 复制、任务重命名与确认删除、示例模式配置入口和预览空状态提示。[布局模块](../src/workspaceLayout.ts)保存栏宽和开关状态，支持恢复默认布局。[桌面存储](../src/desktopStorage.ts)在同一事务中保存任务变更并清理已删除任务的专属附件。通过 `npm.cmd run build`、`npm.cmd run check:deps`、`node tests/basic-ui.mjs`、`node tests/desktop-storage.mjs`、`node tests/workspace.mjs`、`node tests/providers.mjs`、`node tests/approval.mjs`、`node tests/write-approval.mjs` 与 `node tests/stream.mjs`。重新运行 [EIagent.cmd](../EIagent.cmd) 可体验新版。
- 桌面启动白屏优化无既有需求编号。[Electron 入口](../desktop/main.mjs)等待首帧绘制后显示窗口，[HTML 入口](../index.html)在前端加载和本地会话恢复期间显示启动提示。已通过 `npm.cmd run build`、`npm.cmd run check:deps`、`npm.cmd test` 和 `node tests/desktop-storage.mjs`。桌面回归模拟了本地存储读取延迟，验证提示可见且会话恢复后消失。重新通过 [EIagent.cmd](../EIagent.cmd) 打开即可体验，冷启动耗时尚未单独测量。
- Codex `/init` 文档阅读要求无既有需求编号。[仓库钩子](../.codex/hooks.json)通过 [init-docs.mjs](../.codex/hooks/init-docs.mjs) 为原版初始化提示词补充通读开发交接、使用说明和首版需求的步骤。`node --test tests/codex-init.mjs` 与 `npm.cmd run check:deps` 已通过。下一步是在仓库根目录的 Codex CLI 中通过 `/hooks` 信任新增钩子，再运行 `/init` 进行交互验证。
- UI-003、UI-004 的文件预览已通过上表的浏览器回归。目录按需读取使用模拟选择器验证，DOCX 使用含文本和表格的样本文档验证。下一步是在 Electron 中实测原生选目录、大目录加载耗时和实际论文的 DOCX 排版。
- EI 会议写作技能曾进行接入调研。已确认的开发方向以 DOC-001 至 DOC-003 为准，论文写作按作者自己的思路进行。
- 写入授权修复无既有需求编号。[src/Providers.tsx](../src/Providers.tsx) 和 [src/toolAccess.ts](../src/toolAccess.ts) 在提交文件前复核授权，撤权时放弃暂存内容。[回归用例](../tests/write-approval.mjs) 已验证文件内容和后续请求的工具声明。下一步是在 Electron 中用原生选择器验证本地文件的覆盖和撤权。
- 供应商测试使用模拟服务。接入新的真实供应商时，分别验证 `GET /models`、对话、思考等级和工具调用支持情况。


## 文档预览

2026 年 12 月 8 日修复 UI-003 的 Word 自动缩放。缺少纸张宽度的 DOCX 预览采用 Letter 页宽，文档提供的页宽优先。正文中的长中文段落和连续字符串可在页内折行。Electron 回归在旧版将无页宽长行样本缩到 7%，修复后验证页内折行、自动适宽和手动缩放。 `npm.cmd test` 与 `node tests/workspace.mjs` 均通过。用户截图对应的源文件未纳入回归。

UI-003 和 UI-004 已更新。[DOCX 预览](../src/FilePreview.tsx)保留预览框原有的样式和资源策略，重新计算适宽比例，并在文档无法渲染时保留下载入口。[预览标签](../src/PreviewTabs.tsx)按栏宽显示当前及相邻标签，通过右端按钮访问全部已打开文件。关闭当前标签后切换到右侧相邻项，已经到末尾时切换到左侧。

通过 npm.cmd test、npm.cmd run check:deps 和 node tests/workspace.mjs。Electron 回归覆盖带表格的 DOCX、含插图的真实论文样本、损坏文件、窄栏中的 12 个长文件名、拖动调整栏宽、列表切换和键盘交互。产物已重新构建，通过 [EIagent.cmd](../EIagent.cmd) 重开应用即可体验。


## 工作空间记忆

DATA-003 已实现。[桌面工作空间](../desktop/workspace.mjs)把最近一次确认选择的目录保存到本机应用数据。[文件栏](../src/main.tsx)启动时自动恢复目录，目录无法访问时提示重选。

通过 npm.cmd test 和 npm.cmd run check:deps。Electron 回归模拟系统目录选择器返回值，验证了实际重启、切换目录、取消选择、空目录、移动目录后的提示，以及恢复后展开子目录和预览 Word 与图片。产物已重新构建，通过 [EIagent.cmd](../EIagent.cmd) 重开应用即可体验。

## 研究工作台界面（UI-001 至 UI-004）

调整 src/style.css 的工作台、任务、对话输入、设置及预览控件，采用浅灰侧栏、白色阅读区域和蓝色选中态。tests/basic-ui.mjs 增加任务字号、操作按钮边界、设置滚动和两处分隔线拖动时关闭按钮的位置回归。

已通过 npm.cmd test、node tests/basic-ui.mjs、node tests/workspace.mjs、node tests/providers.mjs 和 node tests/codex-import.mjs。已重建桌面前端；退出并重开 EIagent.cmd 可查看。
UI-001、UI-002、UI-004：src/main.tsx 和 src/style.css 将顶部设置、布局和分栏关闭入口改为圆形，文字操作使用胶囊形；移除对话中重复的应用标识。tests/basic-ui.mjs 验证圆形按钮实际尺寸及分栏拖动。npm.cmd test、node tests/basic-ui.mjs 和 npm.cmd run check:deps 已通过。重新打开桌面应用即可查看。
UI-001、UI-002：src/style.css 统一下拉弹层、分栏圆角与标题排版，src/main.tsx 精简标题和占位提示。tests/basic-ui.mjs 验证实际打开的权限选项、选择与 Esc 返回焦点。npm.cmd test、basic-ui、providers、workspace 回归通过，另在 Electron 桌面窗口验证选择只读及弹层圆角 14px。
UI-003：项目文件区恢复紧凑无边框树形行，输入工具栏改用回形针和打开的书本图标。相关文件为 src/main.tsx、src/style.css 和 tests/basic-ui.mjs。npm.cmd run build、node tests/basic-ui.mjs、node tests/workspace.mjs 均通过。
对话输入区：src/Providers.tsx 与 src/style.css 将模型、思考等级及历史字符限制改为单行彩色控件，空值显示用途。node tests/providers.mjs 和 npm.cmd run build 均通过。
UI-002：src/main.tsx 与 src/style.css 在布局菜单提供浅色、深色、暖色外观，并保存本机选择。tests/basic-ui.mjs 验证三种外观切换和刷新恢复。node tests/basic-ui.mjs、npm.cmd run build 已通过。
UI-002：src/style.css 修正主题中的次要文字、任务动作、文件树焦点、下拉项及成功和错误提示配色。tests/basic-ui.mjs 增加深色标题和任务图标实色回归。node tests/basic-ui.mjs、npm.cmd run build 均通过。
对话状态详情默认展开，点击状态行可收起。src/main.tsx、tests/basic-ui.mjs 已更新，浏览器回归和构建通过。

## 桌面代码工具与 Word 快速预览（UI-003）

desktop/coding.mjs、desktop/workspace.mjs、desktop/preload.cjs、src/workspaceFiles.ts 和 src/toolAccess.ts 接入工作区代码写入、本机进程启动、输出查询和停止；src/main.tsx 在授权窗口展示实际参数。src/FilePreview.tsx 在快速排版失败时尝试提取正文，并忽略 iframe 初始空白页的加载事件。tests/coding.mjs、tests/document-tools.mjs 和 tests/desktop-preview.mjs 覆盖代码执行与正文回退。

npm.cmd test、npm.cmd run check:deps、node tests/coding.mjs 通过。用桌面聊天的模拟供应商调用创建并执行 Python 文件；另运行 Tk 窗口并检查其可见性。同名 Customer-Profile 论文的三个不同文件版本通过 Electron 正文和图片验证，现场失败原因尚未复现。当前 Python 未安装 pygame。退出旧进程后重新启动 EIagent.cmd 使用新工具。
AGENT-001：ui1213/style.css 为执行记录样式候选，py ui1213.py 验证 CSS、回滚与补丁通过；待接入 src/style.css 并预览。
项目文件右键：src/main.tsx、WorkspaceTree.tsx、workspaceFiles.ts、desktop/preload.cjs、workspace.mjs 接入原生菜单。node ui1213/tree.mjs 模拟测试、tsc --noEmit、check:deps 通过，待桌面实测。
AGENT-001：src/style.css 已接入参考链接标签、思考折叠和执行时间线。npm.cmd run build、样式补丁回放与回滚验证通过。下一步在桌面端核对实际消息。
AGENT-001 src/main.tsx ReasoningText：连续加粗摘要分行。ui1213/reason.py 渲染与回滚、node tests/stream.mjs、npm.cmd run build 通过。下一步刷新核对历史消息。
AGENT-001：src/main.tsx、execution.ts、ReplyActivity.tsx、style.css、toolAccess.ts 合并任务过程，旧摘要单列；tests/providers.mjs 更新入口。node tests/activity.mjs、node tests/stream.mjs、npm.cmd run check:deps、npm.cmd run build、ui1213/verify-merge.py（补齐 compare.js 后）通过。下一步桌面端核对真实流式对话。
AGENT-001：src/ReplyActivity.tsx、src/style.css 轻量时间线；tests/activity.mjs 增加混合分组、中文短语与展开测试。ACTIVITY_VIEW=1 下 ui1213/verify-compact.py 回滚及 Edge 320px 验证、node tests/stream.mjs、npm.cmd run build 通过。下一步刷新核对实际长对话。
AGENT-001 src/ReplyActivity.tsx、execution.ts、style.css：两条英文进度本地化、搜索错误白名单、隐藏状态禁止选中。tests/activity.mjs 与 verify-search.py 验证通过；待真实供应商复测。
AGENT-001 src/ReplyActivity.tsx 内置任务动作和对象词典，tests/activity.mjs 新增 10 项，ui1213/verify-dict.py 回滚通过。下一步复核真实进度摘要。
项目记忆（新增，待编号）：desktop/init-workspace.mjs、workspace.mjs、preload.cjs、src/main.tsx、workspaceFiles.ts 新增工作区副本。node tests/agent-memory.mjs、py ui1213/verify-memory.py、check:deps、build 通过。下一步重启桌面端实测。
全局记忆清理（新增待编号）：src/main.tsx、src/Providers.tsx 设置→通用，二次确认仅清本机任务 contextSummary。node tests/clear-memory.mjs、py ui1213/verify-clear.py、check:deps 通过，下一步用独立测试配置验证重启持久性。


### 2026-12-13 动态规划

FLOW-001：src/flow.ts、Providers.tsx、main.tsx 接入单循环计划和异步提问。node tests/flow.mjs、node tests/flow-loop.mjs（模拟模型）、类型和依赖检查通过。下一步：桌面端交互与重启恢复验证。

FLOW-002：src/Providers.tsx 的 Options.maxToolCalls 按模型配置。node tests/tool-limit.mjs、node tests/tool-limit-ui.mjs、npm.cmd run build、npm.cmd run check:deps 通过，副本回滚和补丁重放哈希一致。下一步：重启桌面端检查设置。

FLOW-003：src/main.tsx FlowPanel、FlowQuestions 和 src/style.css 改用可点选项，自定义输入，未答完禁止提交。node tests/flow-panel.mjs、npm.cmd run build、npm.cmd run check:deps 通过，回滚和重放哈希一致。下一步：重启查看桌面效果。

2026-12-14 FLOW-004：src/flow.ts、Providers.tsx、main.tsx、style.css 按 required 区分必答暂停与可选委托，缺省必答。question-mode、flow-loop、flow-panel、flow、tool-limit、构建及依赖检查通过。下一步：真实模型验证分类。

2026-12-14 UI-005：src/main.tsx MessageFeed 与 src/style.css 侧栏。node tests/chat-scroll.mjs、node tests/rail-layout.mjs、npm.cmd run build、npm.cmd run check:deps 通过，副本回滚及重放哈希一致。下一步：重启桌面端实测长任务。

UI-006：src/main.tsx 与 src/style.css 区分工作空间切换、收起侧栏。node tests/rail-layout.mjs src --header、npm.cmd run build、npm.cmd run check:deps 通过。下一步：重启查看。

UI-007 侧栏：src/main.tsx、src/style.css、tests/rail-layout.mjs、tests/desktop-preview.mjs。node tests/rail-layout.mjs src --header、node tests/sidebar.mjs、构建和依赖检查通过。下一步：桌面端实测文件导入。修改前暂存树 66274c859ea12a15d3245a981fa72386f5246554。

UI-008：src/main.tsx 顶栏文档迭代移到文件菜单。tests/document-tools.mjs 更新路径，node tests/document-entry.mjs 和 npm.cmd run build 通过。下一步：重启使用。

UI-009：src/main.tsx 按消息 working 延迟展示本轮交付，src/ReplyActivity.tsx 展示最新摘要或工具状态。node tests/live-progress.mjs、node tests/activity.mjs、npm.cmd run build、npm.cmd run check:deps 通过。下一步：真实长任务观察刷新。

UI-010：main.tsx、Providers.tsx、execution.ts、replyStream.ts、ReplyActivity.tsx 接入请求级累计用量。usage-total、activity、stream、flow-loop、构建、依赖检查通过；下一步：实际供应商核对 usage。

UI-011：src/ReplyActivity.tsx TokenUsage 直接展示上传输入与下载输出。node tests/activity.mjs、npm.cmd run build 通过。下一步：重启查看。

UI-012：src/ReplyActivity.tsx、Providers.tsx、main.tsx 添加任务过程显示项。node tests/activity.mjs、node tests/activity-settings.mjs、构建和依赖检查通过。下一步：重启使用。

UI-013：src/ReplyActivity.tsx 平滑计数、k 缩写和默认折叠。activity、token-animation、activity-settings 测试及构建已执行，下一步重启查看。

FLOW-005：src/Providers.tsx 的 timeoutSeconds 默认 300。request-timeout、tool-limit-ui、flow-loop、tool-limit、构建与依赖检查通过。下一步：重启验证真实供应商长请求。

## 2026-12-14 PKG-001 v0.1.5 Windows x64

package.json、package-lock.json 更新版本。tests/workspace-tasks.mjs、tests/office-ui.mjs 适配工作空间选择器。npm.cmd run check:deps、npm.cmd run package:win -- --config.directories.output=release/v0.1.5 通过。flow、workspace-ownership、stream、workspace-tasks 和打包版 office-ui 测试通过。下一步在干净 Windows 环境补验安装。安装包未签名。

## 2026-12-15 第六阶段 · W01–W05、R16、R18、R13、A18、R15

desktop/project.mjs、workspace.mjs、preload.cjs、src/workspaceFiles.ts、main.tsx：初始化、UUID、模式切换、路径历史迁移、复制检测。沿用原任务记忆，保持同配置同目录审批对象。src/StudyPanel.tsx、researchGraph.ts、researchPrompts.ts、prompts/research、Providers.tsx、paper.ts、desktop/experiment.mjs：两套可编辑提示词，结构化提案，预览栏 SVG 三视图，确认后同步调度，节点级检查点、回退、实验编号复用。沿用已适配的五项 ARIS 技能。取消科研命令，不做独立触发器和进程沙箱。

本轮通过：node release/phase6/providers.mjs、node tests/agent-delivery.mjs、node tests/desktop-preview.mjs、node tests/document-tools.mjs、node tests/image-tools.mjs、node tests/office-ui.mjs、node tests/paper-delivery.mjs、node tests/pdf-to-word.mjs、node tests/phase6.mjs、node tests/preview-restart.mjs、node tests/research-desktop.mjs、node tests/subagent.mjs、node tests/word-approval-restart.mjs、node tests/workspace-output.mjs、node tests/workspace-restart.mjs、node tests/workspace-tasks.mjs、npm.cmd run build、npm.cmd run check:deps。供应商与 Crossref 使用模拟接口，桌面测试运行真实本地 CPU 示例和稿件校验。详细结果在 release/phase6/VERIFICATION.txt。使用见 usage.md，规划见 agent-roadmap.md。

待验收：A18 写作节点内部断点、外部文件变动自动失效、R15 真实服务费用与长程回归。已完成节点跳过，写作中断需重进当前节点，外部材料变更请手动回退。未发布。

## R18 科研树状图
src/StudyPanel.tsx、src/researchGraph.css：分支折叠、独立编辑窗、高级参数默认隐藏。多父依赖及证据反馈仅做展示投影，原执行关系不变。npm.cmd run build、npm.cmd run check:deps、node tests/study-tree.mjs、node tests/research-desktop.mjs、node tests/paper-delivery.mjs 通过。下一步用长链真实课题复核窄屏可读性。

## R18 紧凑科研树
StudyPanel.tsx、researchGraph.css、researchGraph.ts：强色分类、单行短标题、就地查看与讨论、键盘移动，详细设置折叠。完整标题和执行依赖保留。npm.cmd run build、npm.cmd run check:deps、node tests/phase6.mjs、node tests/study-tree.mjs、node tests/research-desktop.mjs、node tests/paper-delivery.mjs 均通过。后续关注旧节点分类准确性。

## R18 分类父节点
StudyPanel.tsx、researchGraph.ts、researchGraph.css：科研逻辑按研究问题、研究方法、论文写作分组，仅详情列前置依赖，取消拼接式截断。执行计划仍按依赖，证据关系仍按链接。npm.cmd run build、npm.cmd run check:deps、node tests/phase6.mjs、node tests/study-tree.mjs、node tests/research-desktop.mjs、node tests/paper-delivery.mjs 通过。深色示例见 release/phase6/groups/night.png。下一步观察旧方案分类。

## R16/R18 双模板
src/researchGraph.ts 统一 EI 三类、期刊六类。Providers.tsx 按模式生成工具约束，main.tsx、StudyPanel.tsx、researchGraph.css 共用树与编辑器。旧图跨类型复用节点与依赖，清除执行状态后需重新确认；不改 ARIS 执行器。npm.cmd run build、npm.cmd run check:deps、node tests/phase6.mjs、node tests/study-tree.mjs、node tests/research-desktop.mjs、node tests/paper-delivery.mjs 通过。深色截图见 release/phase6/templates。下一步用真实课题核对模型分类。

## R18 三视图预览栏
src/main.tsx、StudyPanel.tsx、researchGraph.ts、researchGraph.css：保留双模板分类树，按依赖排序时间线，按关联目标展示全部证据；仅统计操作节点的输出，不代表任务通过。tests/study-tree.mjs 已覆盖一条证据关联两个主张。npm.cmd run build、npm.cmd run check:deps、node tests/phase6.mjs、node tests/study-tree.mjs、node tests/research-desktop.mjs、node tests/paper-delivery.mjs、node tests/desktop-preview.mjs 通过。release/phase6/panel/grid.png 为模拟数据两种主题截图。下一步区分执行返回和实际验收状态。

## R03/R04 投稿正文与核验记录分离
参考本机 EI writing-mode 学术措辞。src/prompts/research 下两套八份提示、src/aris 五项技能和 src/paper.ts 已分离正文与内部待办。正式引用、必要验证范围、合成数据标识和强制披露保留。路径、表格行列、缺证记录留在内部 trace。未覆盖本机已有自定义提示。npm.cmd run build、npm.cmd run check:deps、node tests/research.mjs、node tests/context-resources.mjs、node tests/paper-delivery.mjs、node tests/research-desktop.mjs 通过。下一步检查真实供应商的正文措辞与期刊格式。

## 2026-12-16 Windows 窗口控制（未编号）

desktop/main.mjs、desktop/preload.cjs、src/desktopStorage.ts、src/main.tsx、src/workbench.css 将 Windows 窗口按钮放入工具栏。npm.cmd run build、npm.cmd run check:deps、node tests/window-controls.mjs 通过，覆盖最大化、还原、最小化、关闭和 360px 宽度。下一步实机检查拖动和双击，尚未打包。
2026-12-16（未编号）src/workbench.css 将右上角改为黄绿红圆点，悬停或聚焦显示图标。npm.cmd run build 和 node tests/window-controls.mjs 通过。下一步随版本打包。

## 2026-12-16 科研分组与暂停恢复（未编号）

src/research.ts、paper.ts、researchGraph.ts、StudyPanel.tsx、researchGraph.css、main.tsx 与 docs/usage.md 更新多引用核验、一次修正、权限判断、分组调度和断点续跑。npm.cmd run build、npm.cmd run check:deps、node tests/research.mjs、node tests/phase6.mjs、node tests/study-tree.mjs 通过。下一步用真实供应商复核，尚未打包。

## 2026-12-16 数据准备子任务（未编号）

src/prompts/data.md、subagent.ts、Providers.tsx、agentWorkspace.ts、researchGraph.ts、paper.ts、StudyPanel.tsx、flow.ts、docs/usage.md 增加 data 角色、图谱动作、设计稿暂存与数据说明副本。npm.cmd run build、npm.cmd run check:deps、node tests/subagent.mjs、node tests/agent-workspace.mjs、node tests/phase6.mjs、node tests/study-tree.mjs 通过。下次验证真实供应商检索和校准。此前生成的虚拟面板不是校准数据，勿作实证。

## 2026-12-16 实验设计助手（未编号）

src/prompts/experiment-designer.md、experimentDesign.ts、Providers.tsx、flow.ts、subagent.ts、researchGraph.ts、paper.ts、StudyPanel.tsx 和 docs/usage.md 新增一个角色和图谱动作，复用 reviewer，最多修订一次。npm.cmd run build、npm.cmd run check:deps、node tests/subagent.mjs、node tests/study-tree.mjs、node tests/phase6.mjs、node tests/research.mjs 通过。下一步用真实模型验证长方案与预审回复，未重新打包。

## 2026-12-16 通用助手配图（未编号）

src/Providers.tsx、src/flow.ts、tests/subagent.mjs、docs/usage.md 增加 default 图片 Skill 指引及子任务审批、路径回传测试。node tests/subagent.mjs、npm.cmd run build、node tests/image-tools.mjs 通过。下一步用实际图片服务检查标签与连线。未打包。

## 2026-12-16 EI 会议配图（未编号）

src/conferenceFigures.ts、paper.ts、Providers.tsx、prompts/research/ei 和 docs/usage.md 接入 4 图与 2 专业图要求，参考桌面论文目录中的 AGV 统一规范、产品造型规划与红外融合示例。npm.cmd run build、npm.cmd run check:deps、node tests/research.mjs、node tests/paper-delivery.mjs、node tests/subagent.mjs、node tests/phase6.mjs 通过。下一步实测模型选图与双栏排版，当前未做像素语义识别。

## 2026-12-16 四阶段科研流程（未编号）

src/researchGraph.ts、StudyPanel.tsx、researchGraph.css、main.tsx、Providers.tsx、paper.ts、subagent.ts、flow.ts 及 docs/usage.md 改为四阶段、记录和成果视图。用户明确无需兼容旧分类。覆盖全流程时添加阶段复核，确认科研流程最多 32 个子任务。npm.cmd run build、npm.cmd run check:deps、node tests/study-tree.mjs、node tests/phase6.mjs、node tests/subagent.mjs、node tests/research.mjs、node tests/research-desktop.mjs、node tests/paper-delivery.mjs 通过。Electron 模拟供应商覆盖暂停、退回、恢复、最终确认。下一步实测真实模型及排版文件，不自动投稿。未重新打包。

## 2026-12-16 长对话输入和批量图片（未编号）

src/main.tsx、desktopStorage.ts、contextManager.ts、ChatImages.tsx、workbench.css、tests/clipboard-images.mjs 和 docs/usage.md 缓存历史 Markdown 与用量，纯文字输入只写 IndexedDB 活动草稿，全量保存时原子合并。避免为不能缓解上下文压力的极短片段请求摘要。每条上限 20 张，单张 5 MiB。npm.cmd run build、npm.cmd run check:deps 及 node tests/ 下 clipboard-images、workbench、auto-context、reply-math、workspace-restart、context-resources、subagent、progress-reports 八个 .mjs 测试均通过。Edge 模拟 80 轮公式表格输入同步耗时中位数由 52 ms 降为 2 ms，300 轮 4 ms。桌面测试验证重启和 20 张图片随请求发送，下一步用真实模型核对供应商限制，未打包。

## 2026-12-16 流式对话与关闭定时汇报（未编号）

src/Providers.tsx、replyStream.ts 支持对话、工具和子任务流式接收，合并分片参数后执行，兼容完整 JSON。main.tsx、execution.ts、ReplyActivity.tsx、WorkbenchControls.tsx、workbench.css 移除 30 秒汇报与历史显示。StudyPanel.tsx 默认定位首个可执行节点。更新 docs/usage.md。npm.cmd run build、npm.cmd run check:deps 通过，使用 node 运行 tests 下 progress-reports、auto-context、subagent、workbench、clipboard-images、paper-delivery、research-desktop、study-tree、usage-total、stream 十个 .mjs 均通过。模拟时钟和分片响应覆盖审批、首段显示、65 秒无汇报、停止保留部分回复。下一步实测真实供应商流式支持，未打包。

## Quillpath v0.1.9 发布

PKG-001/002：package.json、package-lock.json 升至 0.1.9，release/v0.1.9-local 已发布 GitHub Latest。依赖检查、全新配置启动、PPT、图标、安装器 SHA-512 和三个附件 GitHub SHA-256 通过。未签名。EXE 和 latest.yml 匿名 HEAD 200；blockmap 重定向后 TLS 失败，待换网络复核并实测升级。
