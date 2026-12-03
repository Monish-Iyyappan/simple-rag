import { useEffect, useRef, useState } from 'react'
import './App.css'
import { Login } from './Login'
import { ApiError, apiFetch, clearToken, getRole, getToken } from './api'

// Match backend 5MB upload size limit
const MAX_FILE_BYTES = 5 * 1024 * 1024

type AskResponse = {
  answer: string
  sources: string[]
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
}

function App() {
  // Check sessionStorage on load to see if user already has a token and admin role
  const [loggedIn, setLoggedIn] = useState(() => Boolean(getToken()))
  const [isAdmin, setIsAdmin] = useState(() => getRole() === 'admin')
  const [sessionMessage, setSessionMessage] = useState('')
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [sources, setSources] = useState<string[]>([])
  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState('')
  const [uploadMessage, setUploadMessage] = useState('')
  const [documents, setDocuments] = useState<DocumentInfo[]>([])
  const [loadingDocs, setLoadingDocs] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState('')
  const [deletingDoc, setDeletingDoc] = useState('')
  const [docMessage, setDocMessage] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [retryTarget, setRetryTarget] = useState<'ask' | 'upload' | 'docs' | ''>('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Clear token and reset screen back to the login page
  function handleLogout(notice = '') {
    clearToken()
    setLoggedIn(false)
    setIsAdmin(false)
    setSessionMessage(notice)
    setQuestion('')
    setAnswer('')
    setSources([])
    setSelectedFiles([])
    setUploadProgress('')
    setUploadMessage('')
    setDocuments([])
    setLoadingDocs(false)
    setConfirmDelete('')
    setDeletingDoc('')
    setDocMessage('')
    setInviteCode('')
    setCopied(false)
    setError('')
    setRetryTarget('')
  }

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

  // Send the question through apiFetch (automatically attaches Bearer token)
  async function ask() {
    if (!question.trim()) return
    setLoading(true)
    setError('')
    setRetryTarget('')
    setAnswer('')
    setSources([])

    try {
      const data = await apiFetch<AskResponse>(
        '/api/ask',
        {
          method: 'POST',
          body: JSON.stringify({ question }),
        },
        handleSessionExpired
      )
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

  // Validate and upload one or more selected files sequentially to /api/ingest
  async function uploadFiles() {
    setError('')
    setRetryTarget('')
    setUploadMessage('')
    setDocMessage('')

    if (selectedFiles.length === 0) {
      setError('Please choose at least one .txt, .md, or .pdf file first.')
      return
    }

    setUploading(true)
    const uploadedNames: string[] = []
    const failedMessages: string[] = []
    const failedFiles: File[] = []
    let sawServerError = false

    try {
      for (let i = 0; i < selectedFiles.length; i++) {
        const file = selectedFiles[i]
        setUploadProgress(`Uploading ${i + 1} of ${selectedFiles.length}: ${file.name}...`)

        const lowerName = file.name.toLowerCase()
        if (!lowerName.endsWith('.txt') && !lowerName.endsWith('.md') && !lowerName.endsWith('.pdf')) {
          failedMessages.push(`${file.name}: Only .txt, .md, and .pdf files are allowed.`)
          failedFiles.push(file)
          continue
        }
        if (file.size === 0) {
          failedMessages.push(`${file.name}: File cannot be empty.`)
          failedFiles.push(file)
          continue
        }
        if (file.size > MAX_FILE_BYTES) {
          failedMessages.push(`${file.name}: File exceeds 5MB limit.`)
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
        setError(failedMessages.join(' | '))
        setRetryTarget(sawServerError ? 'upload' : '')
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

      {/* Document upload card (.txt, .md, and .pdf up to 5MB, single or multiple files) */}
      <section className="upload-card">
        <div className="row">
          <input
            ref={fileInputRef}
            aria-label="Upload documents"
            type="file"
            multiple
            accept=".txt,.md,.pdf"
            onChange={(e) => {
              setSelectedFiles(Array.from(e.target.files ?? []))
              setUploadMessage('')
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
        {uploadProgress && (
          <p className="muted-text" role="status" style={{ marginTop: '8px' }}>
            {uploadProgress}
          </p>
        )}
      </section>

      {uploadMessage && (
        <div className="success-box" role="status">
          <span>{uploadMessage}</span>
        </div>
      )}

      {/* List of documents the user owns or can read, with delete for owners */}
      <section className="docs-card" aria-label="Your documents">
        <h2 className="section-title">Your Documents</h2>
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
                    onClick={() => setConfirmDelete(doc.source)}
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

      {docMessage && (
        <div className="success-box" role="status">
          <span>{docMessage}</span>
        </div>
      )}

      <div className="row">
        <input
          aria-label="Question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void ask()}
          placeholder="Type your question"
          disabled={loading}
        />
        <button type="button" className="primary-btn" onClick={() => void ask()} disabled={loading}>
          {loading ? 'Thinking...' : 'Ask'}
        </button>
      </div>

      {error && (
        <div className="error-box" role="alert">
          <span aria-hidden="true">⚠</span>
          <span>{error}</span>
          {retryTarget && (
            <button
              type="button"
              className="retry-btn"
              onClick={() =>
                void (retryTarget === 'upload'
                  ? uploadFiles()
                  : retryTarget === 'docs'
                    ? loadDocuments()
                    : ask())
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
        </section>
      )}

      {sources.length > 0 && (
        <section className="sources-box" aria-label="Sources">
          <h3 className="sources-title">Sources (Retrieved Chunks)</h3>
          {sources.map((s, i) => (
            <div className="source" key={i}>
              {s}
            </div>
          ))}
        </section>
      )}
    </main>
  )
}

export default App
