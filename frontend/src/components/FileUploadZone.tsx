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
    <ul className="mt-3 flex flex-wrap gap-2 p-0 list-none" aria-label="Selected files">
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
              className="relative flex w-28 min-w-0 flex-col gap-1.5 rounded-lg border border-[#E2DFD7] bg-white p-2 shadow-xs"
            >
              {/* Small visible X at top-right with 44px invisible tap area */}
              <button
                type="button"
                onClick={() => onRemove(idx)}
                disabled={disabled}
                aria-label={`Remove ${file.name}`}
                className="absolute top-1 right-1 z-10 inline-flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-full border-2 border-white bg-[#1C1917] text-white transition-colors hover:bg-[#B91C1C] disabled:cursor-not-allowed disabled:opacity-55 after:absolute after:-inset-[11px] after:content-['']"
              >
                <X size={13} strokeWidth={2.5} aria-hidden="true" />
              </button>

              {previewUrl ? (
                <img
                  className="block h-16 w-full rounded border border-[#E2DFD7] bg-[#FAF9F6] object-cover"
                  src={previewUrl}
                  alt={file.name}
                />
              ) : (
                <div
                  className="flex h-16 w-full flex-col items-center justify-center gap-1 rounded border border-[#E2DFD7] bg-[#F1EFEA] text-[#0F766E]"
                  aria-hidden="true"
                >
                  <FileText size={18} />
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

// Aceternity-inspired drag-and-drop file upload box styled in Warm Paper + Deep Teal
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
    <div className="flex flex-col gap-2">
      <section
        aria-label="Upload documents"
        className="rounded-xl border border-[#E2DFD7] bg-[#F1EFEA] p-4"
      >
        <div
          onDragOver={(e) => {
            e.preventDefault()
            if (!uploading) setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={cn(
            'relative flex flex-col gap-3 rounded-lg border-2 border-dashed bg-white p-4 transition-colors',
            dragging ? 'border-[#0F766E] bg-[#0F766E]/5' : 'border-[#D6D1C7]'
          )}
          style={{
            backgroundImage: 'radial-gradient(#E2DFD7 1px, transparent 1px)',
            backgroundSize: '16px 16px',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#F1EFEA] text-[#0F766E] border border-[#E2DFD7]">
                <UploadCloud size={22} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="m-0 text-sm font-semibold text-[#1C1917]">
                  Drop files here or browse to stage
                </p>
                <p className="m-0 text-xs text-[#57534E]">
                  {supportsImages
                    ? '.txt, .md, .pdf up to 5MB · .png, .jpg up to 2MB'
                    : '.txt, .md, .pdf up to 5MB'}
                </p>
              </div>
            </div>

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
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-lg border border-[#D6D1C7] bg-[#FAF9F6] px-4 text-sm font-semibold text-[#1C1917] transition-colors hover:border-[#0F766E] hover:text-[#0F766E] disabled:cursor-not-allowed disabled:opacity-60"
              >
                Choose files
              </button>
              <button
                type="button"
                onClick={onUpload}
                disabled={uploading || files.length === 0}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-lg border border-[#0F766E] bg-white px-4 text-sm font-semibold text-[#0F766E] transition-colors hover:bg-[#0F766E] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {uploading
                  ? 'Uploading...'
                  : files.length > 1
                    ? `Upload (${files.length})`
                    : 'Upload'}
              </button>
            </div>
          </div>

          <StagedFilesPreview files={files} disabled={uploading} onRemove={onRemoveFile} />

          {uploadProgress && (
            <p className="m-0 text-sm font-medium text-[#57534E]" role="status">
              {uploadProgress}
            </p>
          )}
        </div>
      </section>

      {uploadMessage && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm font-medium text-[#166534]"
          role="status"
        >
          <CheckCircle2 size={18} className="shrink-0" aria-hidden="true" />
          <span className="wrap-anywhere">{uploadMessage}</span>
        </div>
      )}
    </div>
  )
}
