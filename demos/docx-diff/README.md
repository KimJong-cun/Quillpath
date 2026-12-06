# Word 对比演示

双击 [打开演示.cmd](打开演示.cmd)，Microsoft Edge 会打开本地对比页并载入「原稿」和「AI 建议稿」。这两份中文样稿使用虚构数据，演示摘要改写、新增实验段落和表格数值变化。

- 左栏显示原稿，右栏显示 AI 改良稿并即时反映审阅决定。
- 点击改动卡片定位正文。**Accept** 保留建议，**Reject** 移除新增内容或恢复原文，并在右栏标记红色 ×。**Reset** 撤销该条决定，**Download** 另存一份 Word。两份输入文件保持原样。
- 关闭演示浏览器窗口即可停止本地服务。

演示复用 docx-diff 1.0.0 的比较引擎、审阅逻辑和导出接口。首次在新工作区运行时，在项目根目录执行以下命令重建双栏演示。

```powershell
npm.cmd ci
git clone --branch v1.0.0 --depth 1 https://github.com/docx-diff/docx-diff.git demos/docx-diff/source
git -C demos/docx-diff/source apply ../two-pane.patch
Push-Location demos/docx-diff/source
npm.cmd install --engine-strict=false --no-audit --no-fund
npm.cmd run build
Pop-Location
```

执行 `& '.\demos\docx-diff\打开演示.cmd' --verify` 可用 Edge 无界面模式验证双栏、接受、拒绝、撤销、导出内容及输入文件字节。
