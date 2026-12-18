# Quillpath

Quillpath 是一个 Windows 桌面研究工作台。左栏管理任务和项目文件，中间与 AI 对话，右栏预览文档、代码和网页。

## 下载和安装

1. 打开 [GitHub 最新正式版](https://github.com/KimJong-cun/EI-agent/releases/latest)，在 **Assets** 下下载 Windows x64 安装包。新名称为 `Quillpath-Setup-<版本>-x64.exe`，此前发布的安装包仍使用 `EIagent-Setup` 前缀。旧版可在 [全部版本](https://github.com/KimJong-cun/EI-agent/releases)中查看。
2. 双击安装程序，按向导完成安装，再从开始菜单打开 Quillpath。安装时需要解压 Electron 和 Office 工具组件，可能需要几分钟。
3. 点击「更改工作空间」，选择存放论文、参考资料和代码的文件夹。
4. 需要使用 AI 对话时，在「设置 → 模型供应商」填写 OpenAI 兼容服务的 API 基础地址、密钥和模型 ID，再点击「测试对话」和「保存并启用」。

下载前请登录有仓库访问权限的 GitHub 账号。

## PDF 转 Word

从 `v0.1.1` 起，安装版第一次打开时会联网在后台下载并安装 OCR 扩展。安装期间可以继续用工作台。打开 PDF 后，工具栏会显示安装进度。若因断网等原因失败，恢复联网后点击「重试安装 OCR」。

扩展装好后，在 PDF 工具栏点击「转为 Word」，即可在本机识别中文或英文扫描件并保存为可编辑的 `.docx`。之后启动会复用已安装的扩展。

## 常用功能

- 在右栏预览 PDF、Word、Markdown、代码和网页。可在「设置 → 通用」切换暖色浅色、暖灰夜间和极简白色，文档保留原有纸面颜色。
- 在回复中打开文档前后对比，逐项接受或拒绝 Word 改动。全部接受显示绿色，部分处理显示黄色，全部拒绝显示红色。
- 通过对话生成或编辑 Excel 和 PowerPoint 文件。Excel 工具调用本机 Microsoft Excel。Word 和 PowerPoint 的精确分页预览分别调用本机对应的 Office 应用。
- 对话和供应商配置保存在本机。AI 对话会把消息和经授权读取的内容发送给所选模型供应商。

## 从源码启动

开发环境使用 Windows、Git 和 Node.js 24。克隆仓库后，按 [Word 对比演示的初始化步骤](demos/docx-diff/README.md)安装项目依赖、准备 docx-diff 并应用补丁。回到项目根目录执行 `npm.cmd run build`，然后双击 [Quillpath.cmd](Quillpath.cmd)。

## 更多文档

- [完整使用说明](docs/usage.md)
- [开发交接](docs/handoff.md)
- [项目需求与验收](docs/requirements.md)
- [Apache-2.0 许可证](LICENSE)
