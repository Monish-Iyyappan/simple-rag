import { useEffect, useState, type RefObject } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ImagePlus, Loader2, Search } from 'lucide-react'
import { cn } from '../lib/utils'
import { StagedFilesPreview } from './FileUploadZone'

// Short, calm prompts sized cleanly for any viewport without crowding
const TEXT_PLACEHOLDERS = [
  'Ask a question...',
  'Summarize a file...',
  'Search your notes...',
]

const IMAGE_PLACEHOLDER = 'Explain an image...'

type AskPromptInputProps = {
  question: string
  mode: 'vector' | 'hybrid'
  supportsImages: boolean
  queryImages: File[]
  maxImages: number
  loading: boolean
  queryImageInputRef: RefObject<HTMLInputElement | null>
  onQuestionChange: (value: string) => void
  onModeChange: (mode: 'vector' | 'hybrid') => void
  onQueryImagesPicked: (picked: File[]) => void
  onRemoveQueryImage: (index: number) => void
  onAsk: () => void
}

// Full-width Question input + neatly aligned toolbar (mode pill, optional images, primary Ask CTA)
export function AskPromptInput({
  question,
  mode,
  supportsImages,
  queryImages,
  maxImages,
  loading,
  queryImageInputRef,
  onQuestionChange,
  onModeChange,
  onQueryImagesPicked,
  onRemoveQueryImage,
  onAsk,
}: AskPromptInputProps) {
  const [placeholderIndex, setPlaceholderIndex] = useState(0)
  const reduceMotion = useReducedMotion()
  const placeholders = supportsImages ? [...TEXT_PLACEHOLDERS, IMAGE_PLACEHOLDER] : TEXT_PLACEHOLDERS

  useEffect(() => {
    if (reduceMotion || question) return
    const timer = window.setInterval(() => {
      setPlaceholderIndex((prev) => (prev + 1) % placeholders.length)
    }, 4500)
    return () => window.clearInterval(timer)
  }, [reduceMotion, question, placeholders.length])

  return (
    <section
      aria-label="Ask a question"
      className="flex flex-col gap-3 rounded-2xl border-[1.5px] border-[#C9C3B8] bg-[#F1EFEA] p-4 sm:p-5 shadow-sm"
    >
      {/* Row 1: Full-width question input with calm, aligned placeholder fade */}
      <div className="relative w-full">
        <input
          aria-label="Question"
          value={question}
          onChange={(e) => onQuestionChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onAsk()}
          disabled={loading}
          className="min-h-[48px] w-full rounded-xl border border-[#C9C3B8] bg-white px-4 py-2.5 text-base leading-normal text-[#1C1917] shadow-2xs transition-colors focus:border-[#0F766E] disabled:opacity-60"
        />
        {!question && (
          <div className="pointer-events-none absolute inset-0 flex items-center px-4">
            <AnimatePresence mode="wait">
              <motion.span
                key={placeholderIndex}
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="truncate text-base leading-normal text-[#57534E]"
              >
                {placeholders[placeholderIndex % placeholders.length]}
              </motion.span>
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Row 2: Search mode pill + optional image picker on left, primary Ask button on right */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="radiogroup"
            aria-label="Search mode"
            className="inline-flex min-h-[44px] items-center rounded-xl border border-[#C9C3B8] bg-white p-1"
          >
            {(
              [
                { id: 'vector', label: 'Meaning Only' },
                { id: 'hybrid', label: 'Smart Search' },
              ] as const
            ).map((item) => {
              const active = mode === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={loading}
                  onClick={() => onModeChange(item.id)}
                  className={cn(
                    'relative min-h-[44px] cursor-pointer rounded-lg px-3.5 text-sm font-semibold transition-transform duration-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60',
                    active ? 'text-white' : 'text-[#57534E] hover:text-[#1C1917]'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId={reduceMotion ? undefined : 'search-mode-pill'}
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-[#0F766E]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              )
            })}
          </div>

          {supportsImages && (
            <>
              <input
                id="query-image"
                ref={queryImageInputRef}
                type="file"
                multiple
                accept=".png,.jpg,.jpeg"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? [])
                  if (picked.length > 0) {
                    onQueryImagesPicked(picked)
                  }
                  e.target.value = ''
                }}
                disabled={loading || queryImages.length >= maxImages}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => queryImageInputRef.current?.click()}
                disabled={loading || queryImages.length >= maxImages}
                aria-label={`Add search images (optional, up to ${maxImages})`}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#C9C3B8] bg-white px-3.5 text-sm font-semibold text-[#1C1917] transition-all duration-100 hover:border-[#0F766E] hover:text-[#0F766E] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ImagePlus size={17} className="shrink-0 text-[#0F766E]" aria-hidden="true" />
                <span>
                  {queryImages.length >= maxImages
                    ? `Images (${maxImages}/${maxImages})`
                    : queryImages.length > 0
                      ? `Images (${queryImages.length}/${maxImages})`
                      : 'Add images'}
                </span>
              </button>
            </>
          )}
        </div>

        {/* One primary action on screen (Von Restorff Deep Teal focal CTA) */}
        <button
          type="button"
          onClick={onAsk}
          disabled={loading}
          className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-6 text-base font-semibold text-white shadow-xs transition-all duration-100 hover:bg-[#115E59] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-65"
        >
          {loading ? (
            <>
              <Loader2 size={18} className="animate-spin" aria-hidden="true" />
              <span>Thinking...</span>
            </>
          ) : (
            <>
              <Search size={18} aria-hidden="true" />
              <span>Ask</span>
            </>
          )}
        </button>
      </div>

      {supportsImages && (
        <StagedFilesPreview files={queryImages} disabled={loading} onRemove={onRemoveQueryImage} />
      )}
    </section>
  )
}
