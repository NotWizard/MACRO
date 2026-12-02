# AI 算力全景：本地 Agent 更新，网页只展示

侧栏入口：AI 算力全景（`/ai-compute`）。数据存于独立 `data/ai_compute.db`；不参与宏观评分，不改 CRCL。

## 职责边界

当前本地 Agent 负责采集、查原文、补历史、撰写经营判断与六板块解读，最后发布报告。网页只通过 GET 读取结果，支持历史范围、公司选择和来源查看；没有采集、导入、重新分析、prompt设置按钮。应用内不调用模型，也不生成程序结论。AI设置中的宏观模型/模板与本页无关。

本地 skill：`.agents/skills/ai-compute-collect/SKILL.md`。用户选择 Codex / Claude Code 等具备网页能力的 Agent 执行，可直接编辑 skill 的研究规则。没有 Agent 报告时结论区留空并说明待更新；旧的应用内模型报告不再展示。

## 更新数据

经营总览只列最多四条**不同问题的同口径实际变化**及观测日期，不产生自动评级；原四张截面表在各板块「同业读数」。`#compute-demand` 等旧链接继续有效；可用 `?lens=bonds&entity=CRWV#compute-demand`、`?lens=memory&entity=MEM_NAND#compute-rental`、`?lens=assets&entity=MU#compute-quality`、`?lens=expectations&entity=NVDA#compute-earnings` 直达。页面只有 GET；收费源、CDS 和盘中价不自动启用。

### 资金、市场价格与重资产的增量更新

1. **固定债券**：先读[本券条款、成交与美债曲线归档规则](../data/ai_compute_evidence/bonds/README.md)。核对新成交日、CUSIP、成交时间、净价和报告收益率后再追加。运行 `.venv312/bin/python scripts/ai_compute.py collect --sources bonds` 是重算已复核资料，不表示刚获得实时 TRACE。无新成交不填日线。
2. **存储**：按[固定规格与本地留存规则](ai-compute-memory-spots.md)取样。4/13 周只配实际基期；另两种规格没有共同基准日时不绘指数。合同、HBM、企业 SSD 与现货分开。
3. **PB**：按[交易日估值、折旧与 ROE 手册](ai-compute-pb.md)核对后运行 `.venv312/bin/python scripts/ai_compute.py collect --sources pb`。用各自交易所的普通股、当日已公开的权益及股数；数据不足不报分位。
4. **付款与交付**：按[首批现金与义务取证记录](../data/ai_compute_evidence/2026-11-26-payment-capacity.md)处理。使用 `import --file …` 校验后才加 `--apply`；按发行人、期间、范围对比，单季 CFO、九个月 CFO 和未来付款不连线；未披露到期本金就列账面额并注明。没有同日、同范围且互不重叠的到期义务，不算覆盖倍数。制造仅将已核准新订单、积压、确认收入入账；延迟/重排是否涉及取消或合同减额须查原文。
5. **固定目标期盈利与倍数**：按[年度共识和同日收盘配对规则](ai-compute-davis-check.md)处理；现有季度试点只判断 EPS 修订。合格的年度快照不足两日、股基/口径不同、同日报价缺失或 EPS 非正，都不能确认双杀。
6. **发布**：用实际入库结果撰写“上游兑现、下游承受力、价格与盈利预期”三项和六板块解读。每项可带 `research_path`（orders/cash/bonds/memory/assets/earnings/eps）及 `focus_entity`；旧报告保留原分类。最后按下文校验当前事实哈希并发布，不直接改库。

```bash
.venv312/bin/python scripts/ai_compute.py collect --months 36
.venv312/bin/python scripts/ai_compute.py collect --sources rental_history
.venv312/bin/python scripts/ai_compute.py contract
.venv312/bin/python scripts/ai_compute.py overview
```

默认来源：SEC标准财务（含 `rpo` 剩余履约义务）、台湾月营收、Runpod/Azure当前固定配置报价、GetDeploying周度租价历史。默认回补月营收36个月并预热14个月；SEC逐tag获取可得历史。传入 `--sources valuation`（如 `.venv312/bin/python scripts/ai_compute.py collect --sources sec valuation`）可按日缓存采集 `yfinance`（及可选环境变量 `FINNHUB_API_KEY` 兜底）估值快照（`forward_pe`、`trailing_pe`、`ev_to_ebitda` 及原币为 USD 公司的 `market_cap`）。`free_cash_flow` 与 `capex_to_ocf` 由读取端按同口径单季 OCF 与现金 CapEx 自动计算，失败保留旧值，修订追加。

特色数据由Agent查官方IR/8-K/6-K/PDF后写事实批次，先校验再导入：

```bash
.venv312/bin/python scripts/ai_compute.py import --file <事实JSON>
.venv312/bin/python scripts/ai_compute.py import --file <事实JSON> --apply
```

字段字典和两套JSON Schema以contract为准。事实包含公司、期间、频率、原币、GAAP/非GAAP、范围、发布日期、原文URL、表页/行与摘录。未知不填零，整批校验后原子写入，重复去重。

## 发布本地 Agent 结论

Agent读取最新overview，亲自撰写报告JSON：`schema_version: ai-compute-report-v2`、`data_hash`、`as_of`、`agent`、`overall`；三项summary（earnings/outlook/conditions）各含headline/text；六项panels（earnings/demand/manufacturing/rental/power/quality）各含headline/evidence/watch；sources为title/url对象。网页总判断与三项依据全部展开，来源显示公司/财季/文档名称，不用“参考1”。旧结构报告不显示，需由Agent重新撰写，不自动拼凑旧文案。

```bash
.venv312/bin/python scripts/ai_compute.py report --file <报告JSON>
.venv312/bin/python scripts/ai_compute.py report --file <报告JSON> --apply
```

报告与最新事实hash绑定。数据变化后，旧报告明确标记待复核；不得只换hash跳过研究。所有结论一次发布，不调用应用AI模型，不需要应用启动，也不发生额外的应用内模型费用。当前可参考 `data/ai_compute_reports/2026-11-17.json`，它是本地Agent的研究产出，不是内置模板或演示文案。

## 图表与历史缺口

逐图验收使用与**实际网页相同**的公司、图表与同业选择逻辑，而不是只数数据库行。后端在8000启动后，从 `frontend/` 执行 `./node_modules/.bin/vite-node scripts/audit-compute-charts.ts -- YYYY-MM-DD`；输出为 TSV，可另存带核验日期的快照。所有请求是 GET，前后验证相同事实 hash，出现 409 则重取总览并重新审计。逐系列记录首末期、内部断段、有效点、快照散点、待披露、被更细频率替代的年线、数据陈旧；未采到和统计不适用分开说明。数据线用实线，不跨缺期补值；估值及固定配置租价是采样点，不声称每天有实绩。

- 全部公开源（含估值）用 `scripts/ai_compute.py collect --sources sec tw gpu rental_history valuation --months 36`。确需强制再次联网才加 `--force`。单次TLS/超时保留旧值并记录任务名；若仅SEC和当期台湾月报失败，可不带force运行 `collect --sources sec tw --months 0`，复用新鲜成功缓存。检查逐源日志，不能仅看CLI退出码：`partial`可能退出0。对比本轮前后真实财季/版本和市场未发布时点。
- Companyfacts 成功时仍将核心公司数据的末期对照最新 IR 正式财报/8-K。实际已披露但标签未更新时可逐项从单季原表和资产负债表附注回补。杜绝把年度EPS差分为Q4；普通股和ADR、GAAP和调整后值不混，拆股按**原文列的披露版本**与当时已生效公告核验，不按财季末重复除权。来源表要同时看原值、除数和调整后数值。未核基准不要用于同比。
- Azure 产品财季历史应查[重述的分季附表](https://www.sec.gov/Archives/edgar/data/789019/000119312526380280/d291965dex991.htm)的 As Restated 行；单位百万美元。导入前后同时比对 `entity/metric/frequency/basis/scope/currency/definition_version`，FY27口径为 `FY2027-recast`。即使名称一样，版本不同也会拆成两条线；核实同定义才修正，不能把 Azure 与 Microsoft Cloud/Intelligent Cloud 缝起来。台积电报表相反：台湾认可准则（TIFRS）不可为延长连线强行合并到旧IFRS序列。
- 逐日租赁综合指数的内部空值和历史回补要逐点对照原页；公开日缺一天就应看见断口，不将单家快照、合同报价带入。更新资料核验例见[11月23日全部22张算力图与逐系列明细](audits/2026-11-23-compute-charts.md)。

- 客户投入默认「资本开支（CapEx）」，只用单季事实。现金资本开支是现金流表的毛购置，不等同于纯 AI 或云业务支出。SEC 的 `PaymentsToAcquireProductiveAssets` 按发行人核对：AMZN 的购置PP&E（2026 Q3 772.59 亿美元，净额 758.78 亿美元是另一口径）。NVDA 的同名标签对应购置 PP&E **与无形资产**，用于其平台口径FCF；其他发行人未经核对不能复用。微软、Meta 的公司披露 CapEx 分别计入新增融资租赁、租赁还本；曲线不相加、不用通用公式重建。融资租赁另图。CoreWeave（含资本化内部软件）、Nebius（含无形资产）及 AWS、Google Cloud 分部历史，见 `data/ai_compute_evidence/2026-11-19-customer-capex.json`；以后按对应财报续补。
- 制造与交付默认看「订单与排期」。首批已核实 49 点：戴尔的在手订单、新接订单、AI 服务器已确认收入分别从 FY2024 Q3、FY2024 Q4、FY2025 Q1 起，均至 FY2027 Q2；HPE AI Systems 新接与积压是 FY2024 Q4 至 FY2026 Q3，不含 AI 网络，未找到连续同口径营收。来源逐点保存在 `data/ai_compute_evidence/2026-11-19-manufacturing-orders.json`。历史出货不替代收入；没有连续订单就保留缺口，单次交付窗口写入本地 Agent 解读，原有营收曲线照常展示。此项按官方财报手动续补，不加入默认自动采集。
- EPS第四季度缺口：SEC标准companyfacts常只有全年值，不能用全年减九个月推EPS。Agent从官方Q4业绩稿直接取单季GAAP/非GAAP列，核对普通股/ADR和拆股调整。本轮新增34项官方事实，六家核心公司在近三年已披露单季EPS序列中均无跨季缺口。
- 年度与单季不混线；未找到的季度仍断线，不插值。EPS同比上年基数非正时不计算增长百分比，这不影响绝对EPS曲线。
- 只有一期的数据不画折线，不再设置“单期披露”“单家报价快照”“目标期指引与预期”固定展示栏目。这些仍保留为Agent研究依据，重要变化写进板块解读，后续按真实披露回补。
- 三月营收同比用最近三个月合计/上年相同三个月合计减一。DIO用平均库存/同期成本×实际天数；DSO用平均贸易应收/同期收入×天数。缺输入则不生成。
- 金额统一原币“亿”：原始数值÷1e8，39.367 billion USD显示393.67亿美元；KPI、坐标、悬浮值和来源抽屉同口径。数据库仍存原币基本单位，EPS/股和美元/GPU时不缩放。台积电EPS按TWD普通股，USD指引独立。不把总收入/DC/HPC/CMBU等同纯AI收入；纬创与纬颖不相加。租赁新增资产、现金PP&E、租赁还本分开。

## 租价历史：已验证的免费来源

公开文件（非带key的付费API）：

`https://getdeploying.com/dataset/gpu-prices/nvidia-h100.json`

H200/B200/B300替换slug。官方页面 https://getdeploying.com/dataset/gpu-prices 明确声明数据文件CC BY4.0。导入时校验meta.license与型号，只取ON_DEMAND、无预留期的median_price，保留provider_count/offering_count/provisional信息。网页署名GetDeploying并链接CC BY4.0，原始JSON可从来源抽屉访问。

本轮实测四个型号各53个周观察，范围2025-11-17至2026-11-16，共212项。日期为该周周一，当前周可修订；取周一时点全部挂牌的中位数，不是该周每日价格的中位数，缺周不补。它是同型号跨配置、跨供应商挂牌统计，不是固定配置成交指数，供应商组成变化也会改变中位数。

Runpod Secure与Azure H100八卡Linux报价保留为单独快照，不与上述历史拼接。GPU真实利用率、成交量仍未知。

若文件下载失败，skill允许Agent打开公开表格/图表，逐期读取或截图估读（必须标estimate、精度、图像日期及原文定位）。备用参考Lantern Works公开CC BY4.0样本仅有短期历史，不能无缝拼到另一供应商统计上。GetDeploying带key的API和Ornn/Silicon Data需独立权限，不自动购买或抓取。

### 更早历史的实际边界

GetDeploying同源延长：2026-11-17核验，免费文件加date_start仍只有53周，H100的tracked_since=2024-07-08只是源站追踪起点，非已下载历史。官方API文档提供date_start/分页和100请求免费试用（需工作邮箱与key）；用户提供合法访问及存储展示权限后，可逐页取更早同口径median_price再导入。当前未注册、未调用这个API，但这不影响通过其他公开网页取得独立长期曲线。

公开趋势页的图表说明从2025-04起，但统计量是provider_median_price，与当前median_price不同；本地直读403，不绕过。更长的R. Mittal月度目录重建虽有H100至2023-10，其许可说明上游价格再分发权利不确定，本轮不导入。Internet Archive CDX未成功取得旧文件。具体入口与核验要求见skill的references/sources.md。已有周观察永久保存在SQLite，未来滚动采集不会删掉窗口之外的数据。

### 已完成的浏览器长期曲线回补

2026-11-17实际用可视Chrome访问`https://gpu-index.semianalysis.com/`，公开图表无需登录、key、付费；切换历史表Midpoint/p25–p75并核对数值。浏览器页面自身加载`/api/public-data`（HTTP200），保存原始响应、截图与规范化事实，非只检查下载接口后结束。

已导入2913个日期点：H100 1133点自2023-10-10、A100 1254点自2023-06-13、B200 526点自2025-06-08，均截至2026-11-17。网页“长期合成基准 · SemiAnalysis”与GetDeploying周价分图，默认显示完整已取得历史，不设全局年份开关；真实缺日仍断线。

本地事实文件：`data/ai_compute_evidence/2026-11-17-semianalysis-history.json`。原始响应：同目录`2026-11-17-semianalysis-public-raw.json`，SHA256=`63a29d465a3a2d94beaa87d8ba91c006510649854c1407324c655b2d9c34b432`；截图：`2026-11-17-semianalysis-browser.png`。这些文件与 SQLite 不随仓库分发；新 checkout 没有该曲线时，按 [skill 的浏览器规则](../.agents/skills/ai-compute-collect/references/sources.md#浏览器长期曲线已成功取得并落盘)核验来源后自行导入，核验失败则留缺。已有本地历史可直接复用，只核对修订与新增日期。此来源不加入默认 collect。

口径：SemiAnalysis Spot-Contract Composite为供应商加权并按适用范围结合合约调查的合成基准，不是挂牌中位数、纯现货或逐笔成交。日期点是当前公开的历史版本，可能重建/修订；published_at记录取得版本时间，不能伪造历史发布日期。不将原表的季度/半年合约区间插值成日数据，sold out和空白也不填零。没有声称开放数据许可，按用户要求保留原文署名用于本地研究；不擅自对外批量再分发。

## 电力：不定期披露写进解读

Agent每次研究产品订单、制造排期、交付、现场调试、接电投运，不把它们混成同一阶段。施耐德官方Lead Times Guide本轮PDF实读：2026-11-03美国版，第4页LVDO A/B/C/D/F按单制造平均50周，第5页SURESET 20–50周；从释放制造起算、仅供规划，不是客户订单承诺。记录在`data/ai_compute_evidence/2026-11-17-power-lead-times.md`，已写进power.evidence/watch，不新增快照图表。未取得可比前版不能声称交期变长/变短，未知项目排期不拿集团backlog或IT容量代替。

## 网页接口与验收

网页只读。首屏 GET `/api/v1/compute/overview` 返回目录、口径、定量 `pulse` 截面（云巨头 CapEx/占 OCF/RPO、核心芯片同比与前瞻 P/E、台股 ODM 三月动能、GPU 租价基准）和最近可见的本地报告；打开板块 GET `/api/v1/compute/panels/{id}` 才取时间序列及该板块 `valuation` 快照，打开原文 GET `/api/v1/compute/panels/{id}/series/{series_id}` 才取逐点来源。后两者可传总览的 `version=<data_hash>`；409 表示入库改变了事实集，须重读总览。网页支持「单公司深挖」（2 列同屏多图画廊 + 估值快照条 + 折叠待补数名单）与「横向对比」（同币种/同单位多公司同轴比较表）。完整研究数据仍可用 CLI `overview` 或 GET `/api/v1/compute/overview?full=true`；机器合同为 GET `/api/v1/compute/contract`。无网页采集、编辑或模型生成按钮。

**历史截面。** 三个读取接口使用同一 `as_of=YYYY-MM-DD`（上海日期）；只读当日结束前已经公开的事实及已在本地发布且报告日期不晚于截面的报告。事后抓取的历史价格档案只能用档案的实际版本发布日期，不得回填为报价日。图表窗口 `months` 不改变报告事实指纹，不裁掉计算同比所需的基期。新指纹纳入全部公开修订及原文口径，不包含本地采集时间；相同证据换台机器、换导入顺序仍一致。未声明新版指纹的历史报告只在旧算法精确匹配时认可，不按记录数猜测、不在读取时改写。Amazon 10-Q 的非 12 月末连续十二个月现金流为 TTM，不当成财年实绩或拆成假季度。

**固定财季 EPS 预期试点（2026-11-21 起）。** 先跟 NVIDIA FY2027 Q4（2026-10-26 至 2027-01-31）和 AMD FY2026 Q4（2026-09-27 至 2026-12-26）。使用有权本地留存的供应商原页/可回溯快照，记录当时公布的共识值及 `published_at`、来源标识、币种单位、GAAP/调整后定义和覆盖范围。仅比较同供应商、同财季、同口径、同范围、同版本且分属两日的数值；没有两期，结论为“修订方向未知”。不跨平台拼历史，不拿公司指引、年度/未来十二个月预测、惊喜幅度或事后重建表代替。目标季度结束后保留该季历史；开展下一季前先核对财历，显式登记新目标而非滚动更名。真实观察未获授权或无法验明的不购买、不填零。

试查记录（2026-11-21）：[Nasdaq NVDA Earnings](https://www.nasdaq.com/market-activity/stocks/nvda/earnings) 可读页面的季度共识表为空，业绩惊喜表也不是同目标修订；[Stock Analysis AMD Forecast](https://stockanalysis.com/stocks/amd/forecast/) 的目标价、评级变化和当前 EPS 展示未能核验为两个不同时点的同季 EPS 快照。Zacks 的两家公司 detailed-earning-estimates 页本次公共读取返回 403，Yahoo Finance AMD Analysis 返回 429，不绕过限制、不以摘要入库。这是本次核验不足，不表示市场上没有免费来源。即使取得合格 EPS 修订，也只能判断预期端；还需要相同观察日期、同口径的估值倍数下降证据，才能讨论“戴维斯双杀”，不能用股价除以单季 EPS 代替常规前瞻 P/E。

验收包括：网页零写请求、无内置模型依赖、无报告时不产生程序判断、报告hash校验、六块结构化解读原子发布、EPS连续性、真实53周租价与授权校验、金额实际换算、已移除栏目不可见、具名来源、亮暗/窄屏/来源抽屉。更新后应用重建前端并重启服务，用户可直接查看。

交接用同一组问题：本轮尝试了哪些源，哪些序列增加了观测期，哪些仅修订旧值或核对后相同，还有哪些需要授权或人工核验？给出前后期次和证据版本；不要用导入条数代替新增期数，也不要把采集时间当预期观察日。算力仍独立运行，不启动宏观或 Circle 取数。
