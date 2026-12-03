import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, Session } from '../api/client'

/** One shared session query for the whole app (previously each component fetched its own copy). */
export function useAuth() {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery<Session | null>({
    queryKey: ['session'],
    queryFn: async () => {
      try {
        return await api.getSession()
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 410)) return null
        throw e
      }
    },
    staleTime: 60_000,
    retry: false,
  })

  const login = async (email: string, password: string) => {
    const s = await api.login(email, password)
    qc.setQueryData(['session'], s)
    return s
  }

  const logout = async () => {
    try {
      await api.logout()
    } finally {
      qc.setQueryData(['session'], null)
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
    }
  }

  const user = data ?? null
  return {
    user,
    isAuthenticated: !!user,
    isLoading,
    canOperate: user?.role === 'owner' || user?.role === 'operator',
    isOwner: user?.role === 'owner',
    login,
    logout,
  }
}
