import { useEffect, useState, type RefObject } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ImagePlus, Loader2, Search } from 'lucide-react'
import { cn } from '../lib/utils'
import { StagedFilesPreview } from './FileUploadZone'

const TEXT_PLACEHOLDERS = [
  'Ask anything about your uploaded documents...',
  'Summarize the key points from my PDF...',
  'Compare details across two files...',
]

const IMAGE_PLACEHOLDER = 'What text or objects are in my uploaded image?'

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

// Aceternity-inspired cycling prompt input + Motion sliding pill mode toggle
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
    }, 3500)
    return () => window.clearInterval(timer)
  }, [reduceMotion, question, placeholders.length])

  return (
    <section
      aria-label="Ask a question"
      className="flex flex-col gap-3 rounded-xl border border-[#E2DFD7] bg-[#F1EFEA] p-4"
    >
      {/* Question bar + sliding mode pill + primary Ask CTA */}
      <div className="flex flex-wrap items-stretch gap-2">
        <div className="relative min-w-[220px] flex-1">
          <input
            aria-label="Question"
            value={question}
            onChange={(e) => onQuestionChange(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onAsk()}
            disabled={loading}
            className="min-h-[44px] w-full rounded-lg border border-[#D6D1C7] bg-white px-3.5 py-2 text-base text-[#1C1917] transition-colors focus:border-[#0F766E] disabled:opacity-60"
          />
          {!question && (
            <div className="pointer-events-none absolute inset-0 flex items-center overflow-hidden px-3.5">
              <AnimatePresence mode="wait">
                <motion.span
                  key={placeholderIndex}
                  initial={reduceMotion ? false : { opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -5 }}
                  transition={{ duration: 0.22 }}
                  className="truncate text-sm text-[#57534E]"
                >
                  {placeholders[placeholderIndex % placeholders.length]}
                </motion.span>
              </AnimatePresence>
            </div>
          )}
        </div>

        {/* 1-click Motion sliding pill toggle for Meaning Only vs Smart Search */}
        <div
          role="radiogroup"
          aria-label="Search mode"
          className="inline-flex min-h-[44px] items-center rounded-lg border border-[#D6D1C7] bg-white p-1"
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
                  'relative min-h-[44px] cursor-pointer rounded-md px-3 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                  active ? 'text-white' : 'text-[#57534E] hover:text-[#1C1917]'
                )}
              >
                {active && (
                  <motion.span
                    layoutId={reduceMotion ? undefined : 'search-mode-pill'}
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-md bg-[#0F766E]"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            )
          })}
        </div>

        {/* One primary action on screen: Deep Teal Ask CTA */}
        <button
          type="button"
          onClick={onAsk}
          disabled={loading}
          className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-5 text-base font-semibold text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-65"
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

      {/* Optional multi-image search picker (only shown on backends supporting images, like Java) */}
      {supportsImages && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2DFD7] bg-white px-3 py-2">
            <div className="flex items-center gap-2 text-sm text-[#57534E]">
              <ImagePlus size={18} className="shrink-0 text-[#0F766E]" aria-hidden="true" />
              <span className="font-medium text-[#1C1917]">Search with images</span>
              <span className="text-xs">(optional, up to {maxImages})</span>
            </div>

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
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-lg border border-[#D6D1C7] bg-[#FAF9F6] px-3.5 text-sm font-semibold text-[#1C1917] transition-colors hover:border-[#0F766E] hover:text-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {queryImages.length >= maxImages
                ? `Max ${maxImages} selected`
                : queryImages.length > 0
                  ? `Add image (${queryImages.length}/${maxImages})`
                  : 'Add images'}
            </button>
          </div>

          <StagedFilesPreview files={queryImages} disabled={loading} onRemove={onRemoveQueryImage} />
        </>
      )}
    </section>
  )
}
