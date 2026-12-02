# 固定目标期 EPS 与双杀核验

单季修订看原来的 `eps_consensus` 试点；它只能回答“该财季 EPS 预期有没有下调”。**不要用股价除单季 EPS，或将单季 EPS 乘四**。双杀面板另用明确起止的同一完整财年，比较两次同源观察：

- `P/E(t) = 当日常规交易收盘价 / 对应固定财年的共识 EPS(t)`。两端 EPS 都为正、两次 EPS 和该倍数都下降，才是这个公司、这个目标、这个窗口内的“双杀”。只有一边跌要分别陈述；不存在统一的板块信号。
- 两个取价日是**供应商的市场观察日** `estimate_as_of`，不是本地下载日或 UTC 跨日。共识以 `published_at` 控制当时是否可见；后来看见的对比表无当期可核证据时，不准倒填。收盘以交易所 America/New_York 的日期为准；周末、假日、无成交、尚未收盘或价未核实，绝不用附近交易日取代。
- 不混 GAAP 与调整后口径，不跨供应商、不跨美元普通股/ADR、不把财年自动滚到次年、不从滚动 forward P/E 倒推 EPS。若同一天同定义存在冲突，或跨拆股、两端股本基础不一致，不确认。多来源比较窗口或结论冲突时分别展示，整体不确认。

## 录入顺序

1. 核对公司财历，对照 `compute_davis.YEAR_TARGETS`。现登记 NVDA FY2027（2026-01-26 至 2027-01-31）、AMD FY2026（2025-12-28 至 2026-12-26）、MU FY2027（2026-09-04 至 2027-09-02）。参考 [NVIDIA](https://www.sec.gov/Archives/edgar/data/1045810/000104581026000038/a2026-annualxreportxwebxfi.pdf)、[AMD](https://ir.amd.com/financial-information/sec-filings/content/0000002488-26-000191/0000002488-26-000191.pdf)、[美光 10-K，财年止于离 8/31 最近的周四](https://www.sec.gov/Archives/edgar/data/723125/000072312526000023/mu-20260903.htm)。美光试点首季为新财年起算的 13 周，至 12 月 3 日。不同财政日历、供应商自然月末占位不做模糊匹配。
2. 用有权在本地研究留存的原文核实 `annual_eps_consensus`：每笔须有供应商名称、来源 URL、版本可见日、供应商关注日、**年度平均 EPS**而非某家分析师的意见、单位、财季界限和 GAAP / non-GAAP。补档以可复核原网页存档、当时已发布的原始记录为准；只有今天页面的7/30/90天回顾、其口径或历史版本不能确认时，不入历史。采集与展示须遵守来源授权；不要自动爬取共识页面。
3. 填 `frequency=annual`、`kind=consensus`、`unit=currency/share`、`currency=USD`、`scope="US primary common share | USD per share"`、定义版本尾缀 `|share-base=YYYY-MM-DD`（已验证一致的股本参考基准日）。现行收盘采集用 2026-01-01 股本基准。一旦发生拆股必须重新核实两端，不能只改版本字符串。将授权报价批次放在不进 Git 的 `data/ai_compute_evidence/local-market-quotes/`。
4. 先验证事实，再应用，然后从既有行情提供方只补该批次需要的**已完结常规收盘**。行情查询覆盖股本基准日至今以核对拆股事件；若返回拆股或无对应收盘，保留未确认。网络失败不能改用盘中价；补采相同的已知收盘不产生新版本。历史收盘以本次核实的获取时间作为可见下界。

~~~sh
.venv312/bin/python scripts/ai_compute.py import --file data/ai_compute_evidence/local-market-quotes/YYYY-MM-DD-fixed-fy-eps.json
.venv312/bin/python scripts/ai_compute.py import --file data/ai_compute_evidence/local-market-quotes/YYYY-MM-DD-fixed-fy-eps.json --apply
.venv312/bin/python scripts/compute_davis_closes.py
.venv312/bin/python scripts/compute_davis_closes.py --apply
~~~

可用 `--consensus-file <批次>` 限定股价补采范围。读取 `GET /api/v1/compute/panels/earnings` 中 `eps_pilot.<公司>.davis` 验收；来源和两个观测日显示在各自比较记录中。未来新财季需先独立核实再新增目标。

## 首次审计（2026-11-26）

- NVDA：对照 [11/12 原网页归档](https://web.archive.org/web/20261112172438/https://stockanalysis.com/stocks/nvda/forecast/)和 [S&P 经 Stock Analysis 公布的预测表](https://stockanalysis.com/stocks/nvda/forecast/)，均明示 FY2027E、2027-01-31 期末和 non-GAAP adjusted EPS。后一版本的来源更新时间是 11/24，本地在 11/26 核实，不回填获取前的可见性。[使用条款](https://stockanalysis.com/terms-of-use/)不等于授权整表抓取或向第三方重新分发。
- MU：[供应商页面](https://stockanalysis.com/stocks/mu/forecast/)显示目标期末为 8/31，AMD 的[供应商页面](https://stockanalysis.com/stocks/amd/forecast/)显示 12/31；与上述公司实际财历不同。另一公开供应商的美光 FY27 截面仍无法同时核实财年结束日和会计口径。因此不将这些候选写成同财年修订。共识缺失是“未确认”，不等于“没有下修”。
