import { useEffect, useRef } from 'react'
import { useReducedMotion } from 'motion/react'

const TILE_SIZE = 60
const TILE_GAP = 18
const PITCH = TILE_SIZE + TILE_GAP
const ANGLE_RAD = -Math.PI / 4 // 45 degrees anticlockwise

type CursorRipple = {
  x: number
  y: number
  bornAt: number
}

// High-FPS HTML5 Canvas of 28px squares rotated -45deg with bottom-to-top shore waves & cursor wobble
export function InteractiveBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = window.innerWidth
    let height = window.innerHeight
    let dpr = Math.min(window.devicePixelRatio || 1, 2)
    let gridCount = 0
    let maxDiagonal = 1

    function resize() {
      if (!canvas || !ctx) return
      width = window.innerWidth
      height = window.innerHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`

      // Cover the entire viewport cleanly even after rotating 45 degrees
      const diag = Math.hypot(width, height)
      gridCount = Math.ceil(diag / PITCH) + 4
      maxDiagonal = Math.max(1, (gridCount - 1) * 2)
    }

    resize()
    window.addEventListener('resize', resize)

    let pointerX = -9999
    let pointerY = -9999
    let lastRippleAt = 0
    const ripples: CursorRipple[] = []

    function onPointerMove(e: PointerEvent) {
      pointerX = e.clientX
      pointerY = e.clientY
      const now = performance.now()
      // Drop gentle, infrequent ripples along cursor movement so motion stays calm
      if (now - lastRippleAt > 180) {
        ripples.push({ x: pointerX, y: pointerY, bornAt: now })
        if (ripples.length > 3) ripples.shift()
        lastRippleAt = now
      }
    }

    function onPointerLeave() {
      pointerX = -9999
      pointerY = -9999
    }

    if (!reduceMotion) {
      window.addEventListener('pointermove', onPointerMove, { passive: true })
      document.addEventListener('mouseleave', onPointerLeave)
    }

    const cosA = Math.cos(ANGLE_RAD)
    const sinA = Math.sin(ANGLE_RAD)
    const halfTile = TILE_SIZE / 2

    function drawSquare(
      x: number,
      y: number,
      w: number,
      h: number,
      radius: number
    ) {
      if (!ctx) return
      ctx.beginPath()
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, w, h, radius)
      } else {
        ctx.rect(x, y, w, h)
      }
    }

    function renderFrame(nowMs: number) {
      if (!ctx) return
      const t = nowMs * 0.001

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)

      // Drop expired ripples older than 1.2s
      while (ripples.length > 0 && nowMs - ripples[0].bornAt > 1200) {
        ripples.shift()
      }

      const cx = width / 2
      const cy = height / 2
      const halfSpan = ((gridCount - 1) * PITCH) / 2

      for (let row = 0; row < gridCount; row++) {
        const localY = row * PITCH - halfSpan
        for (let col = 0; col < gridCount; col++) {
          const localX = col * PITCH - halfSpan

          // Screen-space center after 45deg anticlockwise rotation around viewport center
          const sx = cx + localX * cosA - localY * sinA
          const sy = cy + localX * sinA + localY * cosA

          // Skip off-screen squares for fast 60fps rendering
          if (sx < -100 || sx > width + 100 || sy < -100 || sy > height + 100) {
            continue
          }

          let waveLift = 0
          let rippleWobble = 0
          let cursorLift = 0
          let wobbleX = 0
          let wobbleY = 0
          let tilt = 0
          let squash = 0

          if (!reduceMotion) {
            // Deterministic per-square seed so wobbly squares feel organic, not robotic
            const seed = (row * 17 + col * 31) % 628 / 100

            // Bottom corner -> top corner slow shore wave (repeating cleanly)
            const bottomToTop = (col + (gridCount - 1 - row)) / maxDiagonal
            const shorePhase = t * 0.85 - bottomToTop * 8.5 + Math.sin(row * 0.4 + t * 0.7) * 0.4
            const crest = Math.max(0, Math.sin(shorePhase))
            waveLift = crest * crest * crest

            // Water-ripple wobble from cursor trail (softened to avoid distraction)
            for (let r = 0; r < ripples.length; r++) {
              const rp = ripples[r]
              const age = (nowMs - rp.bornAt) * 0.001
              const dist = Math.hypot(sx - rp.x, sy - rp.y)
              const ringRadius = age * 165
              const band = Math.exp(-Math.pow((dist - ringRadius) / 56, 2))
              const fade = Math.max(0, 1 - age / 1.2)
              rippleWobble += band * fade * Math.sin((dist - ringRadius) * 0.07) * 0.45
            }

            // Subtle cursor proximity lift inside 150px
            const cursorDist = Math.hypot(sx - pointerX, sy - pointerY)
            if (cursorDist < 150) {
              cursorLift = (1 - cursorDist / 150) * 0.45
            }

            const energy = Math.min(1.0, waveLift * 0.65 + Math.abs(rippleWobble) + cursorLift)
            if (energy > 0.02) {
              wobbleX = Math.sin(t * 2.4 + seed) * energy * 1.4 + rippleWobble * 1.6
              wobbleY = Math.cos(t * 2.2 + seed * 1.3) * energy * 1.4 - waveLift * 1.8
              tilt = Math.sin(t * 2.4 + seed) * energy * 0.035 + rippleWobble * 0.04
              squash = Math.sin(t * 3.0 + seed) * energy * 0.025
            }
          }

          const scale = 1 + waveLift * 0.14 + cursorLift * 0.10 + Math.max(0, rippleWobble) * 0.08
          const scaleX = scale * (1 + squash)
          const scaleY = scale * (1 - squash)
          const tealMix = Math.min(1, waveLift * 0.72 + cursorLift * 0.45 + Math.abs(rippleWobble) * 0.45)

          ctx.save()
          ctx.translate(sx + wobbleX, sy + wobbleY)
          ctx.rotate(ANGLE_RAD + tilt)
          ctx.scale(scaleX, scaleY)

          // Blend smoothly between Warm Sand (#F1EFEA) and Deep Teal (#0F766E)
          const fillAlpha = 0.55 + tealMix * 0.12
          ctx.fillStyle =
            tealMix > 0.06
              ? `rgba(15, 118, 110, ${(0.05 + tealMix * 0.17).toFixed(3)})`
              : `rgba(241, 239, 234, ${fillAlpha.toFixed(3)})`
          ctx.strokeStyle =
            tealMix > 0.06
              ? `rgba(15, 118, 110, ${(0.18 + tealMix * 0.34).toFixed(3)})`
              : 'rgba(226, 223, 215, 0.85)'
          ctx.lineWidth = 1.25

          drawSquare(-halfTile, -halfTile, TILE_SIZE, TILE_SIZE, 10)
          ctx.fill()
          ctx.stroke()
          ctx.restore()
        }
      }
    }

    if (reduceMotion) {
      renderFrame(0)
      return () => {
        window.removeEventListener('resize', resize)
      }
    }

    let rafId = 0
    function tick(now: number) {
      if (document.visibilityState === 'visible') {
        renderFrame(now)
      }
      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('mouseleave', onPointerLeave)
    }
  }, [reduceMotion])

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#FAF9F6]"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
      {/* Soft Warm Paper vignette + subtle top-corner Deep Teal tint */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 0%, rgba(15, 118, 110, 0.07), transparent 45%), radial-gradient(circle at 50% 50%, transparent 55%, rgba(250, 249, 246, 0.85) 100%)',
        }}
      />
    </div>
  )
}
