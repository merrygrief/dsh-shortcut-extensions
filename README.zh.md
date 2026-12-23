# dsh-shortcut-extensions · 快捷键拓展

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Fork](https://img.shields.io/badge/fork-merrygrief-3559e0)](https://github.com/merrygrief/dsh-shortcut-extensions)
[![Platform](https://img.shields.io/badge/platform-DSH_桌面_%7C_网页-3559e0)](https://github.com/deepseek-ai/deepseek-harness)

一个 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 插件，为 DSH 网页/桌面界面增加一层**键盘驱动的快速切换**：模型面板、带提问预览的会话面板、会话循环、查找下一个已回答会话、聚焦输入框、三档权限循环——全部可以在侧栏控制面板里管理。

English documentation: [README.md](README.md)。
- **页头标签** — 在会话标题右侧显示当前工作区名与 git 分支（`conversation.session.header.actions`），每次进入会话都会重新读取分支。
- **页头标签可直接点击** — 点仓库标签复制完整路径；分支标签在分支名后直接显示 lazygit 风格差异（`↑2` 待推送、`↓1` 待拉取），点击即同步：先 fetch，落后则快进拉取，领先则推送；分叉只提示、不自动合并。
- **技能面板**（⌘⇧K）——从 `skills/list` 列出已安装技能，选中后把 `/name ` **插入光标处**，不覆盖你已输入或光标后的内容。
- 工作区与 git 分支标签按名称哈希分配**稳定色相**（彩色标签）。

## 功能

- **模型面板**（`Cmd/Ctrl+Shift+M`）— 模糊搜索；AntD 风格的彩色提供方标签（点标签过滤该提供方）；名字后缀标签（如 `routing group`）；推理能力徽标；常用模型置顶。
- **会话面板**（`Cmd/Ctrl+Shift+S`）— 左右两栏：左侧会话列表，右侧**你的提问预览**（跟随高亮行，防抖 + 缓存）。包含已归档会话（带徽标），Enter 打开时自动恢复归档。
- **会话循环**（`Ctrl+Tab` / `Ctrl+Shift+Tab`，桌面端）— 按侧栏活动时间顺序循环切换。
- **查找下一个已回答的会话**（`Cmd/Ctrl+G`，网页端 `Cmd/Ctrl+Shift+G`）— 跳到最近回答完、你还没看过的会话；没有则跳到正在回答的会话。
- **聚焦输入框**（`Cmd/Ctrl+I`）— 通过宿主 composer 门面恢复光标位置。
- **权限循环**（`Cmd/Ctrl+Shift+P`）— 固定顺序循环：仅可查看 → 工作区内修改 → 完全权限，按一次切一档；完全权限会把 approval 设为 `never`。
- **侧栏控制面板** — 每条指令带实时键帽显示和独立开关；**快捷键速查 tab** 列出宿主全部命令，可本机改键/恢复默认；所有失败都有浮层提示，绝不静默。
- **输入法安全** — 按键处理忽略 IME 合成态（按 Enter 上屏候选字绝不会误选条目）。
- 跟随宿主明暗主题；弹层固定高度，搜索时不跳动。

仓库状态来自一个小型同源 Host 路由，经 `ctx.subprocess` 运行 `git`。页面可见时每两分钟静默执行一次 `git fetch`（窗口重新获得焦点时立即刷新），让领先/落后标记保持最新。同步需要桌面端 Host 的 git 能力；不具备时分支标签仍显示分支名，但同步会提示 git 不可用。

如果工作区根目录没有 `.git`，插件首次检测后会停止自动查询 Git 状态。执行 `git init` 后，切换到其他工作区再切回，或刷新页面，即可重新检测。

## 默认快捷键（macOS 桌面；Windows/Linux 用 Ctrl）

| 指令 | 键位 |
|---|---|
| 模型面板 | ⌘⇧M |
| 会话面板 | ⌘⇧S |
| 权限循环 | ⌘⇧P |
| 查找下一个已回答的会话 | ⌘G（网页端 ⌘⇧G） |
| 聚焦输入框 | ⌘I（网页端 ⌘⌥I） |
| 下一个 / 上一个会话 | ⌃Tab / ⌃⇧Tab |

所有指令都可以在 **DSH 设置 → 快捷键** 或面板的「快捷键速查」tab 中改键；改键仅作用于本机。

## 安装

1. 在运行 DSH 的环境中（例如 WSL）克隆此 Fork：`git clone https://github.com/merrygrief/dsh-shortcut-extensions.git`。
2. 在 DSH 中打开 **插件 → 添加插件**，选择克隆的本地目录，不要使用上游同名 npm 包。
3. 重载窗口（Cmd+R）。

需要包含权限预设插件的标准 DSH web 组合。没有会话大纲投影时提问预览显示提示。

## 说明与限制

- 浏览器会保留部分按键：`Cmd+G` 这类单修饰键绑定仅桌面端可用；`Cmd+Shift+P` 被 Firefox（隐私窗口）占用。
- 桌面应用中 `Cmd+W` 属于原生"关闭窗口"菜单，插件无法接管。
- 改键记录按设备存储（桌面：`userData/keybindings.json`；网页：站点本地存储）。

## 开发

纯 JavaScript，无构建步骤，无 npm 依赖（React 由宿主模块表提供）：

```
dsh-shortcut-extensions/
├── package.json        # 清单：bundle patch + dsh.client 声明
├── cordis.patch.yml    # Loader 补丁：一行 insert
├── index.js            # Host 半（同源 git 路由：标签状态 + 拉取/推送）
├── client.js           # 全部 UI/逻辑（Client 半，经 ModuleLoader 注册）
├── locale/zh.json      # 展示元数据 + 词典（中/英）
├── locale/en.json
└── icon.svg
```

## 图标 / Icons

- 图标：[Lucide](https://lucide.dev)（`keyboard`、`cpu`、`messages-square`、`arrow-left`、`arrow-right`、`search-check`、`text-cursor-input`、`shield`、`shield-half`、`panel-left`、`message-circle`、`layout-grid`、`message-square-plus`，ISC 许可证）。

## 许可证

[MIT](LICENSE)
