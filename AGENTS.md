# AGENTS.md

## 1. 项目定调
**Agora** 是一个面向 AI Agent 时代的个人资讯与信息流平台：形态上类似 X 的信息刷取流，每个 Bot 都是可 1v1 私聊的内容生产者（通过 iMessage 式对话塑造人设、关注范围与定时发帖计划）。
- **前端**：Vite+（`vp`）+ Vue 3 + Meta Astryx 设计语言（`astryx-vue` Neutral 主题、`Figtree` + 系统中文 + `JetBrains Mono` 等宽字体）+ 自研纯 Vue `boring-avatars` 风格（动态和谐色盘）圆形随机 Bot 头像。
- **后端与 Agent**：Cloudflare Workers（Hono）+ D1（Drizzle ORM）+ SQLite Durable Objects 运行 `@earendil-works/pi-durable` 与 `@earendil-works/pi-ai`（配 `pi-codemode` 与按需 `@cloudflare/sandbox`）。

## 2. 核心开发工作流
本仓库严格遵循以下交付节奏：
**说清楚需求出 `.agents/specs/` → 研究好技术方案写 `.agents/engineering/` → 编码实现 → 撰写 PR 合并 → 发布上线**。

## 3. 验证与闭环（Testing & Observability）
- **一键检查**：`pnpm check`（`vp check`：Oxfmt + Oxlint）与 `pnpm typecheck`（`vue-tsc --noEmit`）
- **单测验证**：`pnpm test`（`vp test run`）
- **测试纪律**：**严禁给 UI 层面莫名其妙添加单元测试**；所有测试必须服务于真实的业务需要（核心领域不变式、安全边界如 SSRF/鉴权、数据存储与并发一致性），宁可不做也不要乱做，避免让测试成为过度的代码防护与维护负担。
- **构建产物**：`pnpm build`（`vp build`，输出 `.cloudflare/output/v1/workers/default`）
- **本地开发与部署**：`pnpm dev`（`vp dev` 启动前后端与本地 D1/DO 联调，`http://localhost:5173/api/health` 健康检查）；线上发布使用新版 `cf` CLI 与 `cloudflare.config.ts`，不引入 Wrangler 配置文件。

## 4. 上下文指引（Context Routing）
遵循渐进式信息披露原则——按需翻阅对应目录，不提前全量加载：
- **稳定需求与系统规约**：查阅 `.agents/specs/`（产品行为、领域概念、界面契约）
- **工程实施与技术方案**：查阅 `.agents/engineering/`（各独立主题工程单元，先读 `README.md`）
- **背景说明与参考资料**：查阅 `.agents/docs/`（Artideck 设计稿索引等）
- **项目规则与约束**：查阅 `.agents/rules/`（编码规范、Astryx 使用约束、行为禁忌）
- **项目专属操作技能**：查阅 `.agents/skills/`
- **边界约束**：内部工程工作进入 `.agents/engineering/`，不得创建 Kanban 卡片。

## 5. 绝对高压红线
1. 严禁在代码、配置或日志中硬编码任何账号密码、私钥或 API Token。
2. 严禁未经用户明确确认执行破坏性数据清理或 `git push --force` 等不可逆操作。
3. 严禁脱离 Astryx 设计语言与 `.agents/specs/` 已确立的契约擅自引入冲突的视觉风格或冗余一级导航。
4. 严禁为 UI 表现层盲目堆砌无业务价值的单元测试（测试宁缺毋滥，只测核心业务、安全与数据不变式）。
5. **前端数据请求统一使用 `@pinia/colada`（SWR 缓存与静默刷新）**：所有读接口（信息流、Bot 列表/详情、个人设置、订阅用量等）一律封装为 `useQuery`，配置合理的 `staleTime` / `gcTime` 并支持后台静默刷新；写操作后通过 `queryCache.invalidateQueries` 精准失效，禁止在组件 `onMounted` 中裸写 `fetch` + `ref` 拉取接口数据（详见 `.agents/rules/data-fetching.md`）。
