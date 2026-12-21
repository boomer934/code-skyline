# Code Skyline

Explore any GitHub repository (or local folder) as a **living 3D architectural skyline** — paired with a fast, transparent **security scanner** and universal local or cloud AI support (**`.basalt`**, **`.gguf`**, Ollama, LM Studio, vLLM, Claude, OpenAI/Codex, Gemini, DeepSeek, OpenRouter, and custom OpenAI-compatible endpoints).

[![CI](https://github.com/boomer934/code-skyline/actions/workflows/ci.yml/badge.svg)](https://github.com/boomer934/code-skyline/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)](./LICENSE)
[![Status: Beta](https://img.shields.io/badge/status-beta-blue.svg)](#roadmap)

## Why Code Skyline?

Opening an unfamiliar GitHub repository usually means juggling two questions:

1. **How is this codebase actually structured?**
2. **Is it reasonably safe to install and run?**

Code Skyline answers both from a single deterministic analysis pipeline (`RepoAnalyzer`), with two tightly connected views:

- **Skyline 3D** — Directories become districts, files become towers (height = LOC, footprint = complexity & coupling, glowing windows = activity heat), and internal imports become curved 3D arcs. Switch to **Security X-Ray** (`X`) to light up flagged files and pulsing hazard spires.
- **Quick Scanner** — A fast, structured security overview inspired by *"Is this repo safe?"*. Inspect lifecycle hooks (`postinstall`, `setup.py`, `build.rs`), obfuscation/bidi Unicode characters, credential access, outbound webhooks, shell execution, and AI prompt injection attempts — then click **Inspect in 3D** to fly straight to that building.

AI is **completely optional**. Without any model connected, both Skyline 3D and Quick Scanner run deterministically at full speed.

## Quick Start

```bash
git clone https://github.com/boomer934/code-skyline.git
cd code-skyline
npm install
npm run dev
```

Open `http://localhost:5173`. The app boots immediately with an interactive sample repository (`pulse-kit`) so you can orbit the skyline, toggle Security X-Ray, and test the Quick Scanner right away.

### Verification

```bash
npm run typecheck   # tsc --noEmit
npm run test        # vitest run
npm run build       # vite build
npm run check       # runs all three
```

## Connecting AI Engines (Optional)

Click the **AI** pill in the top bar to switch between **Local Engines** and **Cloud APIs (BYOK)**.

### Local Engines (Private, Zero API Cost)

| Engine | Format | Default Endpoint | Quick Launch |
| --- | --- | --- | --- |
| **Basalt** | `.basalt` (NVFP4 / MXFP8 / INT8, Blackwell-optimized) | `http://127.0.0.1:8080/v1` | `bin/basalt serve ./models/your-model.basalt --port 8080 --host 127.0.0.1` |
| **llama.cpp** | `.gguf` | `http://127.0.0.1:8080/v1` | `llama-server -m ./models/your-model.gguf --port 8080 --host 127.0.0.1 -c 8192` |
| **Ollama** | GGUF / Ollama library | `http://localhost:11434/v1` | `ollama serve` |
| **LM Studio** | GGUF / MLX | `http://localhost:1234/v1` | Enable local server in Developer tab |
| **vLLM / Custom** | OpenAI-compatible | `http://localhost:8000/v1` | Any local `/v1/chat/completions` server |

When running `npm run dev`, the built-in `/api/local-proxy` middleware can bridge loopback-only requests (`localhost`, `127.0.0.1`, `[::1]`) so local servers work even without extra CORS flags. Requests to non-loopback hosts are strictly rejected with HTTP 403.

### Cloud Account Sign-In (OAuth 2.0 + PKCE) & BYOK

No API key required for supported OAuth flows:
- **Sign in with OpenRouter (1-click PKCE)** — Acquires a user-scoped key directly in the browser with zero backend and unlocks **Claude, GPT/Codex, Gemini, and DeepSeek**.
- **Sign in with ChatGPT (OpenAI official OAuth 2.0 + PKCE)** — Authenticates against `https://auth.openai.com` with optional delegated plan usage (`chatgpt.tokens.use.direct`). Configure `VITE_OPENAI_OAUTH_CLIENT_ID` (or enter your client ID in the AI Settings drawer).
- **Claude (Anthropic) policy note** — Anthropic prohibits third-party apps from using consumer `claude.ai` subscription OAuth tokens. To keep your account safe, Code Skyline offers either 1-click Claude access via OpenRouter Sign-In or a direct Anthropic Console API key (compatible with Max-plan bundled API credits).

You can also bring your own API key for:
- **Anthropic (Claude)** — native Messages API with streaming
- **OpenAI / Codex**
- **Google Gemini** (official OpenAI-compatible endpoint)
- **DeepSeek**
- **OpenRouter**
- **Custom OpenAI-Compatible URL**

Tokens and API keys stay strictly in your browser. By default they live in **session memory only** (cleared when the tab closes); persisting to `localStorage` requires an explicit opt-in checkbox.

## Security Scanner Transparency

Code Skyline performs **comment-aware static pattern analysis** paired with optional hybrid AI review:
- **Fewer false positives:** A line-preserving comment/docstring lexer ignores patterns inside comments, allowlists trusted API hosts for standard Bearer auth, dampens noise in `examples/`/`docs/`, and attaches confidence ratings (`High` / `Med` / `Low`) with a **Hide low-confidence** toggle.
- **Install-time reachability chains:** Traces `package.json` lifecycle scripts (`preinstall`/`postinstall`), `setup.py`, and `build.rs` into referenced local scripts (and 1-hop imports), elevating risk for code that executes automatically on install.
- **Supply-chain & trust signals:** Flags committed executable binaries (`.exe`, `.dll`, `.so`, `.dylib`, `.jar`, `.msi`), direct remote URL dependencies, and typosquat candidates alongside repository coverage and license signals.
- **Hybrid AI (optional):** Use **Auto-triage** to verify actionable findings in batch, or **README vs Code** to check whether observed behaviors match what the repository claims to do.
- It never executes cloned or fetched repository code, and a low-risk score does **not** guarantee a repository is 100% safe.
- All repository snippets passed to AI models are tagged as **untrusted data**.

### GitHub API Quota Efficiency

Public repositories are fetched using just **3 REST API calls** (metadata, recursive tree, recent commits). Individual source files are downloaded from `raw.githubusercontent.com`, preserving unauthenticated rate limits.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Ctrl+K` or `/` | Open instant search palette (zero animation) |
| `1` | Switch to Skyline 3D |
| `2` | Switch to Quick Scanner |
| `X` | Toggle Architecture ↔ Security X-Ray |
| `R` | Reset 3D camera |
| `Esc` | Close active overlay / deselect building |

## Architecture

- `src/core/analyzer.ts` — Language, role, LOC, complexity, and import graph resolution.
- `src/core/securityScanner.ts` — Deterministic rule engine across 7 threat categories.
- `src/core/cityLayout.ts` — Non-overlapping binary-partition treemap city generator.
- `src/core/githubFetcher.ts` & `src/core/localFetcher.ts` — Browser-native GitHub & offline folder loaders.
- `src/core/aiAdapter.ts` & `src/core/aiStorage.ts` — Universal streaming adapter for `.basalt`, `.gguf`, local engines, and cloud BYOK APIs.
- `src/components/skyline/` — React Three Fiber 3D city scene, procedural facade textures, dependency arcs, camera controller, and HUD.
- `src/components/scanner/` — Quick Scanner report, filterable findings, AI verification, and coverage disclosure.
- `src/components/ai/` — Engine configuration drawer with launch snippets and auto-detection.

## Roadmap

- [ ] Optional Tauri desktop companion for native `git log` history and direct `.basalt` / `.gguf` file selection
- [ ] Git time-lapse scrubber (watch the skyline grow commit by commit)
- [ ] Exportable static HTML/PNG security & architecture snapshots
- [ ] Browser extension badge on GitHub repository pages

## Contributing

Contributions are welcome — especially new security scanner rules, language import parsers, and visual improvements. See [CONTRIBUTING.md](./CONTRIBUTING.md).

## License

MIT © 2026 Code Skyline Contributors
