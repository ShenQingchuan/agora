# 前端数据请求与 SWR 缓存规范

## 核心原则
所有面向后端读接口的数据获取（Feed、Bot 列表/详情、个人设置、订阅用量等），一律通过 `@pinia/colada` 的 `useQuery` 管理，保证缓存即时命中与后台静默刷新（SWR），避免切页闪烁或重复请求。

## 规范对比

```ts
// ❌ BAD：组件内裸写 ref + onMounted fetch，切换页面反复闪烁且无法共享缓存
const usage = ref(null)
onMounted(async () => {
  const res = await fetch('/api/settings/usage/opencode-go')
  usage.value = await res.json()
})

// ✅ GOOD：使用 useQuery 封装，配好 staleTime / gcTime，写操作后精准失效
export function useOpenCodeUsageQuery(enabled: () => boolean = () => true) {
  const query = useQuery<OpenCodeUsageDTO>({
    key: ['settings', 'usage', 'opencode-go'],
    query: () => fetchJson<OpenCodeUsageDTO>('/api/settings/usage/opencode-go'),
    enabled,
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: true,
  })
  return { usage: computed(() => (query.data.value?.available ? query.data.value.usage : null)) }
}
```

## 关键要点
1. 列表/设置类查询设 `staleTime: 30_000`，用量统计等低频数据设 `staleTime: 60_000`。
2. 写操作（`POST` / `PUT` / `PATCH` / `DELETE`）成功后调用 `queryCache.invalidateQueries({ key })` 静默更新，不在组件里手动拼 `loadXxx()`。
3. WebSocket 实时流、一次性文件导出等非查询场景除外。
