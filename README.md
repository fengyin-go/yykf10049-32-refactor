# 野外采样本

野外采样员离线记录采样点位和样品编号，封袋后拍照留证，回网后核对本机留存记录并同步提交。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 采样点位 | `location` | 采样点位 | 点位编号、经纬度值、海拔高度 |
| 样品登记 | `specimen` | 样品 | 样品编号、样品类型、采集深度 |
| 封袋记录 | `bag` | 封袋 | 封袋编号、含样品数、封袋时间 |
| 现场拍照 | `photo` | 照片 | 照片编号、拍摄时间、拍摄对象 |
| 路线记录 | `route` | 路线 | 路线编号、起点坐标、终点坐标 |
| 环境条件 | `env_cond` | 环境条件 | 记录时间、温度读数、湿度读数 |
| 地层描述 | `stratum` | 地层 | 描述编号、地层深度、岩性类型 |
| 工具管理 | `tool` | 工具 | 工具名称、规格型号、领用状态 |
| 污染防控 | `contamination` | 污染防控 | 防控编号、风险类型、防控措施 |
| 流转链条 | `chain` | 流转 | 流转编号、样品编号、交接人员 |
| 标签打印 | `label` | 标签 | 标签编号、标签格式、打印数量 |
| 保存条件 | `preserve` | 保存条件 | 条件编号、温度范围、湿度范围 |
| 出发清单 | `checklist` | 出发清单 | 清单编号、任务区域、装备项目 |
| 回网同步 | `sync` | 回网同步 | 同步批次、同步时间、同步条数 |
| 平行样品 | `duplicate` | 平行样 | 平行编号、原始样品、采样比例 |
| 盲样插入 | `blind` | 盲样 | 盲样编号、插入批次、插入位置 |
| 钻孔记录 | `borehole` | 钻孔 | 钻孔编号、开孔直径、终孔深度 |
| 水样采集 | `water_sample` | 水样 | 水样编号、采样深度、浊度值NTU |
| 气体检测 | `gas` | 气体检测 | 检测位置、气体类型、浓度读数 |
| 地质素描 | `geo_desc` | 地质素描 | 素描编号、素描对象、岩石类型 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `field-sampler:entries` 这一项，或调用 `resetModule(模块)`。

## 地质办理契约（地层描述 / 地质素描）

地层描述（`stratum`）与地质素描（`geo_desc`）原先在工作台 `modules.ts` 与各自领域文件里
各写了一份动作定义，现收拢为唯一定义 `frontend/src/domain/geo-contract.ts`：

- `GEO_ACTION_TARGETS_V1`：旧版动作定义，动作名（地层确认/素描确认/提交确认/撤回记录）、
  返回状态与异常标记与重构前完全一致；工作台元数据与两个领域文件都从这里取，不再各写一遍。
- `GEO_ACTION_TARGETS_V2`：试行版定义，仅把受理范围内的「地层确认」由「已确认」改为
  「待复查」，其余动作不变。

试行生命周期与受理范围（`local-service.ts` 暴露，仅地层描述页可操作）：

- `previewGeoTrial()`：只读预览受理范围。默认范围仅地层 L5（`stratum` 行号 5）；
  同号的地质素描 G5 因模块不匹配被明确排除，不会被纳入。
- `startGeoTrial()` / `revokeGeoTrial()`：开启/撤回试行。试行只影响「明确纳入」的
  后续地层操作；已办结的地层与素描不回退；撤回只让未生效的试行定义失效，历史结果保留。
- 试行状态持久化在 `field-sampler:geo-trial`，刷新重开仍能判断当前按哪版定义办理。

办理回执与跨模块规则：

- 每次地质模块动作（含被挡在「待补证」的在途操作）都落一条回执到
  `field-sampler:geo-receipts`，标明实际作用的模块、行号、原编号、动作、动作版本（v1/v2）、
  状态变化与规则依据；撤回试行后历史回执仍可追溯。
- 地层确认结果回写复查清单（`checklist`，按描述编号去重更新）：v1 写「已确认」，
  v2 写「待复查」并标异常，补齐后更新回「已确认」。
- 素描确认按「素描编号 == 描述编号」核对原地层：对应地层处于待确认/待复查时停在待补证、
  状态不变；已确认原地层才能采用。撤回试行、地层补齐后，同一幅图仍可就原编号核对。

测试：`cd frontend && npm test`（esbuild 打包后由 Node 执行的集成测试，覆盖未试行、
预览、试行、撤回、待补证、回执追溯与并发一致性等场景）。
