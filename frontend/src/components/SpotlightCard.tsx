import { useRef, useState, type ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import { cn } from '../lib/utils'

type SpotlightCardProps = {
  children: ReactNode
  className?: string
  ariaLabel?: string
}

// React Bits-inspired subtle pointer spotlight card with crisp Warm Stone border
export function SpotlightCard({ children, className, ariaLabel }: SpotlightCardProps) {
  const cardRef = useRef<HTMLElement>(null)
  const reduceMotion = useReducedMotion()
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const [hovered, setHovered] = useState(false)

  function handleMouseMove(e: React.MouseEvent<HTMLElement>) {
    if (reduceMotion || !cardRef.current) return
    const rect = cardRef.current.getBoundingClientRect()
    setPos({ x: e.clientX - rect.left, y: e.clientY - rect.top })
  }

  return (
    <section
      ref={cardRef}
      aria-label={ariaLabel}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => !reduceMotion && setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        'relative overflow-hidden rounded-2xl border-[1.5px] border-[#C9C3B8] bg-[#F1EFEA] p-4 sm:p-5 shadow-sm transition-colors',
        className
      )}
    >
      {/* Subtle warm-teal glow on pointer hover; omitted under reduced-motion */}
      {!reduceMotion && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: hovered ? 1 : 0,
            background: `radial-gradient(420px circle at ${pos.x}px ${pos.y}px, rgba(15, 118, 110, 0.08), transparent 70%)`,
          }}
        />
      )}
      <div className="relative z-10">{children}</div>
    </section>
  )
}
