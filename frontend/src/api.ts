// Key names used to store the login token and role in sessionStorage
const TOKEN_KEY = 'rag_token'
const ROLE_KEY = 'rag_role'

// Custom error class so the UI knows when to show a "Try again" button
export class ApiError extends Error {
  isServerError: boolean

  constructor(message: string, isServerError = false) {
    super(message)
    this.isServerError = isServerError
  }
}

// Read the saved token for the current browser tab
export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY)
}

// Save the token in sessionStorage (cleared when the tab closes)
export function saveToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token)
}

// Read the saved user role for UI display
export function getRole(): string | null {
  return sessionStorage.getItem(ROLE_KEY)
}

// Save the user role in sessionStorage
export function saveRole(role: string): void {
  sessionStorage.setItem(ROLE_KEY, role)
}

// Remove the token and role on logout or when the session expires
export function clearToken(): void {
  sessionStorage.removeItem(TOKEN_KEY)
  sessionStorage.removeItem(ROLE_KEY)
}

// Map HTTP status codes to plain-English messages (never show raw errors)
function mapHttpError(status: number, body: string, isLogin: boolean): ApiError {
  if (status === 401) {
    return new ApiError(
      isLogin ? 'Invalid username or password.' : 'Your session has expired. Please log in again.'
    )
  }
  if (status === 403) {
    return new ApiError("You don't have permission to do this.")
  }
  if (status === 404) {
    return new ApiError("We couldn't find what you were looking for.")
  }
  if (status === 502 || status === 503 || status === 504) {
    return new ApiError(
      'The server is starting up or unavailable. Please wait a few seconds and try again.',
      true
    )
  }
  if (status === 429) {
    return new ApiError('Too many requests. Please wait a minute and try again.')
  }
  if (status === 400 || status === 409 || status === 422) {
    const clean = body.trim()
    // Only show backend text when it is short and not raw HTML or JSON
    if (clean && clean.length <= 120 && !clean.startsWith('<') && !clean.startsWith('{')) {
      return new ApiError(clean)
    }
    return new ApiError('Please check your input and try again.')
  }
  return new ApiError('Something went wrong on our side. Please try again.', true)
}

// Central fetch helper that attaches the Bearer token and handles 401/errors
export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  onUnauthorized?: () => void
): Promise<T> {
  const token = getToken()
  const headers = new Headers(options.headers)

  // Default to JSON unless sending a file upload (FormData)
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }

  // Attach the Bearer token if the user is logged in
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  let res: Response
  try {
    res = await fetch(path, { ...options, headers })
  } catch {
    throw new ApiError('Cannot connect to the server. Please try again.', true)
  }

  const isLogin = path.endsWith('/login')

  // On 401 from any protected route, clear the token and return to login
  if (res.status === 401 && !isLogin) {
    clearToken()
    onUnauthorized?.()
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw mapHttpError(res.status, body, isLogin)
  }

  return (await res.json()) as T
}