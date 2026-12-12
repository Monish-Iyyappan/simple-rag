import { useRef, useState, type FormEvent } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'motion/react'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { ApiError, apiFetch, saveRole, saveToken } from './api'
import { BottomAlert } from './components/BottomAlert'
import { BrandLogo } from './components/BrandLogo'
import { cn } from './lib/utils'

type LoginProps = {
  onLogin: () => void
  sessionMessage?: string
}

type LoginResponse = {
  token: string
  role: string
}

// Gentle side-to-side shake using Web Animations API without remounting or losing focus
function shakeField(el: HTMLElement | null) {
  el?.animate?.(
    [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-8px)' },
      { transform: 'translateX(8px)' },
      { transform: 'translateX(-6px)' },
      { transform: 'translateX(6px)' },
      { transform: 'translateX(-3px)' },
      { transform: 'translateX(3px)' },
      { transform: 'translateX(0)' },
    ],
    { duration: 360, easing: 'ease-in-out' }
  )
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
  const [badFields, setBadFields] = useState<{
    username?: boolean
    password?: boolean
    inviteCode?: boolean
  }>({})
  const usernameFieldRef = useRef<HTMLDivElement>(null)
  const passwordFieldRef = useRef<HTMLDivElement>(null)
  const inviteFieldRef = useRef<HTMLDivElement>(null)
  const reduceMotion = useReducedMotion()

  function triggerShake(fields: { username?: boolean; password?: boolean; inviteCode?: boolean }) {
    setBadFields(fields)
    if (reduceMotion) return
    if (fields.username) shakeField(usernameFieldRef.current)
    if (fields.password) shakeField(passwordFieldRef.current)
    if (fields.inviteCode) shakeField(inviteFieldRef.current)
  }

  // Switch between Login and Sign up modes cleanly
  function toggleMode() {
    setIsSignUp((prev) => !prev)
    setError('')
    setSuccess('')
    setCanRetry(false)
    setBadFields({})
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
      triggerShake({ username: !cleanUser, password: !password })
      return
    }
    if (isSignUp && !cleanInvite) {
      setError('Please enter your invite code.')
      setCanRetry(false)
      triggerShake({ inviteCode: true })
      return
    }

    setLoading(true)
    setError('')
    setSuccess('')
    setCanRetry(false)
    setBadFields({})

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
        if (!e.isServerError) {
          // On 401 or validation errors, shake both username & password without revealing which failed
          triggerShake(
            isSignUp
              ? { username: true, password: true, inviteCode: true }
              : { username: true, password: true }
          )
        }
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
    <>
      <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center">
        <motion.section
          initial={reduceMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24 }}
          className="w-full max-w-[420px] rounded-2xl border-[1.5px] border-[#C9C3B8] bg-[#F1EFEA] p-6 shadow-sm"
        >
          <div className="mb-6">
            <BrandLogo
              size="md"
              subtitle={isSignUp ? 'Sign up with your invite code' : 'Log in to search your documents'}
            />
          </div>

          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-4 rounded-xl border border-[#D6D1C7] bg-white p-5"
          >
            <div ref={usernameFieldRef} className="flex flex-col gap-1.5">
              <label htmlFor="username" className="text-sm font-semibold text-[#1C1917]">
                Username
              </label>
              <input
                id="username"
                type="text"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value)
                  if (badFields.username) setBadFields((prev) => ({ ...prev, username: false }))
                }}
                autoComplete="username"
                placeholder="Enter your username"
                disabled={loading}
                aria-invalid={Boolean(badFields.username)}
                className={cn(
                  'min-h-[44px] w-full rounded-lg border bg-[#FAF9F6] px-3.5 py-2 text-base text-[#1C1917] transition-colors focus:bg-white disabled:opacity-60',
                  badFields.username
                    ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                    : 'border-[#D6D1C7] focus:border-[#0F766E]'
                )}
              />
            </div>

            <div ref={passwordFieldRef} className="flex flex-col gap-1.5">
              <label htmlFor="password" className="text-sm font-semibold text-[#1C1917]">
                Password
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  if (badFields.password) setBadFields((prev) => ({ ...prev, password: false }))
                }}
                autoComplete={isSignUp ? 'new-password' : 'current-password'}
                placeholder={isSignUp ? 'At least 8 characters' : 'Enter your password'}
                disabled={loading}
                aria-invalid={Boolean(badFields.password)}
                className={cn(
                  'min-h-[44px] w-full rounded-lg border bg-[#FAF9F6] px-3.5 py-2 text-base text-[#1C1917] transition-colors focus:bg-white disabled:opacity-60',
                  badFields.password
                    ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                    : 'border-[#D6D1C7] focus:border-[#0F766E]'
                )}
              />
            </div>

            {/* Invite code input slides in smoothly in Sign up mode */}
            <AnimatePresence initial={false}>
              {isSignUp && (
                <motion.div
                  key="invite-field"
                  initial={reduceMotion ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden"
                >
                  <div ref={inviteFieldRef} className="flex flex-col gap-1.5 pt-0.5">
                    <label htmlFor="inviteCode" className="text-sm font-semibold text-[#1C1917]">
                      Invite code
                    </label>
                    <input
                      id="inviteCode"
                      type="text"
                      value={inviteCode}
                      onChange={(e) => {
                        setInviteCode(e.target.value)
                        if (badFields.inviteCode) {
                          setBadFields((prev) => ({ ...prev, inviteCode: false }))
                        }
                      }}
                      placeholder="Paste your one-time invite code"
                      disabled={loading}
                      aria-invalid={Boolean(badFields.inviteCode)}
                      className={cn(
                        'min-h-[44px] w-full rounded-lg border bg-[#FAF9F6] px-3.5 py-2 text-base text-[#1C1917] transition-colors focus:bg-white disabled:opacity-60',
                        badFields.inviteCode
                          ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                          : 'border-[#D6D1C7] focus:border-[#0F766E]'
                      )}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Success banner shown right after account creation */}
            {success && (
              <div
                className="flex items-center gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-sm font-medium text-[#166534]"
                role="status"
              >
                <CheckCircle2 size={18} className="shrink-0" aria-hidden="true" />
                <span>{success}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-base font-semibold text-white shadow-xs transition-all duration-100 hover:bg-[#115E59] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-65"
            >
              {loading && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
              <span>
                {loading
                  ? isSignUp
                    ? 'Creating account...'
                    : 'Logging in...'
                  : isSignUp
                    ? 'Sign up'
                    : 'Log in'}
              </span>
            </button>

            <button
              type="button"
              onClick={toggleMode}
              disabled={loading}
              className="min-h-[44px] w-full cursor-pointer rounded-xl border border-transparent bg-transparent px-3 text-sm font-semibold text-[#0F766E] transition-all duration-100 hover:bg-[#F1EFEA] hover:underline active:scale-[0.98] disabled:opacity-60"
            >
              {isSignUp ? 'Already have an account? Log in' : 'Have an invite code? Sign up'}
            </button>
          </form>
        </motion.section>
      </div>

      {/* Bottom-center popup for login/signup warnings & errors */}
      <BottomAlert
        message={error}
        canRetry={canRetry}
        onRetry={() => void submitForm()}
        onDismiss={() => setError('')}
      />
    </>
  )
}
