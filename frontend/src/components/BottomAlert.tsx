import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { AlertTriangle, X } from 'lucide-react'

type BottomAlertProps = {
  message: string
  canRetry?: boolean
  onRetry?: () => void
  onDismiss: () => void
}

// Shared bottom-center floating warning/error banner with accessible alert role and dismiss button
export function BottomAlert({
  message,
  canRetry = false,
  onRetry,
  onDismiss,
}: BottomAlertProps) {
  const reduceMotion = useReducedMotion()

  return (
    <AnimatePresence>
      {message && (
        <motion.div
          key="bottom-alert"
          role="alert"
          aria-live="assertive"
          initial={reduceMotion ? false : { opacity: 0, y: 20, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.97 }}
          transition={{ duration: 0.2 }}
          className="fixed bottom-4 left-1/2 z-50 flex w-[min(100%-32px,540px)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm font-medium text-[#B91C1C] shadow-lg"
        >
          <AlertTriangle size={18} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 wrap-anywhere">{message}</span>
          {canRetry && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#B91C1C] bg-white px-3 text-sm font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]"
            >
              Try again
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss warning"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#B91C1C] transition-colors hover:bg-[#FEE2E2]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
