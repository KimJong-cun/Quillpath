# EIagent 首版界面需求

首版目标是在同一桌面窗口中发起任务、查看回复、打开附件并继续提问。交互参考 ChatGPT 桌面版，视觉按 macOS 桌面风格理解，采用系统字体、浅灰侧栏、细分隔线和紧凑工具栏。

## 用户已确认的交互与验收用例

| 编号 | 行为 | 验收方法 |
|---|---|---|
| UI-001 | 左侧任务与文件栏、中间对话栏、右侧预览栏均可调整宽度 | 三栏打开，分别拖动两条分隔线，检查三栏均可改变宽度。放宽 PDF 区域后仍能在对话栏输入。 |
| UI-002 | 各栏可独立关闭并恢复 | 依次测试每栏的 ×，剩余栏填满可用空间。通过窗口级「布局」入口重新打开各栏。 |
| UI-003 | 点击对话中的 PDF 附件直接预览 | 关闭右栏，点击报告 A 的附件，右栏展开并显示 A 的实际页面。再点击报告 B，检查当前页面属于 B。 |
| UI-004 | 每个打开的文件有独立标签页 | 同时打开 A 和 B，关闭 A 的标签，仍可查看 B。再次点击 A 的附件可以重新打开。 |

## 原型方案

左栏展示任务和文件树，中栏提供消息、附件卡片与输入框。用示例回复和真实 PDF 走通「新建任务 → 输入要求 → 打开附件 → 对照页面继续输入」。拟支持重复点击附件时聚焦已有标签、同一会话内恢复阅读位置，以及调整布局时保留草稿。

## 待确认事项

- Agent 优先面向论文写作、科研绘图还是通用文件任务，会影响左栏的业务入口。
- 应用重启后是否恢复已打开文件及阅读页码。

## 候选技术栈

桌面壳建议采用 Tauri 2，前端采用 React、TypeScript 和 Vite。三栏布局、消息组件和 PDF 渲染分别评估以下开源项目。当前为选型建议，依赖版本待实施时核实。

- [Tauri](https://github.com/tauri-apps/tauri)
- [react-resizable-panels](https://github.com/bvaughn/react-resizable-panels)
- [assistant-ui](https://github.com/assistant-ui/assistant-ui)
- [PDF.js](https://github.com/mozilla/pdf.js)

新增需求时记录用户场景、起始状态、操作、可观察结果和待确认问题。[GitHub Spec Kit 需求模板](https://github.com/github/spec-kit/blob/main/templates/spec-template.md)
