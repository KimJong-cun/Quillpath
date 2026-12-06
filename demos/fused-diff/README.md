# 多文件差异审阅演示

Windows 上双击 [打开演示.cmd](打开演示.cmd)。从左侧列表切换实验报告、TypeScript 和 JSON，审阅决定会在本次会话中保留。

Word 直接嵌入 [docx-diff 演示](../docx-diff/README.md) 的完整页面，并自动加载该演示的原稿和 AI 建议稿。页面包含原稿、AI 改良稿、改动列表和下载工具栏。代码和配置文件用 jsdiff，显示行号与行内差异，中间逐条审阅，右侧实时显示结果。

EIagent 工作台复用本目录的 [text-review.js](text-review.js) 显示 Markdown 行差异和 Word 正文段落差异。工作台按整份建议应用或放弃，在现有预览栏中打开已应用的工作稿。

新工作区按 [docx-diff 重建说明](../docx-diff/README.md) 生成 Word 演示构建，并执行 `npm.cmd --prefix demos/file-diff ci` 安装文本差异依赖。运行 `& '.\demos\fused-diff\打开演示.cmd' --verify` 可在 Edge 验证 Word 页面、表格审阅、文件切换和决定保留。
