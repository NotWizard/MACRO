# 存储现货：本地 Agent 更新与验收

这里记录渠道**报价**，不是晶圆厂成交价、公司 ASP、每 GB 价格、零售模组、HBM 或企业 SSD 的合约价。与 GPU 报价分图；不同规格不能直接相加或共用绝对价格排名。网页不负责采集。

| 切换项 | 固定定义 | 更新路径 |
|---|---|---|
| DDR4 | 品牌 DDR4 8Gb（1G×8）3200 MT/s，美元/颗，非 eTT | [TrendForce News](https://www.trendforce.com/news/)《Memory Spot Price Update》说明的当周主流颗粒观测，或 [DRAMeXchange 每日评论](https://www.dramexchange.com/)同规格当天均价。每周一笔有明确观测日的价格，不是七日平均；优先选周二。 |
| DDR5 | 品牌 DDR5 16Gb（2G×8）4800/5600，美元/颗，非 eTT | [DRAM 现货原板](https://www.trendforce.com/price/dram/dram_spot)：只认 DRAM Spot Price 表本身的 Last Update（GMT+8 的 18:10 收市盘）及 Session Average 列。上午盘、合约、UDIMM/RDIMM 另算；不要拿其他表的更新日期。 |
| NAND | 512Gb TLC NAND 晶圆市场裸晶，美元/die | 周报 NAND 段及其内嵌原图，或 [Wafer Spot Price 原板](https://www.trendforce.com/price/flash/wafer_spot)的实际日期与 512Gb TLC 行。美元价对应 512Gb 一颗裸晶，不是整片晶圆价、SSD 或 eMMC 价。 |

**来源边界。** 按[发布者条款](https://www.trendforce.com/about/terms)仅在个人本地研究中核对少量已公开的事实；不在部署包中发布供应商历史数据，不复制原图，不下载会员表或自动采集原站。源拒绝或日期含糊就停，不换镜像规避限制。若有允许留存和展示的 API 授权，再接独立的来源、规格和版本；不同供应商不可沿用这个序列。可选的有日期原站网页存档须打开正文核实；网页捕获时间不等于报价时间。

**入库。** 为每笔报价登记所属日 `period_end` 和来源首次公开日 `published_at`，不要把每周新闻的发稿日当成报价日。发布日期晚于报价日的历史比较值只能自新稿发布日期开始用于当时可见的分析。字段按 `backend/app/core/compute_memory_prices.py` 的 `SPOT_SPECS` 填写，使用 `basis=reported`、`kind=actual`、`currency=USD`、`source_id=trendforce_public_spot`、`definition_version=spot-v1`，并附具体 HTTPS 原文/历史存档、表行、列名、报价时间、简短事实说明。填存档图的舍入值就保留其原精度。

在本地忽略目录准备批次后，先验证再导入：

~~~sh
.venv312/bin/python scripts/ai_compute.py import --file data/ai_compute_evidence/local-market-quotes/YYYY-MM-DD-memory.json
.venv312/bin/python scripts/ai_compute.py import --file data/ai_compute_evidence/local-market-quotes/YYYY-MM-DD-memory.json --apply
~~~

**日期对不上怎么办？** 2026-11-25 周报 NAND 段正文沿用前一期日期，但同稿[原图](https://img.trendforce.com/blog/wp-content/uploads/2026/11/25142135/NAND%E5%A0%B1%E5%83%B91125.jpg)分别写清蓝柱 11/16、黄柱 11/23；与[前期图](https://img.trendforce.com/blog/wp-content/uploads/2026/11/18135656/NAND%E5%A0%B1%E5%83%B9-1118.jpg)的价格衔接后，黄柱采用 11/23，发布时间仍是 11/25。不能单靠星期几倒算或只看报道摘要分配期次。如果同源材料不能消除冲突，不写入。

**验收。** 回读各实体的日期、价格、单位和原文；同一批再次导入不得新增。4/13 周变化用截至最新有效观察恰好 28/91 个自然日前的**同一定义**报价计算，绝不是第 4/13 条记录或最近一个工作日；无基期显示“缺同日基期”。历史间距超过正常频率时保留断线、单点保留为点，不暗示区间内连续成交。跨品种比较必须有共同的已核实基日才能以 100 为基准，不能分别挑起点后并列。不用消费级现货推导 HBM 成交价或重资产厂 EPS 已下修。
