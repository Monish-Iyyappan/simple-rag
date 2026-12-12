# Simple RAG — Workspace Styling Rules

## Color Palette (60-30-10, Non-AI Theme)
- **60% Base:** `#FAF9F6` (Warm Paper page background)
- **30% Similar Shade:** `#F1EFEA` (Warm Sand cards/panels), `#E2DFD7` (borders), `#FFFFFF` (inputs & inner surfaces)
- **10% Contrasting Accent:** `#0F766E` (Deep Teal primary buttons, active tabs, focus rings), hover `#115E59`
- **Text:** `#1C1917` primary text, `#57534E` secondary text (`>= 4.5:1` contrast)
- **Feedback:** `#B91C1C` on `#FEF2F2` for errors (`role="alert"`), `#166534` on `#F0FDF4` for success (`role="status"`)
- Do **not** use dark neon/purple "AI theme" glows, heavy shaders, or low-contrast glassmorphism behind reading areas.

## UX & Accessibility
- Follow the core UX laws: `44px` minimum touch targets (Fitts), one primary action per screen (Hick), 4-row scrollable document list & max 3 search images (Miller), grouped card sections with inline errors next to the action (Proximity), immediate loading feedback (Doherty), and `Delete -> Confirm` on stored documents while allowing instant `×` removal on staged previews.
- Use an 8-point spacing grid (`8px`, `16px`, `24px`, `32px`), max 2 fonts, responsive wrapping, and respect `prefers-reduced-motion`.
