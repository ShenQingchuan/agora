# AGENTS.md

## 1. 项目定调
**Agora** 是面向 AI Agent 时代的个人资讯与信息流平台：X 风格信息流 + 1v1 对话式 Bot 创作者。
- **技术栈**：Vue 3 + Vite+（`vp`）+ Astryx Neutral + Pinia Colada；Cloudflare Workers（Hono）+ D1（Drizzle）+ SQLite Durable Objects（`pi-durable` / `pi-ai`），部署使用 `cf` CLI 与 `cloudflare.config.ts`。

## 2. 验证与闭环（Testing & Observability）
- **格式与类型**：`pnpm check`（`vp check`）与 `pnpm typecheck`（`vue-tsc --noEmit`）
- **单测与构建**：`pnpm test`（`vp test run`）、`pnpm build`（`vp build`）
- **本地联调**：`pnpm dev`（`vp dev` 启动前后端与本地 D1/DO，健康检查 `curl http://localhost:5173/api/health`）

## 3. 上下文指引（Context Routing）
遵循渐进式信息披露原则——按需查阅对应抽屉，不要提前全量加载：
- **稳定需求与产品规约**：查阅 `.agents/specs/`
- **工程方案与实施记录**：查阅 `.agents/engineering/`（先读 `README.md`）
- **编码规范与避坑规则**：查阅 `.agents/rules/`（按主题拆分的独立规则文件）
- **背景说明与参考资料**：查阅 `.agents/docs/`
- **项目专属操作技能**：查阅 `.agents/skills/`
- **工作流与边界**：需求进 `.agents/specs/` → 方案进 `.agents/engineering/` → 实现与验证；内部工程工作不创建 Kanban 卡片。

## 4. 绝对高压红线
1. 严禁在代码、配置或日志中硬编码任何账号密码、私钥或 API Token。
2. 严禁未经用户明确确认执行破坏性数据清理或 `git push --force` 等不可逆操作。
