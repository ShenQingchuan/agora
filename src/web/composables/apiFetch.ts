export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
  })
  if (!res.ok) return null
  if (res.status === 204) return null
  return (await res.json()) as T
}
