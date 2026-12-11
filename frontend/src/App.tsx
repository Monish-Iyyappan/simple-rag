import { useEffect, useId, useRef, useState } from 'react'
import './App.css'
import { Login } from './Login'
import { ApiError, apiFetch, clearToken, getRole, getToken } from './api'

// Match backend 5MB document limit, 2MB image limit, and max 3 search images
const MAX_FILE_BYTES = 5 * 1024 * 1024
const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const MAX_SEARCH_IMAGES = 3

function isImageFile(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg')
}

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

// Reusable preview cards for staged upload files and search images with instant top-right X remove
function StagedFilesPreview({
  files,
  disabled,
  onRemove,
}: {
  files: File[]
  disabled: boolean
  onRemove: (index: number) => void
}) {
  const [previews, setPreviews] = useState<string[]>([])

  useEffect(() => {
    const urls = files.map((file) => (isImageFile(file.name) ? URL.createObjectURL(file) : ''))
    setPreviews(urls)
    return () => {
      urls.forEach((url) => {
        if (url) URL.revokeObjectURL(url)
      })
    }
  }, [files])

  if (files.length === 0) return null

  return (
    <ul className="staged-preview-grid" aria-label="Selected files">
      {files.map((file, idx) => {
        const previewUrl = previews[idx] || ''
        const dotIdx = file.name.lastIndexOf('.')
        const base = dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name
        const ext = dotIdx > 0 ? file.name.slice(dotIdx) : ''
        const badge = ext ? ext.slice(1).toUpperCase() : 'FILE'

        return (
          <li key={`${file.name}-${file.size}-${file.lastModified}`} className="staged-card">
            <button
              type="button"
              className="staged-remove-btn"
              onClick={() => onRemove(idx)}
              disabled={disabled}
              aria-label={`Remove ${file.name}`}
            >
              <span aria-hidden="true">×</span>
            </button>
            {previewUrl ? (
              <img className="staged-thumb" src={previewUrl} alt={file.name} />
            ) : (
              <div className="staged-file-badge" aria-hidden="true">
                {badge}
              </div>
            )}
            <span className="staged-name" title={file.name}>
              <span>{base}</span>
              {ext}
            </span>
          </li>
        )
      })}
    </ul>
  )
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

function App() {
  // Check sessionStorage on load to see if user already has a token and admin role
  const [loggedIn, setLoggedIn] = useState(() => Boolean(getToken()))
  const [isAdmin, setIsAdmin] = useState(() => getRole() === 'admin')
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

  // Load the user's document list as soon as they are logged in
  useEffect(() => {
    if (loggedIn) {
      void loadDocuments()
    }
  }, [loggedIn])

  // Send a text question (/api/ask) or 1-3 search images (/api/ask-image on Java)
  async function ask() {
    if (!question.trim() && queryImages.length === 0) return
    setError('')
    setRetryTarget('')

    if (queryImages.length > MAX_SEARCH_IMAGES) {
      setError(`You can search with up to ${MAX_SEARCH_IMAGES} images at once.`)
      return
    }

    let totalImageBytes = 0
    for (const img of queryImages) {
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
      if (queryImages.length > 0) {
        const form = new FormData()
        for (const img of queryImages) {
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
      setUploadError('Please choose at least one .txt, .md, .pdf, .png, .jpg, or .jpeg file first.')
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
        const isImage = lowerName.endsWith('.png') || lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')
        if (!lowerName.endsWith('.txt') && !lowerName.endsWith('.md') && !lowerName.endsWith('.pdf') && !isImage) {
          failedMessages.push(`${file.name}: Only .txt, .md, .pdf, .png, .jpg, and .jpeg files are allowed.`)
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
      <main className="app">
        <Login
          sessionMessage={sessionMessage}
          onLogin={() => {
            setSessionMessage('')
            setIsAdmin(getRole() === 'admin')
            setLoggedIn(true)
          }}
        />
      </main>
    )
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
    <main className="app">
      <header className="top-bar">
        <h1>Simple RAG</h1>
        <div className="top-actions">
          {isAdmin && (
            <button
              type="button"
              className="secondary-btn"
              onClick={() => void createInvite()}
              disabled={inviting}
            >
              {inviting ? 'Creating...' : 'Invite'}
            </button>
          )}
          <button type="button" className="logout-btn" onClick={() => handleLogout()}>
            Log out
          </button>
        </div>
      </header>

      {/* Show generated one-time invite code with a Copy button */}
      {inviteCode && (
        <div className="success-box" role="status">
          <span>
            One-time invite code: <code>{inviteCode}</code>
          </span>
          <button type="button" className="retry-btn" onClick={() => void copyInvite()}>
            {copied ? 'Copied!' : 'Copy'}
          </button>
        </div>
      )}

      {/* Document upload card (.txt, .md, .pdf up to 5MB, and images up to 2MB on Java) */}
      <section className="upload-card">
        <div className="row">
          <input
            ref={fileInputRef}
            aria-label="Upload documents"
            type="file"
            multiple
            accept=".txt,.md,.pdf,.png,.jpg,.jpeg"
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? [])
              if (picked.length > 0) {
                const nextFiles = mergeUniqueFiles(selectedFiles, picked)
                setSelectedFiles(nextFiles)
                const dupes = findDuplicateNames(nextFiles, documents)
                setUploadRetry(false)
                setUploadError(
                  dupes.length > 0
                    ? `${dupes.join(', ')}: Already uploaded. Delete it first to replace.`
                    : ''
                )
              }
              setUploadMessage('')
              e.target.value = ''
            }}
            disabled={uploading}
          />
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void uploadFiles()}
            disabled={uploading || selectedFiles.length === 0}
          >
            {uploading
              ? 'Uploading...'
              : selectedFiles.length > 1
                ? `Upload (${selectedFiles.length})`
                : 'Upload'}
          </button>
        </div>
        <StagedFilesPreview
          files={selectedFiles}
          disabled={uploading}
          onRemove={(idx) => {
            const nextFiles = selectedFiles.filter((_, i) => i !== idx)
            setSelectedFiles(nextFiles)
            const dupes = findDuplicateNames(nextFiles, documents)
            setUploadRetry(false)
            setUploadError(
              dupes.length > 0
                ? `${dupes.join(', ')}: Already uploaded. Delete it first to replace.`
                : ''
            )
          }}
        />
        {uploadProgress && (
          <p className="muted-text" role="status">
            {uploadProgress}
          </p>
        )}
      </section>

      {uploadMessage && (
        <div className="success-box" role="status">
          <span>{uploadMessage}</span>
        </div>
      )}

      {uploadError && (
        <div className="error-box" role="alert">
          <span aria-hidden="true">⚠</span>
          <span>{uploadError}</span>
          {uploadRetry && (
            <button type="button" className="retry-btn" onClick={() => void uploadFiles()}>
              Try again
            </button>
          )}
        </div>
      )}

      {/* List of documents the user owns or can read, with Share button in card header */}
      <section className="docs-card" aria-label="Your documents">
        <div className="docs-header">
          <h2 className="section-title">
            Your Documents{documents.length > 0 ? ` (${documents.length})` : ''}
          </h2>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void openShareDialog()}
            disabled={ownedDocs.length === 0 || Boolean(deletingDoc)}
          >
            Share
          </button>
        </div>
        {loadingDocs && documents.length === 0 ? (
          <p className="muted-text">Loading documents...</p>
        ) : documents.length === 0 ? (
          <p className="muted-text">No documents uploaded yet.</p>
        ) : (
          <ul className="doc-list">
            {documents.map((doc) => (
              <li key={doc.source} className="doc-item">
                <span className="doc-name">{doc.source}</span>
                {!doc.isOwner ? (
                  <span className="shared-badge">Shared</span>
                ) : confirmDelete === doc.source ? (
                  <div className="doc-actions">
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={() => void deleteDocument(doc.source)}
                      disabled={deletingDoc === doc.source}
                    >
                      {deletingDoc === doc.source ? 'Deleting...' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => setConfirmDelete('')}
                      disabled={deletingDoc === doc.source}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={() => {
                      setConfirmDelete(doc.source)
                      setDocMessage('')
                      setError('')
                    }}
                    disabled={Boolean(deletingDoc)}
                  >
                    Delete
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Modal dialog for multi-file sharing, user suggestions, and removing shared access */}
      <dialog
        ref={shareDialogRef}
        className="share-dialog"
        aria-labelledby={shareTitleId}
        onClose={resetShareDialogState}
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        <div className="dialog-header">
          <h1 id={shareTitleId} className="dialog-title">
            Share Documents
          </h1>
          <button
            type="button"
            className="secondary-btn"
            onClick={closeShareDialog}
            disabled={sharing}
            aria-label="Close share dialog"
          >
            Close
          </button>
        </div>

        <div className="field">
          <label htmlFor="share-username">Share with username</label>
          <input
            id="share-username"
            type="text"
            autoFocus
            value={shareUsername}
            onChange={(e) => setShareUsername(e.target.value)}
            placeholder="Type a username..."
            disabled={sharing}
          />
        </div>

        {/* Clickable registered username suggestions filtered from GET /api/users */}
        <div className="suggestions-box" aria-label="Matching users">
          {loadingUsers ? (
            <p className="muted-text">Loading users...</p>
          ) : availableUsers.length === 0 ? (
            <p className="muted-text">No other registered users found.</p>
          ) : matchingUsers.length === 0 ? (
            <p className="muted-text">No matching users.</p>
          ) : (
            <div className="user-chips">
              {matchingUsers.map((user) => (
                <button
                  key={user}
                  type="button"
                  className={
                    shareUsername.trim() === user ? 'user-chip user-chip-active' : 'user-chip'
                  }
                  onClick={() => setShareUsername(user)}
                  disabled={sharing}
                >
                  {user}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="docs-header">
          <span className="section-title">
            Your Owned Files ({selectedShareDocs.length} selected)
          </span>
          {ownedDocs.length > 1 && (
            <button
              type="button"
              className="secondary-btn"
              onClick={() => toggleAllShareDocs(ownedSources)}
              disabled={sharing}
            >
              {selectedShareDocs.length === ownedDocs.length ? 'Clear all' : 'Select all'}
            </button>
          )}
        </div>

        {ownedDocs.length === 0 ? (
          <p className="muted-text">You do not own any documents to share yet.</p>
        ) : (
          <ul className="share-checklist">
            {ownedDocs.map((doc) => {
              const checked = selectedShareDocs.includes(doc.source)
              const sharedUsers = doc.sharedWith ?? []
              return (
                <li key={doc.source} className="share-check-item">
                  <label className="share-check-label">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleShareDoc(doc.source)}
                      disabled={sharing}
                    />
                    <span className="doc-name">{doc.source}</span>
                  </label>
                  {sharedUsers.length > 0 && (
                    <div className="shared-users-row">
                      <span className="muted-text">Shared with:</span>
                      {sharedUsers.map((user) => {
                        const isRevoking = revokingKey === `${doc.source}|${user}`
                        return (
                          <button
                            key={user}
                            type="button"
                            className="revoke-chip"
                            onClick={() => void revokeAccess(doc.source, user)}
                            disabled={sharing || Boolean(revokingKey)}
                            aria-label={`Remove ${user} from ${doc.source}`}
                          >
                            {isRevoking ? `Removing ${user}...` : `${user} ×`}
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
          <p className="muted-text" role="status">
            {shareProgress}
          </p>
        )}

        {shareNotice && (
          <div className="success-box" role="status">
            <span>{shareNotice}</span>
          </div>
        )}

        {shareError && (
          <div className="error-box" role="alert">
            <span aria-hidden="true">⚠</span>
            <span>{shareError}</span>
          </div>
        )}

        <div className="dialog-actions">
          <button
            type="button"
            className="secondary-btn"
            onClick={closeShareDialog}
            disabled={sharing}
          >
            Cancel
          </button>
          <button
            type="button"
            className="primary-btn"
            onClick={() => void shareSelectedDocuments()}
            disabled={sharing || selectedShareDocs.length === 0}
          >
            {sharing
              ? 'Sharing...'
              : selectedShareDocs.length > 1
                ? `Share (${selectedShareDocs.length})`
                : 'Share Selected'}
          </button>
        </div>
      </dialog>

      {docMessage && (
        <div className="success-box" role="status">
          <span>{docMessage}</span>
        </div>
      )}

      <section className="ask-card" aria-label="Ask a question">
        <div className="row">
          <input
            aria-label="Question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void ask()}
            placeholder="Type your question"
            disabled={loading}
          />
          <select
            className="mode-select"
            aria-label="Search mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as 'vector' | 'hybrid')}
            disabled={loading}
          >
            <option value="vector">Meaning Only</option>
            <option value="hybrid">Smart Search</option>
          </select>
          <button type="button" className="primary-btn" onClick={() => void ask()} disabled={loading}>
            {loading ? 'Thinking...' : 'Ask'}
          </button>
        </div>

        {/* Optional multi-picture search input (up to 3 images for Java multimodal search) */}
        <div className="image-query-row">
          <label htmlFor="query-image" className="image-query-label">
            Search with images (optional, up to {MAX_SEARCH_IMAGES}):
          </label>
          <input
            id="query-image"
            ref={queryImageInputRef}
            className="image-query-input"
            type="file"
            multiple
            accept=".png,.jpg,.jpeg"
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? [])
              if (picked.length > 0) {
                const merged = mergeUniqueFiles(queryImages, picked)
                if (merged.length > MAX_SEARCH_IMAGES) {
                  setError(`You can search with up to ${MAX_SEARCH_IMAGES} images at once. Extra images were skipped.`)
                  setQueryImages(merged.slice(0, MAX_SEARCH_IMAGES))
                } else {
                  setError('')
                  setQueryImages(merged)
                }
              }
              e.target.value = ''
            }}
            disabled={loading || queryImages.length >= MAX_SEARCH_IMAGES}
          />
        </div>
        <StagedFilesPreview
          files={queryImages}
          disabled={loading}
          onRemove={(idx) => {
            setQueryImages((prev) => prev.filter((_, i) => i !== idx))
          }}
        />
      </section>

      {error && (
        <div className="error-box" role="alert">
          <span aria-hidden="true">⚠</span>
          <span>{error}</span>
          {retryTarget && (
            <button
              type="button"
              className="retry-btn"
              onClick={() =>
                void (retryTarget === 'docs' ? loadDocuments() : ask())
              }
            >
              Try again
            </button>
          )}
        </div>
      )}

      {answer && (
        <section className="answer-box" aria-label="Answer">
          <h2 className="box-title">Answer</h2>
          <p className="answer">{answer}</p>
          {answerImages.length > 0 && !answer.toLowerCase().startsWith("i don't know") && (
            <div className="answer-images">
              {answerImages.map((img, i) => (
                <figure className="answer-image-card" key={i}>
                  <img
                    className="answer-image"
                    src={`data:${img.mimeType};base64,${img.imageData}`}
                    alt={img.source || 'Matched image'}
                  />
                  {img.source && (
                    <figcaption className="answer-image-caption">{img.source}</figcaption>
                  )}
                </figure>
              ))}
            </div>
          )}
        </section>
      )}

      {sources.length > 0 && (
        <section className="sources-box" aria-label="Sources">
          <h3 className="sources-title">Sources (Retrieved Chunks)</h3>
          {sources.map((entry, i) => {
            if (typeof entry === 'string') {
              return (
                <div className="source" key={i}>
                  {entry}
                </div>
              )
            }
            const showImage = entry.type === 'image' && entry.imageData && entry.mimeType
            return (
              <div className="source source-item" key={i}>
                {showImage && (
                  <img
                    className="source-image"
                    src={`data:${entry.mimeType};base64,${entry.imageData}`}
                    alt={entry.source || 'Matched image'}
                  />
                )}
                <div className="source-body">
                  {entry.source && <div className="source-label">{entry.source}</div>}
                  <div>{entry.text}</div>
                </div>
              </div>
            )
          })}
        </section>
      )}
    </main>
  )
}

export default App
