# 中国宏观经济数据分析平台

[![Python](https://img.shields.io/badge/Python-3.12%2B-blue)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688)](https://fastapi.tiangolo.com/)
[![Vue](https://img.shields.io/badge/Vue-3.5-42b883)](https://vuejs.org/)
[![ECharts](https://img.shields.io/badge/ECharts-5.5-aa344d)](https://echarts.apache.org/)
[![AKShare](https://img.shields.io/badge/Data-AKShare-green)](https://www.akshare.xyz/)

一个基于 **Python + FastAPI + Vue 3 + ECharts** 构建的**中国宏观经济数据分析平台**，采用 **Obsidian Blue × Paper** 双主题（一键换肤）。通过 [`AKShare`](https://www.akshare.xyz/) 采集国家统计局、中国人民银行等权威数据源，计算四大经典周期分析框架与综合宏观信号，并以高度交互的可视化方式呈现。

> 架构升级历史详见 [`docs/architecture-upgrade.md`](docs/architecture-upgrade.md)（Dash+Plotly → FastAPI+Vue 迁移全过程）。

---

## 目录

- [功能特性](#功能特性)
- [四大周期分析框架](#四大周期分析框架)
- [技术架构](#技术架构)
- [目录结构](#目录结构)
- [快速开始](#快速开始)
- [数据流水线](#数据流水线)
- [后端 API](#后端-api)
- [前端架构](#前端架构)
- [设计系统](#设计系统)
- [测试与质量](#测试与质量)
- [性能优化](#性能优化)
- [开发规范](#开发规范)
- [依赖](#依赖)
- [许可证](#许可证)

---

## 功能特性

- **AI 算力全景**：本地 Agent 通过 skill 更新事实（含 SEC 财报 `rpo`、衍生 `free_cash_flow`/`capex_to_ocf`、`yfinance`/Finnhub 日频估值快照）和 `ai-compute-report-v2` 判断；网页只读展示定量产业链脉冲、单公司 2 列多图深挖、同币种横向对比及原文溯源抽屉。使用方式见 [采集手册](docs/ai-compute-runbook.md)。

- **八大分析视图 + CRCL 监控**：综合概览、美林时钟、信用周期、库存周期、债务周期、房地产市场、人口与城镇化、财政与外需，外加 CRCL（Circle）4 Tab 监控与交互式利率敏感度/双曲线估值模型
- **版本化宏观扩张度（v3 三轴可审计体系）**：以 0–100 标尺融合实体增长（53%）、房地产（12%）、信用条件（14%）、财政姿态（6%）、外需（10%）、价格环境（5%），下钻国内景气（65%）、政策信用（20%）、外部与价格（15%）三轴，分列 `data_reliability`、`divergence` 与方向性 `price_regime`；旧版 `macro-score-v2` 快照保留在 `analysis/macro_score_v2.py` 供离线实验复现
- **五维/六项口径可审计**：首页每个维度与三轴均支持说明浮窗与一键下钻到对应周期细分页
- **交互式图表**：双轴折线、堆叠面积、柱+折线组合、四象限散点、阶段时间条、雷达图，支持卡片顶栏图表/数据表切换与 `echarts.connect` 十字线联动
- **双主题换肤**：Obsidian Blue 暗色 × Paper 亮色，顶栏 SVG 图标一键切换（含全部图表联动换肤），跟随系统偏好并记忆选择
- **日期范围控制**：全局情景化顶栏 `1Y / 3Y / 5Y / 10Y / 20Y / 全部 / 自定义区间` 快捷预设 + 图表缩放条（CRCL / 算力页自动隐藏无效宏观控件）
- **起点对齐**：`align_start` 让图表从各值列同时有数据的日期起，省去手动拖周期
- **城市对比**：房地产页多城市房价同比 + 三维评估雷达图
- **一键刷新**：看板内按钮触发采集管道，SSE 流式真进度，完成后自动重载
- **KPI 指标瓦**：概览页关键指标 count-up 动画 + 较上期环比涨跌 + ⓘ 说明浮窗（含义 + 取数逻辑）
- **阶段背景着色**：自动识别经济阶段并以半透明背景连续段高亮
- **PMI 荣枯线**：50 线以隐晦灰色细虚线 + 同色小标注呈现（仅维度参考，不与数据序列争焦；与四象限十字线/剪刀差零线同一参考线语汇）
- **图例中文化**：所有图表图例/轴名统一中文（NBS/央行/NIFD 官方术语；CPI/PPI/M2/PMI/LPR/GDP 等特有名词保留英文缩语），见 `options.ts` `COL_ZH`
- **居民真实杠杆空间**：债务周期页「杠杆率 vs 债务收入比」图——杠杆率看似 ~60%，债务收入比已 ~120-140%，更真实反映居民加杠杆空间
- **通胀环比图**：美林页「CPI vs PPI 环比」+「PPI 同比」图，与同比图呼应
- **实体需求补全**：美林页新增社零、固定资产投资和城镇调查失业率；库存页新增 PMI 新订单/生产/库存分项；地产页新增开发投资、销售、新开工与竣工累计同比
- **AI 总评 + 深度报告**：Overview 保留五段式短评，可进入保留侧栏的全页报告阅读视图；同一批数据把 12 个固定章节拆成 3 段依次生成，再校验合并为 1500–2500 字完整报告。报告 Skill 可在 AI 设置中独立编辑，生成历史同时标记全文是否可用
- **本地 SQLite**：采集一次后离线运行，无需重复联网

---

## 四大周期分析框架

| 框架 | 分析维度 | 阶段 | 信号来源 |
|---|---|---|---|
| **美林时钟** | GDP vs 通胀 | 复苏 / 过热 / 滞胀 / 衰退 | GDP 同比 vs 潜在增长（5 期中位数趋势 + 死区/迟滞）；CPI 同比 vs 2% |
| **信用周期** | 货币松紧 | 宽松 / 紧缩 / 中性 | M2 同比 vs 12 月均线（credit impulse） |
| **库存周期** | 供需与生产 | 主动补库 / 被动补库 / 主动去库 / 被动去库 | PMI vs 50；工业增加值 vs 6 月均线 |
| **债务周期** | 各部门杠杆率变化 | 加杠杆 / 去杠杆 / 稳定 / 美丽去杠杆 / 丑陋去杠杆等 | 家庭/企业/政府杠杆率 4 季度变化 + GDP 增速 |

**宏观扩张度（`macro-expansion-v3`）**：用 0–100 描述当前宏观扩张水平（50=中性），采用平滑 Sigmoid 映射与 60 个月滚动因果稳健 Z 评分，按「国内景气（65%）/ 政策信用（20%）/ 外部与价格（15%）」三轴下钻；将 `data_reliability`（数据完整度）与 `divergence`（板块分化度）彻底解耦，并增加方向性 `price_regime`（通缩/低温/温和/再通胀）：

| 轴 / 维度 | 权重 | 核心输入 |
|---|---:|---|
| 国内景气 · 实体增长 | 53% | GDP 相对趋势、官方/RatingDog PMI、工业增加值、社零/固投动量与失业率倒向 |
| 国内景气 · 房地产 | 12% | 10 城新房/二手房环比 12 月均值、上涨城市占比及开发投资/销售/开工周期信号 |
| 政策信用 · 信用条件 | 14% | M2 信贷脉冲、M2−M1 剪刀差、12 个月社融增量与新增贷款同比 |
| 政策信用 · 财政姿态 | 6% | 财政支出累计同比 − 财政收入累计同比 |
| 外部与价格 · 外需 | 10% | 出口近 3 月均值与美国 ISM 制造业 PMI |
| 外部与价格 · 价格环境 | 5% | CPI 与 PPI 方向性价格回归指标（同步标出 `price_regime`） |

信号质量与方向说明、逐项权重与观测期详见[评分口径](docs/macro-score-v1.md)。旧版 `v2` 算法已冻结归档在 `analysis/macro_score_v2.py`。

---

## 技术架构

```
┌─────────────────────────────────────────────────────────────┐
│  Frontend  (Vue 3 + Vite + TS + ECharts + Pinia, build)     │
│  pages/ (10 视图) ─ router ─ stores (filters/refresh/theme)  │
│  components/charts/ (EChart + option builders)  design/      │
│  api/ (typed client ← OpenAPI)                               │
└─────────────────────────────────────────────────────────────┘
                      │  HTTP / SSE  (/api/v1/*)
┌─────────────────────────────────────────────────────────────┐
│  Backend   (FastAPI + Pydantic, :8000)                      │
│  api/v1/ (data·cycles·signals·real-estate·refresh·commentary│
│           ·sources·ai·crcl·session)                          │
│  schemas/ (契约真相源)   core/ (db·auth·refresh·commentary·  │
│           ai_config/ai_client/keychain·crcl_collect·serial)  │
│  tests/ (pytest 385 项)                                      │
└─────────────────────────────────────────────────────────────┘
                      │  同进程直接 import（无序列化边界）
┌─────────────────────────────────────────────────────────────┐
│  Domain Core  (零改动保值)                                   │
│  analysis/ (cycle_merrill/credit/inventory/debt, signals,    │
│             real_estate, cross_indicator)                     │
│  scripts/_pipeline.py + 01_fetch_data.py + 02_compute_derived│
└─────────────────────────────────────────────────────────────┘
                      │
              data/macro_data.db (SQLite, 19 原始 + 2 衍生 + commentary + signal_history)
```

- `backend/` — FastAPI：薄包装 `analysis/`，Pydantic schema + OpenAPI 契约 + golden test
- `frontend/` — Vue 3 SPA：10 页视图、Pinia 全局联动、ECharts 图表组件
- **单进程托管**：`frontend/dist` 由 FastAPI 在 `:8000` 上挂载（`/assets` + 404 回落到 `index.html`），`run_app.sh` 不再起 `vite preview`；`:5173` 只在 `npm run dev` 热重载时存在
- `analysis/`、`scripts/_pipeline.py`、`scripts/01_fetch_data.py`、`02_compute_derived.py` — **核心保值，原样复用**

---

## 目录结构

```text
MACRO/
├── analysis/                    # 宏观分析引擎（无 UI / API 依赖，纯计算）
│   ├── cycle_merrill.py         # 美林时钟
│   ├── cycle_credit.py          # 信用周期
│   ├── cycle_inventory.py       # 库存周期
│   ├── cycle_debt.py            # 债务周期
│   ├── real_estate.py           # 房地产三维评估
│   ├── cross_indicator.py       # 领先/滞后相关性
│   └── signals.py               # 周期相位 + 版本化宏观分数入口
│
├── backend/                     # FastAPI 后端
│   ├── app/
│   │   ├── main.py              # FastAPI 实例 + CORS + 路由挂载
│   │   ├── api/v1/              # 端点：data·cycles·signals·real_estate·refresh·commentary·sources·ai·crcl·session
│   │   ├── schemas/             # Pydantic 契约（CycleFrame/SignalSummary/RefreshResult/Commentary/ProfileList…）
│   │   ├── core/                # db(版本键缓存) · auth(本机令牌) · refresh(任务+SSE) · commentary · ai_* · keychain · crcl_*
│   │   └── deps.py
│   ├── tests/                   # pytest 385 项（golden/契约/闸门/auth/评论/CRCL…）
│   └── pyproject.toml           # 后端最小依赖（fastapi/uvicorn/pydantic/httpx）+ pytest 配置
│                                #   分析依赖不在此重述，以根 requirements.txt/.lock 为准
│
├── frontend/                    # Vue 3 SPA
│   ├── src/
│   │   ├── pages/               # Overview · 美林 · 信用 · 库存 · 债务 · 房地产 · 人口 · 财政外需 · CrclMonitor · AISettings
│   │   ├── components/
│   │   │   ├── charts/          # EChart.vue + options.ts(builder) + utils.ts
│   │   │   ├── layout/          # Sidebar · GraphCard · MetricTile · RefreshBar · CommentaryCard · SectionCommentary · HealthLight · PageState
│   │   │   └── controls/        # ChartTip (Teleport 浮窗)
│   │   ├── stores/              # filters(全局联动) · refresh(SSE) · theme(亮暗换肤)
│   │   ├── api/                 # client.ts + types.ts（← OpenAPI）
│   │   ├── composables/         # useAsyncData · useCommentary · useThemedOption · useCountUp
│   │   ├── design/              # tokens.css · echarts.theme.ts · phases.ts
│   │   └── router/
│   ├── public/manifest.webmanifest  # PWA
│   ├── vite.config.ts           # proxy /api → :8000
│   └── package.json
│
├── scripts/                     # 采集与衍生计算（后端复用）
│   ├── _pipeline.py             # 暂存快照 + 校验闸门（多粒度）+ 原子切换 + 备份 + 审计 + live 直写表并入
│   ├── _pipeline_test.py        # 管道自查脚本（31 项 check；无 test_* 函数，pytest 不收集）
│   ├── 01_fetch_data.py         # 宏观数据采集（19 fetcher：AKShare/东财/NBS 发布页/中债/世行，走闸门管道）
│   ├── 02_compute_derived.py    # 衍生指标计算
│   ├── nifd_leverage.py         # NIFD 杠杆率补充数据单一真相源（01/03 共用）
│   ├── pbc_shrzgm.py            # PBoC 社融 XLSX 备用源（01/04 共用）
│   ├── 03_supplement_leverage.py / 04_supplement_social_finance.py  # 独立补数脚本
│   ├── dual_sources.py          # 双源交叉比对   · diff_vintage.py  # vintage 快照比对
│   └── gen_openapi.py           # OpenAPI 契约导出（shared/openapi.json）
│
├── data/                        # SQLite 数据库（gitignored）
│   ├── macro_data.db            # 19 张原始表 + derived_monthly/derived_quarterly + commentary + signal_history
│   ├── backups/                 # 采集前自动备份（留 10 份）
│   ├── vintages/                # 提交前审计快照（留 12 份，供 scripts/diff_vintage.py 比对）
│   ├── logs/                    # 运行日志：fetch.log（采集，轮转）· api.log（uvicorn，超 5MB 转存 .1）
│   └── last_run.json            # 上次采集审计 manifest
│
├── shared/openapi.json          # OpenAPI 契约快照（gen_openapi.py 导出，test_openapi_drift 守门）
├── docs/architecture-upgrade.md # 架构升级方案文档
├── docs/design/                 # 设计方案（dual-theme-plan.md 双主题色彩体系）
├── docs/data-sources-guide.md   # 数据源现状与实测记录
├── docs/data-supplement-runbook.md # 宏观经济与 Circle 数据更新手册
├── run_app.sh                   # 一键启动（单进程 FastAPI:8000，同时托管 API 与 Vue 构建产物）
├── 启动面板.command             # macOS 双击入口（委托 run_app.sh）
├── requirements.txt             # 直接依赖（人读，akshare 精确锁定）
├── requirements.lock            # 逐包精确锁（63 包传递闭包，源自 .venv312 实测）
├── .env.example                 # 环境变量模板（复制为 .env；.env 已 gitignored）
├── CHANGELOG.md                 # 变更日志
├── CLAUDE.md / AGENTS.md        # 开发规范
└── README.md                    # 本文件
```

---

## 快速开始

### 环境要求

- Python 3.12+。**权威环境是 `./.venv312`（实测 Python 3.12.14，`pyvenv.cfg` 记 3.12.13）**；仓库里还有一个 `./.venv` 是 Python 3.11.14，违反 `backend/pyproject.toml` 的 `requires-python >= 3.12`，且装的是另一个 akshare 版本，**已陈旧、不受支持，勿使用**（未删除，属本机环境）
- 依赖：`requirements.txt`（人读直接依赖，akshare 锁定 `==1.18.83`）+ `requirements.lock`（逐包精确锁）
- macOS 需 `DYLD_LIBRARY_PATH` 处理 expat，启动脚本已内置
- Node 20+（前端构建）
- 网络连接（首次采集数据时需要；NBS 2026-03 改版曾封禁旧接口，akshare ≥1.18 已适配新接口，详见 [`docs/data-sources-guide.md`](docs/data-sources-guide.md) §十一）

### 一键启动

```bash
./run_app.sh          # 或双击 启动面板.command
```

`run_app.sh` 自动完成：解析解释器（`PYTHON`/`VENV` 覆盖 → `.venv312` → `.venv` → `python3`，都不可用则打印 bootstrap 指引并退出 1）→ 前端指纹比对，有变更才 `npm ci && npm run build` → 后端/采集依赖自检（按 `requirements.txt` 固定版本）→ **单进程** 启动 FastAPI(:8000) 并轮询 `/health`（30s 未就绪即打印日志尾部并退出 1）→ trap 退出清理。

浏览器打开：**http://localhost:8000** —— API 与 UI 同一个端口（API 文档 http://localhost:8000/docs，OpenAPI `http://localhost:8000/openapi.json`）。已不再起 `vite preview`，没有 `:5173`。

后端日志：`data/logs/api.log`（追加写，超 5MB 转存 `api.log.1`）。

指定别的解释器：

```bash
PYTHON=/path/to/python ./run_app.sh     # 或 VENV=/path/to/venv ./run_app.sh
```

### 开发模式（热重载）

```bash
# 终端 1：后端
.venv312/bin/python -m uvicorn backend.app.main:app --port 8000 --reload
# 终端 2：前端（HMR）
cd frontend && npm run dev
```

### 手动采集 / 重算衍生

```bash
.venv312/bin/python scripts/01_fetch_data.py     # 采集（默认按发布日历增量；走闸门管道：暂存→校验→原子切换→备份→manifest）
.venv312/bin/python scripts/01_fetch_data.py --full  # 全量采集（绕过发布日历）
.venv312/bin/python scripts/01_fetch_data.py --tables ppi pmi_detail  # 只重抓指定表
.venv312/bin/python scripts/02_compute_derived.py  # 仅在不取数、单独重算时用
```

> 首次建库或完整核验跑 `01_fetch_data.py --full`；01 已含衍生重算。页面「刷新数据」默认按发布窗口，不是全量。需要更新宏观与 Circle 的 Agent 只需从 [宏观经济与 Circle 数据更新手册](docs/data-supplement-runbook.md) 开始；AI 算力独立维护。

---

## 数据流水线

### 原始数据采集

`scripts/01_fetch_data.py` 采集 19 类宏观指标（AKShare 与东方财富为主，PMI 分项/地产活动走 NBS 静态发布页，国债收益率直连中债信息网，人口数据走世界银行），清洗后经**闸门管道**落 SQLite：

| # | 表 | 指标 | 频率 |
|---|---|---|---|
| 1 | `money_supply` | M0/M1/M2 | 月 |
| 2 | `gdp` | GDP 绝对值 + 同比 | 季（累计季度解析：第1-2季度→Q2；年频用于美林/债务收入比）|
| 3 | `cpi` | CPI 同比 + 环比 | 月 |
| 4 | `ppi` | PPI 同比；有国家统计局原文的实际环比 | 月 |
| 5 | `pmi` | 官方/RatingDog（原财新）/非制造业/服务业 | 月 |
| 5a | `pmi_detail` | NBS 制造业 PMI 生产、订单、采购、价格与库存分项（13 个滚动月）| 月 |
| 6 | `leverage` | 宏观杠杆率（CNBS 分部门）| 季 |
| 7 | `social_finance` | 社融规模增量 + 分项（akshare 主源滞后时自动走 PBoC 调查统计司 XLSX 备用源）| 月 |
| 8 | `lpr` | LPR 1Y/5Y | 月 |
| 9 | `industrial` | 工业增加值同比 + 累计 | 月 |
| 9a | `domestic_demand` | 社零、固定资产投资、全国/31 城调查失业率 | 月 |
| 10 | `house_price` | 70 城房价指数（新建/二手 同比/环比/定基）| 月 |
| 10a | `real_estate_activity` | 开发投资、销售、施工、新开工、竣工、待售与到位资金 | 月 |
| 11 | `new_credit` | 新增人民币贷款 | 月 |
| 12 | `household_income` | 居民可支配收入（NBS；2026-03 改版曾失效，2026-08-09 已修复为 akshare 1.18 新路径）| 年 |
| 13 | `bond_yield` | 10 年国债收益率（中债信息网直连，日频→月末重采样；增量：仅重抓近 2 年）| 月 |
| 14 | `demographics` | 总人口/城镇化率（NBS 官方优先、WB 长历史回退）+ 出生率/自然增长率（WB + 2025 统计公报补充）| 年 |
| 15 | `fiscal` | 国家财政预算收入/支出累计值 + 累计增长（NBS 主源，东财/财政部补齐）| 月 |
| 16 | `external_demand` | 货物进出口美元口径（NBS 主源、东财兜底）+ 美国 ISM 制造业 PMI | 月 |

> 财政和外需按上表进入主分；消费、就业、PMI 分项和地产开发活动用于核对主判断。已存的 v1 快照不改写，也不与 v2 作环比。

> 注：`household_income` / `demographics` 两张表在 NBS 失效期间未生成，修复后（2026-08-09）下次采集自动重建。数据源现状与实测记录详见 [`docs/data-sources-guide.md`](docs/data-sources-guide.md)。

### 采集闸门管道（`scripts/_pipeline.py`）

根治"采集覆写好数据"：生产库在最终原子 `os.replace` 前一字节不被触碰。

- **暂存快照**：复制生产库到 `macro_data.db.staging`，fetcher 全部写暂存
- **校验闸门**：每表 `TABLE_SPECS` 契约（min_rows / required cols / distinct-date 反缩水）；空/残缺/萎缩 → 拒绝 replace，暂存保留旧好表
- **原子切换**：`os.replace(staging → live)`，崩溃零损失
- **备份 + 审计**：每次采集前归档 `data/backups/`（留 10 份），写 `data/last_run.json`（每表 updated/kept_previous + 行数 + 原因）

### 衍生指标计算

`scripts/02_compute_derived.py` 合并原始表，生成两张核心表：

**`derived_monthly`**（月度主表，32 列；各源 outer join 成日期并集，发布错位期新月不丢失）
- M2-M1 剪刀差、实际利率（LPR1Y - CPI）、PMI 6 月均线、工业增加值趋势
- 社融存量增速、信贷脉冲、新增贷款同比、贷款存量增速、M1 领先 PPI 标记

**`derived_quarterly`**（季度主表）
- GDP 同比 + 4 季平滑、各部门杠杆率及季度变化速度

> 注：`derived_quarterly` 以 leverage 季频为锚、GDP 年频经 `merge_asof` + ffill 填充到各季，各部门杠杆率及季度变化列已填充（旧实现因 GDP 年频 `YYYY-01-01` 与 leverage 季末 `YYYY-{03,06,09,12}` 等值 merge 日期不重叠而全 NULL，已修复）。债务图表仍直读 `leverage` 原始表（见 DebtCycle.vue），`cycle_debt` 也直读 leverage。

### 定时刷新（可选，launchd）

默认**不安装**。需要每日自动采集时手动安装（macOS launchd，每日 10:07 触发，晚于 NBS 09:30 晨间发布）：

```bash
scripts/schedule/schedule_install.sh    # 安装（幂等，重装自动先卸载旧任务）
scripts/schedule/schedule_uninstall.sh  # 卸载
```

- 按发布日历过滤：窗口外的表自动跳过，窗口外日期近乎空转，成本可忽略
- 运行日志：`data/refresh_schedule.log`

### 数据补充（NIFD / PBoC / 统计公报，手工或 Agent 触发）

杠杆率、社融、人口，以及 Circle 季报和监管事件的官方资料核验、补数与验收统一见 [宏观经济与 Circle 数据更新手册](docs/data-supplement-runbook.md)。[数据源参考](docs/data-sources-guide.md) 保留接口细节和实测记录，不是执行前置文档。

---

## 后端 API

FastAPI（`:8000`，同时托管 Vue 构建产物），OpenAPI 文档 `http://localhost:8000/docs`。

> `shared/openapi.json` 由 `scripts/gen_openapi.py` 从运行中的应用导出，并有 `test_openapi_drift` 守门（漂移即 CI 红）；改契约后必须重新导出。

| 方法 路径 | 作用 |
|---|---|
| `GET /api/v1/derived/monthly` | 月度主表切片（支持 `start/end/cols/align_start`）|
| `GET /api/v1/derived/quarterly` | 季度主表切片 |
| `GET /api/v1/table/{name}` | 任意原始表切片（house_price/leverage…）|
| `GET /api/v1/cycles/{merrill\|credit\|inventory\|debt}` | 周期分类 + 最新阶段 |
| `GET /api/v1/signals` | 版本化宏观扩张度 `0–100` + 压力/置信度/贡献拆解 + 各框架阶段 |
| `GET /api/v1/signals/history` | 新版宏观分数快照历史（倒序 + 相位翻转标注 flips；旧 `[-4,+4]` 历史已清除）|
| `GET /api/v1/real-estate?cities=…&frames=false` | 房地产三维评估（frames=false 仅 assessment，~0.5KB；默认完整三维帧 ~199KB）|
| `GET /api/v1/commentary` | AI 当前批（首页总评 + 6 板块 + 完整报告 + 出处；ok/generating/empty/error）|
| `POST /api/v1/commentary/regenerate` | 异步触发重生成（🔒 令牌守门；立即返回 last-good + generating，前端轮询收敛）|
| `GET /api/v1/commentary/history` | 评论批次历史索引（?ts=… 单批详情）|
| `GET/POST/PUT/DELETE /api/v1/ai/profiles[…]` | AI 配置 profiles（写操作 🔒；密钥只进钥匙串）|
| `POST /api/v1/ai/active` | 设默认 profile（🔒）|
| `GET/PUT /api/v1/ai/templates` | 提示词模板默认全文 + 覆盖（PUT 🔒）|
| `GET /api/v1/session` | 本机能力令牌（F4；同源页面自取，跨站页面读不到响应体）|
| `GET /api/v1/crcl/*` | CRCL 监控（overview / metrics / events / fundamentals / alerts / logs / refresh 🔒）|
| `GET /api/v1/refresh/status` | 上次刷新 manifest |
| `POST /api/v1/refresh` | 触发闸门管道（阻塞）|
| `GET /api/v1/refresh/stream` | SSE 流式真进度 |
| `GET /health` | 健康检查 |

- **Pydantic schema**（`backend/app/schemas/`）= 契约真相源 → OpenAPI → 前端 TS 类型，零漂移
- **缓存**：`db._load_full` + 7 个分类器 lru_cache；刷新成功后 `clear_all_caches()` 失效

---

## 前端架构

- **10 页视图**（`pages/`）：Overview / MerrillClock / CreditCycle / InventoryCycle / DebtCycle / RealEstate / Demographics / FiscalExternal（财政与外需）/ CrclMonitor（CRCL 监控）/ AISettings（AI 设置）
- **Pinia stores**：`filters`（全局日期联动——改一处全图重取）、`refresh`（SSE 进度消费）
- **图表层**（`components/charts/options.ts`）：纯函数 builder——`buildDualAxisLine` / `buildStackedArea` / `buildBarLineCombo` / `buildMultiLine` / `buildScatterQuadrant` / `buildCreditM2Chart` / `buildCreditImpulseChart` / `buildSpreadChart` / `buildRadar`
- **EChart.vue**：vue-echarts 封装，按需注册（Line/Bar/Scatter/Radar + 组件）
- **ChartTip**（`controls/`）：Teleport 到 `<body>` + 视口自适应定位，永不裁切
- **设计系统**（`design/`）：tokens.css（色板）+ echarts.theme.ts（connectNulls/dataZoom/axisPointer）+ phases.ts
- **PWA**：`public/manifest.webmanifest`，可"安装"为桌面应用

---

## 设计系统

双主题色彩体系（**Obsidian Blue** 暗色 × **Paper** 亮色，顶栏 ☾/☀ 一键换肤），定义于 `frontend/src/design/` + `stores/theme.ts`；完整方案见 `docs/design/dual-theme-plan.md`。

### 色彩体系（`tokens.css` + `tailwind.config.ts`）

双套 CSS 变量（`:root` 暗 / `[data-theme='light']` 亮），tailwind 色板全部 var() 引用；完整色值表与决策见 `docs/design/dual-theme-plan.md`。

| Token | 暗（Obsidian Blue） | 亮（Paper） | 用途 |
|---|---|---|---|
| `bg` | `#070b12` | `#f6f7f9` | 页面背景 |
| `surface` | `#0c1322` | `#ffffff` | 侧边栏、工具栏 |
| `card` | `#101a2b` | `#ffffff` | 卡片表面 |
| `accent` | `#5b8cff` 电蓝 | `#2f5bff` 皇家蓝 | 品牌强调、活跃状态、焦点环 |
| `up` / `down` / `warn` | `#34d399` / `#f87171` / `#fbbf24` | `#059669` / `#dc2626` / `#b45309` | 扩张·涨 / 紧缩·跌 / 中性·过热 |
| `text` ~ `text-4` | `#e8eef7` ~ `#7f90a4` | `#0f172a` ~ `#64748b` | 四级文字层级（双主题均过 WCAG AA） |

相位语义色（复苏绿/过热琥珀/滞胀红/衰退蓝…）双套同 hue 异明度，定义于 `design/phases.ts`；图表色板经 `chartTheme()` 按主题即时取值。

### ECharts 图表默认（`echarts.theme.ts`）

- 透明背景、极淡网格、`axisPointer: cross` 十字线
- `connectNulls: true` 原生跨接断线（替代 Plotly 的 connectgaps）
- `dataZoom`（slider + inside，滚轮已禁用防误触）对 category 时间轴自动启用
- `tooltip.confine + appendToBody` 防裁切；日期统一 `YYYY-MM-DD`
- 轴标签跨度感知抽稀：>8 年跨度在每年首个出现的类目标年份（兼容 NBS 1 月不发布），2.5–8 年到月
- 统一色板随主题切换（暗：电蓝/紫/琥珀/玉绿…；亮：皇家蓝/深紫/深琥珀/深绿…），相位微染 + 四象限角落标注

### 字体

```css
font-family: -apple-system, BlinkMacSystemFont, Inter, 'SF Pro Display', 'Segoe UI', 'Noto Sans SC', PingFang SC, sans-serif;
```

---

## 测试与质量

- **后端全量**：`.venv312/bin/python -m pytest backend/tests -q`（385 项：golden + 契约 + 闸门 + auth + 评论 + CRCL + 跨指标方向…）
- **管道自查**（`scripts/_pipeline_test.py`，31 项 check）：闸门全分支 + 暂存继承 + 崩溃安全 + 原子切换 + live 直写表并入。
  ⚠️ 它**不是** pytest 用例——文件里没有 `test_*` 函数，`pytest --collect-only scripts/` 收集为 0，必须手动跑：
  `.venv312/bin/python scripts/_pipeline_test.py`（全通过时打印 `✅ ALL CHECKS PASSED`，失败非零退出）
- **前端**：`vue-tsc --noEmit` 0 error（`npm run build` 已内置）+ vitest 42 例（`src/__tests__/`）
- **契约守门**：`scripts/gen_openapi.py` 导出 `shared/openapi.json`，`test_openapi_drift` 与 CI 漂移即红；前端手写 `src/api/types.ts` 与其对应
- **前端类型**：`vue-tsc --noEmit` 0 error（`npm run build` 已内置）
---

## 性能优化

- **数据库表缓存**：`db._load_full()` 按（表名, DB 版本）键控缓存，首次读盘后常驻内存，切片 < 1ms
- **分类器缓存**：分类器经 `db_versioned_cache` 按 DB 版本键控；原子切换后版本号变化即自动失效，下次读到新库（无需手动清缓存）
- **SSE 真进度**：子进程流式 stdout 数 `✅` 行驱动进度，非假 spinner
- **暂存隔离**：采集只动 staging，生产库原子切换前零接触

---

## 开发规范

详见 `CLAUDE.md` / `AGENTS.md`，核心要点：

1. **变更日志**：每次提交必须在 `CHANGELOG.md` 记录（中英双语，`[类型]` 分类）
2. **提交信息**：中英双语，中文在前、英文在后
3. **WorkTree**：新增功能/代码修改前询问是否创建 Git WorkTree 隔离
4. **极简原则**：只改必要的代码，不引入推测性功能
5. **验证导向**：先定义成功标准，再循环验证
6. **分支**：默认分支为 `main`（原 `master` 已改名）

---

## 依赖

### 后端

依赖只有一处权威来源：根目录 `requirements.txt`（人读的直接依赖）+ `requirements.lock`（逐包精确锁）。`backend/pyproject.toml` 只声明后端自身最小依赖与 pytest 配置，**不再平行重述**一份分析依赖（旧版两处各自漂移，是审计项 O-H2 的成因）。

```text
# requirements.txt —— 下界全部 == 实测在用版本（旧版 pandas>=1.5 / numpy>=1.24 跨了
# 两个 pandas 大版本，按下界解出来的组合根本跑不通本仓代码）
akshare==1.18.64                  # 精确锁：爬虫库，minor 升级会静默改列名
requests>=2.34.2,<3
yfinance>=1.4.1,<2                # crcl_collect 备用行情源（惰性 import）
pandas>=3.0.3,<4
numpy>=2.4.6,<3
scipy>=1.17.1,<2                  # 注：当前代码未直接 import
statsmodels>=0.14.6,<0.15         # 同上
fastapi>=0.137.1,<0.140
uvicorn[standard]>=0.49.0,<0.50
pydantic>=2.13.4,<3
httpx>=0.28.1,<0.29
pytest>=9.1.0,<10
```

```bash
.venv312/bin/python -m pip install -r requirements.lock   # 精确复现（63 包传递闭包）
.venv312/bin/python -m pip install -r requirements.txt    # 只按直接依赖装
```

- `requirements.lock` 由 `.venv312/bin/python -m pip list --format=freeze` 离线导出后取直接依赖的传递闭包，每个 `==` 都对应真实安装的版本
- **无 `--hash`**：生成哈希需联网向 PyPI 取每个 wheel/sdist 摘要，本仓离线环境无法生成，故不写、也不伪造；有网环境用 `uv pip compile --generate-hashes` 补齐
- **升级 akshare 必须做回归**：它决定采集出来的列名，`data/last_run.json` 记录的就是 `1.18.64`。改版本前后要跑 `scripts/diff_vintage.py`（与 `data/vintages/` 快照比对）与 `scripts/dual_sources.py`（双源交叉校验），通过后再同步改 `requirements.txt` / `requirements.lock` / `changeLog.md`

### 环境变量

`.env.example` 是模板（`.env` 已 gitignored）：`COMMENTARY_BASE_URL` / `COMMENTARY_API_KEY` / `COMMENTARY_MODEL`（AI 点评，三者同时非空才启用）、`REFRESH_TIMEOUT_S`（默认 1560 秒，含提交余量）、`HEALTH_STALE_DAYS`（默认 40）、`CORS_ORIGINS`、`CRCL_STARTUP_COLLECT`、`EXPAT_LIB_PATH`。仓库没有接 dotenv 自动加载，需 `set -a; source .env; set +a` 后再启动。

### 前端（`frontend/package.json`）

```text
vue ^3.5  vue-router ^4  pinia ^2  vue-echarts ^7  echarts ^5.5  @vueuse/core
vite ^5  typescript ^5.5  vue-tsc  tailwindcss ^3.4  openapi-typescript ^7
```

---

## 许可证

本项目为宏观经济数据分析学习与研究用途构建。数据版权归原始发布机构所有。

---

## 维护者

由 Claude Code / Pi 辅助开发，遵循 `CLAUDE.md` / `AGENTS.md` 项目规范。
