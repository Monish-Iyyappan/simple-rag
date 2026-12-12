import { useEffect, useMemo, useRef } from 'react'
import { useReducedMotion } from 'motion/react'

const GRID_SIZE = 14
const WAVE_DURATION_SEC = 12

type TileMeta = {
  index: number
  delaySec: number
}

// 45-deg anticlockwise grid where squares pop slowly from bottom corner to top corner
export function InteractiveBackground() {
  const reduceMotion = useReducedMotion()
  const tileOuterRefs = useRef<(HTMLDivElement | null)[]>([])
  const tileCentersRef = useRef<{ x: number; y: number }[]>([])

  const tiles = useMemo<TileMeta[]>(() => {
    const list: TileMeta[] = []
    for (let row = 0; row < GRID_SIZE; row++) {
      for (let col = 0; col < GRID_SIZE; col++) {
        // After -45deg rotation, (row=max, col=0) is bottom corner and (row=0, col=max) is top corner
        const bottomToTop = col + (GRID_SIZE - 1 - row)
        const ripple = Math.sin((col + row) * 0.45) * 0.35
        const waveStep = WAVE_DURATION_SEC + bottomToTop * 0.38 + ripple
        list.push({
          index: row * GRID_SIZE + col,
          delaySec: -waveStep,
        })
      }
    }
    return list
  }, [])

  useEffect(() => {
    if (reduceMotion) return

    function measureCenters() {
      tileCentersRef.current = tileOuterRefs.current.map((el) => {
        if (!el) return { x: -9999, y: -9999 }
        const r = el.getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      })
    }

    measureCenters()
    window.addEventListener('resize', measureCenters)

    let rafId = 0
    let pointerX = -9999
    let pointerY = -9999
    const radius = 200

    function updateCursorPop() {
      rafId = 0
      const centers = tileCentersRef.current
      for (let i = 0; i < tileOuterRefs.current.length; i++) {
        const el = tileOuterRefs.current[i]
        const center = centers[i]
        if (!el || !center) continue

        const dist = Math.hypot(pointerX - center.x, pointerY - center.y)
        if (dist < radius) {
          const strength = 1 - dist / radius
          const scale = 1 + strength * 0.16
          el.style.transform = `scale(${scale.toFixed(3)})`
        } else if (el.style.transform) {
          el.style.transform = ''
        }
      }
    }

    function onPointerMove(e: PointerEvent) {
      pointerX = e.clientX
      pointerY = e.clientY
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateCursorPop)
      }
    }

    function onPointerLeave() {
      pointerX = -9999
      pointerY = -9999
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateCursorPop)
      }
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('mouseleave', onPointerLeave)

    return () => {
      window.removeEventListener('resize', measureCenters)
      window.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('mouseleave', onPointerLeave)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [reduceMotion])

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden bg-[#FAF9F6]"
    >
      {/* Gentle edge fade into Warm Paper + subtle top corner teal wash */}
      <div
        className="absolute inset-0 z-10"
        style={{
          background:
            'radial-gradient(circle at 50% 0%, rgba(15, 118, 110, 0.08), transparent 45%), radial-gradient(circle at 50% 50%, transparent 55%, rgba(250, 249, 246, 0.85) 100%)',
        }}
      />

      {/* 14x14 square grid rotated 45 degrees anticlockwise */}
      <div
        className="grid shrink-0 -rotate-45 gap-4"
        style={{
          gridTemplateColumns: `repeat(${GRID_SIZE}, 144px)`,
        }}
      >
        {tiles.map((tile) => (
          <div
            key={tile.index}
            ref={(el) => {
              tileOuterRefs.current[tile.index] = el
            }}
            className="relative h-[144px] w-[144px] rounded-xl border border-[#E2DFD7]/80 bg-[#F1EFEA]/55 transition-transform duration-200 ease-out"
          >
            {/* Pre-styled pop-up layer animated solely via GPU transform + opacity */}
            {!reduceMotion && (
              <div
                className="shore-tile-wave absolute inset-0 rounded-xl border border-[#0F766E]/35 bg-[#0F766E]/14 shadow-md"
                style={{ animationDelay: `${tile.delaySec.toFixed(2)}s` }}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
