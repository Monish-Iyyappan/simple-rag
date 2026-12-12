import { useEffect, useMemo, useState, type RefObject } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { CheckCircle2, FileText, UploadCloud, X } from 'lucide-react'
import { cn, isImageFile } from '../lib/utils'

// Reusable preview grid for staged upload files and search images with instant top-right X removal
export function StagedFilesPreview({
  files,
  disabled,
  onRemove,
}: {
  files: File[]
  disabled: boolean
  onRemove: (index: number) => void
}) {
  const reduceMotion = useReducedMotion()
  const previews = useMemo(
    () => files.map((file) => (isImageFile(file.name) ? URL.createObjectURL(file) : '')),
    [files]
  )

  useEffect(() => {
    return () => {
      previews.forEach((url) => {
        if (url) URL.revokeObjectURL(url)
      })
    }
  }, [previews])

  if (files.length === 0) return null

  return (
    <ul className="mt-2 flex flex-wrap gap-2 p-0 list-none" aria-label="Selected files">
      <AnimatePresence initial={false}>
        {files.map((file, idx) => {
          const previewUrl = previews[idx] || ''
          const dotIdx = file.name.lastIndexOf('.')
          const base = dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name
          const ext = dotIdx > 0 ? file.name.slice(dotIdx) : ''
          const badge = ext ? ext.slice(1).toUpperCase() : 'FILE'
          const key = `${file.name}-${file.size}-${file.lastModified}`

          return (
            <motion.li
              key={key}
              layout={!reduceMotion}
              initial={reduceMotion ? false : { opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.88 }}
              transition={{ duration: 0.16 }}
              className="relative flex w-26 min-w-0 flex-col gap-1.5 rounded-lg border border-[#D6D1C7] bg-white p-2 shadow-2xs"
            >
              {/* Small visible X at top-right with 44px invisible tap area */}
              <button
                type="button"
                onClick={() => onRemove(idx)}
                disabled={disabled}
                aria-label={`Remove ${file.name}`}
                className="absolute top-1 right-1 z-10 inline-flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-full border-2 border-white bg-[#1C1917] text-white transition-colors hover:bg-[#B91C1C] active:scale-95 disabled:cursor-not-allowed disabled:opacity-55 after:absolute after:-inset-[11px] after:content-['']"
              >
                <X size={13} strokeWidth={2.5} aria-hidden="true" />
              </button>

              {previewUrl ? (
                <img
                  className="block h-14 w-full rounded border border-[#E2DFD7] bg-[#FAF9F6] object-cover"
                  src={previewUrl}
                  alt={file.name}
                />
              ) : (
                <div
                  className="flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded border border-[#E2DFD7] bg-[#F1EFEA] text-[#0F766E]"
                  aria-hidden="true"
                >
                  <FileText size={17} />
                  <span className="text-[11px] font-bold tracking-wider">{badge}</span>
                </div>
              )}

              {/* Keeps file extension visible while truncating long filenames */}
              <span className="flex whitespace-nowrap text-xs font-medium text-[#1C1917]" title={file.name}>
                <span className="overflow-hidden text-ellipsis">{base}</span>
                {ext}
              </span>
            </motion.li>
          )
        })}
      </AnimatePresence>
    </ul>
  )
}

type FileUploadZoneProps = {
  files: File[]
  uploading: boolean
  supportsImages: boolean
  uploadProgress: string
  uploadMessage: string
  fileInputRef: RefObject<HTMLInputElement | null>
  onFilesPicked: (picked: File[]) => void
  onRemoveFile: (index: number) => void
  onUpload: () => void
}

// Drag-and-drop file upload card with crisp Warm Stone border matching Your Documents
export function FileUploadZone({
  files,
  uploading,
  supportsImages,
  uploadProgress,
  uploadMessage,
  fileInputRef,
  onFilesPicked,
  onRemoveFile,
  onUpload,
}: FileUploadZoneProps) {
  const [dragging, setDragging] = useState(false)

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDragging(false)
    if (uploading) return
    const dropped = Array.from(e.dataTransfer.files ?? [])
    if (dropped.length > 0) {
      onFilesPicked(dropped)
    }
  }

  return (
    <section
      aria-label="Upload documents"
      className="flex h-full flex-col gap-3 rounded-2xl border-[1.5px] border-[#C9C3B8] bg-[#F1EFEA] p-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 text-base font-semibold text-[#1C1917]">Upload Files</h2>
        <span className="rounded-md border border-[#D6D1C7] bg-white px-2 py-0.5 text-xs font-medium text-[#57534E]">
          {supportsImages ? 'Docs 5MB · Img 2MB' : 'Docs 5MB'}
        </span>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault()
          if (!uploading) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={cn(
          'relative flex flex-1 flex-col justify-between gap-3 rounded-xl border-2 border-dashed bg-white p-4 transition-colors',
          dragging ? 'border-[#0F766E] bg-[#0F766E]/5' : 'border-[#C9C3B8]'
        )}
        style={{
          backgroundImage: 'radial-gradient(#E2DFD7 1px, transparent 1px)',
          backgroundSize: '16px 16px',
        }}
      >
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#D6D1C7] bg-[#F1EFEA] text-[#0F766E]">
            <UploadCloud size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="m-0 text-sm font-semibold text-[#1C1917]">
              Drop files here or browse
            </p>
            <p className="m-0 text-xs text-[#57534E]">
              {supportsImages
                ? '.txt, .md, .pdf, .png, .jpg'
                : '.txt, .md, .pdf'}
            </p>
          </div>
        </div>

        <StagedFilesPreview files={files} disabled={uploading} onRemove={onRemoveFile} />

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            aria-label="Upload documents"
            type="file"
            multiple
            accept={supportsImages ? '.txt,.md,.pdf,.png,.jpg,.jpeg' : '.txt,.md,.pdf'}
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? [])
              if (picked.length > 0) {
                onFilesPicked(picked)
              }
              e.target.value = ''
            }}
            disabled={uploading}
            className="sr-only"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-xl border border-[#C9C3B8] bg-[#FAF9F6] px-4 text-sm font-semibold text-[#1C1917] transition-all duration-100 hover:border-[#0F766E] hover:text-[#0F766E] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Choose files
          </button>
          <button
            type="button"
            onClick={onUpload}
            disabled={uploading || files.length === 0}
            className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-xl border border-[#0F766E] bg-white px-4 text-sm font-semibold text-[#0F766E] transition-all duration-100 hover:bg-[#0F766E] hover:text-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {uploading
              ? 'Uploading...'
              : files.length > 1
                ? `Upload (${files.length})`
                : 'Upload'}
          </button>
        </div>

        {uploadProgress && (
          <p className="m-0 text-xs font-medium text-[#57534E]" role="status">
            {uploadProgress}
          </p>
        )}
      </div>

      {uploadMessage && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-sm font-medium text-[#166534]"
          role="status"
        >
          <CheckCircle2 size={18} className="shrink-0" aria-hidden="true" />
          <span className="wrap-anywhere">{uploadMessage}</span>
        </div>
      )}
    </section>
  )
}
