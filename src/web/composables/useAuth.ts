import { createAuthClient } from 'better-auth/vue'
import { clearAuthToken, getApiOrigin, getAuthToken, setAuthToken } from '../utils/runtime'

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

export async function signOut(): Promise<void> {
  try {
    await authClient.signOut()
  } finally {
    clearAuthToken()
  }
}

export function useAuthSession() {
  return authClient.useSession()
}
