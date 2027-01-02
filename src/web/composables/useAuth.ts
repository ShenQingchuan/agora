import { createAuthClient } from 'better-auth/vue'
import { clearUserDataSnapshots, consumeBootSessionPrefetch } from '../utils/bootPrefetch'
import { clearAuthToken, getApiOrigin, getAuthToken, setAuthToken } from '../utils/runtime'

const SESSION_GUARD_TTL_MS = 60_000
let cachedSignedIn: { value: boolean; checkedAt: number } | null = null

export const authClient = createAuthClient({
  baseURL: getApiOrigin() || undefined,
  fetchOptions: {
    auth: {
      type: 'Bearer',
      token: () => getAuthToken() ?? '',
    },
    onSuccess: (ctx) => {
      const token = ctx.response.headers.get('set-auth-token')
      if (token) {
        setAuthToken(token)
      }
    },
  },
})

export function markSessionSignedIn(): void {
  cachedSignedIn = { value: true, checkedAt: Date.now() }
}

export function invalidateSessionGuardCache(): void {
  cachedSignedIn = null
}

export async function checkSessionSignedIn(): Promise<boolean> {
  if (cachedSignedIn && Date.now() - cachedSignedIn.checkedAt < SESSION_GUARD_TTL_MS) {
    return cachedSignedIn.value
  }

  const bootSessionPromise = consumeBootSessionPrefetch()
  if (bootSessionPromise) {
    const bootSession = await bootSessionPromise
    const signedIn = Boolean(bootSession?.user)
    cachedSignedIn = { value: signedIn, checkedAt: Date.now() }
    if (!signedIn) {
      clearUserDataSnapshots()
    }
    return signedIn
  }

  const session = await authClient.getSession()
  const signedIn = Boolean(session.data?.user)
  cachedSignedIn = { value: signedIn, checkedAt: Date.now() }
  if (!signedIn) {
    clearUserDataSnapshots()
  }
  return signedIn
}

export async function signOut(): Promise<void> {
  try {
    await authClient.signOut()
  } finally {
    clearAuthToken()
    invalidateSessionGuardCache()
    clearUserDataSnapshots()
  }
}

export function useAuthSession() {
  return authClient.useSession()
}
