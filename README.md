# 奇门量化工作台

这是一个基于 Next.js 16、React 19 和 TypeScript 的 A 股研究工具。它把时家奇门排盘、市场筛选、涨停/通达信策略、股票池批量诊断和历史信号验证放在同一个工作台中。

> 重要：奇门诊断默认使用股票上市日 `09:30` 的本命盘，属于规则化结构研究；界面中的“规则置信度”不是历史胜率或上涨概率。本项目不构成投资建议。

## 功能

- **市场总览**：展示市场信号、奇门吉气分布和主题概况。
- **四层滤网**：依次校验市场环境、规则得分/评级、风控条件和吉格选择，筛选活跃股票。
- **策略工作台**：包含龙头博弈与通达信信号扫描（支持按过去 30 日涨停收盘筛选）。龙头模型的关键数据不完整时会显式返回“不可评估”并将建议仓位降为 0。
- **股票池**：在浏览器 `localStorage` 中管理多个股票池，支持导入/导出、批量诊断、比较和历史信号验证。
- **个股诊断**：查询上市信息，生成统一的九宫盘、格局解读和可打印报告。
- **历史验证**：对每个观察日 `t` 在当日 `09:30` 独立重算信号，以下一交易日 `t+1` 的已完成收盘相对 `t` 收盘的涨跌验证，同时报告多头/空仓策略、同样本基准和超额收益。
- **系统设置**：统一管理奇门格局、风险、看多用神和龙头策略阈值。

## 收盘数据与归档

- 网页在 EdgeOne Pages 运行。市场总览将当前时刻盘、上市时刻评分和收盘数据分别标明。个股诊断可展开最近 90 根日线，选择交易日后查看北京时间 09:30 的时刻盘。
- 工作日北京时间 17:17 由 GitHub Actions 执行 `npm run market:collect`。只把通过日期、股票去重、指标覆盖率和指数完整性检查的新交易日发布到 `market-data` 分支。也可在 Actions 手动运行 Market close。
- 服务端定期读取更新，获取失败时保留内存或随版本发布的 `data/market-v2.json`。页面展示实际日期。涨停回溯按上游可用交易日计算。采集时使用 `QIMEN_COLLECT=1` 绕过已发布数据。
- `GET /api/market-snapshot` 提供公开行情快照，`POST /api/history` 接受六位股票代码 `stockCode`。两者均不含用户股票池。股票池和偏好仍由当前浏览器保存。
- 独立主机使用 `ops/qimen-market.timer` 在工作日 19:15 和 22:15 拉取网站快照，写入私有 SQLite 存档。限制单核与 512 MiB 内存，无需入站端口。归档不参与页面请求。执行 `python3 -B ops/test_archive.py` 验证重复写入和异常数据拒绝，执行 `npm run verify` 验证应用。

## 数据与降级策略

- 上市信息、行情、K 线和涨停池主要来自东方财富，历史 K 线还会尝试腾讯和新浪数据源。
- 日线成交量使用手，每手 100 股。新浪的股数转换为手，缺失的成交额按收盘价乘股数估算。不同数据源的成交额、复权口径和涨停池修订可能影响同日重算结果。
- 所有外部请求都有超时与错误降级；市场筛选和涨停池可使用 `data/*.generated.json` 内置快照。
- `npm run generate:fallback-data` 会重建两份快照。脚本只接受明确标记为 `live` 的完整数据，数据为空、缺失过多或本身来自内置快照时拒绝覆盖已有文件。
- 内置快照只用于服务可用性降级，不等同于实时市场数据。
- 参考盘与 Demo 奇门响应分别由 `npm run generate:references`、`npm run generate:demo-fixtures` 从统一排盘引擎确定性生成；`npm run build` 会自动重建并由测试校验无漂移。

## 本地运行

需要 Node.js `>=20.18 <25` （建议使用 `.nvmrc` 中的 Node 22）和 npm `>=10.8`。当前无必需环境变量。

```bash
nvm use
npm ci
npm run dev
```

打开 [http://localhost:3000](http://localhost:3000)。依赖锁定在 `package-lock.json`，日常开发和 CI 应使用 `npm ci`。

## 质量门禁与验收

```bash
# 类型、ESLint、带覆盖率的全量测试、生产构建、真实生产进程冒烟
npm run verify

# 单独启动随机端口的生产进程并执行页面/API 冒烟，结束后自动回收
npm run smoke:production

# 也可针对已经运行的实例执行同一套冒烟
SMOKE_BASE_URL=http://127.0.0.1:3100 npm run smoke:runtime

# 依赖安全检查
npm audit

# 运行确定性回测样例（含策略/基准/超额收益）
npm run backtest:demo
```

Jest 测试分为 `tests/unit`、`tests/integration` 和 `tests/ui`。GitHub Actions 会在 PR 以及 `main` 分支推送时执行锁定依赖安装和完整质量门禁。

## 关键语义

### 奇门盘与诊断

- 默认时间：股票上市日 `09:30`，报告会显式标记 `listing_time`。
- 自定义时间：`POST /api/qimen` 传入带时区的 ISO 8601 `analysisTime`（如 `2026-07-11T09:30:00+08:00`），报告标记 `custom_time`。无时区的时间会被拒绝，避免本地与部署环境解析不一致。
- 排盘、四层筛选和格局判定共用同一份 `generateQimenChart()` 结果，避免多套排盘源不一致。
- “规则置信度”是规则分数，不是经统计校准的概率。

### 历史信号验证

- 信号严格按观察日重算，预测器不接收目标日行情。
- 当日信号用下一交易日的已完成收盘验证，避免将当前筛选结果套用到过去。上海时间 `15:30` 前不会把当天未确认完成的日 K 当作结果。
- 单次接受最多 20 只股票，超出的股票数会在 API 与界面明确列为未执行，不会静默截断。
- 局限：当前未逐日重建历史全市场股票池，未计手续费、滑点、涨跌停无法成交等实盘约束。

### 股票池持久化

- 股票池和快照只保存在当前浏览器。
- `/api/stock-pool` 是无状态的校验/标准化接口，不在 Node.js 进程中保存用户数据。
- 页面会把批量诊断自动拆成每请求最多 10 只；单次页面运行最多处理 100 只并明确报告溢出项，同时为同一限流窗口预留 2 次交互请求。
- 跨设备或多用户同步需要另行接入身份认证和持久化存储。

## 主要 API

| 路由 | 用途 |
| --- | --- |
| `POST /api/qimen` | 单股排盘与结构诊断 |
| `POST /api/market-dashboard` | 市场总览 |
| `POST /api/market-screen` | 四层滤网筛选 |
| `POST /api/limit-up` | 涨停池查询 |
| `POST /api/tdx-scan` | 通达信规则扫描 |
| `POST /api/dragon-head/monitor` | 龙头策略环境评估 |
| `POST /api/dragon-head/candidates` | 龙头候选股 |
| `POST /api/batch-diagnosis` | 股票池批量诊断 |
| `POST /api/backtest` | `t → t+1` 历史信号验证 |
| `POST /api/stock-pool` | 股票池/快照的无状态校验与标准化 |

API 会限制 JSON 请求体大小，并提供按客户端与路由的单实例 best-effort 限流；多实例全局限流仍需由部署平台/WAF 提供，且只应在可信反向代理之后使用转发 IP 头。所有外部行情访问都使用有界超时。

龙头 API 的公网入口只接受实时模式。`mock_complete`、`mock_degraded` 和 `mock_breaker` 仅在带 `?demo=1` 的演示页面内启用，不能通过公开 API 请求切换生产响应。

`action` (`BUY/WATCH/SELL`) 和 `successProbability` 是为兼容旧客户端保留的字段；新客户端应同时读取 `actionBasis: structural_research_label` 与 `confidenceBasis: heuristic_rule_score`，将它们解释为结构研究标签和规则分，不得解释为买卖指令或成功概率。

## 目录

```text
app/          Next.js 页面与 API Route Handlers
components/   客户端界面与报告组件
lib/          奇门引擎、策略、数据服务、合约与存储
data/         搜索索引、统一引擎生成物与可再生成的降级快照
scripts/      数据生成、部署探针和运行时冒烟脚本
tests/        unit / integration / ui 测试
```

## 排盘校准

时家奇门引擎使用 `lunar-typescript` 和拆补法，测试中固化了多组基准时间，包括 `1990-12-19 09:30`、`1994-07-20 09:30`、`2010-05-31 09:30` 和 `2001-08-27 09:30`，并对九宫星/门/神、天地盘、日时窗口以及空亡风险做跨链路一致性回归。

## 部署

项目可作为标准 Next.js 应用部署。`npm run build` 会先生成 `public/deploy.json`，可用于确认线上的 `commit`、`shortCommit` 和 `generatedAt`。当前项目记录的正式域名为 [https://xinyuxia.cn](https://xinyuxia.cn)；部署前应先在目标环境执行完整质量门禁和运行时冒烟。
