import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiRequest } from '../services/apiClient.js'
import { AuthContext } from './authContext.js'

const ACCESS_TOKEN_KEY = 'smartflow_access_token'

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [isLoading, setIsLoading] = useState(() => Boolean(localStorage.getItem(ACCESS_TOKEN_KEY)))
  const [sessionError, setSessionError] = useState('')

  useEffect(() => {
    let isMounted = true
    const token = localStorage.getItem(ACCESS_TOKEN_KEY)

    if (!token) {
      return () => { isMounted = false }
    }

    apiRequest('/api/auth/me')
      .then((profile) => {
        if (isMounted) setUser(profile)
      })
      .catch((error) => {
        if (!isMounted) return
        if (error.status === 401) {
          localStorage.removeItem(ACCESS_TOKEN_KEY)
        } else {
          setSessionError(error.message)
        }
      })
      .finally(() => {
        if (isMounted) setIsLoading(false)
      })

    return () => { isMounted = false }
  }, [])

  const authenticate = useCallback(async (path, payload) => {
    const response = await apiRequest(path, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    localStorage.setItem(ACCESS_TOKEN_KEY, response.access_token)
    setUser(response.user)
    setSessionError('')
    return response.user
  }, [])

  const login = useCallback((email, password) => (
    authenticate('/api/auth/login', { email: email.trim().toLowerCase(), password })
  ), [authenticate])

  const register = useCallback((name, email, password) => (
    authenticate('/api/auth/register', { name: name.trim(), email: email.trim().toLowerCase(), password })
  ), [authenticate])

  const logout = useCallback(() => {
    localStorage.removeItem(ACCESS_TOKEN_KEY)
    setUser(null)
    setSessionError('')
  }, [])

  const value = useMemo(() => ({
    user,
    isLoading,
    sessionError,
    login,
    register,
    logout,
  }), [user, isLoading, sessionError, login, register, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
