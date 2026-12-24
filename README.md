# 企业 AI 知识中枢平台 · 可运行实现

按《企业 AI 知识中枢平台技术方案》与 16 页高保真原型落地的**全栈 MVP 代码**。
前端 Vite + React 18 + TypeScript 组件化工程，后端 FastAPI + SQLAlchemy；默认零外部服务、零 API Key 即可跑通全部核心链路。

## 30 秒讲法

> 我做的企业 AI 知识中枢，是把散落在飞书、Notion 和本地文件里的企业知识建成可检索的知识库，用 BM25 + 向量混合检索和 RRF 融合做带引用的问答；再通过 MCP 工具网关让大模型安全地写入飞书多维表格，用 LangGraph 风格状态机做人工审核中断和断点恢复。前端用 Vite + React + TypeScript 做了 16 页组件化工作台，统一 API 层与 SSE 流式问答；后端 FastAPI，数据层可切 PostgreSQL + pgvector，Docker Compose 一键部署，全平台五源统一审计。

## 快速启动

```bash
cd ai-knowledge-hub
pip install -r requirements.txt
uvicorn backend.main:app --reload --port 8000
```

打开 <http://127.0.0.1:8000> 看生产构建后的 React 前端；接口文档 <http://127.0.0.1:8000/docs>。

前端独立开发（Vite 5173 代理 `/api` 到 8000）：

```bash
cd frontend
npm install
npm run dev          # 热更新开发
npm run build        # tsc 类型检查 + 产出 frontend/dist，由 FastAPI 托管
```

首次打开会进入**登录页**（`src/components/auth/LoginPage.tsx`），演示账号卡片点击即可一键登录，也可手动输入邮箱密码；忘记密码可点「忘记密码？」进入三步找回流程（`ForgotPasswordPage.tsx`）：

| 邮箱 | 密码 | 角色 |
|---|---|---|
| admin@demo.com | demo1234 | admin |
| editor@demo.com | demo1234 | editor |
| viewer@demo.com | demo1234 | viewer |

认证链路：`POST /api/auth/login` 返回 JWT → 前端存 `localStorage.hub_token` → `GET /api/auth/me` 校验 → `AppContext.authStatus` 门禁渲染工作台；`api/client.ts` 统一注入 Bearer，401 时清除 token 并派发 `hub:unauthorized` 事件回到登录页（不再有演示账号自动登录）。顶栏用户菜单可「退出登录」，`POST /api/auth/logout` 与登录成功/失败均写入统一审计（`source=system`），连续 5 次失败锁定 60 秒。

找回密码：`POST /api/auth/forgot-password`（邮箱验证码 6 位、10 分钟有效、60 秒重发冷却、未注册邮箱返回相同文案避免账号枚举；演示环境无邮件服务，验证码随 `demo_code` 直接返回）→ `POST /api/auth/reset-password`（校验验证码 + PBKDF2 重算密码哈希 + 解除该邮箱登录失败锁定 + 写统一审计）。重置成功后返回登录页并用新密码登录。

Docker：`docker compose up -d`；需要 PostgreSQL + Redis 时 `docker compose --profile full up -d`。

### 前端工程结构（Vite + React + TypeScript）

```
frontend/
├── index.html                       # Vite 入口（挂载 #root）
├── vite.config.ts                   # /api 代理到 127.0.0.1:8000，构建产物 dist/
├── tsconfig.json                    # strict 模式类型检查
└── src/
    ├── main.tsx                     # ReactDOM.createRoot + AppProvider
    ├── App.tsx                      # 页面注册表（16 页按需挂载，非全量 DOM 隐藏）
    ├── types/index.ts               # 领域类型，与后端 Pydantic 契约对应
    ├── api/
    │   ├── client.ts                # JWT 自动注入、401 未授权事件、免认证登录/找回请求、SSE 流解析、CSV 导出
    │   └── endpoints.ts             # 类型化 API 端点，页面只依赖这一层
    ├── context/AppContext.tsx       # 页面状态 + hash 路由 + toast + 审计版本号
    ├── data/blueprint.ts            # 三阶段交付蓝图业务数据
    ├── components/
    │   ├── layout/{Sidebar,Topbar,Layout}.tsx
    │   ├── auth/LoginPage.tsx           # 登录页（认证门禁前的独立页面，含忘记密码入口）
    │   └── auth/ForgotPasswordPage.tsx  # 找回密码：验证码 → 新密码 → 返回登录
    │   └── common/{Icon,Primitives}.tsx   # 指标卡、区块头、统一审计条目
    ├── pages/                       # 16 个独立页面组件
    │   ├── HomePage / OverviewPage / DocsPage / CatalogPage
    │   ├── PermPage / SearchPage / UpdatesPage / SettingsPage
    │   ├── ChatPage / GraphPage / WorkflowPage / ReviewPage
    │   └── SkillsPage / DashPage / AuditPage / BlueprintPage
    └── styles/app.css               # 深色金铜 design tokens 与全局样式
```

**面试怎么讲前端架构**（四个点，都能指到具体文件）：
1. **组件化与按需挂载**：`App.tsx` 用页面注册表切换组件，不再把 16 个 section 全塞进 DOM；`Sidebar` / `Topbar` 由 `AppContext` 的 `page` 单一状态驱动，侧栏、顶部 tab、面包屑天然同步。
2. **类型化 API 层**：`src/types/index.ts` 对齐后端 Pydantic 模型，`api/endpoints.ts` 统一封装所有端点；组件不直接拼 URL，改接口只动一层。
3. **认证与流式问答**：`api/client.ts` 统一注入 JWT、401 自动重登；`streamChat()` 按 `data: ...\n\n` 分帧解析 SSE，首帧渲染引用列表、后续逐 token 追加。
4. **统一审计联动**：任何写操作调用 `bumpAudit()`，侧栏角标与审计中心自动重新拉取；权限 / 审核 / 工作流 / 文档 / 工具共用 `AuditItem` 渲染器。

`docs/legacy-prototype/` 保留了改造前的原生多文件原型，方便对照「静态原型 → 模块拆分 → 组件化工程」的演进。

## 核心链路与代码位置

| 链路 | 代码 | 面试可讲的点 |
|---|---|---|
| 上传解析 → 正文编辑 → 语义切分 → 审核发布 | `backend/ingestion/parser.py`、`service.py`、`chunker.py`、`backend/api/portal.py` | 文件解析为结构化 Markdown、原件留档可下载、正文变更重建切片、内容哈希增量、已发布改正文回退草稿 |
| 连接器 → 解析 → 切分 → 入库 | `backend/ingestion/` | 标题层级保留章节路径、表格独立成块、200 字符重叠、内容哈希增量更新 |
| 混合检索 | `backend/retrieval/` | BM25 与向量双路召回；`fusion.py` 里 RRF 只用排名、免归一化 |
| RAG 问答 | `backend/rag/` | 受约束 Prompt、检索内容与问题分隔、SSE 首帧给引用、Mock LLM 离线可跑 |
| MCP 工具网关 | `backend/mcp/` | 注册制 `ToolSpec`、JSON Schema 校验、RBAC 白名单、熔断、幂等键、`tool_call_log` |
| Agent 状态机 | `backend/agent/` | 显式状态、`interrupt_before` 语义、`AgentRun` 快照支持断点恢复 |
| 工作流 / Skills | `backend/workflows/`、`backend/skills/` | DAG 拓扑校验、幂等键、节点状态持久化、按条计费统计 |
| 统一审计 | `backend/audit/` | 权限/审核/工作流/文档/工具五源共用 `audit_log` |
| API | `backend/api/` | 技术方案第 6 章接口全部实现 |

## 三个难点在代码里怎么讲

1. **为什么用 RRF**：`backend/retrieval/fusion.py` —— 余弦相似度 0–1，BM25 无上界，加权求和要归一化且阈值难调；RRF 用 `1/(k+rank)`，k=60，鲁棒免调参。
2. **语义切分怎么避免断裂**：`backend/ingestion/chunker.py` + `parser.py` + `service.py` —— 上传的 md/txt/docx/pdf 统一解析为结构化 Markdown（docx 用标准库解析标题与表格，pdf 按页保留页码，原件留档在 `data/uploads/`）；按标题层级保留 `section_path`、分类前缀与 `> 表格` 后缀，表格独立成块、块间重叠 200 字符、内容哈希不变则跳过重建。在线编辑正文同样走 `rebuild_chunks`，已发布文档改正文自动回退草稿，避免绕过审核直接改动线上检索结果。
3. **AI 写库三重保险**：`backend/mcp/gateway.py` + `backend/agent/graph.py` —— Schema 校验、幂等键去重、人工审核中断；每次调用都写 `tool_call_log` 与审计，出问题可追溯。

## 演示脚本（对应原型交互）

```bash
# 1. 问答：SSE 流式 + 真实引用
curl -X POST http://127.0.0.1:8000/api/chat \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"question":"请假流程是什么？"}'

# 2. 写库 Agent：先中断，再批准
curl -X POST http://127.0.0.1:8000/api/agent/run \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"question":"把客户档案写入飞书多维表格","thread_id":"demo-1"}'
curl -X POST http://127.0.0.1:8000/api/agent/demo-1/resume \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"decision":"approve"}'

# 3. 工作流试运行 + 审计
curl -X POST http://127.0.0.1:8000/api/workflows/{id}/run -H "Authorization: Bearer $TOKEN"
curl http://127.0.0.1:8000/api/audit -H "Authorization: Bearer $TOKEN"
```

前端所有 API 都经过 `frontend/src/api/endpoints.ts`；也可在浏览器控制台直接用 `fetch('/api/tools', {headers:{Authorization:'Bearer '+localStorage.getItem('hub_token')}})` 验证真实接口。

## 测试

```bash
python -m pytest -q     # 26 项：RRF / 切分 / 网关幂等权限 / API 全链路 / 登录与找回密码 / 分类目录树 / 上传解析闭环
```

## 管理页真实交互（前端已全量接线）

React 版 16 个页面全部通过 `frontend/src/api/endpoints.ts` 读取真实数据库，写操作直接落库：

| 页面 | 读取 | 写操作 |
| --- | --- | --- |
| 登录页 / 找回密码 | `/api/auth/login` `/api/auth/me` `/api/auth/logout` `/api/auth/forgot-password` `/api/auth/reset-password` | 登录（三角色一键登录 / 手动输入 / 记住邮箱）、退出登录、忘记密码三步重置；401 自动回登录页；认证与重置写统一审计 |
| 首页 / 知识总览 | `/api/portal/analytics` `/api/portal/documents` `/api/portal/approvals` `/api/portal/updates` | 导出知识资产 CSV；点击分类/知识地图跳转分类目录 |
| 文档中心 | `/api/portal/documents` `/api/portal/documents/upload` `/api/portal/documents/{id}/original` `/api/portal/documents/{id}/versions` `/api/portal/categories` `/api/audit` | 左侧三级目录树（展开/折叠、父子联动筛选、子树计数、新建子分类/重命名/删除空分类）；「上传文件并解析」支持 md/txt/docx/pdf（≤10MB），原件落 `data/uploads/` 可下载，解析为 Markdown 后自动打开正文编辑器校对；「新建空白文档」直接编写 Markdown 正文；保存正文按标题层级与表格重建语义切片（内容哈希增量），已发布正文变更回退草稿待重审；草稿→待审→发布流转控制 `Chunk.active`；版本历史与变更详情来自统一审计；按分类/关键词/状态筛选 |
| 分类目录 | `/api/portal/categories` `/api/portal/documents` | 树形分类 CRUD（新增子分类、重命名同步文档分类与切片路径、删除空分类），防重名/防成环/删除保护，按分类筛选真实文档 |
| 权限管理 | `/api/portal/members` `/api/portal/requests` `/api/audit` | 邀请 / 编辑 / 移除成员、批准 / 驳回申请 |
| 检索分析 | `/api/portal/analytics?period=7d\|30d` | 切换统计周期；点击零结果/热门问题直达问答 |
| 数据看板 | `/api/portal/analytics?period=7d\|30d` | 切换统计周期（趋势、意图、成本、环比均来自埋点） |
| 知识问答 | `/api/kb` + `/api/chat` SSE | 选择知识库、SSE 首帧返回真实 `chunks/used/latency_ms`，问答自动写埋点 |
| 系统设置 | `/api/portal/settings` `/api/portal/connectors` `/api/health` `/api/audit/stats` | 保存平台/组织/模型配置（侧栏与标题同步生效）、数据源立即同步 |
| 工作流编排 | `/api/workflows`（含 DAG） `/api/workflows/runs` | 拖入/拖动节点、端口连线与删线、编辑节点 SOURCE/范围/重试、新建/启停/删除工作流、完整 DAG 落库与环检测、试运行停在审核节点 + 人工决策续跑 |
| Skills 市场 | `/api/skills` | 创建 Skill、启停开关、按条试调用与计费 |
| 审核中心 | `/api/approvals` | 通过 / 驳回草稿（触发 Agent 恢复与写库） |
| 更新记录 / 知识图谱 | `/api/portal/updates` `/api/portal/graph` | 导出更新记录 CSV；图谱节点重排 |
| 审计中心 | `/api/audit` `/api/audit/stats` | 导出真实 CSV |
| 三阶段交付蓝图 | `src/data/blueprint.ts` | 按条计价测算、导出 Markdown 交付方案 |

所有写操作统一写 `audit_log`；前端通过 `bumpAudit()` 触发侧栏角标与审计中心刷新，数据始终与数据库一致。问答、检索来源、零结果查询、成本均由 `MetricEvent` 真实埋点驱动；平台设置与分类树分别落在 `platform_settings`、`categories` 表。若需要完全离线演示，可打开 `docs/legacy-prototype/index.html`（带 mock 回退的旧版原型）。

## 从原型到代码的差异

- 原型是纯前端交互演示；本实现把问答、工具调用、审核、工作流、审计全部换成真实后端接口，且前端从单文件原型演进为 Vite + React + TypeScript 组件化工程。
- 飞书读侧 `FeishuWikiConnector` 与写侧 `feishu_bitable_create_records` 分别对应「系统设置 → 数据源连接」和「工作流编排 → 写入知识库」。

## 生产化清单（面试主动说清边界）

- Embedding/LLM 换 bge-m3 / GPT-4o；配置 `EMBEDDING_PROVIDER=openai`、`LLM_PROVIDER=openai`。
- SQLite 换 PostgreSQL + pgvector，把 `Chunk.embedding` 改为 `vector(1024)` 并建 HNSW 索引；元数据 B-tree 索引 + RLS 兜底租户隔离。
- Celery beat 定时调度、Redis 语义缓存与分布式锁、MinIO 对象存储、Langfuse 链路追踪。
- 敏感字段脱敏、提示词注入防护、100 条标注问答集做 Recall@K / 忠实度回归。
