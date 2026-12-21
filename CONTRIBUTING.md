# Contributing to Code Skyline

Thanks for helping improve **Code Skyline**! This project is in open beta and values clarity, honesty, and fast local-first tooling.

## Development Setup

```bash
git clone https://github.com/boomer934/code-skyline.git
cd code-skyline
npm install
npm run dev
```

Before opening a pull request, run the full check:

```bash
npm run check
```

This runs:
- `npm run typecheck` (`tsc --noEmit`)
- `npm run test` (`vitest run`)
- `npm run build` (`vite build`)

## High-Impact Areas for PRs

1. **Security Scanner Rules** (`src/core/securityScanner.ts`): add high-signal static patterns with matching positive and false-positive unit tests in `src/core/__tests__/securityScanner.test.ts`.
2. **Import Graph Parsers** (`src/core/analyzer.ts`): improve dependency extraction for Go, Rust, Python, Java, or C/C++.
3. **AI Engine Presets** (`src/core/aiAdapter.ts`): add or refine local/cloud OpenAI-compatible presets.
4. **3D Skyline Polish** (`src/components/skyline/`): keep animations inside `useFrame` ref mutations (never React state per frame).

## Pull Request Guidelines

- Keep PRs focused and include unit tests for core engine changes.
- Preserve the loopback-only guard inside `vite.config.ts` (`/api/local-proxy`).
- Never claim a scanned repository is "100% safe" in UI copy or docs.
- Follow the design tokens and motion rules documented in [DESIGN.md](./DESIGN.md).
