# 代码模块化与文件体积规范

## 核心原则
单个源码文件（`.ts` / `.vue`）原则上**不超过 500 行**，每个文件只承载一个清晰可识别的职责，使人与 Agent 仅凭文件路径和文件名即可快速定位逻辑。

## 规范对比

```text
# ❌ BAD：把所有路由、仓储或页面 Tab 堆在 1000+ 行的巨型单文件里
src/core/app.ts                 # 900+ lines: 鉴权 + Feed + Bot + 设置全混在一起
src/web/pages/SettingsPage.vue  # 1200+ lines: 全部 Tab、表单、模型目录与用量条

# ✅ GOOD：按领域拆成专职小模块，保留薄门面/barrel 导出兼容调用方
src/core/app.ts                 # <100 lines: 鉴权中间件 + 挂载路由组
src/core/routes/{feed,bots,settings}.ts
src/web/pages/SettingsPage.vue  # <260 lines: 布局壳与 Tab 切换
src/web/components/settings/{SettingsGeneralTab,SettingsAccountTab,SettingsModelsTab,OpenCodeUsageCard}.vue
```

## 关键要点
1. 新增功能导致现有文件逼近或超过 500 行时，顺手按领域/子组件拆分，不继续往里堆叠。
2. 拆分后通过薄门面或 barrel 文件（如 `useAgoraData.ts`、`AgoraRepository`）维持稳定的对外导出，避免无意义的全局导入震荡。
3. 严禁引入循环依赖。
