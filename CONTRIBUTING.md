# Contributing to Cadence

Thank you for your interest in contributing to **Cadence**! Whether you are reporting a bug, proposing a feature, translating UI copy, or submitting code, this guide sets clear expectations for how we work together so your contribution can be reviewed and merged smoothly.

All participants in this project are expected to read and follow our [Code of Conduct](CODE_OF_CONDUCT.md).

---

## Table of Contents

1. [Ground Rules & Expectations](#ground-rules--expectations)
2. [Reporting Bugs & Proposing Features](#reporting-bugs--proposing-features)
3. [Local Development Setup](#local-development-setup)
4. [Project Structure & Architecture](#project-structure--architecture)
5. [Code, UI & Accessibility Style Guide](#code-ui--accessibility-style-guide)
6. [Testing & Verification](#testing--verification)
7. [Git Workflow, Versioning & Changelog](#git-workflow-versioning--changelog)
8. [Pull Request & Code Review Expectations](#pull-request--code-review-expectations)
9. [Helpful Resources](#helpful-resources)

---

## Ground Rules & Expectations

- **Be respectful and constructive:** Follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) in all issues, pull requests, commit messages, and community spaces.
- **Keep changes focused:** One logical bug fix or feature per pull request. Avoid mixing unrelated refactors, formatting sweeps, or dependency bumps into feature PRs.
- **Protect user data:** Never commit or modify files under `data/` (`data/cadence.sqlite` holds live Discord credentials, OAuth2 sessions, playlists, and guild settings). Never issue destructive `DROP TABLE` SQLite migrations; add new columns idempotently via `PRAGMA table_info(...)` + `ALTER TABLE`.
- **Keep docs and changelog in sync:** User-facing changes must update `CHANGELOG.md` and regenerate the docs changelog (`bun run sync:changelog`). Command, permission, or settings changes must also update `README.md` and `docs/`.
- **Verify locally before opening a PR:** Every PR must pass `bun run verify` (`typecheck`, `bun test`, and `vite build`) with exit code `0`.

---

## Reporting Bugs & Proposing Features

Before opening a new issue, search existing open and closed issues as well as the [Troubleshooting & FAQ](https://towermom9.github.io/Cadence/docs/reference/troubleshooting/) and [Changelog](CHANGELOG.md) to confirm your topic is not already tracked or resolved. For security vulnerabilities, **do not open a public issue** - follow [SECURITY.md](SECURITY.md) to submit a private report.

### Reporting a Bug

Use the **Bug Report** issue form (`.github/ISSUE_TEMPLATE/bug_report.yml`) and include:

1. **Affected area & Cadence version** (shown in the dashboard footer, `/help`, or `package.json`).
2. **Exact steps to reproduce** from a clean state.
3. **Expected vs actual behavior** (screenshots or short screen recordings are very helpful for desktop/mobile UI bugs).
4. **Environment details** (Docker Compose vs local Bun, OS, browser/device).
5. **Redacted logs** from **Settings -> System -> Debug Logs** (strip any bot tokens, client secrets, cookies, or personal details before posting).

### Proposing a Feature

Use the **Feature Request** issue form (`.github/ISSUE_TEMPLATE/feature_request.yml`) and clearly describe:

- **The problem or friction** you are solving, not just a single implementation detail.
- **Proposed UX / Discord command behavior** (including how it fits Cadence's 4-tier Discord RBAC and mobile/desktop layouts).
- **Alternatives or edge cases** you considered.

For large architectural changes or new subsystems, open a feature issue first to align on design before writing extensive code.

---

## Local Development Setup

### Prerequisites

- **[Bun](https://bun.sh/)** `v1.2+` (runtime, package manager, test runner, and built-in `bun:sqlite`)
- **[Docker](https://docs.docker.com/get-docker/)** & **Docker Compose v2+** (for running `lavalink`, `yt-cipher`, and `spotify-tokener`)
- A **Discord Application** with a Bot Token, OAuth2 Client ID & Secret, and **Server Members Intent** + **Message Content Intent** enabled in the [Discord Developer Portal](https://discord.com/developers/applications)

### Setup & Build Steps

1. **Fork and clone the repository:**
   ```bash
   git clone https://github.com/<your-username>/Cadence.git
   cd Cadence
   ```

2. **Install dependencies and enable the pre-commit hook:**
   ```bash
   bun install
   git config core.hooksPath .githooks
   ```

3. **Start the Lavalink audio stack in Docker:**
   ```bash
   docker compose up -d lavalink yt-cipher spotify-tokener
   ```

4. **Run the backend + Discord bot and the Vite frontend dev server:**
   ```bash
   # Terminal 1 - Backend, WebSocket hub & Discord bot on http://localhost:8000
   bun run dev

   # Terminal 2 - Vite HMR frontend on http://localhost:5173 (proxies /api and /ws to :8000)
   bun run dev:web
   ```

5. **Complete initial Discord setup:**
   Open `http://localhost:8000` (or `http://localhost:5173`) to complete the 4-step **Web Onboarding Wizard**, or copy `.env.example` to `.env` and fill in your credentials.

6. **Production frontend build:**
   ```bash
   bun run build:web
   ```

*(Windows PowerShell note)*: If `bun` or `docker` are not on your default shell `PATH`, prepend them first:
```powershell
$env:PATH = "$env:USERPROFILE\.bun\bin;C:\Program Files\Docker\Docker\resources\bin;$env:PATH"
```

---

## Project Structure & Architecture

```text
Cadence/
├── .github/
│   ├── ISSUE_TEMPLATE/         # Bug report & feature request forms
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── workflows/              # GHCR Docker builds & GitHub Pages deployment
├── .githooks/
│   └── pre-commit              # Enforces package.json version bump & runs typecheck
├── CHANGELOG.md                # Single source of truth for release history
├── CODE_OF_CONDUCT.md          # Community standards and enforcement guidelines
├── CONTRIBUTING.md             # Contributor guide (this document)
├── AGENTS.md                   # Engineering guardrails and invariants
├── LOCALIZATION.md             # Translation workflow & locale catalog guide
├── docs/                       # Static GitHub Pages documentation site
├── lavalink/                   # Self-contained Lavalink v4 Docker image & config
├── scripts/
│   └── sync-changelog-docs.ts  # Generates docs/docs/reference/changelog/index.html from CHANGELOG.md
├── server/
│   ├── index.ts                # Unified process entrypoint (HTTP, WS, Discord Bot, SQLite)
│   ├── auth.ts                 # Discord OAuth2 session & guild cache helpers
│   ├── bot.ts                  # Discord.js client, 42 global slash commands, prefix commands, request channel, VC controller, live lyrics & Wrapped
│   ├── cache.ts                # Bounded LRU/TTL cache with in-flight promise deduplication
│   ├── config.ts               # Environment & SQLite app_config overlay
│   ├── db.ts                   # bun:sqlite schema, idempotent migrations, queue snapshots, read-through settings cache & listening stats
│   ├── logger.ts               # Ring-buffer logger with automatic secret/PII redaction
│   ├── lyrics.ts               # LavaLyrics & LRCLIB synced/ELRC lyrics fetcher
│   ├── music.ts                # LavalinkManager wrapper, timeline queue, session restore, guardrails, fair queue, vote-skip, autoplay moods, filters
│   ├── setup.ts                # 4-step web onboarding wizard API routes (/api/setup/*)
│   ├── web.ts                  # Hono REST endpoints, compression, caching, Wrapped PNG API & SPA fallback
│   ├── wrapped.ts              # Zero-dependency PNG card renderer for Personal & Server Wrapped stats
│   └── ws.ts                   # Real-time WebSocket hub (/ws) & lightweight positionSync
├── shared/
│   ├── artists.ts              # Multi-artist collaboration parser & "- Topic" cleaner
│   ├── i18n/                   # Localization catalogs (en, es, ja, id, de, fr)
│   ├── queue.ts                # Shared manual queue timeline collection helpers
│   ├── types.ts                # Shared DTOs & WebSocket contracts
│   └── volume.ts               # Perceptual volume curve (x^1.6)
├── tests/                      # Isolated bun test unit & mocked Discord suites
└── web/                        # React 19 + Tailwind CSS v4 + Vite 8 frontend
```

### Core Architectural Guardrails

- **Timeline Queue & Autoplay Separation:** Queue sections are strictly ordered as `previous` -> `current` -> `manualQueue` -> `autoplayQueue`. Never allow dragging tracks across the Autoplay boundary, keep Queue Loop ignoring Autoplay tracks, and use `collectSaveableQueueTracks()` (`shared/queue.ts`) when saving the queue so previous + current + upcoming manual tracks are saved without Autoplay or live streams.
- **4-Tier Cascading Discord RBAC:** Tier 1 User (`accessRoleIds`), Tier 2 DJ (`djRoleId` or alone in VC), Tier 3 Admin (`adminRoleIds` / `ManageGuild` / `Administrator`), Tier 4 Server Owner & Bot Owner. Never reintroduce DM OTP flows.
- **Global Slash Commands Only:** Keep all 42 commands synced globally via `CadenceBot.buildSlashCommandDefinitions()` with explicit Guild contexts/integration types, and never register duplicate guild-scoped copies.
- **Consistent Discord Embeds & Reply Cleanup:** All user-facing Discord bot messages (slash replies, prefix replies, button/menu confirmations, errors, and status notices) must be rendered with `EmbedBuilder` (via `buildBotEmbed()` or a dedicated embed builder) instead of raw plain text, and all non-controller public messages (including interactive menus like `/related`) must be tracked with `editAndTrackReply()` / `trackBotReply()` so old replies are cleaned up automatically.
- **Perceptual Volume & Resilient Audio:** Always convert UI volume (`0-100%`) via `uiVolumeToLavalink()` (`shared/volume.ts`), keep `WEB` and `ANDROID_VR` ahead of `IOS` in `lavalink/application.yml`, and preserve lightweight `positionSync` WebSocket heartbeats.

---

## Code, UI & Accessibility Style Guide

- **TypeScript Strictness:** Keep both `tsconfig.server.json` and `tsconfig.web.json` error-free (`bun run typecheck`). Reuse shared helpers in `shared/` and `web/src/utils/` before creating new utilities.
- **No Literal Em-Dashes:** Do not use literal em-dashes (`\u2014`) in UI copy, Discord embeds, comments, or documentation; use standard hyphens (`-`).
- **Theme Tokens & Surfaces:** Style interactive accents with CSS custom properties (`--cadence-accent`, `--cadence-accent-fg`) so all 9 presets, custom hex swatches, and `amoled` / `dark` / `elevated` surfaces stay WCAG contrast-checked.
- **Accessibility (Material 3 + WCAG 2.2):** Preserve keyboard focus indicators (`:focus-visible`), semantic landmarks (`.skip-link` to `#main-content`), ARIA live announcements, `>= 44x44px` touch targets under `data-touch="large"`, High Contrast (`data-contrast="high"`), Reduced Motion (`data-motion="reduced"`), and `90%-130%` text scaling. Use `<NumericSlider />` for settings sliders.
- **Localization ([LOCALIZATION.md](LOCALIZATION.md)):** Keep all locales in `shared/i18n/locales/` (`en`, `es`, `ja`, `id`, `de`, `fr`) synchronized with English keys (verified by `tests/i18n.test.ts`). Do not expose technical numeronyms (`i18n`, `l10n`) or `BCP 47` badges in user-facing copy.
- **Code Splitting & Performance:** Lazy-load secondary screens/modals in `web/src/App.tsx` and keep hot list components memoized.

---

## Testing & Verification

Run the full verification pipeline before every commit or pull request:

```bash
bun run verify
```

This runs all three mandatory checks and must exit with code `0`:

| Command | What it verifies |
|---------|------------------|
| `bun run typecheck` | TypeScript strict checking for both `server/` (`tsconfig.server.json`) and `web/` (`tsconfig.web.json`) |
| `bun test` | All unit, SQLite, Discord slash-command/RBAC, queue, cache, theme, localization, mobile-sheet, and changelog-sync tests |
| `bun run build:web` | Production Vite 8 / Rolldown bundle build (zero chunk warnings or missing imports) |
| `bun run sync:changelog` | Regenerates `docs/docs/reference/changelog/index.html` from `CHANGELOG.md` |

### SQLite Test Isolation Rule

**Never** run tests against `data/cadence.sqlite`. Any test that instantiates `CadenceDatabase` must point `process.env.DATA_DIR` to a temporary directory before importing `server/db.ts`, and delete that temp directory on exit:

```ts
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDir = mkdtempSync(join(tmpdir(), "cadence-test-"));
process.env.DATA_DIR = tempDir;
const { CadenceDatabase } = await import("../server/db");
```

---

## Git Workflow, Versioning & Changelog

### Branching Convention

Create a descriptive branch from the latest `main` for every change:

- `feat/<short-topic>` - New features or Discord commands (e.g. `feat/related-command`)
- `fix/<short-topic>` - Bug fixes (e.g. `fix/queue-save-history`)
- `perf/<short-topic>` - Performance improvements (e.g. `perf/ws-position-sync`)
- `docs/<short-topic>` - Documentation or localization updates (e.g. `docs/contributing-guide`)

### Versioning & Commit Formatting

1. **Bump `"version"` in `package.json` on every commit/release** (enforced by `.githooks/pre-commit`).
2. **Format commits clearly:**
   ```text
   v0.2.15: short imperative summary of changes
   ```
   Keep the subject line concise, imperative, and focused on *what* changed and *why*.

### Changelog Single Source of Truth

`CHANGELOG.md` is the **single source of truth** for Cadence's release history:

1. Add a new `## [x.y.z] - YYYY-MM-DD` section at the top of `CHANGELOG.md` describing user-facing fixes, features, and improvements.
2. Run:
   ```bash
   bun run sync:changelog
   ```
   This regenerates `docs/docs/reference/changelog/index.html` directly from `CHANGELOG.md`.
3. Never hand-edit `docs/docs/reference/changelog/index.html` directly - `tests/changelog.test.ts` automatically verifies that `CHANGELOG.md` matches the current `package.json` version and that `docs/docs/reference/changelog/index.html` stays strictly in sync with `CHANGELOG.md`.

---

## Pull Request & Code Review Expectations

### Opening a Well-Formed Pull Request

1. Rebase or merge the latest `main` into your branch to avoid conflicts.
2. Fill out the entire [Pull Request template](.github/PULL_REQUEST_TEMPLATE.md), including `Closes #<issue>` when applicable.
3. Attach **before/after screenshots or short screen recordings** for any desktop or mobile UI change.
4. Keep diffs clean and minimal - double-check `git status` and `git diff --stat` to ensure no `data/` files or stray edits are staged.
5. Confirm `bun run verify` passes locally with exit code `0`.

### What to Expect During Review

- Maintainers review PRs for correctness, edge cases (especially mobile touch ergonomics, Lavalink async events, and 4-tier RBAC), test coverage, and adherence to [AGENTS.md](AGENTS.md).
- Feedback is meant to be collaborative and direct - please respond to review comments, push follow-up commits cleanly, and re-run `bun run verify` after addressing feedback.
- Small, well-tested PRs with clear descriptions and screenshots get reviewed and merged fastest.

---

## Helpful Resources

- [Code of Conduct](CODE_OF_CONDUCT.md) - Community behavior standards and reporting process
- [Security Policy](SECURITY.md) - Private vulnerability reporting, built-in controls, and self-hosting hardening checklist
- [Changelog](CHANGELOG.md) - Full release history (`v0.0.0` through latest)
- [Agent & Engineering Guardrails](AGENTS.md) - Technical invariants and regression checklist
- [Localization Guide](LOCALIZATION.md) - Adding or updating dashboard translations
- [Cadence Documentation Site](https://towermom9.github.io/Cadence/) - User guides, commands, and troubleshooting FAQ
