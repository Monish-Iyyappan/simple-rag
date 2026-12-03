import { useState, type FormEvent } from 'react'
import { ApiError, apiFetch, saveRole, saveToken } from './api'

type LoginProps = {
  onLogin: () => void
  sessionMessage?: string
}

type LoginResponse = {
  token: string
  role: string
}

export function Login({ onLogin, sessionMessage = '' }: LoginProps) {
  // Toggle between normal Log in and Sign up with an invite code
  const [isSignUp, setIsSignUp] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(sessionMessage)
  const [success, setSuccess] = useState('')
  const [canRetry, setCanRetry] = useState(false)

  // Switch between Login and Sign up modes cleanly
  function toggleMode() {
    setIsSignUp((prev) => !prev)
    setError('')
    setSuccess('')
    setCanRetry(false)
    setPassword('')
    setInviteCode('')
  }

  // Submit either Login (/api/login) or Self Sign-Up (/api/register)
  async function submitForm() {
    const cleanUser = username.trim()
    const cleanInvite = inviteCode.trim()

    if (!cleanUser || !password) {
      setError('Please enter both your username and password.')
      setCanRetry(false)
      return
    }
    if (isSignUp && !cleanInvite) {
      setError('Please enter your invite code.')
      setCanRetry(false)
      return
    }

    setLoading(true)
    setError('')
    setSuccess('')
    setCanRetry(false)

    try {
      if (isSignUp) {
        // Create new account using the one-time invite code
        await apiFetch<{ message: string }>('/api/register', {
          method: 'POST',
          body: JSON.stringify({
            username: cleanUser,
            password,
            inviteCode: cleanInvite,
          }),
        })
        // Switch back to login mode and clear sensitive fields
        setPassword('')
        setInviteCode('')
        setIsSignUp(false)
        setSuccess('Account created. You can log in now.')
      } else {
        // Log in without logging or storing the password
        const data = await apiFetch<LoginResponse>('/api/login', {
          method: 'POST',
          body: JSON.stringify({ username: cleanUser, password }),
        })
        saveToken(data.token)
        saveRole(data.role)
        setPassword('')
        onLogin()
      }
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message)
        setCanRetry(e.isServerError)
      } else {
        setError('Something went wrong on our side. Please try again.')
        setCanRetry(true)
      }
    } finally {
      setLoading(false)
    }
  }

  // Handle form submit (Enter key or button click)
  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    void submitForm()
  }

  return (
    <section className="login-card">
      <h1>Simple RAG</h1>
      <p className="subtitle">
        {isSignUp ? 'Sign up with your invite code' : 'Log in to search your documents'}
      </p>

      <form onSubmit={handleSubmit} className="login-form">
        <div className="field">
          <label htmlFor="username">Username</label>
          <input
            id="username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            placeholder="Enter your username"
            disabled={loading}
          />
        </div>

        <div className="field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
            placeholder={isSignUp ? 'At least 8 characters' : 'Enter your password'}
            disabled={loading}
          />
        </div>

        {/* Invite code input only shown in Sign up mode */}
        {isSignUp && (
          <div className="field">
            <label htmlFor="inviteCode">Invite code</label>
            <input
              id="inviteCode"
              type="text"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              placeholder="Paste your one-time invite code"
              disabled={loading}
            />
          </div>
        )}

        {/* Success banner shown right after account creation */}
        {success && (
          <div className="success-box" role="status">
            <span>{success}</span>
          </div>
        )}

        {/* Accessible error banner with retry option for server errors */}
        {error && (
          <div className="error-box" role="alert">
            <span aria-hidden="true">⚠</span>
            <span>{error}</span>
            {canRetry && (
              <button type="button" className="retry-btn" onClick={() => void submitForm()}>
                Try again
              </button>
            )}
          </div>
        )}

        <button type="submit" className="primary-btn" disabled={loading}>
          {loading
            ? isSignUp
              ? 'Creating account...'
              : 'Logging in...'
            : isSignUp
              ? 'Sign up'
              : 'Log in'}
        </button>

        <button type="button" className="link-btn" onClick={toggleMode} disabled={loading}>
          {isSignUp ? 'Already have an account? Log in' : 'Have an invite code? Sign up'}
        </button>
      </form>
    </section>
  )
}
