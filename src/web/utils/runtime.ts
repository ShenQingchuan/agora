import { Capacitor } from '@capacitor/core'

const DEFAULT_NATIVE_API_ORIGIN = 'https://agora.dokduk.cc'
const AUTH_TOKEN_STORAGE_KEY = 'agora_auth_token'

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform()
}

export function getApiOrigin(): string {
  const configured = import.meta.env.VITE_API_ORIGIN?.trim()
  const raw = configured || (isNativeApp() ? DEFAULT_NATIVE_API_ORIGIN : '')
  return raw.replace(/\/+$/, '')
}

export function resolveApiUrl(path: string): string {
  const origin = getApiOrigin()
  if (path.startsWith('/') && origin) {
    return `${origin}${path}`
  }
  return path
}

export function resolveWsUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const origin = getApiOrigin()
  if (origin) {
    const parsed = new URL(origin)
    const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${wsProtocol}//${parsed.host}${normalizedPath}`
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}${normalizedPath}`
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)
  } catch {
    return null
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token)
    } else {
      localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY)
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function clearAuthToken(): void {
  setAuthToken(null)
}

export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers)
  const token = getAuthToken()
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const res = await fetch(resolveApiUrl(input), {
    credentials: 'include',
    ...init,
    headers,
  })

  const nextToken = res.headers.get('set-auth-token')
  if (nextToken) {
    setAuthToken(nextToken)
  }

  return res
}
