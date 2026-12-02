# Macro 系统组件与交互迁移

**状态：四批已落地，12 个前端路由共用一个 React 根。** coss ui 采用官方 registry 的 React 源码；保留编辑部双主题和 ECharts。切换 UI 不迁移 SQLite，也不调整评分 v3、分析规则或采集。入门请先读 [Modern Web Guidance 项目练习](modern-web-guidance-lab.md)。

## 从计划到可验证的交互

| 批次 | 已落地 | 如何验证 |
|---|---|---|
| 1 · 筛选与导航 | 历史区间 Popover 和日期校验；Circle 分区链接与情景单选 | 首页切到 2020 年：六张历史 KPI 改期，当前评分不变、不重取。复制第二曲线地址，刷新并后退。 |
| 2 · 公共交互 | 数据源健康详情与采集进度；AI 配置的 Dialog / Field / Input / Button；短解释与长说明分开 | Tab 留在模态表单，Esc 焦点还给发起按钮。提交失败仍保留输入；编辑时留空不发密钥。切换设置分区保留未保存的提示词草稿。 |
| 3 · 研究证据 | 7 个宏观详情、图表读数表、完整报告；Circle 按分区加载；算力公司直选、同口径多选、来源 Sheet | 键盘查看负贷款值和单位；关闭报告回到「查看全文」。Circle 局部失败只重试对应来源，日志展开才读。算力可直达板块与逐期来源，关闭后回原处。 |
| 4 · 收口 | React Router、单一全局状态；旧 Vue、Pinia、vue-echarts、临时 React 宿主全部移除 | 清洁安装、类型检查、生产构建。直接访问所有路径，两种主题下浏览并切换。页面浏览不会触发采集、提示词保存或模型调用。 |

## 下一次改组件从哪里开始

- [外壳、导航与状态](../../frontend/src/react/App.tsx)：全站只有一个根；每页按需加载。`filters`、`theme`、`refresh` 以 React 原生外部状态订阅共享；宏观与 Circle 分别通知数据更新。算力不显示采集按钮，也不读取宏观日期。
- [共享图表](../../frontend/src/react/charts.tsx)：折线、柱状、散点、雷达沿用原来的 option。图与键盘可读的表共用同一序列，减少动画仍可直接读 KPI；不要另算一套显示结果。
- [coss 来源、摘要与许可](../../frontend/src/coss/ui/PROVENANCE.md)：组件来自 [coss ui](https://coss.com/ui)，本地保存，不用运行时 CDN。上游 Tailwind 4 风格适配到本项目 token，保留官方的焦点、选择、定位与 Portal 行为。更新时先对比 registry 原始源码。
- 选组件先问行为：**换页面用链接**（支持复制、修饰键与浏览历史），**改一个情景用单选**，**同业比较用多选**。短解释用 Tooltip；长口径、触屏说明用可点击的 Popover；需要阻止背景操作的表单和逐期证据才用模态。自然合适的链接、表格、折叠和月份输入保留 HTML 语义。
- 保留原有的报告、Circle 和算力地址；算力来源使用 `/ai-compute?series=<系列ID>#compute-<板块ID>`。证据读取按发布版本核验，不把未披露、未汇总或不同口径当作零。

## 本地验收

```sh
cd frontend
npm ci
npm run test:run
npm run build
npx playwright install chromium
npm run test:coss
```

macOS 可用 `CHROME_BIN='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' npm run test:coss`。单独验证 WebKit：`npx playwright install webkit` 后执行 `WEBKIT=1 npm run test:coss`。测试启动生产包的独立预览，接口使用本地 fixture。保存失败、显式重生成等写操作也只打到 fixture。CI 先编译，再跑 Chromium。

2026-11-23 验收：前端 69 项单测、Chromium 桌面与窄屏 24 项、WebKit 桌面 12 项通过；另有 22 项后端契约、静态托管和 OpenAPI 回归通过。真实数据库副本在 Chrome 1440px / 390px 遍历 12 个路由，7 个宏观详情共 32 张图卡，未发生越界横滚、页面异常或写请求。另逐一切换 Circle 四区、算力六个板块（17 张图），打开 31 期 CapEx 来源。浏览器模拟窄屏不等于 iPhone 真机测试。ECharts 仍是最大的按需包；更换组件库本身不意味着首屏下载量下降。
