import { useEffect, useId, useRef, useState } from 'react'
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'motion/react'
import {
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Image as ImageIcon,
  KeyRound,
  LogOut,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import './App.css'
import { Login } from './Login'
import { ApiError, apiFetch, clearToken, getRole, getToken } from './api'
import { AskPromptInput } from './components/AskPromptInput'
import { BottomAlert } from './components/BottomAlert'
import { BrandLogo } from './components/BrandLogo'
import { FileUploadZone } from './components/FileUploadZone'
import { InteractiveBackground } from './components/InteractiveBackground'
import { SpotlightCard } from './components/SpotlightCard'
import { isImageFile } from './lib/utils'

// Match backend 5MB document limit, 2MB image limit, and max 3 search images
const MAX_FILE_BYTES = 5 * 1024 * 1024
const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const MAX_SEARCH_IMAGES = 3

// Append newly chosen files while skipping exact duplicates already in the list
function mergeUniqueFiles(existing: File[], incoming: File[]): File[] {
  const seen = new Set(existing.map((f) => `${f.name}:${f.size}:${f.lastModified}`))
  const next = [...existing]
  for (const file of incoming) {
    const key = `${file.name}:${file.size}:${file.lastModified}`
    if (!seen.has(key)) {
      seen.add(key)
      next.push(file)
    }
  }
  return next
}

type SourceItem = {
  type?: string
  text: string
  source?: string
  mimeType?: string | null
  imageData?: string | null
}

// Supports both Java multimodal objects and Python plain-string sources
type SourceEntry = string | SourceItem

type AskResponse = {
  answer: string
  sources: SourceEntry[]
}

type InviteResponse = {
  inviteCode: string
}

type IngestResponse = {
  source: string
}

type DocumentInfo = {
  source: string
  isOwner: boolean
  sharedWith?: string[]
}

type CapabilitiesResponse = {
  supportsImages?: boolean
}

function App() {
  // Check sessionStorage on load to see if user already has a token and admin role
  const [loggedIn, setLoggedIn] = useState(() => Boolean(getToken()))
  const [isAdmin, setIsAdmin] = useState(() => getRole() === 'admin')
  const [supportsImages, setSupportsImages] = useState(false)
  const [sessionMessage, setSessionMessage] = useState('')
  const [question, setQuestion] = useState('')
  const [queryImages, setQueryImages] = useState<File[]>([])
  const [mode, setMode] = useState<'vector' | 'hybrid'>('vector')
  const [answer, setAnswer] = useState('')
  const [sources, setSources] = useState<SourceEntry[]>([])
  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState('')
  const [uploadMessage, setUploadMessage] = useState('')
  const [uploadError, setUploadError] = useState('')
  const [uploadRetry, setUploadRetry] = useState(false)
  const [documents, setDocuments] = useState<DocumentInfo[]>([])
  const [loadingDocs, setLoadingDocs] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState('')
  const [deletingDoc, setDeletingDoc] = useState('')
  const [availableUsers, setAvailableUsers] = useState<string[]>([])
  const [loadingUsers, setLoadingUsers] = useState(false)
  const [selectedShareDocs, setSelectedShareDocs] = useState<string[]>([])
  const [shareUsername, setShareUsername] = useState('')
  const [sharing, setSharing] = useState(false)
  const [shareProgress, setShareProgress] = useState('')
  const [shareError, setShareError] = useState('')
  const [shareNotice, setShareNotice] = useState('')
  const [revokingKey, setRevokingKey] = useState('')
  const [docMessage, setDocMessage] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [retryTarget, setRetryTarget] = useState<'ask' | 'docs' | ''>('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const queryImageInputRef = useRef<HTMLInputElement>(null)
  const shareDialogRef = useRef<HTMLDialogElement>(null)
  const shareTitleId = useId()
  const reduceMotion = useReducedMotion()

  // Clear token and reset screen back to the login page
  function handleLogout(notice = '') {
    clearToken()
    shareDialogRef.current?.close()
    setLoggedIn(false)
    setIsAdmin(false)
    setSessionMessage(notice)
    setQuestion('')
    setQueryImages([])
    if (queryImageInputRef.current) {
      queryImageInputRef.current.value = ''
    }
    setMode('vector')
    setAnswer('')
    setSources([])
    setSelectedFiles([])
    setUploadProgress('')
    setUploadMessage('')
    setUploadError('')
    setUploadRetry(false)
    setDocuments([])
    setLoadingDocs(false)
    setConfirmDelete('')
    setDeletingDoc('')
    setAvailableUsers([])
    setLoadingUsers(false)
    setSelectedShareDocs([])
    setShareUsername('')
    setSharing(false)
    setShareProgress('')
    setShareError('')
    setShareNotice('')
    setRevokingKey('')
    setDocMessage('')
    setInviteCode('')
    setCopied(false)
    setError('')
    setRetryTarget('')
    setSupportsImages(false)
  }

  // Fallback light-dismiss (click outside) for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dialog = shareDialogRef.current
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return

    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }
    let pressedOutside = false
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e)
    }
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) dialog.close()
    }
    dialog.addEventListener('pointerdown', onDown)
    dialog.addEventListener('pointerup', onUp)
    return () => {
      dialog.removeEventListener('pointerdown', onDown)
      dialog.removeEventListener('pointerup', onUp)
    }
  }, [loggedIn])

  // Called when an API call returns 401 so user sees why they were logged out
  function handleSessionExpired() {
    handleLogout('Your session has expired. Please log in again.')
  }

  // Fetch the documents the current user owns or has shared access to
  async function loadDocuments() {
    setLoadingDocs(true)
    try {
      const data = await apiFetch<DocumentInfo[]>('/api/documents', {}, handleSessionExpired)
      setDocuments(data)
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message)
        setRetryTarget(e.isServerError ? 'docs' : '')
      } else {
        setError('Something went wrong on our side. Please try again.')
        setRetryTarget('docs')
      }
    } finally {
      setLoadingDocs(false)
    }
  }

  // Detect whether the active backend supports image upload and multimodal search
  async function loadCapabilities() {
    try {
      const caps = await apiFetch<CapabilitiesResponse>(
        '/api/capabilities',
        {},
        handleSessionExpired
      )
      setSupportsImages(Boolean(caps.supportsImages))
    } catch {
      // Safe fallback: hide image controls if endpoint is missing or backend is text-only
      setSupportsImages(false)
    }
  }

  // Load documents and backend capabilities as soon as the user is logged in
  useEffect(() => {
    if (loggedIn) {
      void loadDocuments()
      void loadCapabilities()
    }
  }, [loggedIn])

  // Send a text question (/api/ask) or 1-3 search images (/api/ask-image on Java)
  async function ask() {
    const activeImages = supportsImages ? queryImages : []
    if (!question.trim() && activeImages.length === 0) return
    setError('')
    setRetryTarget('')

    if (activeImages.length > MAX_SEARCH_IMAGES) {
      setError(`You can search with up to ${MAX_SEARCH_IMAGES} images at once.`)
      return
    }

    let totalImageBytes = 0
    for (const img of activeImages) {
      if (!isImageFile(img.name)) {
        setError(`${img.name}: Search image must be a .png, .jpg, or .jpeg file.`)
        return
      }
      if (img.size === 0) {
        setError(`${img.name}: Search image cannot be empty.`)
        return
      }
      if (img.size > MAX_IMAGE_BYTES) {
        setError(`${img.name}: Search image exceeds 2MB limit.`)
        return
      }
      totalImageBytes += img.size
    }
    if (totalImageBytes > MAX_FILE_BYTES) {
      setError('Selected search images exceed the 5MB total request limit.')
      return
    }

    setLoading(true)
    setAnswer('')
    setSources([])

    try {
      let data: AskResponse
      if (activeImages.length > 0) {
        const form = new FormData()
        for (const img of activeImages) {
          form.append('images', img)
        }
        form.append('mode', mode)
        if (question.trim()) {
          form.append('question', question.trim())
        }
        data = await apiFetch<AskResponse>(
          '/api/ask-image',
          { method: 'POST', body: form },
          handleSessionExpired
        )
      } else {
        data = await apiFetch<AskResponse>(
          '/api/ask',
          {
            method: 'POST',
            body: JSON.stringify({ question, mode }),
          },
          handleSessionExpired
        )
      }
      setAnswer(data.answer)
      setSources(data.sources)
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message)
        setRetryTarget(e.isServerError ? 'ask' : '')
      } else {
        setError('Something went wrong on our side. Please try again.')
        setRetryTarget('ask')
      }
    } finally {
      setLoading(false)
    }
  }

  // Returns staged filenames that already match a stored document name
  function findDuplicateNames(files: File[], docs: DocumentInfo[]): string[] {
    const existing = new Set(docs.map((doc) => doc.source.trim()))
    return files.filter((file) => existing.has(file.name.trim())).map((file) => file.name)
  }

  // Validate and upload one or more selected files sequentially to /api/ingest
  async function uploadFiles() {
    setUploadError('')
    setUploadRetry(false)
    setUploadMessage('')
    setDocMessage('')

    if (selectedFiles.length === 0) {
      setUploadError(
        supportsImages
          ? 'Please choose at least one .txt, .md, .pdf, .png, .jpg, or .jpeg file first.'
          : 'Please choose at least one .txt, .md, or .pdf file first.'
      )
      return
    }

    setUploading(true)
    // Track already-stored document names to skip duplicate uploads before calling the backend
    const existingNames = new Set(documents.map((doc) => doc.source.trim()))
    const uploadedNames: string[] = []
    const failedMessages: string[] = []
    const failedFiles: File[] = []
    let sawServerError = false

    try {
      for (let i = 0; i < selectedFiles.length; i++) {
        const file = selectedFiles[i]
        setUploadProgress(`Uploading ${i + 1} of ${selectedFiles.length}: ${file.name}...`)

        if (existingNames.has(file.name.trim())) {
          failedMessages.push(`${file.name}: Already uploaded. Delete it first to replace.`)
          failedFiles.push(file)
          continue
        }

        const lowerName = file.name.toLowerCase()
        const isImage = isImageFile(file.name)
        const allowImage = supportsImages && isImage
        if (!lowerName.endsWith('.txt') && !lowerName.endsWith('.md') && !lowerName.endsWith('.pdf') && !allowImage) {
          failedMessages.push(
            supportsImages
              ? `${file.name}: Only .txt, .md, .pdf, .png, .jpg, and .jpeg files are allowed.`
              : `${file.name}: Only .txt, .md, and .pdf files are allowed.`
          )
          failedFiles.push(file)
          continue
        }
        if (file.size === 0) {
          failedMessages.push(`${file.name}: File cannot be empty.`)
          failedFiles.push(file)
          continue
        }
        const maxAllowed = isImage ? MAX_IMAGE_BYTES : MAX_FILE_BYTES
        if (file.size > maxAllowed) {
          failedMessages.push(`${file.name}: File exceeds ${isImage ? '2MB' : '5MB'} limit.`)
          failedFiles.push(file)
          continue
        }

        try {
          // Send each file as its own multipart FormData request
          const form = new FormData()
          form.append('file', file)
          const data = await apiFetch<IngestResponse>(
            '/api/ingest',
            { method: 'POST', body: form },
            handleSessionExpired
          )
          uploadedNames.push(data.source)
          existingNames.add(data.source.trim())
        } catch (e) {
          // Stop queue immediately if token expired and user was logged out
          if (!getToken()) {
            return
          }
          if (e instanceof ApiError) {
            failedMessages.push(`${file.name}: ${e.message}`)
            if (e.isServerError) sawServerError = true
          } else {
            failedMessages.push(`${file.name}: Something went wrong on our side. Please try again.`)
            sawServerError = true
          }
          failedFiles.push(file)
        }
      }

      if (uploadedNames.length > 0) {
        const label =
          uploadedNames.length === 1
            ? uploadedNames[0]
            : `${uploadedNames.length} files (${uploadedNames.join(', ')})`
        setUploadMessage(`Uploaded ${label}.`)
        await loadDocuments()
      }

      if (failedMessages.length > 0) {
        setSelectedFiles(failedFiles)
        setUploadError(failedMessages.join(' | '))
        setUploadRetry(sawServerError)
      } else {
        setSelectedFiles([])
        if (fileInputRef.current) {
          fileInputRef.current.value = ''
        }
      }
    } finally {
      setUploading(false)
      setUploadProgress('')
    }
  }

  // Delete an owned document after the user clicks Confirm
  async function deleteDocument(docId: string) {
    setDeletingDoc(docId)
    setDocMessage('')
    setUploadMessage('')
    setUploadError('')
    setUploadRetry(false)
    setError('')
    setRetryTarget('')

    try {
      await apiFetch(
        `/api/documents/${encodeURIComponent(docId)}`,
        { method: 'DELETE' },
        handleSessionExpired
      )
      setConfirmDelete('')
      setDocMessage(`Deleted ${docId}.`)
      await loadDocuments()
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message)
      } else {
        setError('Something went wrong on our side. Please try again.')
      }
    } finally {
      setDeletingDoc('')
    }
  }

  // Open the Share modal and fetch registered usernames once for instant filtering
  async function openShareDialog() {
    setConfirmDelete('')
    setDocMessage('')
    setError('')
    setShareError('')
    setShareNotice('')
    setShareProgress('')
    setShareUsername('')
    setSelectedShareDocs([])
    shareDialogRef.current?.showModal()

    setLoadingUsers(true)
    try {
      const users = await apiFetch<string[]>('/api/users', {}, handleSessionExpired)
      setAvailableUsers(users)
    } catch (e) {
      if (!getToken()) return
      if (e instanceof ApiError) {
        setShareError(e.message)
      } else {
        setShareError('Something went wrong on our side. Please try again.')
      }
    } finally {
      setLoadingUsers(false)
    }
  }

  function closeShareDialog() {
    shareDialogRef.current?.close()
  }

  function resetShareDialogState() {
    setShareUsername('')
    setSelectedShareDocs([])
    setShareProgress('')
    setShareError('')
    setShareNotice('')
  }

  function toggleShareDoc(source: string) {
    setSelectedShareDocs((prev) =>
      prev.includes(source) ? prev.filter((item) => item !== source) : [...prev, source]
    )
  }

  function toggleAllShareDocs(ownedSources: string[]) {
    setSelectedShareDocs((prev) => (prev.length === ownedSources.length ? [] : ownedSources))
  }

  // Share all checked owned documents with the selected username
  async function shareSelectedDocuments() {
    const cleanUser = shareUsername.trim()
    setShareError('')
    setShareNotice('')

    if (!cleanUser) {
      setShareError('Please enter or select a username.')
      return
    }
    if (selectedShareDocs.length === 0) {
      setShareError('Please select at least one document to share.')
      return
    }

    setSharing(true)
    const succeeded: string[] = []
    const failedDocs: string[] = []
    const failedErrors: string[] = []

    try {
      for (let i = 0; i < selectedShareDocs.length; i++) {
        const docId = selectedShareDocs[i]
        setShareProgress(`Sharing ${i + 1} of ${selectedShareDocs.length}: ${docId}...`)
        try {
          await apiFetch(
            `/api/documents/${encodeURIComponent(docId)}/allow`,
            {
              method: 'POST',
              body: JSON.stringify({ username: cleanUser }),
            },
            handleSessionExpired
          )
          succeeded.push(docId)
        } catch (e) {
          if (!getToken()) return
          failedDocs.push(docId)
          if (e instanceof ApiError) {
            failedErrors.push(`${docId}: ${e.message}`)
          } else {
            failedErrors.push(`${docId}: Something went wrong on our side. Please try again.`)
          }
        }
      }

      if (succeeded.length > 0) {
        await loadDocuments()
      }

      if (failedErrors.length === 0) {
        const label = succeeded.length === 1 ? succeeded[0] : `${succeeded.length} files`
        closeShareDialog()
        setDocMessage(`Shared ${label} with ${cleanUser}.`)
      } else {
        setSelectedShareDocs(failedDocs)
        setShareError(failedErrors.join(' | '))
      }
    } finally {
      setSharing(false)
      setShareProgress('')
    }
  }

  // Remove a shared user's access from an owned document
  async function revokeAccess(docId: string, targetUser: string) {
    const key = `${docId}|${targetUser}`
    setRevokingKey(key)
    setShareError('')
    setShareNotice('')

    try {
      await apiFetch(
        `/api/documents/${encodeURIComponent(docId)}/allow/${encodeURIComponent(targetUser)}`,
        { method: 'DELETE' },
        handleSessionExpired
      )
      await loadDocuments()
      setShareNotice(`Removed ${targetUser}'s access to ${docId}.`)
    } catch (e) {
      if (!getToken()) return
      if (e instanceof ApiError) {
        setShareError(e.message)
      } else {
        setShareError('Something went wrong on our side. Please try again.')
      }
    } finally {
      setRevokingKey('')
    }
  }

  // Generate a one-time invite code (backend enforces admin permission)
  async function createInvite() {
    setInviting(true)
    setError('')
    setRetryTarget('')
    setInviteCode('')
    setCopied(false)

    try {
      const data = await apiFetch<InviteResponse>(
        '/api/invites',
        { method: 'POST' },
        handleSessionExpired
      )
      setInviteCode(data.inviteCode)
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message)
      } else {
        setError('Something went wrong on our side. Please try again.')
      }
    } finally {
      setInviting(false)
    }
  }

  // Copy the invite code to the clipboard for easy sharing
  async function copyInvite() {
    if (!inviteCode) return
    try {
      await navigator.clipboard.writeText(inviteCode)
      setCopied(true)
    } catch {
      setError('Could not copy automatically. Please select and copy the code.')
    }
  }

  // Show login screen when there is no saved token
  if (!loggedIn) {
    return (
      <MotionConfig reducedMotion="user">
        <InteractiveBackground />
        <main className="relative z-10 mx-auto w-[min(100%-32px,760px)] py-8 text-left text-[#1C1917]">
          <Login
            sessionMessage={sessionMessage}
            onLogin={() => {
              setSessionMessage('')
              setIsAdmin(getRole() === 'admin')
              setLoggedIn(true)
            }}
          />
        </main>
      </MotionConfig>
    )
  }

  function handlePickUploadFiles(picked: File[]) {
    const nextFiles = mergeUniqueFiles(selectedFiles, picked)
    setSelectedFiles(nextFiles)
    const dupes = findDuplicateNames(nextFiles, documents)
    setUploadRetry(false)
    setUploadError(
      dupes.length > 0 ? `${dupes.join(', ')}: Already uploaded. Delete it first to replace.` : ''
    )
    setUploadMessage('')
  }

  function handleRemoveUploadFile(idx: number) {
    const nextFiles = selectedFiles.filter((_, i) => i !== idx)
    setSelectedFiles(nextFiles)
    const dupes = findDuplicateNames(nextFiles, documents)
    setUploadRetry(false)
    setUploadError(
      dupes.length > 0 ? `${dupes.join(', ')}: Already uploaded. Delete it first to replace.` : ''
    )
  }

  function handlePickQueryImages(picked: File[]) {
    const merged = mergeUniqueFiles(queryImages, picked)
    if (merged.length > MAX_SEARCH_IMAGES) {
      setError(`You can search with up to ${MAX_SEARCH_IMAGES} images at once. Extra images were skipped.`)
      setQueryImages(merged.slice(0, MAX_SEARCH_IMAGES))
    } else {
      setError('')
      setQueryImages(merged)
    }
  }

  // Show shared question page (Invite button shown only for admins)
  const ownedDocs = documents.filter((doc) => doc.isOwner)
  const ownedSources = ownedDocs.map((doc) => doc.source)
  const matchingUsers = availableUsers
    .filter((user) => user.toLowerCase().includes(shareUsername.trim().toLowerCase()))
    .slice(0, 8)
  const answerImages = sources.filter(
    (entry): entry is SourceItem =>
      typeof entry !== 'string' &&
      entry.type === 'image' &&
      Boolean(entry.imageData) &&
      Boolean(entry.mimeType)
  )

  return (
    <MotionConfig reducedMotion="user">
      <InteractiveBackground />
      <main className="relative z-10 mx-auto my-6 flex w-[min(100%-32px,880px)] flex-col gap-4 pb-16 text-left text-[#1C1917]">
        {/* Header bar card with Folio Lens brand + Invite & Log out actions */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-[1.5px] border-[#C9C3B8] bg-[#F1EFEA] px-5 py-3.5 shadow-sm">
          <BrandLogo
            subtitle={supportsImages ? 'Private Document & Image Search' : 'Private Document Search'}
          />

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => void createInvite()}
                disabled={inviting}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#C9C3B8] bg-white px-4 text-sm font-semibold text-[#1C1917] transition-all duration-100 hover:border-[#0F766E] hover:text-[#0F766E] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <KeyRound size={16} aria-hidden="true" />
                <span>{inviting ? 'Creating...' : 'Invite'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleLogout()}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#C9C3B8] bg-white px-4 text-sm font-semibold text-[#1C1917] transition-all duration-100 hover:bg-[#FAF9F6] active:scale-[0.98]"
            >
              <LogOut size={16} aria-hidden="true" />
              <span>Log out</span>
            </button>
          </div>
        </header>

        {/* Show generated one-time invite code with Copy toggle */}
        {inviteCode && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#86EFAC] bg-[#F0FDF4] px-4 py-3 text-sm font-medium text-[#166534] shadow-2xs"
            role="status"
          >
            <span className="flex flex-wrap items-center gap-2">
              <CheckCircle2 size={18} className="shrink-0" aria-hidden="true" />
              <span>One-time invite code:</span>
              <code className="rounded border border-[#86EFAC] bg-white px-2 py-0.5 font-mono text-xs font-semibold text-[#1C1917]">
                {inviteCode}
              </code>
            </span>
            <button
              type="button"
              onClick={() => void copyInvite()}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#166534] bg-white px-3 text-sm font-semibold text-[#166534] transition-transform duration-100 hover:bg-[#DCFCE7] active:scale-[0.98]"
            >
              {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              <span>{copied ? 'Copied!' : 'Copy'}</span>
            </button>
          </div>
        )}

        {/* Primary task first (Frequency of use): full-width Ask box + mode toggle + optional images */}
        <AskPromptInput
          question={question}
          mode={mode}
          supportsImages={supportsImages}
          queryImages={queryImages}
          maxImages={MAX_SEARCH_IMAGES}
          loading={loading}
          queryImageInputRef={queryImageInputRef}
          onQuestionChange={setQuestion}
          onModeChange={setMode}
          onQueryImagesPicked={handlePickQueryImages}
          onRemoveQueryImage={(idx) => setQueryImages((prev) => prev.filter((_, i) => i !== idx))}
          onAsk={() => void ask()}
        />

        {/* Answer display opens directly underneath Ask */}
        {answer && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <SpotlightCard ariaLabel="Answer">
              <div className="flex flex-col gap-3 rounded-xl border border-[#D6D1C7] border-l-4 border-l-[#0F766E] bg-white p-4">
                <h2 className="m-0 text-xs font-bold tracking-wider uppercase text-[#0F766E]">
                  Answer
                </h2>
                <p className="m-0 whitespace-pre-wrap text-base leading-relaxed font-medium text-[#1C1917] wrap-anywhere">
                  {answer}
                </p>

                {answerImages.length > 0 && !answer.toLowerCase().startsWith("i don't know") && (
                  <div className="mt-1 flex flex-wrap gap-3">
                    {answerImages.map((img, i) => (
                      <figure
                        className="m-0 flex max-w-[260px] flex-col gap-1.5 rounded-xl border border-[#C9C3B8] bg-[#FAF9F6] p-2"
                        key={i}
                      >
                        <img
                          className="max-h-[200px] w-full rounded-lg object-contain"
                          src={`data:${img.mimeType};base64,${img.imageData}`}
                          alt={img.source || 'Matched image'}
                        />
                        {img.source && (
                          <figcaption className="flex items-center gap-1 text-xs font-semibold text-[#0F766E] wrap-anywhere">
                            <ImageIcon size={13} className="shrink-0" aria-hidden="true" />
                            <span>{img.source}</span>
                          </figcaption>
                        )}
                      </figure>
                    ))}
                  </div>
                )}
              </div>
            </SpotlightCard>
          </motion.div>
        )}

        {/* Retrieved chunks follow-through with subtle staggering */}
        {sources.length > 0 && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: reduceMotion ? 0 : 0.05, ease: [0.22, 1, 0.36, 1] }}
          >
            <SpotlightCard ariaLabel="Sources">
              <div className="flex flex-col gap-2.5">
                <h3 className="m-0 text-xs font-bold tracking-wider uppercase text-[#57534E]">
                  Sources (Retrieved Chunks)
                </h3>
                {sources.map((entry, i) => {
                  const staggerDelay = reduceMotion ? 0 : i * 0.045
                  if (typeof entry === 'string') {
                    return (
                      <motion.div
                        initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.18, delay: staggerDelay }}
                        className="rounded-xl border border-[#D6D1C7] border-l-3 border-l-[#57534E] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#1C1917] wrap-anywhere"
                        key={i}
                      >
                        {entry}
                      </motion.div>
                    )
                  }
                  const showImage = entry.type === 'image' && entry.imageData && entry.mimeType
                  return (
                    <motion.div
                      initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, delay: staggerDelay }}
                      className="flex flex-wrap items-start gap-3 rounded-xl border border-[#D6D1C7] border-l-3 border-l-[#0F766E] bg-white px-3.5 py-3 text-sm leading-relaxed text-[#1C1917] wrap-anywhere"
                      key={i}
                    >
                      {showImage && (
                        <img
                          className="max-h-[160px] w-[180px] max-w-full shrink-0 rounded-lg border border-[#D6D1C7] bg-[#FAF9F6] object-contain"
                          src={`data:${entry.mimeType};base64,${entry.imageData}`}
                          alt={entry.source || 'Matched image'}
                        />
                      )}
                      <div className="min-w-[200px] flex-1">
                        {entry.source && (
                          <div className="mb-1 text-xs font-bold text-[#0F766E]">
                            {entry.source}
                          </div>
                        )}
                        <div>{entry.text}</div>
                      </div>
                    </motion.div>
                  )
                })}
              </div>
            </SpotlightCard>
          </motion.div>
        )}

        {/* Secondary workspace row: Upload Files + Your Documents side-by-side on desktop */}
        <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2">
          <FileUploadZone
            files={selectedFiles}
            uploading={uploading}
            supportsImages={supportsImages}
            uploadProgress={uploadProgress}
            uploadMessage={uploadMessage}
            fileInputRef={fileInputRef}
            onFilesPicked={handlePickUploadFiles}
            onRemoveFile={handleRemoveUploadFile}
            onUpload={() => void uploadFiles()}
          />

          {/* Scrollable 4-row document library with Share & 2-step Delete */}
          <section
            className="flex h-full flex-col gap-3 rounded-2xl border-[1.5px] border-[#C9C3B8] bg-[#F1EFEA] p-4 shadow-sm"
            aria-label="Your documents"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="m-0 text-base font-semibold text-[#1C1917]">
                Your Documents{documents.length > 0 ? ` (${documents.length})` : ''}
              </h2>
              <button
                type="button"
                onClick={() => void openShareDialog()}
                disabled={ownedDocs.length === 0 || Boolean(deletingDoc)}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#C9C3B8] bg-white px-4 text-sm font-semibold text-[#1C1917] transition-all duration-100 hover:border-[#0F766E] hover:text-[#0F766E] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Share2 size={16} aria-hidden="true" />
                <span>Share</span>
              </button>
            </div>

            {loadingDocs && documents.length === 0 ? (
              <p className="m-0 text-sm text-[#57534E]">Loading documents...</p>
            ) : documents.length === 0 ? (
              <p className="m-0 text-sm text-[#57534E]">No documents uploaded yet.</p>
            ) : (
              <ul className="m-0 flex max-h-[248px] flex-col gap-2 overflow-y-auto pr-1 list-none p-0 [scrollbar-gutter:stable]">
                <AnimatePresence initial={false}>
                  {documents.map((doc) => (
                    <motion.li
                      key={doc.source}
                      layout={!reduceMotion}
                      initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                      transition={{ duration: 0.16 }}
                      className="flex min-h-[56px] items-center justify-between gap-2.5 rounded-xl border border-[#D6D1C7] bg-white px-3.5 py-1.5 transition-colors hover:border-[#0F766E]/50"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <FileText size={16} className="shrink-0 text-[#0F766E]" aria-hidden="true" />
                        <span className="min-w-0 text-sm font-medium text-[#1C1917] wrap-anywhere">
                          {doc.source}
                        </span>
                      </span>

                      {!doc.isOwner ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#D6D1C7] bg-[#F1EFEA] px-2.5 py-1 text-xs font-semibold text-[#57534E]">
                          <Users size={13} aria-hidden="true" />
                          <span>Shared</span>
                        </span>
                      ) : confirmDelete === doc.source ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void deleteDocument(doc.source)}
                            disabled={deletingDoc === doc.source}
                            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl bg-[#B91C1C] px-3 text-sm font-semibold text-white transition-transform duration-100 hover:bg-[#991B1B] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-65"
                          >
                            {deletingDoc === doc.source ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete('')}
                            disabled={deletingDoc === doc.source}
                            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-[#C9C3B8] bg-[#FAF9F6] px-3 text-sm font-semibold text-[#1C1917] transition-transform duration-100 hover:bg-[#F1EFEA] active:scale-[0.98]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDelete(doc.source)
                            setDocMessage('')
                            setError('')
                          }}
                          disabled={Boolean(deletingDoc)}
                          className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 text-sm font-semibold text-[#B91C1C] transition-all duration-100 hover:bg-[#B91C1C] hover:text-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      )}
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            )}

            {docMessage && (
              <div
                className="mt-auto flex items-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-sm font-medium text-[#166534]"
                role="status"
              >
                <CheckCircle2 size={18} className="shrink-0" aria-hidden="true" />
                <span className="wrap-anywhere">{docMessage}</span>
              </div>
            )}
          </section>
        </div>

        {/* Modal dialog for multi-file sharing, user suggestions, and removing shared access */}
        <dialog
          ref={shareDialogRef}
          className="share-dialog m-auto max-h-[calc(100vh-32px)] w-[min(100%-32px,560px)] rounded-2xl border-[1.5px] border-[#C9C3B8] bg-[#FAF9F6] p-6 text-[#1C1917] shadow-lg open:flex open:flex-col open:gap-4"
          aria-labelledby={shareTitleId}
          onClose={resetShareDialogState}
          {...({ closedby: 'any' } as Record<string, string>)}
        >
          <div className="flex items-center justify-between gap-2">
            <h1 id={shareTitleId} className="m-0 text-xl font-bold text-[#1C1917]">
              Share Documents
            </h1>
            <button
              type="button"
              onClick={closeShareDialog}
              disabled={sharing}
              aria-label="Close share dialog"
              className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-[#C9C3B8] bg-white text-[#1C1917] transition-transform duration-100 hover:bg-[#F1EFEA] active:scale-[0.98]"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="share-username" className="text-sm font-semibold text-[#1C1917]">
              Share with username
            </label>
            <input
              id="share-username"
              type="text"
              autoFocus
              value={shareUsername}
              onChange={(e) => setShareUsername(e.target.value)}
              placeholder="Type a username..."
              disabled={sharing}
              className="min-h-[44px] w-full rounded-xl border border-[#C9C3B8] bg-white px-3.5 py-2 text-base text-[#1C1917] focus:border-[#0F766E] disabled:opacity-60"
            />
          </div>

          {/* Clickable registered username suggestions filtered from GET /api/users */}
          <div
            className="rounded-xl border border-[#C9C3B8] bg-[#F1EFEA] p-2.5"
            aria-label="Matching users"
          >
            {loadingUsers ? (
              <p className="m-0 text-sm text-[#57534E]">Loading users...</p>
            ) : availableUsers.length === 0 ? (
              <p className="m-0 text-sm text-[#57534E]">No other registered users found.</p>
            ) : matchingUsers.length === 0 ? (
              <p className="m-0 text-sm text-[#57534E]">No matching users.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {matchingUsers.map((user) => {
                  const selected = shareUsername.trim() === user
                  return (
                    <button
                      key={user}
                      type="button"
                      onClick={() => setShareUsername(user)}
                      disabled={sharing}
                      className={
                        selected
                          ? 'min-h-[44px] cursor-pointer rounded-xl border border-[#0F766E] bg-[#0F766E] px-3 text-sm font-semibold text-white'
                          : 'min-h-[44px] cursor-pointer rounded-xl border border-[#C9C3B8] bg-white px-3 text-sm font-medium text-[#1C1917] hover:border-[#0F766E]'
                      }
                    >
                      {user}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[#1C1917]">
              Your Owned Files ({selectedShareDocs.length} selected)
            </span>
            {ownedDocs.length > 1 && (
              <button
                type="button"
                onClick={() => toggleAllShareDocs(ownedSources)}
                disabled={sharing}
                className="min-h-[44px] cursor-pointer rounded-xl border border-[#C9C3B8] bg-white px-3 text-sm font-semibold text-[#1C1917] hover:bg-[#F1EFEA]"
              >
                {selectedShareDocs.length === ownedDocs.length ? 'Clear all' : 'Select all'}
              </button>
            )}
          </div>

          {ownedDocs.length === 0 ? (
            <p className="m-0 text-sm text-[#57534E]">You do not own any documents to share yet.</p>
          ) : (
            <ul className="m-0 flex max-h-[192px] flex-col gap-2 overflow-y-auto pr-1 list-none p-0 [scrollbar-gutter:stable]">
              {ownedDocs.map((doc) => {
                const checked = selectedShareDocs.includes(doc.source)
                const sharedUsers = doc.sharedWith ?? []
                return (
                  <li
                    key={doc.source}
                    className="flex flex-col gap-2 rounded-xl border border-[#D6D1C7] bg-white px-3 py-2"
                  >
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleShareDoc(doc.source)}
                        disabled={sharing}
                        className="h-5 w-5 shrink-0 cursor-pointer accent-[#0F766E]"
                      />
                      <span className="min-w-0 text-sm font-medium text-[#1C1917] wrap-anywhere">
                        {doc.source}
                      </span>
                    </label>
                    {sharedUsers.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-[#57534E]">Shared with:</span>
                        {sharedUsers.map((user) => {
                          const isRevoking = revokingKey === `${doc.source}|${user}`
                          return (
                            <button
                              key={user}
                              type="button"
                              onClick={() => void revokeAccess(doc.source, user)}
                              disabled={sharing || Boolean(revokingKey)}
                              aria-label={`Remove ${user} from ${doc.source}`}
                              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <span>{isRevoking ? `Removing ${user}...` : `${user} ×`}</span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          {shareProgress && (
            <p className="m-0 text-sm text-[#57534E]" role="status">
              {shareProgress}
            </p>
          )}

          {shareNotice && (
            <div
              className="flex items-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-sm font-medium text-[#166534]"
              role="status"
            >
              <CheckCircle2 size={18} className="shrink-0" aria-hidden="true" />
              <span>{shareNotice}</span>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={closeShareDialog}
              disabled={sharing}
              className="min-h-[44px] cursor-pointer rounded-xl border border-[#C9C3B8] bg-white px-4 text-sm font-semibold text-[#1C1917] hover:bg-[#F1EFEA]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void shareSelectedDocuments()}
              disabled={sharing || selectedShareDocs.length === 0}
              className="min-h-[44px] cursor-pointer rounded-xl bg-[#0F766E] px-4 text-sm font-semibold text-white transition-transform duration-100 hover:bg-[#115E59] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {sharing
                ? 'Sharing...'
                : selectedShareDocs.length > 1
                  ? `Share (${selectedShareDocs.length})`
                  : 'Share Selected'}
            </button>
          </div>

          {/* Render inside top-layer dialog so Share errors still pop up at bottom center */}
          <BottomAlert message={shareError} onDismiss={() => setShareError('')} />
        </dialog>
      </main>

      {/* Bottom-center popup for all upload, search, and document errors/warnings */}
      <BottomAlert
        message={uploadError || error}
        canRetry={uploadError ? uploadRetry : Boolean(retryTarget)}
        onRetry={() => {
          if (uploadError) {
            void uploadFiles()
          } else if (retryTarget === 'docs') {
            void loadDocuments()
          } else {
            void ask()
          }
        }}
        onDismiss={() => {
          setUploadError('')
          setUploadRetry(false)
          setError('')
          setRetryTarget('')
        }}
      />
    </MotionConfig>
  )
}

export default App
