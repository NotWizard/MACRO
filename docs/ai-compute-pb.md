# 重资产周期 · PB 与经营支撑

范围仅限 MU 美元普通股、TWSE:2330 新台币普通股。两个市场按各自交易日读取，台湾不使用美元 ADR。采集不触发任何模型，也不修改宏观和 Circle。

```bash
.venv312/bin/python -m backend.app.core.compute_pb --as-of 2026-11-26
.venv312/bin/python -m backend.app.core.compute_pb --as-of 2026-11-26 --apply
.venv312/bin/python scripts/ai_compute.py import --file data/ai_compute_evidence/2026-11-26-tsm-asset-cycle.json --apply
.venv312/bin/python -m pytest -q backend/tests/test_compute_pb.py
```

例行运行省略日期；缺省只校验。可用 `--entities MU` 或 `--entities TSM`；`--offline` 只读本机已核实的同批输入，`--force` 才重抓封存月份。原始响应位于被 Git 忽略的 `data/ai_compute_cache/pb`，不对外再分发报价。若供应商条款不再允许本地研究，则停用该源。单公司在既有算力写锁和事务内一次导入；错误/超时/异常口径不清空旧数据。

| 系列 | 来源与计算 | 不做的替代 |
|---|---|---|
| MU 每日 PB | [日收盘](https://finance.yahoo.com/quote/MU/history/) × 期末流通普通股数 ÷ 归母普通股权益；[SEC companyfacts](https://data.sec.gov/api/xbrl/companyfacts/CIK0000723125.json) 的 `StockholdersEquity` 和 `CommonStockSharesOutstanding` 必须同份 10-Q/K（或更正）、同一资产负债表日期。只有 filing date，从下个交易日起采用；后来的修订只影响随后读数。 | 不用市值快照回填、不用稀释加权平均股数、不用分红复权价。行情窗口出现拆并股则拒收，先核清价格和股数基准。权益非正或财报期距交易日逾 200 天亦不算。 |
| 2330 每日 PB | [台交所个股月报](https://wwwc.twse.com.tw/rwd/zh/afterTrading/BWIBBU?response=json&date=20261101&stockNo=2330) 按列名读取已公布的“股價淨值比”、原观察日及可得的适用财季。历史字段顺序变过。 | 月档不可读才用 FinMind TaiwanStockPER（同 2330），用[官方当日表](https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL)或已核的官方月报交叉比对重叠日。保留镜像出处；取数不称为当年已存档的原始网页版本。 |
| 五年估值带/分位 | 读取约十年预热，展示最近五年。每个交易日只用截至该日的过去五个日历年；P20/中位数/P80 使用线性分位数，排名为有效样本中 ≤ 当日 PB 的占比。 | 不按自然日填充；历史起点须不晚于五年前，至少 1,100 个有效收盘；排除窗口内或开头超过 20 个自然日的空档。春节正常休市不强填。分位只与该发行人自己比较。 |
| MU TTM ROE | 单位一致的归母年度净利或“上财年全年 + 当期累计 − 上年同财期累计”；除以滚动年初、年末平均归母权益；按可得申报日。 | 不把单季 ×4，当净利为负时允许负 ROE。 |
| TSM TTM ROE、单季现金 CapEx/折旧 | [台湾合并报表的 ROE 原表与公式](../data/ai_compute_evidence/2026-11-26-tsm-tifrs-roe.json)及[经营证据](../data/ai_compute_evidence/2026-11-26-tsm-asset-cycle.json)。美国上市公司提交的 **台湾准则** 6-K 附件是该组口径；`--apply` 会导入已核 TIFRS ROE 批次。新季度补充 `*-tsm-tifrs-roe.json` 和经营事实 JSON，仍需逐表审核。 | 20-F 的 IASB IFRS 数字不直接接入。半年/九个月的购建现金和折旧同财年同定义拆单季；摊销不混入折旧。 |

2026-11-26 读回：美光末期 11-25，PB 4.914175、中位数 2.255172、分位 80.079681%，20 个 TTM ROE 观测，最近 88.259765%；台积电末期 11-26，PB 7.95、中位数 6.27、分位 78.447564%，2025Q4–2026Q3 的四个 TIFRS ROE 末值 42.477590%。这是估值位置，不是低估或盈利放缓的程序判断。

单季现金支出与折旧分开看。美光 FY26Q4 现金 CapEx 111.10 亿美元、折旧与摊销合计 26.41 亿美元；纯折旧仅就明确披露的期次入库。台积电 26Q3 现金 CapEx 4,432.06 亿新台币、纯折旧 2,177.59 亿新台币。成品库存覆盖天数是期初期末平均成品库存 ÷ 同范围单季销售成本 × 财季实际天数；不是厂商披露的“成品实际周转天数”。两者末值分别约 10.77 天和 6.89 天；无同口径成本或基期时不出数。
