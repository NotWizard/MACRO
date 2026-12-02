# Modern Web Guidance：用 Macro 练习

目标不是背 API，而是学会从“用户想做什么”推导出“浏览器应该怎样响应”。[官方入门](https://developer.chrome.com/docs/modern-web-guidance) · [指南仓库](https://github.com/GoogleChrome/modern-web-guidance)。这是开发资料，不是要打进网页的 JS，也不需要全局安装。

## 第一课：搜索一个行为，再读一篇原文

本轮实际用过的命令（1.0.1 为这次查阅版本）：

```sh
npx --yes modern-web-guidance@1.0.1 search "toggle nonmodal popover"
npx --yes modern-web-guidance@1.0.1 retrieve declarative-dialog-popover-control
```

搜索“打开非模态弹层”，而不是“优化 Vue 宏观看板”。前者会返回可以逐篇阅读的指南，后者把产品、框架和好几个问题混在一起。读完先问：这个动作是否要阻止访问背景？如果只是选月份，通常不要；如果正在编辑模型配置，就需要把编辑会话和背景分开。

在空白 HTML 中粘贴，先观察原生行为：

```html
<button popovertarget="period-help">统计口径</button>
<div id="period-help" popover>这里的月份是观测期，不是数据发布日期。</div>
```

用鼠标点开、点击外部、用 Tab 聚焦触发器、用键盘打开并按 Esc。注意 **Popover 不等于模态框，也不会自动决定内容的无障碍名称和角色**。再对照[官方声明式控制指南](https://github.com/GoogleChrome/modern-web-guidance/blob/main/skills/modern-web-guidance/guides/ui-behaviors/declarative-dialog-popover-control.md)：它还介绍了 `commandfor`。实际采用前应对照目标浏览器的 [Baseline](https://web.dev/baseline) 和 MDN 兼容表，不把最新语法当作全平台最低要求。需要模态时对照 [dialog 指南](https://github.com/GoogleChrome/modern-web-guidance/blob/main/skills/modern-web-guidance/guides/ui-components/dialog.md)；不能只在一个普通 div 上写 aria-modal。

**回到项目练习：** 在综合概览的「历史关键指标」打开「自定义」，输入起始 2021-01、结束 2020-12。预期：弹层不消失、错误文字说明怎么改、数据不变；修正后才请求历史数据，当前评分仍是最新观测。关闭后焦点应返回原按钮。这里实际使用 coss Popover 的受控 React 组件（由 Base UI 提供交互），不是把上面的原生片段再叠一层。

## 第二课：长得一样的按钮，不一定是同一种控件

| 用户动作 | 合适的语义 | 自测 |
|---|---|---|
| 去 Circle 的“第二曲线” | 有 href 的链接；当前项有 aria-current | 可复制、开新标签、刷新、后退 |
| 把利率情景从当前改为 +25bp | 一个命名的单选组 | 方向键换值，只选中一项，URL 不变 |
| 勾选多家公司做对照 | 多选，而不是互斥的 Tabs | 增减一家不清除其余公司 |
| 只想知道一个术语的简义 | 短提示；长公式或需复制的来源用可停留的说明面板 | 键盘、触屏都能读，不只依赖 hover |

在 [coss Segmented Control](https://coss.com/ui/docs/components/segmented-control) 中，视觉容器与行为可以分开。对照本项目 `frontend/src/coss/choices.tsx`：同一个上游组件分别渲染 nav/a 和 RadioGroup/Radio。**不要给链接补上 tabs 的方向键规则，也不要用切换页面的控件触发采集。**

## 第三课：练习验证而非只看截图

先在桌面只用键盘完成一次读数，再在窄屏与减少动画模式重复。检查：焦点在哪里、Esc 会关哪一层、错误有没有被朗读、刷新后能否回到同一证据、切换是否产生意外写请求。对性能要区分首次下载、解析和交互后延时；分包并不等于少下载。Chrome 跑通之后仍要单独测 Safari/WebKit，不把 Chromium 的移动尺寸模拟当成 iPhone 实机。

可重复的浏览器练习：见[迁移计划与验收命令](coss-migration.md)。建议每次迁移只选一个交互，记录“原生预期 → coss 实现 → 浏览器验收”，而不是按组件目录逐个换皮。

## 第四课：在迁移后的真实页面练习

1. **AI 设置 → 新增模型**。用 Tab 走完字段，按 Esc。焦点应回到「新增」；打开和取消不应产生保存或连接测试请求。这里可以对照 [coss Dialog 示例](https://coss.com/ui/docs/components/dialog)。
2. **信用周期 → 新增人民币贷款 → 数据表**。不用鼠标，找到同一个月份的原数值和单位。表格有标题、列头和分页；它读取图本身的序列，不另算同比。
3. **算力 → 客户投入 → 一条资本开支来源**。复制当前地址到新标签；它应该打开同一板块和同一条证据。按 Esc 后仍留在对应板块，不能跳回总览。对照 [coss Sheet](https://coss.com/ui/docs/components/sheet)。
4. **在触屏上点指标旁的 ⓘ**。短说明在桌面可以聚焦或悬停；触屏不依赖 hover，点击后可阅读，再点外部关闭。

练习时先说出动作对应的语义，再看实现。若只验证“点击后能打开”，会漏掉导航历史、返回焦点、取消和失败时是否丢输入这些最容易退化的路径。
