import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../services/apiClient.js'
import { useAuth } from '../contexts/useAuth.js'
import Icon from './Icon.jsx'

export default function AuthDialog({ onClose }) {
  const { user, isLoading, sessionError, login, register, logout } = useAuth()
  const [mode, setMode] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const submittingRef = useRef(false)

  useEffect(() => {
    function closeOnEscape(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  async function handleSubmit(event) {
    event.preventDefault()
    if (submittingRef.current) return
    submittingRef.current = true
    setIsSubmitting(true)
    setError('')

    try {
      if (mode === 'register') {
        await register(name, email, password)
      } else {
        await login(email, password)
      }
      onClose()
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : 'Unable to complete your request. Please try again.')
    } finally {
      submittingRef.current = false
      setIsSubmitting(false)
    }
  }

  function switchMode(nextMode) {
    setMode(nextMode)
    setError('')
  }

  return (
    <div className="auth-overlay" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <button className="auth-close icon-button" type="button" onClick={onClose} aria-label="Close account dialog">
          <Icon name="close" size={17} />
        </button>
        {user ? (
          <>
            <p className="auth-eyebrow">SMARTFLOW ACCOUNT</p>
            <h2 id="auth-title">You're signed in</h2>
            <div className="auth-user-card">
              <span className="auth-user-avatar">{user.name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</span>
              <span><strong>{user.name}</strong><small>{user.email} · {user.role.replaceAll('_', ' ')}</small></span>
            </div>
            <button className="auth-submit" type="button" onClick={() => { logout(); onClose() }}>Sign out</button>
          </>
        ) : (
          <>
            <p className="auth-eyebrow">SMARTFLOW ACCOUNT</p>
            <h2 id="auth-title">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h2>
            <p className="auth-description">{mode === 'login' ? 'Sign in to your city operations account.' : 'Register as a SmartFlow citizen.'}</p>
            <div className="auth-mode-switch" role="tablist" aria-label="Account action">
              <button type="button" role="tab" aria-selected={mode === 'login'} onClick={() => switchMode('login')}>Sign in</button>
              <button type="button" role="tab" aria-selected={mode === 'register'} onClick={() => switchMode('register')}>Register</button>
            </div>
            {(sessionError || error) && <p className="auth-error" role="alert">{error || `Could not restore your session: ${sessionError}`}</p>}
            <form className="auth-form" onSubmit={handleSubmit}>
              {mode === 'register' && (
                <label>
                  Name
                  <input autoComplete="name" name="name" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={120} />
                </label>
              )}
              <label>
                Email
                <input autoComplete="email" name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
              </label>
              <label>
                Password
                <input autoComplete={mode === 'login' ? 'current-password' : 'new-password'} name="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={mode === 'register' ? 8 : undefined} maxLength={128} />
              </label>
              <button className="auth-submit" type="submit" disabled={isSubmitting || isLoading}>
                {isLoading ? 'Checking session…' : isSubmitting ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  )
}
