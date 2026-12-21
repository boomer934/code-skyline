# Code Skyline: instructions

Open-source local-first 3D repository skyline explorer and rapid security scanner with universal local (`.basalt`, `.gguf`) and cloud BYOK AI support.

## Commands

- Install: `npm install`
- Dev server: `npm run dev`
- Typecheck: `npm run typecheck`
- Tests: `npm run test`
- Single test: `npx vitest run src/core/__tests__/<file>.test.ts`
- Full verification (run before every commit): `npm run check`

## Conventions and decisions

- UI copy and public docs are in English (public open-source GitHub repo); `docs/memoria/` is local Italian working memory and is gitignored.
- Unified pipeline: `RepoAnalyzer` outputs a single `RepoReport` consumed by both Quick Scanner and Skyline 3D.
- GitHub fetching uses at most 3 REST calls per repo (metadata, tree, recent commits) and fetches file contents from `raw.githubusercontent.com` to preserve unauthenticated rate limits.
- AI integration is optional and provider-agnostic: local engines (`basalt`, `llamacpp`, `ollama`, `lmstudio`, `vllm`) and cloud BYOK (`anthropic`, `openai`, `gemini`, `deepseek`, `openrouter`, `custom`). API keys default to session-only memory unless the user opts into `localStorage`.
- Localhost dev proxy `/api/local-proxy` in `vite.config.ts` only forwards requests to loopback hosts (`localhost`, `127.0.0.1`, `[::1]`). Never relax this check.
- Design tokens live in `src/styles/tokens.css` (`dusk` and `day` themes). Follow `Manrope` + `JetBrains Mono`, no gradient text, no `transition: all`, no `scale(0)` entrances, no animations on keyboard shortcuts.

## Known traps

- Never animate React state per frame inside Three.js `useFrame`; mutate mesh refs directly.
- Windows PowerShell 5.1 does not support `&&` or `||`; chain commands with `;` and check `$LASTEXITCODE`.
- `@react-three/fiber` v9 pairs with React 19; keep peer versions aligned.
- Security scanner must never claim a repository is "100% safe": always display coverage counts and static-analysis limitations.

## Project memory (`docs/memoria/`, local/gitignored)

Read only what is needed for the current task.

| File | Read when | Update when |
| --- | --- | --- |
| `STATO.md` | session start | session end |
| `PROSSIMI_PASSI.md` | choosing next task | task closes or starts |
| `STORIA.md` | checking why something was done | session end |
| `PIANO.md` | reviewing milestones | milestone changes |

Global skills: `inizio-sessione`, `fine-sessione`. Custom agents live in `.agents/agents/`.
