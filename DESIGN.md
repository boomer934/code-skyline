# Code Skyline — Design System

Code Skyline uses a restrained architectural aesthetic with two first-class themes defined in `src/styles/tokens.css`:

- **Dusk (default — "Blue Hour Observatory")**: rich slate ground (`#0F1622`), translucent panels (`rgba(21, 30, 44, 0.90)`), warm amber accent (`#F2A541`), blueprint cerulean (`#58B4E8`), balanced 3-point + hemisphere lighting with a twilight shader sky dome, selective curtain-wall emissive window maps, stepped setback towers, rooftop details, and animated Bezier dependency arcs.
- **Day ("Drafting Plaster")**: warm limestone ground (`#F2EFE9`), paper panel (`rgba(250, 248, 244, 0.94)`), drafting amber accent (`#C97A16`), blueprint cerulean (`#246EA3`), graphite ink (`#181F28`).

## Typography

- **UI & Headings**: `Manrope` (400, 500, 600, 700)
- **Code, paths, metrics**: `JetBrains Mono` (400, 500, 600) with `tabular-nums` on all numeric readouts.

## Motion Grammar

- Strong custom curves:
  - `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` for UI interactions and feedback.
  - `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)` for side drawers.
- Animate composite-only properties (`transform`, `opacity`) — never `transition: all` or `scale(0)` entrances.
- Keyboard-initiated overlays (`CommandPalette` via `Ctrl+K` or `/`) render instantaneously with **zero animation**.
- Hover lift transforms are gated under `@media (hover: hover) and (pointer: fine)`.
- `prefers-reduced-motion: reduce` collapses movement while preserving readable opacity/color feedback.
- Three.js animations mutate refs directly inside `useFrame` (zero React state updates per frame).

## Craft Floor

- No gradient text, no eyebrow kickers above headings, no decorative `01/02/03` numbering.
- Browser surfaces (`::selection`, `caret-color`, `:focus-visible`, custom scrollbars) are themed from the active palette.
- Findings use clean hairline-divided expandable rows instead of nested card grids.
