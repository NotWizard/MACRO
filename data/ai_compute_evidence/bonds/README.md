# CoreWeave：唯一可比债，不混各只 2031 年券

研究序列 **CRWV 9.250% senior unsecured notes / 2030-06-01 / USD / CUSIP 21873SAB4 / ISIN US21873SAB43**。2025-05-27 发行；半年付息。利率为票息，不是现在的资金成本。2027-06-01 前适用 make-whole 等有条件赎回条款；此后有递减赎回价。核对[发行人向 SEC 提交的 8-K 及 4.1 号契约](https://www.sec.gov/Archives/edgar/data/1769628/000176962825000025/crwv-20250527.htm)。不能用另一券号的转券、Reg S 份额或匿名“2031 年债券”的消息补本序列。

1. 只记录收市后在[逐笔公开展示页](https://news.kilambi.com/leverage/bond/21873sab4/)核对的该日最后可见 **TRACE trade**，不是基金估值、指示报价、发行价或官方 EOD 结算价。该页由 Kilambi 转录 FINRA 数据，并非本项目直接订阅 TRACE。成交日和时间使用原交易地 ET；取逐笔表所报收益率，不取页面另行估算的 YTW。不把所报收益率自行重命名为 YTM/YTW；交易量小时不能将小额末笔推断为全发行量的再融资利率。

   首次使用时复制本目录 `template.csv` 为 `YYYY-MM-DD-crwv2030.csv` 并填入已核实的交易。仓库只分发空模板；本地成交明细不提交，缺少记录不回填。
2. 在[美国财政部公布的同交易日 nominal par curve](https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?field_tdr_date_value_month=202611&type=daily_treasury_yield_curve)核对相邻标准期限（本批为 3/5 年）。剩余期限 = 实际日数 / 365.25；用线性插值求同日美债，再算 `100 × (所报债券收益率 − 匹配期限美债)` 个基点。两者不是同一时刻采样，且债有赎回权，此值不是 OAS 或 CDS。不用月平均、别日、单边期限或该网页的自算 spread。没美债可保留本日成交，不画本日利差；无新成交就不追加。
3. 单次核对新成交日后，追加短事实文件 `YYYY-MM-DD-crwv2030.csv`，沿用本目录 CSV 标题、定义和来源；`verified_at` 用实际核验时间（含时区）。不同观察日买卖同币同券，确保来源表是所有方向成交（不是仅某一方向）。每个交易日一行，不导入旧日的复核副本；正式修订保留新核验时间和旧文件。此前未记录的一日可回补，但不会伪装成早年即有此版本。不要把未读取的条目、尚未确认的新闻、缺报收益率或缺失曲线填 0。源版式、来源或收益率定义变化时先复核再修改合同。财务币种不换算；价格按面值 100 美元报价。
4. 没有独立数据权利不得批量抓取、重发布 TRACE 明细、编造整段历史，或绕过验证；只留这项本地个人研究所需的稀疏经核实事实。若能合法取得正式数据订阅，品牌、报价/成交、来源、授权范围需另设版本。可按已有采集入口重放证据，也可离线验收：

   ```bash
   .venv312/bin/python scripts/ai_compute.py import --file <(.venv312/bin/python -m backend.app.core.compute_bonds)
   .venv312/bin/python scripts/ai_compute.py import --file <(.venv312/bin/python -m backend.app.core.compute_bonds) --apply
   ```
