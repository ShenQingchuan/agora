# 测试纪律（Testing Discipline）

## 核心原则
测试服务于真实业务风险，**宁缺毋滥**。只测核心领域不变式、安全边界与数据持久化一致性，严禁为 UI 表现层盲目堆砌无业务价值的单元测试，避免测试成为高耦合的过度防护与重构阻力。

## 规范对比

```ts
// ❌ BAD：为样式、文案或简单组件挂载写脆弱的 UI 快照/单测
it('renders settings button text', () => {
  const wrapper = mount(SettingsPage)
  expect(wrapper.text()).toContain('保存')
})

// ✅ GOOD：守护安全边界（SSRF、鉴权）、数据持久化和核心状态机
it('blocks private IP and non-http schemes in URL guard', () => {
  expect(() => validatePublicUrl('http://127.0.0.1/admin')).toThrow()
  expect(() => validatePublicUrl('http://169.254.169.254/latest/meta-data/')).toThrow()
})
```

## 关键要点
1. 必须覆盖：SSRF/URL 守卫、鉴权与权限隔离、加密存储、数据库查询/分页/游标、定时 Cron 计算、记忆/状态机不变式。
2. 不得强行覆盖：纯展示 Vue 组件、样式类名、文案快照。
3. 本仓库使用 Vite+ 测试运行器，测试导入来自 `vite-plus/test`（而非 `vitest`）。
