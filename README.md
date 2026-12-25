# 计划模式快捷键 · DSH Web

在活动会话主输入框按 **Shift+Tab** 开启或关闭计划模式。看输入框工具栏原生的「计划」标记确认状态。打开补全菜单时，Shift+Tab 仍由补全处理。可切换时此键取代反向移焦；普通 Tab 不变。没有独立模式设置，也不调整权限、审批或快捷键绑定。

在「快捷键拓展 → 快捷键速查」中搜索 `计划模式`、`plan mode` 或 `Shift + Tab`。计划插件 1.0.1 通过 `registerFixed` 注册只读条目并保留该组合键，不添加第二个执行器。快捷键拓展 1.4.4 起支持过滤固定项。禁用计划插件后该条目自动移除。

## 安装与回滚

不按 DSH 版本拒绝安装。与参考版本不同时，首次加载会显示提示（同站点与本体共用记录）。提示不阻止使用；宿主未提供版本时跳过提示。允许安装不代表已验证兼容。若必要服务未加载，组件可能无法启动；启动后发现关键方法缺失会提示并让出按键。

适配 DSH 0.3.0-rc.4，使用原生 conversation、plan 和 commands。主仓库 `main` 的 `plan-toggle/` 用 `git subtree split --prefix=plan-toggle` 导出为同仓库 `plan-toggle` 分支。**不要用仓库根目录的 main 重装 shortcut-ext**。在插件管理中添加 `github:merrygrief/dsh-shortcut-extensions#plan-toggle`，可将分支名换成已审核的该分支提交 SHA 固定版本。也可检出该分支后添加本地目录。启用作用于当前 profile 的所有会话；刷新 Web 页面。回滚：禁用或移除 `dsh-plan-toggle` 并刷新。不需恢复键位，也不改变已选的原生模式。

## 接口和冲突记录

- 基线：Web profile，已装 shortcut-ext 1.4.2，主仓库 1.4.3。原生 `conversation.input.plan` 为独占槽，不替换它。注册 `conversation.input.left` 列表项，从槽取得 sessionId、useAccess('commands/execute') 和 useProjection('plan')。原生 `PlanModeControl.tsx` 使用 `pending ? !active : active`；忙时命令可排到下一步或抵消之前的请求。依据安装源码，不是手动测试。
- `ctx.remote.commands.execute(sessionId, '/plan' 或 '/plan off', [], signal)`：空参数、空附件，避免触发带消息的 steer。检查 `ok`、`value.result.kind === 'success'` 和目标投影。拒绝或 10 秒未确认时释放锁、刷新原会话投影，不重试。中止等待不保证撤销已被主机接受的请求。
- 未发现内置可配置计划切换或 shortcut-ext 默认 Shift+Tab 绑定；后者的桌面会话切换使用 Ctrl+Tab / Ctrl+Shift+Tab。未读取设备自定义绑定。DSH shortcuts 的 Web 手势只传 code 等字段，不含原始 key、cancelable 和事件路径，故仅注册一个页面捕获监听。Lexical `keymap.ts` 在补全时用 `tabBack` 退出，故让出 `[data-trigger-menu]` 等浮层。主界面靠 `data-conversation-variant`、`data-conversation-session`、`data-composer-card`、`data-composer-input` 和 `retainedBy.mainView` 交叉验证。升级前复查这些标记和槽契约。

## 验收

在主仓库执行 `npm run check`，覆盖版本提示、双语速查搜索、按键过滤、主会话范围、状态反转、重复/在途、投影与响应顺序、跨会话、失败恢复、超时及卸载。测试使用独立函数与服务替身，不证明真实页面事件、渲染或焦点结果。

以下真实 Edge 桌面物理键盘项目均待测（无浏览器控制，版本未知）：

- [ ] 记录 Edge 版本；禁用本插件，手动用空 `/plan` 和计划标记开关，核对忙碌时表现、权限和审批。检查自定义绑定。
- [ ] 在测试页 DevTools 临时执行下方诊断，仅按测试组合键，观察事件是否到达、是否可取消、是否已被消费；结束立即清理。捕获阶段不能证明后续监听器的处理结果，需同时观察焦点。
- [ ] 启用后用多行中文、选区和附件连测开、关、手动后再切；焦点、选区、草稿、附件、权限不变，无消息发送。
- [ ] 长按、慢网连按、切到 B 后 A 返回，核对不重复且 B 不受影响。拒绝、离线、超时后恢复可再切。
- [ ] 普通 Tab、附加修饰键、输入法、搜索、弹窗、菜单、补全、编辑器、终端、地址栏、无会话、状态未知或不可用保持原行为。
- [ ] shortcut-ext 共存，刷新、重载后无双触发；禁用刷新后恢复反向移焦。

```js
const probePlanKey = e => {
  if (e.key === 'Tab') console.log(e.key, e.shiftKey, e.ctrlKey, e.altKey, e.metaKey,
    e.target.tagName, e.target.getAttribute('role'), e.cancelable, e.defaultPrevented)
}
window.addEventListener('keydown', probePlanKey, true)
// 测试后单独执行：window.removeEventListener('keydown', probePlanKey, true)
```
