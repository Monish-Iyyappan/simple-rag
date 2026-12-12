import { Aperture } from 'lucide-react'

type BrandLogoProps = {
  subtitle?: string
  size?: 'md' | 'lg'
}

// Editorial wordmark pairing crisp sans-serif "Folio" with italic serif "Lens"
export function BrandLogo({ subtitle, size = 'lg' }: BrandLogoProps) {
  const isLarge = size === 'lg'

  return (
    <div className="flex items-center gap-3">
      <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0F766E] text-white shadow-xs">
        <Aperture size={22} strokeWidth={2.1} aria-hidden="true" />
        <span
          aria-hidden="true"
          className="absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-[#FAF9F6] bg-[#1C1917]"
        />
      </div>

      <div className="min-w-0">
        <h1
          className={
            isLarge
              ? 'm-0 flex items-baseline gap-1.5 text-2xl leading-tight tracking-tight text-[#1C1917]'
              : 'm-0 flex items-baseline gap-1.5 text-xl leading-tight tracking-tight text-[#1C1917]'
          }
        >
          <span className="font-bold">Folio</span>
          <span
            className="relative font-semibold italic text-[#0F766E]"
            style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
          >
            Lens
            <span
              aria-hidden="true"
              className="absolute right-0 -bottom-0.5 left-0 h-[2px] rounded-full bg-[#0F766E]/45"
            />
          </span>
        </h1>
        {subtitle && (
          <p className="m-0 mt-0.5 text-xs font-medium text-[#57534E]">{subtitle}</p>
        )}
      </div>
    </div>
  )
}
