# 前端开发约定

**版本** 1.2.0 · **更新日期** 2026-11-29

适用于公开网站、业务应用、管理后台，以及桌面应用和本地启动器中的 Web 界面。

**第 1 节规定交付结果。** 凡改动涉及相应场景，都必须满足该项约束，更换工具后仍按同一标准验收。**第 2 节规定默认实现。** 先执行项目已明确的约定，再复用能满足要求的已有实现。新项目或现有实现存在缺口时，按对应场景选择工具。

## 1. 必须遵守的约束

| 适用场景 | 必须达到的结果 | 怎么验收 |
| --- | --- | --- |
| 导航、控件与弹层 | 导航使用链接，动作用按钮。字段与可见标签关联，纯图标操作有可访问名称。键盘焦点清晰可见，浮层和固定栏不得完全遮挡当前焦点。模态弹窗管理打开、关闭和回焦。 | 按角色和名称定位主要控件，用键盘完成一条主要流程。打开弹窗，核对初始焦点、关闭方式及关闭后的焦点位置。关键说明也能通过焦点或点击取得。 |
| 控件与布局 | 同一职责的控件使用一致的高度、字号、图标和间距。选择框与同组输入框等高，箭头垂直居中并有独立留白。正文可单向滚动，确需二维布局的表格、地图、长公式可在自身容器内滚动。 | 在 320 CSS px 和目标桌面宽度检查长标签、长选项、加载中的按钮及展开的操作栏。按钮不会因加载而跳动，文字、箭头和主要操作互不遮挡。 |
| 文字、主题与日期 | 页面声明正确的语言，必要时用 `lang` 标识异语内容。用户可见文案、错误和辅助名称使用项目的文案入口。日期按业务时区取值，再按界面语言格式化。支持主题切换时须保留用户选择。 | 用项目字体和回退字体检查中西文、数字和长译文。用跨午夜的记录核对列表与详情。硬刷新核对系统主题和手动选择，服务端渲染页面还需核对水合前后首屏。 |
| 异步数据与写入 | 区分加载、无结果、失败和成功。查询变化后，旧结果不得作为新查询的可选项。提交期间防止重复写入，失败保留输入并指出修正或重试位置，成功呈现可确认的结果。 | 模拟慢响应、乱序响应、连续提交和一次失败后的重试。验证最终记录、界面状态和保留的输入。 |
| 数据边界与代码 | 外部数据在入口校验或缩窄类型。有权限要求的共享记录，由服务端复核输入、权限和资源归属。本机持久化操作由相应的数据层校验。名称表达业务含义，React 渲染保持纯净，派生值由源数据计算。 | 在边界测试中覆盖无效输入，涉及权限时覆盖越权请求。核对状态的拥有者，确认渲染不触发写入，props 和 state 均通过新值更新。 |
| 动效、拖拽与重型资源 | 尊重 `prefers-reduced-motion`。业务内容与操作在动画中断后仍可用。应用实现的非必要拖拽须提供等效的单指针点按操作。模型等重资源须预留空间，加载失败时保留文字、海报或可继续的操作。 | 开启减少动态效果，用点按完成一次原本依靠拖拽的任务，例如用“上移／下移”排序。在目标移动设备上检查慢网、资源失败和图形上下文不可用时的页面。 |
| 依赖、复制与升级 | 依赖版本以项目清单和锁文件为准。复制组件、字体、图片或模型时记录来源和许可，可版本化的内容记录版本及本地改动。跨项目分发须有相应授权。 | 对照引入的文件、来源与授权。升级复制的组件时逐文件核对本地修改，复测其关键交互。 |
| 构建与交付 | 前端代码变更执行项目的类型检查、lint 和生产构建，并在实际交付形态验证受影响的关键路径。需被收录的内容页可直访，初始 HTML 含标题、正文和可爬取链接。 | Web 流程在生产构建验证。桌面窗口、进程通信或本机数据受影响时，在打包应用中验证。记录命令、结果和未覆盖条件。 |

### 浏览器兼容与参考依据

引入新 HTML、CSS 或浏览器 API，或改变焦点、表单校验、动效及回退行为时，实现前必须阅读 Google Modern Web Guidance 中与任务相关的**完整指南条目**。默认使用环境中已有的工具。工具不可用时，从官方项目的指南索引按主题打开全文。[Google Modern Web Guidance 官方项目与完整指南索引](https://github.com/GoogleChrome/modern-web-guidance)

例如，修改模态弹窗的键盘行为时，先检索任务，再读取匹配条目。若 CLI 返回文件路径，继续打开该文件阅读全文。

```sh
npx modern-web-guidance@latest search "modal dialog keyboard focus"
npx modern-web-guidance@latest retrieve dialog
```

在相关变更说明中记下采用的条目和版本或提交。需复现检索结果时，将示例两处的 `@latest` 换为同一已记录版本。指南与规范有冲突时，以相应的规范原文判定要求，再用项目目标浏览器或 WebView 验证实现和回退。例如，核对固定底栏是否完全遮挡获焦控件时，依据 WCAG 2.2 的焦点可见要求，并实际用 Tab 键走到最后一个控件。[WCAG 2.2 焦点遮挡准则](https://www.w3.org/TR/WCAG22/#focus-not-obscured-minimum)

## 2. 默认选型、更换条件与验证方法

先在对应表格中找到用户要完成的任务。现有实现已通过该行验证时继续复用。只有出现表中所述的能力缺口、宿主限制或实测瓶颈时，才引入替代方案。决定更换时，在已有变更说明中写清缺口、比较结果和影响范围。框架迁移或整套组件替换单独评估。下表提供官方文档或维护者仓库入口。没有对应用户任务时，跳过该行。

[架构与宿主](#architecture) · [设计系统与组件复用](#design-system) · [导航、反馈与复杂控件](#interaction) · [请求、状态、表单与国际化](#application-data) · [编辑、上传与媒体](#content-media) · [图表、动画与 3D](#visualization) · [业务专用视图](#specialized) · [测试与运行观测](#quality)。

<a id="architecture"></a>

### 2.1 架构与部署宿主

先确定**哪些路由需要按请求生成内容、受信任的写入在哪里执行、最终交付到哪个宿主**。同一应用可按路由采用不同渲染方式。

| 场景 | 默认方案 | 何时换 | 怎么验证 |
| --- | --- | --- | --- |
| 正文可预生成，搜索、筛选等只占局部 | [Astro][astro] 静态输出，按交互区域加载客户端代码。 | 个别路由需要会话或个性化时，先评估宿主适配器与按需渲染。主要流程都需要请求时取数、鉴权与写入时，再评估全栈框架。 | 直访内容页并检查初始 HTML。在目标宿主打开个性化路由，验证不同会话取得正确内容。 |
| 有独立后端的 React 后台、仪表盘或浏览器工具 | [Vite][vite] + [React][react] 构建前端，由现有 API 承担共享数据读写。 | 公开路由开始需要预渲染或 SSR 时，先判断能否仅处理这些路由。若主要需求是用统一路由组织加载、提交及 SSR，可比较 [React Router Framework Mode][router]。 | 在真实部署路径直访深层 URL，检查刷新与回退。有写入流程时，核对提交后的数据。 |
| 新建 React 全栈应用，核心流程依赖服务端组件、会话及写入 | [Next.js App Router][next]。页面和布局默认在服务端取数，事件和浏览器 API 收在小型客户端组件。 | 宿主只提供静态文件时，将请求时会话和写入放入独立服务。端到端类型化路由和查询参数构成主要需求时，可用同一路由对照 [TanStack Start][start]，并单独核对所需的服务端组件能力。 | 在目标宿主跑通一条公开直访和一条登录后的写入路径，检查缓存隔离、写后可见性以及构建部署步骤。 |
| 已确定 [Vue][vue] 或 [Svelte][svelte] 技术路线 | 沿用既有框架。新建全栈项目分别默认 [Nuxt][nuxt]、[SvelteKit][kit]。 | 现有项目只需客户端渲染且后端独立时，沿用现有构建入口。某些路由需要不同渲染策略时，先使用框架的路由级能力。 | 选取实际使用的渲染模式，直访代表路由，检查响应、客户端导航和部署产物。 |
| 桌面或离线 Web 界面 | 沿用现有宿主和前端构建链。视图偏好本地持久化，本机业务记录经受信任的数据层读写。 | 浏览器离线记录可用 [IndexedDB][indexeddb]。需要原生集成时，依赖一致 Chromium 环境或 Node.js 生态可选 [Electron][electron]，接受系统 WebView 和 Rust 构建链时可比较 [Tauri][tauri]。 | 在实际交付形态检查冷启动、离线读写、重启后恢复。涉及本地服务时验证服务未就绪或启动失败。 |
| 搜索收录与分享预览 | 公开页面从路由生成标题、摘要、规范网址和分享图，优先使用框架能力，如 [Next.js Metadata][next-meta]。 | 静态页面多到难以手工维护站点地图时，从公开路由生成，例如 [Astro sitemap][astro-sitemap]。 | 直接读取详情页的响应 HTML，核对标题、canonical 和分享图。检查站点地图仅列出应公开收录的页面。 |

<a id="design-system"></a>

### 2.2 代码组织、设计系统与组件复用

| 类别 | 默认方案 | 何时换 | 怎么验证 |
| --- | --- | --- | --- |
| 语言与目录 | 新交互型 React 项目用 [TypeScript 严格模式][ts]。依框架组织路由，将业务功能、共享 UI、数据适配和主题分开。 | 现有仓库已有等价结构时沿用。多个业务域稳定复用同一实现后，再提取共享模块。 | 类型检查通过。从一个路由能追到业务组件、数据入口和测试，仓库说明能找到这些入口和验证命令。 |
| 代码检查与格式化 | 沿用项目配置。新 JS/TS 工程默认用 [ESLint][eslint] 检查代码规则、[Prettier][prettier] 格式化。 | 希望合并工具链时，用 [Biome][biome] 对照实际使用的规则、插件及文件类型。 | 用现有源文件比较诊断、自动修复与格式差异，验证编辑器和 CI 使用同一份配置。 |
| 样式与控件规格 | 简单页面用 CSS。新交互型 React 界面默认 [Tailwind CSS][tailwind] 配合语义 CSS 变量。字体、颜色、焦点、间距和控件尺寸由项目设计变量与组件变体管理。 | 已有样式体系可表达这些语义时直接复用。紧凑表格、标签或触屏场景需要另一种密度时，在共享组件定义变体。 | 把同组按钮、输入和选择框放在同一页，对照常态、长文案、禁用和加载状态检查尺寸及对齐。支持多主题时复测对比度与焦点。 |
| 响应式版式、字体与设计变量 | 用 CSS Grid、Flex 和项目字体排版。组件宽度取决于侧栏或面板时，优先用 [CSS 容器查询][container]。 | 需自托管开源字体时可用 [Fontsource][fonts]，核对字重、字形与许可。只有同一套设计变量要输出到多个平台时，再用 [Style Dictionary][tokens] 转换。 | 在窄容器和宽容器各渲染一次，检查字体加载前后的换行、中西文回退，并核对明暗主题的输出值。 |
| 配色与视觉素材 | 沿用品牌色、项目图标和已有素材。缺少明暗色阶时可从 [Radix Colors][color] 取色，再映射为背景、文字、边框等语义变量。 | 需要插画或三维材质时，可分别从 [unDraw][illustrations]、[Poly Haven][assets] 选择，按素材及分发方式核对许可。 | 用实际字号检查文字、焦点和告警状态的对比度。核对导出尺寸、下载体积、来源和署名要求。 |
| 明暗主题与首屏 | 先用 CSS 语义变量和 [prefers-color-scheme][color-scheme] 跟随系统偏好。手动选择需优先于系统设置并跨刷新保留。 | 已有主题提供器时复用。Next.js 项目需要在服务端渲染、用户选择和首屏样式之间同步时，可用 [next-themes][themes]。 | 分别验证首次访问、手动切换、系统主题变化与硬刷新，核对首屏闪烁和水合警告。 |
| 基础组件与图标 | 优先原生 HTML 和项目组件。新 React 项目需要可组合交互组件时默认 [shadcn/ui][shadcn] + [Base UI][base]，图标默认按需引入 [Lucide][lucide]。 | 已有 [Radix][radix]、[coss][coss] 或自有控件且行为合格时继续使用。Vue 或 Svelte 需要无样式交互组件时，可分别选 [Reka UI][reka]、[Bits UI][bits]。复制前核对基座、样式主版本和目标宿主。 | 用一个按钮、一个有标签的选择框、一个弹窗验证按名称定位、键盘操作、焦点返回和主题。 |
| 页面区块与现成视觉效果 | 先组合项目组件。需要登录页、侧栏或仪表盘骨架时，从 [shadcn Blocks][blocks] 选结构并接入本项目主题。 | 已确定具体视觉效果且 CSS 实现不足时，可从 [Magic UI][magic] 或 [React Bits][react-bits] 选单个组件。 | 核对该区块的来源、许可和新增依赖。以真实文案验证窄屏、键盘、主题及减少动态模式。 |
| 重表格与重表单 | 从现有表格、表单及字段组件开始。 | 确需虚拟滚动、跨页选择或多字段联动，且现有组合难以维护时，再比较 [Ant Design][ant]、[Mantine][mantine] 及必要扩展。 | 用一张真实业务表验证选择、编辑、校验和键盘流程，对照核心库与扩展各自承担的功能，以及迁移成本。 |

例如，Next.js 可在 `src/app/` 组合路由，在 `src/features/<业务域>/` 组织领域交互，在 `src/components/ui/` 维护控件，在 `src/lib/` 放接口适配与格式化。主题可集中于 `src/styles/tokens.css`，跨路由测试可放在 `tests/`。组件名表达业务对象，事件名表达动作，例如 `ArticleFilters` 与 `onCategoryChange`。跨项目共享组件保留通用行为，业务文案、权限与取数归所属项目。

<a id="interaction"></a>

### 2.3 导航、操作反馈与数据密集界面

| 类别 | 默认方案 | 何时换 | 怎么验证 |
| --- | --- | --- | --- |
| 导航、菜单与弹层 | 页面跳转用链接，少量互斥选项用原生选择框。确认、菜单、组合框和提示分别复用组件库的对应部件，按 [WAI-ARIA 交互模式][apg] 选择角色。 | 项目部件缺少所需键盘行为时，优先补用同基座组件，如 [Base UI Dialog][dialog]。只有锚点跟随和避让超出原能力时，再用 [Floating UI][floating] 处理定位。 | 用 Tab、方向键和 Esc 完成对应操作，核对焦点返回。滚动容器或靠近视口边缘时，弹层内容仍可读、可点。 |
| 操作反馈与通知 | 字段错误就地显示，页面保留可查的状态。简短异步反馈用可被辅助技术感知的[状态消息][notifications]。 | 多个页面需要统一的非阻塞通知队列、撤销入口或任务提醒时，React 可用 [Sonner][sonner]。 | 触发成功、失败和连续通知，确认关键错误在提示消失后仍可查，读屏能收到反馈且焦点留在任务中。 |
| 搜索与命令面板 | 少量本地选项直接筛选，大型或有权限限制的数据调用现有搜索接口。 | 本地集合需要模糊匹配时选 [Fuse.js][fuse]，公开静态站需构建时全文索引时选 [Pagefind][pagefind]。需要全键盘命令入口时再采用 [cmdk][cmdk]，按业务需要接入搜索结果或可执行命令。 | 测试中文输入法确认、无结果、快速改词和键盘选择。大集合测响应时间，私有数据核对查询权限与索引范围。 |
| 日期与区间选择 | 单个业务日期优先原生日期输入，展示使用本地化格式。 | 需要起止联动、禁选规则或多历法键盘操作时，React 可选 [React Aria DateRangePicker][date-range]。 | 用键盘输入和选择跨月区间，检查禁用日期、起止顺序、业务时区和回填值。 |
| 横向图库与轮播 | 图片用可滚动列表和 [CSS Scroll Snap][snap]，提供可点按的上一个、下一个入口。 | 需要循环、可变宽度和受控导航时，可用 [Embla Carousel][embla]。自动播放需有暂停入口并尊重减少动态偏好。 | 用键盘、触屏和按钮浏览首尾图片。缩放或加载失败后核对焦点、当前位置和替代文本。 |
| 拖拽排序 | 顺序调整先提供上移、下移或移动到目标位置的按钮。 | 确需拖拽列表、看板跨列或碰撞定位时选 [dnd kit][dnd]。[Motion][motion] 可用于位移动画。 | 分别用鼠标、触屏、键盘和点按替代入口完成排序，取消后核对原顺序，保存后刷新核对最终顺序。 |
| 数据表格与长列表 | 少量数据使用语义表格、原生列表和分页。 | 要保留项目外观但需列排序、筛选、选择时用 [TanStack Table][table]。实际瓶颈是同屏 DOM 数量时，再配 [TanStack Virtual][virtual]。筛选或聚合的数据范围超过客户端已加载记录时交给接口处理。 | 用真实行数检查滚动、排序、分页与跨页选择。验证虚拟化后焦点、表头与当前行关系，以及离屏记录的选择状态。 |

<a id="application-data"></a>

### 2.4 数据、状态与表单

| 类别 | 默认方案 | 何时换 | 怎么验证 |
| --- | --- | --- | --- |
| 输入草稿与局部状态 | 输入与展开状态放在当前组件，共享时先提升至最近的共同父组件。 | 多个独立区域需同步读取和更新同一份纯客户端状态时，再用 [Zustand][zustand] 或项目已有状态库。 | 改动一个输入，核对相关视图同步，取消或卸载后按预期保留或释放。 |
| 导航条件与长期偏好 | 需要分享或随前进、后退恢复的筛选、排序、分页放入 URL。需要跨启动恢复的偏好使用项目的本地偏好存储。 | 简单查询用 [URLSearchParams][url-state]。多个页面重复维护类型化查询参数时，可用 [nuqs][nuqs]。显式 URL 值优先于本地偏好，未提交的草稿留在组件内。 | 用复制链接、刷新和回退验证导航。用关闭后重开验证偏好，再用带显式参数的链接验证优先级。 |
| 服务端数据 | 用现有路由或接口加载，定义缓存有效期与写后失效范围。 | 多个客户端视图确需共享缓存、重取、去重或写后同步时，再引入 [TanStack Query][query]。 | 同一记录在两个视图间切换，模拟过期、失焦后返回以及写入成功，检查请求次数与显示的数据。 |
| 请求、取消与接口契约 | 复用项目请求入口，通过 [Fetch API][fetch] 处理 HTTP 状态，用 AbortController 取消过期请求。 | 后端提供稳定的 OpenAPI 描述且手写参数或响应类型经常漂移时，可用 [openapi-fetch][openapi] 与生成的类型。 | 覆盖非成功状态、弱网、取消和乱序返回。接口定义变更后运行类型检查，并用实际响应验证关键字段。 |
| 实时更新与推送 | 低频更新先用刷新或有节制的轮询。需要持续接收服务端事件时可用 [EventSource][events]，需要双向通道时可用 [WebSocket][socket]。 | 服务端也采用相同协议且需要房间、确认或自动重连时，可选 [Socket.IO][socketio]。 | 模拟断线、重连、重复事件和切换页面，核对恢复后的数据、去重及订阅释放。 |
| 登录与会话界面 | 复用现有身份服务和 SDK，界面处理登录、退出和会话过期，权限在受信任的数据边界复核。 | 新建 TypeScript 全栈应用需要自管会话及认证流程时，可评估 [Better Auth][auth]。已有统一登录时使用其官方客户端。 | 验证直接打开受限路由、过期后重新登录、退出后的回退，以及权限不足时的服务端响应。 |
| 本地与离线存储 | 少量非敏感偏好使用宿主偏好存储，浏览器中的结构化离线记录选 [IndexedDB][indexeddb]。 | 多表索引、事务和版本迁移已使原生调用难以维护时，可用 [Dexie][dexie]。云同步需另定义冲突处理。 | 用旧版本数据升级后读取，检查离线写入、重启恢复及存储不足时的反馈。 |
| 离线页面与资源缓存 | 普通网站沿用 HTTP 缓存。用户需断网打开页面时，使用 [Service Worker][service-worker] 提供离线入口。 | 预缓存清单、版本清理和多种运行时缓存策略难以维护时，可用 [Workbox][workbox]。 | 首访后断网重开，再部署新版本检查旧缓存退出。退出账号后，私有内容不能由旧缓存重新显示。 |
| 表单与结构校验 | 可见标签、原生控件和 HTML 输入约束。外部数据在边界验证。 | React 表单出现动态行、受控组件或复杂联动时选 [React Hook Form][rhf]。多处需要同一结构化校验时默认 [Zod][zod]，已有等价校验器时复用。 | 覆盖无效输入、动态增删、提交失败后修改并重试，以及成功回填。按标签定位字段，错误信息能对应到具体输入。 |
| 多语言、数字与时区 | 单语言集中管理文案，数字、货币和日期优先用 [Intl][intl]，明确语言与业务时区。 | 需处理多语言路由、复数和服务端翻译时，Next.js 可用 [next-intl][next-intl]。其他 React 应用优先复用已有词条体系，需要 i18next 的命名空间和资源加载时选 [react-i18next][react-i18next]。 | 切换语言并直访同一页面，检查复数、缺失译文、长标签、金额和跨午夜日期。 |

<a id="content-media"></a>

### 2.5 内容、上传与媒体

| 类别 | 默认方案 | 何时换 | 怎么验证 |
| --- | --- | --- | --- |
| 文件选择与上传 | 单文件用原生文件输入和项目上传接口，提供进度或等待状态、失败反馈及重试入口。 | 多文件需队列、并发和取消时用 [Uppy][uppy]。客户端和上传服务均支持 tus 时，再启用 [Tus 插件][tus] 做断点续传。 | 用键盘选文件，覆盖错误类型、大小上限、取消及断网重试。对已上传文件从正式读取入口核对内容。 |
| Markdown、代码与公式 | 静态内容在构建或服务端渲染。React 页面动态展示 Markdown 时可用 [react-markdown][markdown]。 | 有代码高亮或数学排版需求时分别用 [Shiki][shiki]、[KaTeX][katex]。启用原始 HTML 前定义输入信任边界和清洗规则。 | 用长代码、长公式、链接和不受信任内容验证输出，检查窄屏滚动和复制行为。 |
| 富文本与代码编辑 | 纯文本编辑用 textarea。 | 输入任务确需列表、表格、插图及结构化内容时选 [Tiptap][tiptap] 并按需启用扩展。代码编辑需要语法、选择和撤销行为时选 [CodeMirror][code-editor]。 | 验证中文输入法、粘贴、撤销和重做。保存再打开后核对内容与格式，升级时读取历史样本。 |
| 图片与视音频 | 按显示尺寸提供[响应式图片][images]，保留宽高及替代文本。音视频优先原生播放器，提供字幕或文字替代。 | 有框架图片管线时使用 [Next Image][next-image] 或 [Astro Images][astro-image]。需要 HLS 流播放时优先宿主原生支持，兼容的 MSE 环境可用 [hls.js][hls]。 | 在移动网络下检查请求尺寸、布局稳定和失败替代。用目标浏览器验证播放、暂停、键盘及字幕。 |

<a id="visualization"></a>

### 2.6 图表、动画与 3D

| 类别 | 默认方案 | 何时换 | 怎么验证 |
| --- | --- | --- | --- |
| 数据展示与图表 | 一个数值或静态趋势可用文字、表格或 SVG。交互图表优先复用已有库。新 React 项目需要常规柱图、折线图时默认 [Recharts][recharts]。 | 基础区间选择和多图同步先验证已有实现。缺少所需图形、联动机制，或实际数据负载达不到要求时，再比较按需引入的 [ECharts][echarts]。 | 用同一数据量、刷新频率、同屏图数和设备测试首次可读、缩放和读数。拟引入第二套库时，还要比较生产构建中相关路由的新增下载量。图表显示单位、时间范围与趋势，关键数值可由键盘或数据表取得。 |
| 动画与交互反馈 | 悬停、焦点、展开和淡入淡出用 CSS。排序等业务动作先实现可操作的控件。 | React 交互确需拖拽跟随、弹簧或布局过渡时用 [Motion][motion]。多段动画须精确同步、中断或倒放时用 [GSAP Timeline][gsap]，需要与滚动进度绑定时再用 [ScrollTrigger][scroll]。 | 启用系统减少动态偏好，核对布局动画与视差实际停用。对排序验证键盘与点按路径，对滚动动画检查中断后正文仍可读。 |
| 现成模型展示 | 图片和说明足以完成任务时使用静态内容。用户需要旋转、缩放单个 glTF/GLB 模型时，默认 [`<model-viewer>`][viewer]。 | STEP、STL 等源文件先评估转换。需要选择独立对象、操纵相机或改变场景状态时，进入交互场景选型。 | 核对转换后的精度、比例、外观和体积。在目标手机检查延迟加载、海报及失败回退。 |
| 可编程三维场景 | 非 React 项目用 [Three.js][three]，React 项目用 [React Three Fiber（R3F）][r3f]，按需配合 [Drei][drei]。 | 设计师在 Spline 中持续维护场景且其导出满足交付要求时，可用 [Spline Viewer][spline]。 | 跑通目标操作，核对 React 与渲染器版本、资产许可和托管条件。需要离线交付时，断网验证场景及运行时。 |

<a id="specialized"></a>

### 2.7 业务专用视图（按需）

| 类别 | 默认方案 | 何时换 | 怎么验证 |
| --- | --- | --- | --- |
| 地理数据 | 单一地点或少量标记先用地址、链接或静态地图。 | 需要交互式矢量地图、数据图层或自定义样式时选 [MapLibre GL JS][map]。同时确认底图、瓦片、署名和离线使用条件。 | 核对坐标、缩放、触屏与键盘。底图或图形上下文不可用时，仍能从列表读取地点信息。 |
| 日程与排程 | 少量事项先用按日期分组的列表。 | 需要月、周、日视图及事件移动时可用 [FullCalendar][calendar]，涉及资源时间线时核对相应功能的许可。 | 检查全天与跨日事件、时区、冲突提示，以及不用拖拽能否改期。 |
| 节点与流程编辑 | 只读流程用结构化列表或静态图。 | 用户确需连线、编辑节点或保存布局时，React 可用 [React Flow][flow]。 | 验证节点命名、连线约束、保存后还原，以及键盘或表单操作路径。 |

<a id="quality"></a>

### 2.8 测试、可访问性与运行观测

| 类别 | 默认方案 | 何时换 | 怎么验证 |
| --- | --- | --- | --- |
| 逻辑与流程测试 | 新项目用 [Vitest][vitest] 测计算和校验，用 [Playwright][playwright] 在生产构建验证导航、提交与失败恢复。定位元素优先用角色和名称。 | 现有测试工具能覆盖同样行为时沿用。依赖原生窗口、进程通信或特定浏览器行为时，把相应场景移到实际宿主验证。 | 选一条受影响的主流程和一条失败恢复路径，确认断言能发现用户可感知的回归。 |
| 组件状态与视觉回归 | 在已有测试中按角色或标签验证行为。组件级交互可用 [Testing Library][testing-library]。 | 共享组件需独立展示多种状态时用 [Storybook][storybook]。主题、排版或对齐容易回归时，在现有 Playwright 流程中加入[截图对比][visual-test]。 | 用加载、禁用、错误、长文案和不同主题建立样例，固定字体与视口，人工核对有意的视觉差异。 |
| 无障碍与接口异常测试 | 先用键盘检查焦点和关键操作，测试中控制接口响应。 | 需批量发现可自动检测的问题时集成 [axe-core][axe]。多个组件或环境复用网络异常场景时用 [MSW][msw]。 | 对弹层打开态和表单失败态运行扫描，人工验证读屏名称和焦点顺序。模拟超时、断网与重试，并保留真实接口冒烟检查。 |
| 性能衡量 | 公开 Web 按移动端和桌面端分别观察真实访问的第 75 百分位。目标为 LCP ≤ 2.5 秒、INP ≤ 200 毫秒、CLS ≤ 0.1。 | 产品瓶颈是持续重绘、桌面冷启动或离线加载时，另设首次可读时间、帧间隔或峰值内存目标。真实访问样本不足时标记待测。 | 上线前固定设备、数据和操作路径比较生产构建，上线后按端核对真实指标。包体积用于说明下载成本，交互延迟与帧间隔分别实测。[Core Web Vitals 定义与统计口径](https://web.dev/articles/vitals) |
| 线上错误与体验数据 | 复用已有日志和监控，只采集排障所需信息。需要真实访问性能分布时，可用 [web-vitals][vitals-js] 采集指标。 | 需要将客户端异常、版本和堆栈关联时，可接入 [Sentry JavaScript SDK][sentry] 或已有平台。桌面、离线和隐私敏感场景先确定是否允许外发。 | 在测试环境触发一个已知错误，检查版本映射、采样和脱敏。核对上报不含表单原文、令牌等敏感信息。 |

## 3. 修订记录

| 版本 | 日期 | 变更摘要 |
| --- | --- | --- |
| 1.2.0 | 2026-11-29 | 为技术选型补充官方文档或维护者仓库。增加设计资源、通用交互、国际化、接口与离线数据、内容与媒体、业务专用视图和质量工具的选择条件与验收方法。 |
| 1.1.0 | 2026-11-29 | 将必须达到的交付结果与默认工具分开。各类选型明确更换条件和验证方法，补充桌面数据归属、图表库复用、拖拽替代操作及指南冲突的裁决方式。 |
| 1.0.0 | 2026-11-29 | 整理为正式规范。按项目类型列出架构选型，明确目录职责、控件一致性和状态归属，将浏览器指南、性能目标及验收要求独立成章。 |
| 0.1.2 | 2026-11-29 | 定义跨项目使用的框架与组件默认选型、视觉能力和测试基线，纳入 Google Modern Web Guidance 完整条目的检索与阅读要求。 |

[astro]: https://docs.astro.build/en/concepts/islands/
[vite]: https://vite.dev/guide/
[react]: https://react.dev/learn
[router]: https://reactrouter.com/start/modes
[next]: https://nextjs.org/docs/app
[start]: https://tanstack.com/start/latest/docs/framework/react/overview
[vue]: https://vuejs.org/guide/introduction.html
[svelte]: https://svelte.dev/docs/svelte/overview
[nuxt]: https://nuxt.com/docs/4.x/guide/concepts/rendering
[kit]: https://svelte.dev/docs/kit/introduction
[indexeddb]: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API
[electron]: https://www.electronjs.org/docs/latest/tutorial/process-model
[tauri]: https://v2.tauri.app/concept/architecture/
[next-meta]: https://nextjs.org/docs/app/getting-started/metadata-and-og-images
[astro-sitemap]: https://docs.astro.build/en/guides/integrations-guide/sitemap/
[ts]: https://www.typescriptlang.org/tsconfig/strict.html
[eslint]: https://eslint.org/docs/latest/use/getting-started
[prettier]: https://prettier.io/docs/
[biome]: https://biomejs.dev/guides/migrate-eslint-prettier/
[tailwind]: https://tailwindcss.com/docs/theme
[container]: https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Containment/Container_queries
[fonts]: https://fontsource.org/docs/getting-started/install
[tokens]: https://styledictionary.com/
[shadcn]: https://ui.shadcn.com/docs/components
[base]: https://base-ui.com/react/overview/quick-start
[lucide]: https://lucide.dev/guide/react
[radix]: https://www.radix-ui.com/primitives/docs/overview/introduction
[coss]: https://coss.com/ui/docs/get-started
[reka]: https://reka-ui.com/
[bits]: https://bits-ui.com/
[blocks]: https://ui.shadcn.com/blocks
[magic]: https://github.com/magicuidesign/magicui
[react-bits]: https://reactbits.dev/
[ant]: https://ant.design/components/table/
[mantine]: https://mantine.dev/core/table/
[apg]: https://www.w3.org/WAI/ARIA/apg/patterns/
[dialog]: https://base-ui.com/react/components/dialog
[floating]: https://floating-ui.com/docs/getting-started
[notifications]: https://www.w3.org/WAI/tutorials/forms/notifications/
[sonner]: https://github.com/emilkowalski/sonner
[fuse]: https://www.fusejs.io/
[pagefind]: https://pagefind.app/docs/
[cmdk]: https://github.com/dip/cmdk
[intl]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl
[date-range]: https://react-aria.adobe.com/DateRangePicker
[dnd]: https://dndkit.com/
[table]: https://tanstack.com/table/latest/docs/overview
[virtual]: https://tanstack.com/virtual/latest/docs/introduction
[zustand]: https://zustand.docs.pmnd.rs/
[url-state]: https://developer.mozilla.org/en-US/docs/Web/API/URLSearchParams
[nuqs]: https://nuqs.dev/docs
[query]: https://tanstack.com/query/latest/docs/framework/react/overview
[fetch]: https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch
[openapi]: https://openapi-ts.dev/openapi-fetch/
[auth]: https://better-auth.com/docs/introduction
[dexie]: https://dexie.org/docs
[rhf]: https://react-hook-form.com/docs
[zod]: https://zod.dev/
[next-intl]: https://github.com/amannn/next-intl
[react-i18next]: https://react.i18next.com/
[uppy]: https://uppy.io/docs/uppy/
[tus]: https://uppy.io/docs/tus/
[markdown]: https://github.com/remarkjs/react-markdown
[shiki]: https://shiki.style/guide/
[katex]: https://katex.org/docs/api
[tiptap]: https://tiptap.dev/docs/editor/getting-started/overview
[code-editor]: https://github.com/codemirror/basic-setup
[images]: https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Responsive_images
[next-image]: https://nextjs.org/docs/app/getting-started/images
[astro-image]: https://docs.astro.build/en/guides/images/
[hls]: https://github.com/video-dev/hls.js
[recharts]: https://recharts.github.io/en-US/
[echarts]: https://echarts.apache.org/handbook/en/best-practices/canvas-vs-svg/
[motion]: https://motion.dev/docs/react
[gsap]: https://gsap.com/docs/v3/GSAP/Timeline/
[scroll]: https://gsap.com/docs/v3/Plugins/ScrollTrigger/
[viewer]: https://modelviewer.dev/
[three]: https://threejs.org/docs/
[r3f]: https://r3f.docs.pmnd.rs/getting-started/introduction
[drei]: https://drei.docs.pmnd.rs/getting-started/introduction
[spline]: https://docs.spline.design/exporting-your-scene/web/exporting-as-spline-viewer
[map]: https://maplibre.org/maplibre-gl-js/docs/
[calendar]: https://fullcalendar.io/docs
[flow]: https://reactflow.dev/learn
[vitest]: https://vitest.dev/guide/
[playwright]: https://playwright.dev/docs/intro
[testing-library]: https://testing-library.com/docs/guiding-principles/
[storybook]: https://storybook.js.org/docs
[visual-test]: https://playwright.dev/docs/test-snapshots
[axe]: https://github.com/dequelabs/axe-core
[msw]: https://mswjs.io/docs/
[vitals-js]: https://github.com/GoogleChrome/web-vitals
[sentry]: https://github.com/getsentry/sentry-javascript
[color]: https://github.com/radix-ui/colors
[illustrations]: https://undraw.co/license
[assets]: https://polyhaven.com/license
[events]: https://developer.mozilla.org/en-US/docs/Web/API/EventSource
[socket]: https://developer.mozilla.org/en-US/docs/Web/API/WebSocket
[socketio]: https://socket.io/docs/v4/
[service-worker]: https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
[workbox]: https://developer.chrome.com/docs/workbox
[color-scheme]: https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme
[themes]: https://github.com/pacocoursey/next-themes
[snap]: https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Scroll_snap
[embla]: https://www.embla-carousel.com/
