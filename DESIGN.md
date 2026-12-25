# Cadence Design System

Cadence unifies a Discord music bot, a real-time React 19 web dashboard, a local loopback Manager console, and a native Tauri v2 desktop wrapper around one visual language. This document defines the tokens, layouts, interactive patterns, accessibility rules, and mobile popup standards across **Desktop**, **Web**, and **Mobile**.

Read this file before changing UI components, CSS tokens, desktop shell styles, or mobile gestures.

---

## 1. Brand & Design Principles

### Visual Direction
- **Dark-first spatial model:** Inspired by YouTube Music's low-glare dark canvas, persistent playback chrome, and high-contrast artwork focus. Album art supplies color energy while navigation and controls stay quiet.
- **Material 3 adaptive clarity:** Clear visual hierarchy, pill actions for primary decisions, rounded container cards (`rounded-xl` / `rounded-2xl`), single-axis borders (`border-white/10`), and comfortable touch spacing on compact screens.
- **Single-process visual consistency:** The React web dashboard (`web/`), the local Cadence Manager (`windows/manager-ui.ts`), and the native desktop splash screen (`desktop/splash/index.html`) share the same `#030303` base canvas, `#ff0033` default accent, and radial top glow.

### Dual-Layer Brand Mark & Dynamic Favicon
The Cadence mark is rendered from two monochrome alpha masks so it recolors instantaneously with any preset or custom hex accent (`web/src/components/CadenceBrand.tsx`, `windows/manager-ui.ts`):

| Asset | Purpose | Fill Token |
|-------|---------|------------|
| `/brand/icon-accent-mask.png` | Outer circular emblem | `--cadence-accent` |
| `/brand/icon-inner-mask.png` | Inner `C` + play triangle cutout | `--cadence-accent-fg` |
| `/brand/banner-accent-mask.png` | Horizontal wordmark outer accent layer (`1024x361`) | `--cadence-accent` |
| `/brand/banner-inner-mask.png` | Horizontal wordmark inner cutout | `--cadence-accent-fg` |
| `/brand/banner-text-mask.png` | Horizontal wordmark typography | `#ffffff` |

`updateDynamicFavicon(accentHex, fgHex)` in `web/src/utils/theme.ts` composites both icon masks onto an offscreen `64x64` `<canvas>` using `source-in` masking and updates `<link rel="icon">` as a PNG data URL whenever the resolved accent or foreground changes (falling back to static `/favicon.png` on error).

### Copy & Tone Hygiene
- **Standard hyphens only:** Never use literal em-dashes (`\u2014`) in UI copy, bot messages, code comments, or documentation. Use standard hyphens (`-`).
- **Plain, user-facing language:** Describe features in terms listeners understand (for example, "Language & Region" instead of internal engineering abbreviations or standards jargon). Keep technical references strictly in source paths and developer docs.
- **Actionable labels:** Prefer short verb-led labels (`Play now`, `Play next`, `Add to queue`, `Reset`, `Clear all`) and concise helper text under settings controls.

---

## 2. Design Tokens

Core tokens live in `web/src/index.css` and are updated at runtime on `:root` by `applyThemePreferences` and `previewCustomColors` in `web/src/utils/theme.ts`.

### CSS Custom Properties

| Token | Default (`dark`) | Purpose |
|-------|------------------|---------|
| `--cadence-accent` | `#ff0033` | Primary brand color, active tabs, sliders, focus rings, skip link, emblem outer mask |
| `--cadence-accent-fg` | `#ffffff` | High-contrast foreground rendered on `--cadence-accent` fills |
| `--cadence-accent-rgb` | `255, 0, 51` | RGB triplet used inside `rgba()` for ambient glow and scrollbar hover states |
| `--cadence-bg` | `#030303` | Root application canvas and scrollbar track |
| `--cadence-surface` | `#0f0f0f` | Elevated panel and drawer background |
| `--cadence-card` | `#181818` | Artwork placeholders, track cards, and elevated containers |
| `--cadence-player` | `#212121` | Persistent bottom `PlayerBar`, popovers, and mobile popup sheets |
| `--cadence-border` | `rgba(255, 255, 255, 0.1)` | Hairline structural dividers and card outlines |

`:root` declares `color-scheme: dark;` so native controls, scrollbars, and inputs adopt dark styling without polyfills.

### Accent Presets (`THEME_ACCENTS`)

Defined in `web/src/utils/theme.ts` and persisted in `user_preferences.themeAccent`:

| `id` | `name` | `hex` | `fg` | `rgb` |
|------|--------|-------|------|-------|
| `red` | Crimson Red | `#ff0033` | `#ffffff` | `255, 0, 51` |
| `rose` | Rose Pink | `#f43f5e` | `#ffffff` | `244, 63, 94` |
| `violet` | Violet | `#8b5cf6` | `#ffffff` | `139, 92, 246` |
| `indigo` | Indigo | `#6366f1` | `#ffffff` | `99, 102, 241` |
| `blue` | Sky Blue | `#3ea6ff` | `#000000` | `62, 166, 255` |
| `cyan` | Cyan | `#06b6d4` | `#000000` | `6, 182, 212` |
| `emerald` | Emerald | `#10b981` | `#000000` | `16, 185, 129` |
| `amber` | Amber Gold | `#f59e0b` | `#000000` | `245, 158, 11` |
| `monochrome` | Monochrome | `#ffffff` | `#000000` | `255, 255, 255` |

### Background Modes (`BACKGROUND_MODES`) & Custom Hex Overrides

Applied via `:root[data-bg="<mode>"]`:

| `id` | Name | `--cadence-bg` | `--cadence-surface` | `--cadence-card` | `--cadence-player` | `--cadence-border` |
|------|------|----------------|---------------------|------------------|--------------------|--------------------|
| `amoled` | AMOLED Black | `#000000` | `#000000` | `#000000` | `#000000` | `rgba(255, 255, 255, 0.14)` |
| `dark` | YouTube Dark | `#030303` | `#0f0f0f` | `#181818` | `#212121` | `rgba(255, 255, 255, 0.1)` |
| `elevated` | Soft Slate | `#0b0b0f` | `#121218` | `#1b1b24` | `#23232e` | `rgba(255, 255, 255, 0.1)` |

- **AMOLED overrides:** When `data-bg="amoled"`, common Tailwind dark utility classes (`.bg-[#030303]`, `.bg-[#0f0f0f]`, `.bg-[#121212]`, `.bg-[#141414]`, `.bg-[#181818]`, `.bg-[#212121]`, `.bg-[#0b0b0b]`, `.bg-[#09090b]`, `.bg-[#111116]`, `.bg-[#14141b]`, `.mobile-queue-sheet`, `.mobile-np-mini-bar-bg`) are overridden to `#000000`, and translucent overlays shift to `rgba(0, 0, 0, 0.92)` / `0.94`.
- **Custom hex overrides:** Users can supply `customAccentHex`, `customBgHex`, and `customSurfaceHex`. `applyThemePreferences` and `previewCustomColors` validate hex values with `normalizeHexColor` and set:
  - `data-custom-bg="on"` + `--cadence-bg` (overrides `.bg-[#030303]`).
  - `data-custom-surface="on"` + `--cadence-surface` and `--cadence-card` (overrides `.bg-[#0b0b0b]`, `.bg-[#0f0f0f]`, `.bg-[#121212]`, `.bg-[#141414]`, `.bg-[#181818]`, `.bg-[#212121]`).
  - During live color-wheel drags, call `previewCustomColors(...)` first and commit via debounced `onUpdatePreferences`.
- **Contrast helpers (`web/src/utils/theme.ts`):**
  - `getContrastRatio(hexA, hexB)` computes the WCAG relative luminance contrast ratio rounded to 2 decimals.
  - `pickContrastingFg(bgHex)` returns `#000000` when `getRelativeLuminance(bgHex) > 0.36`, otherwise `#ffffff`.

### Ambient Radial Glow (`.ytm-ambient`)
Controlled via `:root[data-ambience="on|off"]`:
- **On:** Dual radial glow blending `--cadence-accent-rgb` (`0.22` alpha, top-left ellipse `65% 40% at 30% -5%`) and secondary violet (`rgba(124, 58, 237, 0.12)`, top-right ellipse `50% 35% at 80% -10%`) over `--cadence-bg`.
- **Off:** Solid `var(--cadence-bg)`.
- In `NowPlayingView`, artwork ambience uses a blurred full-bleed `TrackArtwork` layer (`opacity-25 blur-3xl` on desktop; `scale-[6] blur-xl opacity-30 [contain:strict]` on mobile).

### Typography
- **Web font stack:** `Roboto, Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`.
- **Desktop shell / Manager font stack:** `"Segoe UI", system-ui, -apple-system, sans-serif`; logs and metadata values use `ui-monospace, Consolas, monospace`.
- **Numeric alignment:** Use `tabular-nums` for timestamps, durations, slider readouts, queue indices, and leaderboard counts so live updates never cause horizontal jitter.
- **Root font scaling:** `applyThemePreferences` clamps `textScale` to `90%-130%` and sets `document.documentElement.style.fontSize` to `(16 * scale) / 100` px so all `rem`-based spacing and typography scale proportionally.

### Radii, Spacing & Motion
- **Radii:**
  - `rounded-full` - Pills, filter chips, icon buttons, avatars, progress/range thumbs, toggle switches, version badges.
  - `rounded-2xl` - Primary hero artwork, desktop cards, splash card, mobile bottom popup sheets (`MobilePopupSheet`, `ContextMenu` mobile sheet), `NowPlayingView` sliding sheet top corners.
  - `rounded-xl` - Desktop popovers, Manager metadata tiles, modal cards, toolbar panels.
  - `rounded-lg` - Desktop `ContextMenu`, compact rows, inline inputs.
- **Spacing rhythm:** `16px` (`px-4`) horizontal padding on mobile `<main>`, `32px` (`lg:px-8`) on desktop `<main>`. Controls use `gap-2` (`8px`) to `gap-3` (`12px`); major sections use `space-y-6` (`24px`).
- **Motion curves:**
  - Primary sheet and view transitions: `cubic-bezier(0.2, 0.9, 0.25, 1)`.
  - `.animate-sheet-in`: runs `@keyframes cadence-sheet-in` (`translate3d(0, 100%, 0)` / `opacity: 0.9` to `translate3d(0, 0, 0)` / `opacity: 1`) over `200ms`.
  - `.animate-popover-in`: runs `@keyframes cadence-popover-in` (`translate3d(0, 6px, 0) scale(0.97)` to `translate3d(0, 0, 0) scale(1)`) over `150ms` for desktop popovers (`TopBar`, `PlayerBar`, `NowPlayingView`, `LibraryView`, `ContextMenu`).
  - `.animate-toast-in`: runs `@keyframes cadence-toast-in` (`translate3d(0, 12px, 0) scale(0.98)` to `translate3d(0, 0, 0) scale(1)`) over `180ms` for `ToastStack` snackbars.
  - `.animate-modal-in`: runs `@keyframes cadence-modal-in` (`translate3d(0, 8px, 0) scale(0.96)` to `translate3d(0, 0, 0) scale(1)`) over `180ms` for centered desktop/web modals (`KeyboardShortcutsModal`, `SaveToPlaylistModal`).
  - Mobile `NowPlayingView` open/close slide: `duration-[220ms] ease-[cubic-bezier(0.2,0.9,0.25,1)]`.
  - Desktop hover / color transitions: `120ms-200ms ease`.
  - Mobile sheet snap duration: velocity-scaled between `140ms` and `210ms` (`computeSnapDurationMs`).
  - Reduced motion (`data-motion="reduced"`): collapses all animation and transition durations to `0.001ms` and disables smooth scrolling.

### Z-Index & Native Top-Layer Hierarchy

| Layer | Component / Element | Class / Mechanism |
|-------|---------------------|-------------------|
| Base | `<main id="main-content">` scrollable dashboard views | Normal document flow |
| `z-10` | Desktop `NowPlayingView` right sidebar | `lg:z-10` |
| `z-20` | Desktop `NowPlayingView` overlay inside main shell; mobile top bar; queue drag drop-line indicators | `lg:z-20` / `z-20` |
| `z-[25]` | Mobile `NowPlayingView` hero artwork & controls wrapper | `z-25` |
| `z-30` | Sticky `TopBar`, desktop `TopBar` popovers, desktop `LibraryView` sort dropdown, mobile sliding queue sheet (`mobile-queue-sheet`) | `z-30` / `max-lg:z-30` |
| `z-[35]` | Mobile `NowPlayingView` collapsed fullscreen mini-bar (`mobile-np-mini-bar`) | `z-[35]` |
| `z-40` | Persistent bottom `PlayerBar`, `TopBar` search dropdown, desktop Audio Effects popover | `z-40` |
| `z-[45]` | Mobile fullscreen `NowPlayingView` root container (`App.tsx`) | `fixed inset-0 z-[45]` |
| `z-50` | Desktop `ContextMenu`, `PlayerBar` popovers, `KeyboardShortcutsModal`, `SaveToPlaylistModal`, `ToastStack` | `z-50` |
| `z-100` | Accessibility `.skip-link` (visible on focus) | `z-index: 100` |
| Top Layer | `MobilePopupSheet` native `<dialog>` via `showModal()` | Browser modal top layer (always above all `z-index` stacks) |

---

## 3. Desktop Design System

### Native Tauri v2 Desktop Shell & Splash
Configured in `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/src/main.rs`, and `desktop/splash/index.html`.

- **Window chrome & dimensions:**
  - Title: `Cadence Manager`, identifier `dev.cadence.manager`.
  - Default size: `1240 x 820`, minimum size: `920 x 620`.
  - Centered on launch, `visible: false` until ready, `#030303` native window background color to prevent white flash.
  - Version string stays synced across `package.json`, `desktop/src-tauri/tauri.conf.json`, and `desktop/src-tauri/Cargo.toml` (verified by `tests/windows-manager.test.ts`).
- **System tray & close-to-tray:** Closing the window minimizes to the native system tray with quick actions (show window, open data folder, check for updates, quit) so local audio and dashboard services keep running.
- **Splash screen (`desktop/splash/index.html`):**
  - Full-viewport centered flex canvas with radial accent glow (`rgba(255, 0, 51, 0.16)`) over `#030303`.
  - Elevated glass card (`.box`): `min-width: 280px`, `padding: 36px 44px`, `border-radius: 20px`, vertical gradient `rgba(24,24,27,0.88)` to `rgba(12,12,14,0.92)`, `1px solid rgba(255,255,255,0.09)`, deep ambient shadow + subtle red outer ring.
  - Accent spinner (`.spinner`): `36x36px` circle, `3px` track, `#ff0033` top arc, `0.8s linear infinite`.
  - Status typography (`16px` semibold title, `12px` `#a1a1aa` subtitle) and rounded pill version badge (`.version`, `11px`, `rgba(255,255,255,0.06)` fill).

### Local Cadence Manager (`windows/manager-ui.ts`)
Bound strictly to loopback `127.0.0.1:8787` for portable desktop distributions.

- **Palette tokens:** `--bg: #030303`, `--surface: #121212`, `--surface-2: #1a1a1a`, `--border: rgba(255,255,255,0.1)`, `--text: #f4f4f5`, `--muted: #a1a1aa`, `--accent: #ff0033`, `--accent-hover: #ff2450`, `--green: #34d399`, `--amber: #fbbf24`, `--red: #f87171`.
- **Responsive layout:** Centered `.wrap` (`max-width: 1200px`), `.grid-3` service cards (`repeat(auto-fit, minmax(260px, 1fr))`), `.grid-2` config panels (`minmax(320px, 1fr)`), 2-column `.meta-grid` tiles with uppercase `10px` labels and monospace values.
- **Status indicators (`.dot`):** `7px` circular indicator:
  - `.running`: `#34d399` with `0 0 8px rgba(52, 211, 153, 0.6)` glow.
  - `.starting`: `#fbbf24`.
  - `.error`: `#f87171`.
- **Pill button variants:** Rounded `999px` buttons (`7px 13px`, `12px` semibold):
  - Default secondary (`--surface-2`, hairline border).
  - `.primary` (`--accent` fill, white text).
  - `.white` (`#ffffff` fill, `#09090b` text for high-emphasis launch actions).
  - `.danger` (`rgba(248,113,113,0.08)` fill, `#fecaca` text, red border).
- **Update & alert banners:** Rounded `14px` `.banner` cards (amber for warnings/setup prompts; emerald `.banner.update` for available updates with `.badge.update-pill` trigger and `.progress-track`/`.progress-fill` bar).
- **Redacted live log console:** `.console-box` (`height: 310px`, `#070708` background, `11.5px` monospace). Source tags color-coded: `.cadence` (`#60a5fa`), `.lavalink` (`#c084fc`), `.manager` (`#34d399`); warning lines `#fde68a`, error lines `#fca5a5`. Secrets, tokens, webhooks, emails, and external IPs are redacted server-side before display.

### Desktop Web Viewport (`>= 1024px`)
- **Left `Sidebar` (`w-60` / `240px`):** Fixed rail with brand header (`h-16`), primary navigation (`Home`, `Explore`, `Library`, `Settings`), quick playlist list, and pinned items.
- **Sticky `TopBar` (`h-16` / `64px`):** Instant search bar with autofill dropdown (`z-40`), provider selector, live listener avatars popover, server/cast switcher popover, and user profile menu popover (all anchored top-right on `>= 1024px`).
- **Persistent bottom `PlayerBar` (`bg-[#212121]`, `z-40`):** Full-width slim scrub bar (`3px` idle -> `5px` hover with revealable `12px` accent thumb), playback controls with tactile `active:scale-95` feedback and active Repeat/Shuffle accent indicators, rotating `ChevronUp` drawer toggle, artwork + track info with visible `MoreVertical` overflow trigger, perceptual volume slider (`uiVolumeToLavalink` curve `x^1.6`, throttled at `150ms` during drags), and anchored bottom-right `.animate-popover-in` popovers (`Sleep Timer`, `Audio Effects`, `z-50`).
- **12-column `NowPlayingView` (`lg:grid-cols-12 lg:gap-10`):**
  - Left `7` columns: Centered square hero artwork (`aspect-square w-full max-w-[460px] rounded-2xl shadow-2xl ring-1 ring-white/10`) with `fetchpriority="high"` / `loading="eager"`, hover/paused play-pause overlay, and optional floating rewind/forward seek buttons (`5-30s`).
  - Right `5` columns (`lg:col-span-5`): Tabbed panel for **Up Next** (timeline queue), **Lyrics** (synced ELRC/LRC), and **Related** (mood/seed suggestions).
- **Anchored desktop overlays:**
  - `Audio Effects` popover (`w-[320px]`, anchored below trigger, `z-40` in `NowPlayingView`, `z-50` in `PlayerBar`).
  - `Sleep Timer`, `LibraryView` sort dropdown (`left-0 sm:left-auto sm:right-0`), and `TopBar` menus (`Listeners`, `Server/Cast`, `User`).
  - `ContextMenu`: Right-click cursor-clamped menu (`w-64 rounded-lg border border-white/10 bg-[#212121] shadow-2xl`, `z-50`) constrained to `max-h-[calc(100vh-16px)]`.
  - `KeyboardShortcutsModal`: Centered backdrop modal (`z-50`) triggered by `?` / `Shift + /`, hidden on phone viewports via `useShowKeyboardShortcuts()`.

---

## 4. Web Design System (Responsive Dashboard & Discord Activity)

### Breakpoints Table

| Viewport | Width | Navigation & Shell | Now Playing & Menus |
|----------|-------|--------------------|---------------------|
| Phone | `< 640px` | YTM Mobile `TopBar` (`h-14`, zero hamburger/sidebar drawer), edge-to-edge horizontal snap carousels (`-mx-4 px-4`), auto-hiding swipeable mini-player, 3-tab bottom nav (`Home`, `Explore`, `Library`) | Fullscreen overlay (`z-[45]`), 3-state GPU sheet, **mandatory `MobilePopupSheet`** for all popups/sorts/menus |
| Tablet / Compact | `640px - 1023px` | YTM Mobile `TopBar` (`h-14`, zero hamburger/sidebar drawer), 3-tab bottom nav (`Home`, `Explore`, `Library`) with safe-area padding; desktop grids on `>= sm` | Fullscreen overlay (`z-[45]`), 3-state GPU sheet, `MobilePopupSheet` for `TopBar` Cast/Account menus, `ContextMenu`, and `LibraryView` sort sheet |
| Desktop | `>= 1024px` (`lg`) | Fixed `240px` `Sidebar`, `64px` `TopBar`, persistent bottom `PlayerBar` | 12-column grid (`lg:z-20`), anchored popovers, cursor-clamped `ContextMenu` |
| Wide Desktop | `>= 1280px` (`xl`) | Centered `max-w-7xl` inner content container with generous breathing room | Same 12-column grid capped at `max-w-7xl` with `max-w-[460px]` square artwork |

### Strict Horizontal Overflow Containment
Every dashboard view must prevent horizontal page scroll at `320px-390px` phone widths:
- `html, body, #root` apply `width: 100%; max-width: 100%; overflow-x: clip; -webkit-text-size-adjust: 100%; text-size-adjust: 100%;` and mobile (`< 1024px`) inputs/selects/textareas enforce `font-size: 16px` to prevent iOS Safari auto-zoom.
- `<main id="main-content">` uses `min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-6 lg:px-8`.
- Inner content wrapper uses `mx-auto flex min-h-full w-full min-w-0 max-w-7xl flex-col`.
- View roots and flex toolbars always include `min-w-0` (`w-full min-w-0`).
- Text inputs inside flex rows/forms use `min-w-0 flex-1` (optionally `sm:w-52 sm:flex-none` on larger screens).
- Horizontal pill/tab strips use `no-scrollbar flex max-w-full items-center gap-2 overflow-x-auto pb-0.5`, and every child pill/button uses `shrink-0 whitespace-nowrap`.
- Below-the-fold track lists apply `.cv-row` (`content-visibility: auto; contain-intrinsic-size: auto 56px`) or `.cadence-deferred-row` to preserve smooth scroll height on large playlists and history pages.

### Core UI Patterns
- **2x2 Playlist Artwork Collages (`PlaylistArtwork.tsx`):** Liked Songs uses a diagonal purple-to-pink gradient (`#6e56cf` -> `#b84fce` -> `#f45c9b`) with a filled thumbs-up icon. Playlists with 4+ distinct artwork keys render a `grid-cols-2 grid-rows-2` collage; 1-3 tracks render the first artwork; empty playlists render a dark zinc gradient with a `Disc3` icon.
- **4-Section Queue Timeline (`NowPlayingView.tsx`):** Strictly ordered as:
  1. `previous` - Unlimited played history above the active track.
  2. `current` - Active track (draggable without interrupting playback; shifting passed-over items between `previous` and `tracks`).
  3. `manual` - User-queued tracks in `player.queue.tracks`.
  4. `autoplay` - Suggested tracks (`userData.isAutoplay === 1`).
  - **Drag isolation invariant:** Never permit dragging `previous`, `current`, or `manual` tracks into `autoplay`, or dragging `autoplay` tracks into `previous`/`current`/`manual`.
- **Synced & ELRC Lyrics:** Fetches via LavaLyrics and LRCLIB, strips word-level timing tags cleanly, highlights the active line, supports click-any-line-to-seek, and auto-pauses auto-scroll when the user manually scrolls.
- **Auto-Saving Settings (`SettingsView.tsx`):**
  - No manual "Save Changes" button. Server toggles and role pills commit immediately via `commitServerPatch` (`silent: true`); sliders and text inputs debounce at `350ms`.
  - Organized with quick-jump anchor pills (`#settings-server-*`, `#settings-system-*`), `<NumericSlider />` controls (typeable inline numeric inputs on every slider), and semantic `<details>`/`<summary>` accordions for secondary sections (custom hex colors, package dependencies).
  - Empty VC Auto-Pause strictly resides under **Settings -> Server**, never in personal Playback preferences.
- **4-Step Onboarding Wizard (`OnboardingWizard.tsx`):** Guided first-launch flow (System Check -> Discord Credentials & Intents -> Lavalink / Audio Providers -> Theme & Launch). Step 1 includes a collapsible `<details>` migration panel allowing full-backup `.json` import (`POST /api/setup/import`) with preview counts and optional credential restore.
- **Discord Activity Embedded Iframe:** When `DISCORD_ACTIVITY_ENABLED=true`, `web/src/utils/discordActivity.ts` lazily loads `@discord/embedded-app-sdk` only inside Discord's embedded iframe context (`/.proxy` auth + Bearer/WS token flow), keeping normal web bundles lean and maintaining a compact layout suitable for Discord voice-channel panels.

---

## 5. Mobile Design System (`< 640px` & `< 1024px` Touch UX)

### YouTube Music Mobile App Shell (`< 1024px`)
- **Zero mobile sidebar drawer and zero hamburger menu:** On viewports below `1024px` (`< lg`), there is no hamburger trigger and no slide-over `Sidebar` drawer. The left `Sidebar` renders strictly on desktop (`>= 1024px`).
- **Borderless Ambient Mobile Top Bar (`< 1024px`, `h-14`):**
  - Uses a translucent vertical gradient (`bg-gradient-to-b`) over `.ytm-ambient` without a hard bottom border on mobile so artwork and ambient glow bleed cleanly behind the header.
  - Left: `CadenceBanner` logo (taps Home); on active search results (`activeView === "search"` with query), switches to a Back arrow plus a tappable query pill to reopen search.
  - Right icon trio: **Search** icon (opens fullscreen search overlay with source filter chips, recent searches, live suggestions, and instant playable songs), **Cast/Server** button (opens combined active listeners + server switcher + invites `MobilePopupSheet`), and **User Avatar** (opens YTM-style Account `MobilePopupSheet` with History, Wrapped, Settings, and Sign out).
- **Desktop-only `AppFooter` (`hidden lg:block`):** The dashboard footer (`AppFooter.tsx`) renders strictly on desktop viewports (`>= 1024px`), keeping mobile views focused on shelves, playback controls, and bottom navigation.
- **YTM Mobile 3-Tab Bottom Navigation (`< 1024px`):** **Home · Explore · Library** (highlights `Library` on `playlist` views; Settings lives inside the Profile Avatar sheet; seamless `#212121` surface that shifts to `#000000` in AMOLED mode).
- **Tactile Swipeable Mobile Mini-Player (`< lg`):** Auto-hides when idle (`!track && !isConnected`) while remaining visible on desktop (`>= lg`); aligned with the `< lg` breakpoint so tablets never stack desktop and mobile bars. Follows horizontal touch drag via `swipeOffsetX` for swipe left/right to skip/previous and supports vertical swipe up to expand fullscreen Now Playing.
- **YTM Mobile Screens & Carousels (`< sm`):** Edge-to-edge horizontal snap carousels (`-mx-4 px-4 overflow-x-auto no-scrollbar snap-x snap-mandatory`) preserve desktop grids on `>= sm` / `>= lg`:
  - **Home screen:** **Speed Dial** 3x3 square grid (`grid-cols-3`) with bottom dark gradient scrims for quick-access favorites and recent picks, plus a **Quick Picks** 4-row horizontal snap-paged track shelf (`grid-rows-4 grid-flow-col`) with a `Play all` action.
  - **Explore screen:** Compact source pills, a 4-row **Trending** horizontal snap shelf with `Play all`, and a 3-row scrolling **Moods & Genres** grid of colored-left-stripe tiles.
  - **Library screen:** Default **List view** (`56x56` rows) with a persisted List/Grid toggle (`cadence:libraryViewMode`), edge-to-edge filter chips, and a floating **`+ New`** pill FAB opening a `MobilePopupSheet` for creating or importing playlists.
  - **Playlist screen:** Centered mobile Playlist hero header (artwork, title, metadata, and actions).
  - **Now Playing header:** Centered `PLAYING FROM` / `#channel` context header inside the mobile fullscreen overlay.
- **Safe-area & touch polish:** Scrollable pill strips use `.no-scrollbar overflow-x-auto` with `shrink-0 whitespace-nowrap`. Safe-area bottom padding via `.pb-safe` (`padding-bottom: env(safe-area-inset-bottom)`) and `env(safe-area-inset-bottom)` margins on floating sheets clear OS home indicators. Touch images suppress callout menus on coarse pointers (`@media (pointer: coarse) { img { -webkit-touch-callout: none; } }`).

### 3-State GPU Now Playing Sheet (`web/src/utils/mobileSheet.ts`)
When Now Playing is open on `< 1024px`, the queue/lyrics/related sheet transitions smoothly on the GPU across three states:

| State | Y Position / Constant | Visual Behavior |
|-------|-----------------------|-----------------|
| `collapsed` | `collapsedY = rootHeight - 64` (`MOBILE_SHEET_PEEK_H = 64`) | Compact peek bar showing grab handle (`py-1.5`), tabs (`py-2`), and Audio Effects sliders button cleanly centered; full square artwork centered above controls |
| `half` | `halfY` (`~50%` viewport height, clamped to `292-440px` or `340-440px` when volume slider is open) | Artwork expands edge-to-edge (oversized by `MOBILE_ART_BASE_RADIUS = 20` on all sides so rounded corners stay off-screen); title drops `44px`; mood/action pills fade out |
| `full` | `fullY = 68` (`MOBILE_SHEET_FULL_Y = 68`) | Sheet covers viewport below a `68px` mini-bar (`z-[35]`); hero artwork scales down to a `44x44px` thumbnail at `(16, 12)` and cross-fades cleanly into the mini-bar (`handoff` between `pFull = 0.78-1.0`) |

- **Velocity snap thresholds (`resolveMobileSheetSnap`):**
  - Short flick threshold: `|vy| > 0.55 px/ms` and `|dy| > 36px` advances one state (`collapsed <-> half <-> full`).
  - Fast flick threshold: `|vy| > 1.65 px/ms` and `|dy| > 140px` jumps directly between `collapsed` and `full`.
  - Step drag ratio: `22%` of the distance between adjacent states (minimum `56px`).
  - Snap duration (`computeSnapDurationMs`): clamped to `140ms-210ms`.
- **Queue row gestures (`SwipeableQueueRow.tsx`):**
  - Horizontal swipe-to-remove with trash backdrop icons.
  - Pointer-event drag reordering with inline drop-line indicators (`z-20`).
  - Configurable long-press context menu trigger (`longPressMs`, clamped `200-1200ms`, default `450ms`).

### Mandatory Mobile Popup Sheet Standard (`MobilePopupSheet.tsx`)
All mobile and compact-viewport (`< 1024px`) menus, **Audio Effects**, **Sleep Timer**, **Library Sort**, **TopBar** popovers (`Listeners`, `Server/Cast`, `User`), and **`ContextMenu`** sheets **must** open as a floating bottom popup sheet backed by the native HTML `<dialog>` element. Never render cramped inline panels inside Now Playing controls or edge-clipped absolute dropdowns on phones.

### Action Snackbars & Reconnecting Banner (`ToastStack.tsx`, `App.tsx`)
- `ToastStack` renders `.animate-toast-in` snackbars with optional high-contrast `--cadence-accent` / `--cadence-accent-fg` action pills (such as `Undo` on queue and playlist track removals) and dismiss buttons.
- Positioning avoids overlapping navigation or player chrome: on mobile (`< lg`), snackbars dock above the mini-player and bottom nav (`bottom-[calc(8.25rem+env(safe-area-inset-bottom))]`); on desktop (`>= lg`), they dock at bottom-left (`lg:bottom-24 lg:left-6`).
- When the WebSocket connection drops after initial handshake (or fails to connect within `2.5s` on cold page load), a slim amber `role="status"` reconnecting banner renders directly below `TopBar`.

Standard implementation requirements:
- **Native modal API:** Call `dialog.showModal()` when open and `dialog.close()` when closed so the browser promotes the sheet to the **top layer**, manages keyboard focus trapping, handles `Esc` dismissal, and exposes proper modal semantics automatically. Do **not** add redundant `role="dialog"`, `aria-modal`, custom focus traps, or manual `Esc` listeners.
- **Light-dismiss & Safari fallback:** Set `closedby="any"` on `<dialog>`, paired with a feature-detected fallback (`!("closedBy" in HTMLDialogElement.prototype)`) checking that both `pointerdown` and `pointerup` land outside `panelRef.current.getBoundingClientRect()` so drag-selections started inside never accidentally close the sheet.
- **Scroll containment (never lock body scroll):** Use native modal scroll rules in `web/src/index.css`:
  ```css
  dialog:modal {
    overscroll-behavior: contain;
  }
  dialog::backdrop {
    overflow: hidden;
    overscroll-behavior: contain;
  }
  ```
  Never set `overflow: hidden` on `html` or `body` when opening a sheet. Scope `display: flex` strictly to `dialog.cadence-popup-dialog[open]` so closed dialogs stay hidden.
- **Backdrop:** `dialog.cadence-popup-dialog::backdrop` renders `rgba(0, 0, 0, 0.65)` (matching `bg-black/65` on `ContextMenu`).
- **Panel anatomy:**
  - Classes: `animate-sheet-in mx-2.5 mb-[calc(0.625rem+env(safe-area-inset-bottom))] flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#212121] text-zinc-100 shadow-2xl select-none`.
  - Header bar: title (`aria-labelledby`), optional count badge/subtitle, optional contextual action (e.g. `Clear all` or `Off`), and an `X` close button.
  - Scrollable body with touch-friendly row padding (`py-2` to `py-3`) and `overscroll-contain`.
  - Touch event isolation: call `e.stopPropagation()` on `onTouchStart`, `onTouchMove`, `onTouchEnd`, and `onTouchCancel` on the panel so underlying `NowPlayingView` drag/swipe gestures never fire.
- **Listener separation:** When `isMobile` / `isMobileViewport` is true, skip attaching legacy `document` mousedown/keydown outside-click listeners because `<dialog>` owns light-dismiss and `Esc`.

---

## 6. Accessibility (WCAG 2.2) & Localization

Cadence follows Material 3 adaptive clarity and W3C Web Accessibility Initiative / WCAG 2.2 (POUR) guidelines:

- **Skip navigation:** `.skip-link` sits offscreen at `top: -100px` and slides to `top: 16px` (`z-index: 100`) on keyboard focus, jumping straight to `#main-content`.
- **Live announcements:** Polite `aria-live` region announces track changes when `screenReaderAnnouncements` is enabled (default `true`).
- **High Contrast (`:root[data-contrast="high"]`):** Upgrades muted text (`.text-zinc-400`, `.text-zinc-500`) to `#e4e4e7` and white-alpha borders to `rgba(255, 255, 255, 0.42)`.
- **Reduced Motion (`:root[data-motion="reduced"]`):** Overrides animations, transitions, and smooth scroll to `0.001ms` / `auto`, complementing `@media (prefers-reduced-motion: reduce)`.
- **Enhanced Focus Rings (`:root[data-focus="enhanced"]`):** Applies `outline: 3px solid var(--cadence-accent) !important; outline-offset: 2px !important;` on `:focus-visible`.
- **Large Touch Targets (`:root[data-touch="large"]`):** Enforces `>= 44x44px` hit areas on rounded icon buttons, sidebar/nav buttons, `<select>` controls, and `[role="switch"]` toggles (via `::after` inset expansion), and increases range slider thumbs from `12px` to `20px`.
- **Text Scale:** `90%-130%` root font scaling via `user_preferences.textScale`.
- **IME Input Safety:** All keyboard `Enter` handlers (search, playlist creation, quick actions) guard against active composition using `e.nativeEvent.isComposing || e.keyCode === 229`.
- **Input Validation Styling:** Uses native `:user-invalid` (`rgba(244, 63, 94, 0.7)`) and `:user-valid` (`rgba(16, 185, 129, 0.45)`) via `.cadence-field-input` instead of noisy eager error borders.
- **Localization (`shared/i18n/`):** Supports 6 synchronized locales (`en`, `es`, `ja`, `id`, `de`, `fr`) plus `"auto"` browser detection, synced to `<html lang>` via `I18nProvider`. Parity with English keys is enforced by `tests/i18n.test.ts`. See [LOCALIZATION.md](LOCALIZATION.md).

---

## 7. UI Do's & Don'ts Checklist

### Do
- Style brand accents and foregrounds with `--cadence-accent`, `--cadence-accent-fg`, and `--cadence-accent-rgb` so all 9 presets and custom hex swatches adapt seamlessly.
- Check contrast using `getContrastRatio` / `pickContrastingFg` whenever rendering text on dynamic or custom accent fills.
- Use `<MobilePopupSheet>` for **every** mobile (`< 640px` / compact `< 1024px` sheet context) popup menu, filter drawer, sort picker, sleep timer, and Audio Effects panel.
- Include `min-w-0` on flex parents and `min-w-0 flex-1` on flex inputs; make horizontal tab/filter strips `no-scrollbar overflow-x-auto` with `shrink-0 whitespace-nowrap` items.
- Use `<NumericSlider />` for settings sliders so users can drag smoothly or type exact numeric values.
- Use semantic `<details>`/`<summary>` elements for progressive-disclosure panels (custom colors, backup migration, package dependencies).
- Apply `fetchpriority="high"` with `loading="eager"` strictly on hero/LCP artwork, and `.cv-row` (`content-visibility: auto`) only on below-the-fold list rows.
- Guard `Enter` key handlers with `isComposing || keyCode === 229`.
- Synchronize new user-facing copy across all 6 locales in `shared/i18n/locales/`.

### Don't
- Do **not** use literal em-dashes (`\u2014`) in UI text, tooltips, bot embeds, or docs. Use `-`.
- Do **not** lock `html` or `body` `overflow` when opening a modal or mobile popup sheet; rely on `dialog:modal` and `dialog::backdrop` `overscroll-behavior: contain`.
- Do **not** add unconditional `display: flex` to `dialog` elements (always scope to `[open]`).
- Do **not** add redundant `role="dialog"`, `aria-modal`, custom focus traps, or manual `Esc` listeners to native `<dialog>` elements opened via `showModal()`.
- Do **not** render edge-clipped absolute dropdowns on phones or cramped inline Sleep Timer / Audio Effects panels inside Now Playing controls.
- Do **not** allow queue drags between the Autoplay section and the `previous`/`current`/`manual` timeline sections.
- Do **not** reintroduce a manual "Save Changes" button to Server Settings (auto-save is the standard).
- Do **not** expose internal engineering jargon or technical numeronyms in user-facing UI labels.
- Do **not** display keyboard-shortcut buttons on phones (use `useShowKeyboardShortcuts()`).
