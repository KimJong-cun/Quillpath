# 文件差异审阅演示

双击 [打开演示.cmd](打开演示.cmd)，可以用 Edge 试用 Word、代码和 JSON 样例。展开「对比自己的文件」即可选两份本地文件。

- Word 使用 docx-diff 的 Docxodus 引擎，展示正文、表格与单元格、字号、加粗、列宽、分栏、页边距和分页符。右栏切换到「Word 分页预览」时，由本机 Microsoft Word 将审阅结果副本转成 PDF，显示实际分页。
- 左栏逐条接受、拒绝或撤销。右栏文档预览中接受标绿，拒绝后恢复的内容标红。删除或布局改动等没有正文可标的位置用状态提示。待审阅项暂按建议内容显示。两份输入文件只读，红绿标记仅用于界面预览。
- 代码和其他文本用 jsdiff 按行比较，显示原行号、新行号和行内改动。支持 UTF-8 及带 BOM 的 UTF-16。
- Word 和文本共用审阅卡片、操作按钮及红绿配色。Word 可在左栏展开「Word 差异预览」。 [Word 效果](Word版式效果.png) · [代码效果](双栏效果.png)

分页预览需要 Windows 桌面版 Microsoft Word。当前用随附样稿验证，复杂论文排版和样式继承仍待实测。

在新工作区先在项目根目录执行以下命令。

```powershell
npm.cmd ci
npm.cmd --prefix demos/file-diff ci
git clone --branch v1.0.0 --depth 1 https://github.com/docx-diff/docx-diff.git demos/docx-diff/source
npm.cmd --prefix demos/docx-diff/source install --engine-strict=false --no-audit --no-fund
```

已有 `demos/docx-diff/source` 时直接复用该目录和依赖。运行 `& '.\demos\file-diff\打开演示.cmd' --verify` 可用 Edge 验证审阅、分页和文本差异。关闭演示浏览器窗口后，本地服务结束。
