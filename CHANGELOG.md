# Changelog

All notable changes to **Cadence** are documented in this file.
This file is the single source of truth for the documentation site changelog (`docs/docs/reference/changelog/index.html`). After editing `CHANGELOG.md`, run `bun run sync:changelog` to regenerate the docs page.

## [0.4.16] - 2026-12-25

- Fixed **Queue Drag Drop-Line Jumping & Duplicate Haptics** (`web/src/utils/queueDrag.ts`, `web/src/components/NowPlayingView.tsx`, `tests/queueDrag.test.ts`):
  - Canonicalized internal timeline drop gaps across `previous`, `current`, `manual`, and `autoplay` rows in both mobile touch hit-testing (`resolveTimelineDropTarget`) and desktop HTML5 `onDragOver` so crossing from the lower half of row `i` into the upper half of row `i + 1` always resolves to one single `{ target: lowerRow, position: "above" }` slot instead of jumping between two indicator lines or firing a duplicate haptic tick (keeping `"below"` strictly for the last compatible row).
  - Added the missing `!isDraggingCurrent` guard on the `current` row's drop-line indicators so dragging the active track over itself never renders an accent drop line.
  - Moved `opacity-65` onto the inner content wrapper of `previous` queue rows so the `3px` `--cadence-accent` drop indicator stays at full brightness across all four timeline sections.
  - Added regression tests in `tests/queueDrag.test.ts` covering gap canonicalization across `previous -> current`, `current -> manual`, `manual -> manual`, and `autoplay -> autoplay` boundaries.
- Fixed **Stale `index.html` Caching on Reload** (`server/web.ts`):
  - Set `Cache-Control: no-cache` on static `/` and `/index.html` responses before `serveStatic` so browsers always load fresh hashed Vite JS bundles after updates.
- Bumped version to `0.4.16` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.15] - 2026-12-25

- Polished **Web & Mobile Dashboard UX, Motion, and Accessibility** (`web/src/`):
  - Fixed duplicate `--cadence-accent` drop-line highlight when dragging a queue track below the last manual track in `NowPlayingView.tsx` (kept the Autoplay divider drop zone intact).
  - Migrated mobile `ContextMenu` to native `<MobilePopupSheet>` (`<dialog>` with `showModal()`) and unified mobile sheet breakpoints for `ContextMenu` and `LibraryView` sort menus at `< 1024px`.
  - Added active-track highlight and speaker/play thumbnail overlay (`Volume2` / `Play`) across `HomeView`, `ExploreView`, `PlaylistDetailView`, `SearchResultsView`, and `ArtistView`, plus hover Play scrims across all track rows and cards.
  - Added visible `...` (`MoreVertical`) overflow menu triggers on `HomeView` cards, `PlayerBar` (desktop and mobile `>= 375px`), and `TopBar` search suggestions so users no longer have to discover hidden right-click or long-press actions.
  - Upgraded desktop `TopBar` with Recent Searches history (click to re-run, per-item remove, Clear all), live search re-query when changing the source selector, and `History` / `Wrapped` links in the desktop User Avatar menu.
  - Added `PlayerBar` micro-interactions: smoothly rotating Now Playing chevron, tactile `active:scale-95` button feedback, and accent indicators on active Repeat and Shuffle buttons.
  - Added Undo action snackbars in `ToastStack` (positioned above mobile bottom nav and bottom-left on desktop) for removing tracks from playlists and from the upcoming queue, plus two-step confirmation guards on `Clear history` (`HomeView`, `LibraryView`) and `Delete playlist` (`PlaylistDetailView`, `ContextMenu`).
  - Added a non-intrusive WebSocket reconnecting status banner in `App.tsx` (delayed 2.5s on initial load so it never flashes on cold page load).
  - Added GPU-friendly entrance transitions (`.animate-popover-in`, `.animate-toast-in`, `.animate-modal-in`) in `web/src/index.css` (all honoring reduced motion) and removed unused `.ytm-progress` rules.
- Fixed **Discord Activity `/.proxy` API & Artwork Fetching** (`TopBar.tsx`, `HomeView.tsx`, `ExploreView.tsx`, `ArtistView.tsx`, `WrappedStatsPanel.tsx`):
  - Wrapped `/api/search/suggest`, `/api/recommendations`, `/api/explore`, `/api/artist`, `/api/artwork`, `/api/stats`, `/api/stats/send-dm`, and `/api/stats/card.png` requests with `resolveApiUrl` and `getActivityHeaders` (including authenticated blob card rendering in `WrappedStatsPanel`) so all dashboard views work inside Discord Activity iframes.
- Updated `DESIGN.md` to document the unified `< 1024px` `<MobilePopupSheet>` breakpoints, new motion utilities, and snackbar positioning.
- Bumped version to `0.4.15` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.14] - 2026-12-25

- Fixed **Playlist Importer Timeout on Large / Multi-Page URLs** (`server/music.ts`, `tests/music-engine.test.ts`):
  - Raised `requestSignalTimeoutMS` on the Lavalink node from `lavalink-client`'s 10-second default to `60000` ms (60s) so multi-page Spotify (`spotify-tokener`), YouTube, SoundCloud, and Bandcamp playlist imports and `/play` URL loads finish cleanly instead of aborting at 10s with `TimeoutError`.
  - Added clear timeout logging and a descriptive error message if a playlist/URL lookup still exceeds 60 seconds.
- Extended **Paused-Track Cleanup Hold to Manual Pauses** (`server/music.ts`, `tests/music-engine.test.ts`):
  - Held tracks on Lavalink `TrackEnd` / `QueueEnd` `cleanup` events during manual pauses as well as empty-VC auto-pauses (and skipped `handleAutoplay` while paused), preventing Lavalink's ~70-second inactive stream cleanup from auto-skipping manually paused tracks.
- Bumped version to `0.4.14` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.13] - 2026-12-25

- Fixed **Auto-Skip While Auto-Paused in Empty Voice Channel** (`server/music.ts`, `tests/music-engine.test.ts`):
  - Guarded `trackEnd`, `queueEnd`, and `handleAutoplay` when a guild is auto-paused for an empty voice channel so Lavalink stream expirations or `cleanup`/`finished` end events hold the paused track and its timestamp instead of letting `lavalink-client` auto-skip through the queue.
  - Restores and replays the held track at its saved position seamlessly when a listener rejoins or when playback is manually resumed.
- Upgraded **System Diagnostics, Debug Report & Server Logs Page** (`shared/types.ts`, `server/logger.ts`, `server/music.ts`, `server/bot.ts`, `server/web.ts`, `web/src/components/SettingsView.tsx`):
  - Enriched `GET /api/system/info`, `GET /api/system/logs`, Copy Debug Report, and `.txt` downloads with live Discord Gateway health, Lavalink node stats (players, CPU, memory, frame stats), per-guild **Active Players & Voice Diagnostics** (VC channel ID sync check, listener/deafened/bot counts, track position, queue split, and effective empty-VC settings), and log level counts.
  - Added structured `[Music]`, `[Voice]`, and `[Lavalink]` lifecycle logs (`trackStart`, `trackEnd` reasons, `queueEnd`, `playerSocketClosed`, and VC join/leave/deafen state transitions) plus `POST /api/system/logs/clear`.
  - Upgraded the System Logs UI with live player diagnostics cards, level & source filter pills (`All`, `Errors`, `Warnings`, `Info`, `[Music]`, `[Voice]`, `[Lavalink]`, `[Bot]`, `[WS]`), keyword search, `Live (3s)` auto-refresh toggle, newest/oldest & line-wrap toggles, copy filtered logs, and clear logs.
- Bumped version to `0.4.13` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.12] - 2026-12-25

- Fixed **Empty Voice Channel Auto-Pause Race Conditions & Stale State Bugs** (`server/music.ts`, `server/bot.ts`, `tests/music-engine.test.ts`):
  - Passed `overrideVcId` through `handleVoiceChannelEmpty()` into `pauseForEmptyVoice()` and prioritized Discord's live `guild.members.me?.voice.channelId` over `lavalink-client`'s asynchronously updated `player.voiceChannelId` so moving the bot into an empty voice channel no longer aborts auto-pause silently.
  - Rolled back `lavalink-client`'s optimistic `player.paused` / `player.playing` mutations when `player.pause()` or `player.resume()` rejects, preventing local state from getting stuck out of sync with Lavalink and blocking future auto-pause/auto-resume triggers.
  - Guarded `pauseForEmptyVoice()` after `await player.pause()` against a listener rejoining or manual playback changes mid-flight so stale pause toasts, embeds, and disconnect timers are suppressed.
  - Added concise `[Music]` auto-pause and auto-resume log entries for easier diagnosis in System Debug Logs.
  - Added regression tests covering bot moves with stale `player.voiceChannelId`, failed `player.pause()` rollback + retry, and mid-flight rejoin races.
- Bumped version to `0.4.12` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.11] - 2026-12-22

- Fixed **Empty / Deafened Voice Channel Auto-Pause Consistency** (`server/music.ts`, `SettingsView.tsx`, `tests/music-engine.test.ts`):
  - `getHumanListenerCount()` and `getActiveListeners()` now consistently check all three Discord deaf flags (`voice.deaf`, `voice.selfDeaf`, and `voice.serverDeaf`).
  - `pauseForEmptyVoice()` now rolls back `autoPausedByEmptyVc` and logs a warning if `player.pause()` fails instead of silently marking the guild paused.
  - Passed `disabled={!pauseOnEmpty}` to the **Ignore Deafened Listeners** toggle in Server Settings to match its faded state.
  - Added unit test covering `deaf`, `selfDeaf`, and `serverDeaf` handling when `ignoreDeafenedListeners` is enabled vs disabled.
- Bumped version to `0.4.11` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.10] - 2026-12-21

- Refined **Mobile Home & Now Playing UI** (`HomeView.tsx`, `ExploreView.tsx`, `NowPlayingView.tsx`):
  - Added `scroll-px-4` to horizontal snap carousels (`Recommended for today`, `Quick Picks`, `Trending`, `Moods & genres`, and playlist rows) so the first snapped item aligns cleanly with the section heading and `Play all` button instead of pulling left into the gutter.
  - Removed the redundant speaker/volume icon from the mobile Now Playing top bar (`mobile-np-top-bar`); volume remains accessible in the hero action pills strip below the title.
  - Hid the Audio Effects (`Sliders`) icon from the mobile bottom peek tab bar (`hidden lg:inline-flex`), leaving strictly the 3 evenly spaced tabs (`UP NEXT`, `LYRICS`, `RELATED`) on mobile while preserving it on desktop and via the hero `FX` pill.
- Bumped version to `0.4.10` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.9] - 2026-12-21

- Fixed **Volume Resetting on Discord Leave & Rejoin** (`server/music.ts`, `tests/music-engine.test.ts`):
  - `MusicService.setVolume()` now persists the final coalesced UI volume (`0-100`) to `guild_settings.default_volume` in SQLite so rapid slider drags write once after settling.
  - `playerDestroy` now flushes any latest `uiVolumes` entry to SQLite before clearing in-memory state, preventing volume loss even if the bot disconnects within `100ms` of a volume change.
  - Rejoining via `ensurePlayer()` automatically initializes the new Lavalink player with the saved volume, and `getUiVolume()` / `serializePlayer()` report it while disconnected.
- Added unit test verifying volume persistence across `setVolume`, `playerDestroy` (leave), and `ensurePlayer` (rejoin).
- Bumped version to `0.4.9` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.8] - 2026-12-21

- Fixed **Mobile Viewport Scaling & Breakpoint Alignment** (`web/src/index.css`, `App.tsx`, `HomeView.tsx`, `ExploreView.tsx`, `LibraryView.tsx`, `PlayerBar.tsx`):
  - Added `width: 100%; max-width: 100%; overflow-x: clip; text-size-adjust: 100%` on `html, body, #root` and `font-size: 16px` on mobile (`< 1024px`) text inputs, selects, and textareas to prevent iOS Safari auto-zoom and horizontal page bleed.
  - Added missing `w-full min-w-0` / `max-w-full` flex container constraints across `App.tsx`, `HomeView.tsx` sections, `ExploreView.tsx`, and `LibraryView.tsx` (stacking Library header controls cleanly on `< sm`).
  - Clamped mobile 4-row Quick Picks and Trending horizontal shelves to `auto-cols-[min(84vw,330px)]`.
  - Aligned `PlayerBar.tsx` mobile mini-player breakpoint to `< lg` (matching `TopBar`, `Sidebar`, `NowPlayingView`, and `MobileBottomNav`) so tablets `768px-1023px` no longer stack the desktop bar above mobile bottom navigation.
  - Updated `SettingsView.tsx` theme accent swatch grid from `grid-cols-3 sm:grid-cols-5` to `grid-cols-2 sm:grid-cols-3 lg:grid-cols-5` so swatch labels no longer truncate on `360px-390px` phones.
- Chained **Desktop Build & Release After Docker Publish** (`.github/workflows/desktop-build.yml`):
  - Switched `desktop-build.yml` to run via `workflow_run` after `"Publish Docker Image"` succeeds, so Docker images always finish and push first before Rust/desktop builds start.
  - Added `should_build` and `target_sha` outputs: publishes all 6 desktop targets when `v<version>` has no GitHub Release yet, runs a fast 2-target check when desktop/portable files changed, and skips Rust builds cleanly on non-release server/web pushes.
- Updated `tests/windows-manager.test.ts`, `DESIGN.md`, and `AGENTS.md`.
- Bumped version to `0.4.8` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.7] - 2026-12-21

- Fixed **GitHub Releases skipped on version bumps** (`.github/workflows/desktop-build.yml`):
  - When `release.yml` was replaced by `desktop-build.yml` in `v0.4.3`, `package.json` and `CHANGELOG.md` were dropped from `on.push.paths` and the automatic `gh release view` check on `main` pushes was removed, so `v0.4.3` through `v0.4.6` skipped `publish-release` unless a git tag was pushed manually.
  - Restored `"package.json"` and `"CHANGELOG.md"` to `on.push.paths`, restored `publish_release` default `true` on manual dispatch, set `concurrency.cancel-in-progress: false` so uploads cannot be cancelled mid-release, and restored the automatic `gh release view` check (`shouldRelease = true` with all 6 desktop targets when `v<version>` does not exist yet; fast 2-target `windows_x86-64` + `linux_x86-64` check when the release already exists).
- Added regression assertions in `tests/windows-manager.test.ts` guarding `desktop-build.yml` release auto-publishing triggers and permissions.
- Bumped version to `0.4.7` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.6] - 2026-12-21

- Matched **YouTube Music Mobile Home & Explore Screens** (`HomeView.tsx`, `ExploreView.tsx`):
  - Added mobile **Speed Dial** 3x3 square artwork grid (`grid-cols-3`, up to 9 items) with dark bottom gradient scrims, overlaid white titles, and top-left pin badges for instant 1-tap play.
  - Added **Quick Picks / Recommended for today** and **Trending** 4-row horizontal snap-paged track shelves (`grid-flow-col grid-rows-4 auto-cols-[84vw]`) with 48x48 artwork, `MoreVertical` menus, matching 4-row skeletons, and **`Play all`** header buttons.
  - Updated Mood Chips to translucent YTM pills, added compact mobile **Platform source pills** on Explore, and converted **Moods & Genres** to 3-row horizontal scrolling colored-left-stripe tiles on `< sm` while preserving all desktop grids.
- Matched **YouTube Music Mobile Library, Playlist & Chrome** (`LibraryView.tsx`, `PlaylistDetailView.tsx`, `AppFooter.tsx`, `TopBar.tsx`, `PlayerBar.tsx`, `NowPlayingView.tsx`):
  - Switched mobile Library (`playlists` and `community`) to default **List view** (`56x56` artwork rows with title, metadata, sync icon, and `MoreVertical` menu) paired with a persisted **List / Grid toggle** (`cadence:libraryViewMode`).
  - Hid inline mobile Create/Import forms on `< sm` and added a floating **`+ New`** pill FAB opening a `MobilePopupSheet` (`Create | Import URL` toggle for personal playlists, create form for community playlists).
  - Centered the mobile `PlaylistDetailView` hero artwork, metadata, and action buttons on `< sm`.
  - Hid `AppFooter` on mobile (`hidden lg:block`), blended the mobile `TopBar` into `.ytm-ambient` with a borderless gradient, added tactile `swipeOffsetX` drag translation on the mobile mini-player, and added a centered `PLAYING FROM` / `#channel` context label to the mobile Now Playing header.
- Updated `DESIGN.md` Section 5 and added 3 mobile regression tests to `tests/mobileSheet.test.ts`.
- Bumped version to `0.4.6` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.5] - 2026-12-21

- Redesigned **Mobile Shell to Match YouTube Music Mobile** (`web/src/components/Sidebar.tsx`, `TopBar.tsx`, `PlayerBar.tsx`, `App.tsx`, `web/src/utils/navigation.ts`):
  - Removed the mobile sidebar drawer and hamburger menu completely on `< 1024px` (left `Sidebar` remains desktop-only `>= 1024px`).
  - Replaced the mobile `TopBar` (`h-14`) with the YouTube Music Mobile layout: left `CadenceBanner` logo (taps Home; or Back arrow + tappable query pill on search results) and right icon trio (**Search**, **Cast / Server** with active listener badge, and **User Avatar**).
  - Added a fullscreen mobile search overlay (`z-[44]`) with autofocused input, source filter chips (`Auto`, `YT Music`, `YouTube`, `Spotify`, `SoundCloud`, `Deezer`), `localStorage` recent searches (max 8), live query suggestions, instant playable songs, IME-guarded Enter submit, and back-stack unwinding (`mobileSearchOpen` / `"close_mobile_search"`).
  - Combined active voice listeners into the mobile **Cast / Server** `MobilePopupSheet` and updated the mobile **User Account** `MobilePopupSheet` with **History**, **Wrapped**, **Settings**, and **Sign out** (moved `MobilePopupSheet` dialogs and the search overlay outside `<header>` so `backdrop-blur-xl` does not trap `position: fixed`).
  - Simplified `MobileBottomNav` to 3 YouTube Music Mobile tabs (**Home**, **Explore**, **Library**; highlights `Library` on playlist views) on a seamless `#212121` / AMOLED surface.
  - Made the mobile mini-player auto-hide when idle (`!track && !isConnected`) and added touch swipe gestures (swipe up to open Now Playing, swipe left to skip, swipe right for previous).
- Added **Mobile Swipeable Carousels** (`HomeView.tsx`, `ExploreView.tsx`, `LibraryView.tsx`):
  - Converted mobile (`< sm`) Mood Chips, Listen Again (including Quick Picks), Recommended for today (including skeletons), Community Playlists, Your Playlists, and Explore Platform Selector into edge-to-edge snap carousels (`-mx-4 px-4 overflow-x-auto no-scrollbar snap-x snap-mandatory`), and made Library filter chips edge-to-edge swipeable while keeping all desktop grids unchanged.
  - Simplified narrow-phone featured track rows in `ExploreView.tsx` to `Play` + `MoreVertical` to prevent overflow.
- Updated `DESIGN.md`, `tests/navigation.test.ts`, and `tests/mobileSheet.test.ts` for the YouTube Music Mobile shell.
- Bumped version to `0.4.5` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.4] - 2026-12-21

- Fixed **Mobile Menus & Popup Sheets** (`web/src/components/MobilePopupSheet.tsx`, `web/src/index.css`, `NowPlayingView.tsx`, `LibraryView.tsx`, `TopBar.tsx`, `ContextMenu.tsx`):
  - Added reusable `MobilePopupSheet` built on native `<dialog>` (`showModal()`, `closedby="any"` with Safari outside-pointer fallback, and `dialog:modal` / `dialog::backdrop` scroll containment without locking `html`/`body` overflow), styled to match the long-press `ContextMenu` floating bottom sheet (`rounded-2xl border border-white/10 bg-[#212121]`, dimmed `bg-black/65` backdrop, safe-area bottom inset, title + close button, scrollable body, and touch event isolation).
  - Unified mobile Audio Effects under `effectsOpen` so both the hero `FX` pill and the queue sheet sliders button open a `MobilePopupSheet` instead of overlapping dropdowns or inline panels; moved mobile Sleep Timer (with Pause/Disconnect action toggle, 5-90m grid, End of song, and Off button) into `MobilePopupSheet`.
  - Converted mobile Library `Sort by` and TopBar menus (`Listening`, `Server/Cast`, and `User`) to `MobilePopupSheet` while keeping desktop popovers intact.
  - Updated `ContextMenu` mobile bottom sheet with safe-area bottom inset and `overscroll-contain`.
- Fixed **Mobile Library Overflow & Collapsed Sheet Header Spacing** (`App.tsx`, `LibraryView.tsx`, `NowPlayingView.tsx`):
  - Added `overflow-x-hidden` on `<main id="main-content">` and `w-full min-w-0` on its inner wrapper.
  - Made Library tab pills horizontally scrollable (`no-scrollbar overflow-x-auto`) with `shrink-0 whitespace-nowrap`, and made Create Playlist inputs/forms flexible (`min-w-0 flex-1`) so nothing clips off-screen on narrow phones.
  - Tightened collapsed `64px` Now Playing peek-bar padding (`py-1.5` grab handle, `py-2` tabs, `ml-1 mr-0.5` sliders button) so controls sit centered without crowding the bottom-right corner.
- Added **`DESIGN.md`** Design System Specification (`DESIGN.md`, `AGENTS.md`, `README.md`):
  - Documented brand principles, `--cadence-*` tokens, all 9 accents, 3 background modes, z-index/top-layer stacking, Desktop (Tauri v2 shell/splash, Cadence Manager, `>= 1024px` web), Web (breakpoints, overflow containment, queue timeline, Settings, Onboarding, Discord Activity), Mobile (3-state GPU sheet + mandatory `MobilePopupSheet` standard), WCAG 2.2 accessibility, localization, and UI Do's & Don'ts.
  - Linked `DESIGN.md` in `AGENTS.md` (with `MobilePopupSheet.tsx` guardrail) and `README.md`.
- Added regression tests in `tests/mobileSheet.test.ts` guarding `DESIGN.md`, `MobilePopupSheet.tsx` native `<dialog>` usage, `LibraryView` / `<main>` overflow fixes, and `index.css` modal scroll containment.
- Bumped version to `0.4.4` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`.

## [0.4.3] - 2026-12-21

- Added **Full Install Backup & Migration** (`shared/backup.ts`, `server/db.ts`, `server/setup.ts`, `server/web.ts`, `OnboardingWizard.tsx`, `SettingsView.tsx`):
  - Added versioned JSON backup bundles (`format: "cadence-backup"`, `schemaVersion: 1`) via `exportFullBackup` and atomic transactional `importFullBackup` (`merge` and `replace` modes; `replace` clears only backed-up tables while preserving active `sessions`).
  - Added `GET /api/system/export` and `POST /api/system/import` with owner RBAC and Bot Owner-only gating on `includeCredentials`.
  - Added `POST /api/setup/import` (setup-lock and timing-safe `SETUP_TOKEN` guarded) plus a collapsible migration panel on Onboarding Step 1 that previews backup counts, keeps setup incomplete until finalized, and pre-fills dashboard, prefix, default search provider, and opt-in Discord credentials.
- Added **Personal & Server Settings Export, Import & Reset** (`shared/backup.ts`, `server/ws.ts`, `useCadenceSocket.ts`, `SettingsView.tsx`):
  - Added portable JSON export/import (`format: "cadence-settings"`, `schemaVersion: 1`) for Personal preferences (with 2-step Reset) and Server settings (with `"Include server-specific Role & Channel IDs"` defaulting to off so configs can be shared safely across servers).
  - Added `{ type: "resetSettings"; guildId }` WebSocket handler (Tier 3 Admin RBAC) paired with a 2-step Reset Server Settings button in the Server tab.
- Reorganized **Settings Menu & Missing Controls** (`SettingsView.tsx`, `server/bot.ts`, `server/ws.ts`, `shared/i18n/locales/*`):
  - Grouped **Server** settings into 7 sections with quick-jump anchor pills (General & Defaults, Queue & Playback, Voice & Presence, Audio & Announcements, Channels & Wrapped, Access & Roles, Backup & Reset) and **System** settings into 5 sections (Status & Runtime, Domain & Security, Audio & Runtime Tuning, Full Install Backup & Migration, Diagnostics & Logs).
  - Exposed missing controls: **Default Playlist Sort Order** (`playlistSort`, 6 modes), **Monthly Personal Wrapped DM** (`monthlyWrappedDm`), **Server Timezone**, live **Allowed Voice Channels** picker (`getGuildVoiceChannels` attached to `GuildSettingsDTO.voiceChannels`), **Discord Activity** & **Multi-Bot Workers** status badges, collapsible **Package Dependencies**, and updated **Vote Controls** copy covering Skip, Pause, Stop, and Loop.
  - Added 69 synchronized localization keys across all 6 locales (`en`, `es`, `ja`, `id`, `de`, `fr`).
- Separated **Docker & Desktop GitHub Actions Workflows** (`.github/workflows/docker-publish.yml`, `.github/workflows/desktop-build.yml`, removed `.github/workflows/release.yml`):
  - Kept `docker-publish.yml` with path-based `detect-changes`, manual dispatch inputs, and independent `build-lavalink` execution (skipping `verify` when only `lavalink/` changes).
  - Added dedicated `desktop-build.yml` (`Build & Release Desktop App`) with dynamic target matrix, Rust/Bun caching, fast `main` push checks (`windows_x86-64` + `linux_x86-64`), and tag-gated release publishing with `SHA256SUMS.txt`.
  - Removed duplicate `.github/workflows/release.yml` so version tags never trigger duplicate desktop builds.
- Added tests covering full backup/settings helpers, `sessions` preservation, Bot Owner credential guards, setup import lock/token checks, `getGuildVoiceChannels`, and split CI workflows (`tests/db.test.ts`, `tests/security.test.ts`, `tests/bot.test.ts`, `tests/windows-manager.test.ts`).
- Bumped version to `0.4.3` across `package.json`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml`, `desktop/splash/index.html`, and `windows/manager-ui.ts`; updated `README.md`, `AGENTS.md`, and `docs/` guides/search index.

## [0.4.2] - 2026-12-21

- Fixed **Lavalink crash loop** (`lavalink/entrypoint.sh`): LavaSrc builds its Deezer source at startup and threw `Deezer master key must be set` when `DEEZER_MASTER_KEY` was blank, so Lavalink never booted and the bot logged `ECONNREFUSED lavalink:2333`. The entrypoint now supplies a placeholder master key when none is set; `DEEZER_ENABLED` stays user-controlled and a real `DEEZER_MASTER_KEY` still takes precedence.
- Bumped version to `0.4.2` (`package.json`, desktop manifests, `windows/manager-ui.ts`).

## [0.4.1] - 2026-12-21

- Updated **Lavalink & Dependencies**: `lavalink/application.yml` uses `DEEZER_ENABLED` env var, `desktop/src-tauri/tauri.conf.json` and `desktop/src-tauri/Cargo.toml` bump to `0.4.1`, `package.json` bumps to `0.4.1`, and `windows/manager-ui.ts` shows `0.4.1`.

## [0.4.0] - 2026-12-20

- Expanded **Discord Bot Commands, UI & Bug Fixes** (`server/bot.ts`, `server/botUi.ts`, `server/quiz.ts`, `server/multiBot.ts`, `shared/radio.ts`, `shared/i18n/discord.ts`):
  - Expanded global slash commands from `42` to **`53`** with 6-locale `name_localizations` / `description_localizations` (`en`, `es`, `ja`, `id`, `de`, `fr`): added `/removedupes`, `/leavecleanup`, `/removerange`, `/reverse`, `/bump`, `/eq`, `/radio` (10 curated SomaFM streams with autocomplete), `/quiz` (VC Guess-the-Song game with button + chat scoring), `/whoknows` (artist crowns & guild rankings), `/leaderboard`, and `/tts` (Flowery TTS, env-gated).
  - Expanded `/playlist` (`import`, `sync`, plus name autocomplete), `/community` (`remove`, `rename`, `delete`, plus name autocomplete), `/filter` (`20` presets + optional `stack` toggle), and `/settings` (`25` subcommands adding Components v2 `/settings panel`, `roles`, `channels`, `vcstatus`, and `sponsorblock`).
  - Added **Voice Channel Status** (`PUT /channels/:id/voice-status` with template interpolation and `SetVoiceChannelStatus` invite permission), **Stage Channel auto-speaker** (`setSuppressed(false)` / `setRequestToSpeak(true)` + Stage topic), **Dynamic Bot Presence**, **Paginated `/queue` & `/history`**, controller **`+ Add` quick-add modal**, seek/volume modals, **Channel Restrictions** (`allowedTextChannelIds`, `allowedVoiceChannelIds`), **Silent Mode** (`announceNowPlaying`), optional idle **TTS Announcements**, and **Multi-Bot Worker Coordination** (`ADDITIONAL_BOT_TOKENS`).
  - Removed dead legacy button/select handlers in `server/bot.ts`, fixed DJ RBAC on `/pause`, `/resume`, `/back`, and controller Pause/Back buttons, and generalized non-DJ voting (`voteActionVoters`) across `skip`, `pause`, `stop`, and `loop`.
- Enhanced **Lavalink Audio Engine, DSP & Plugins** (`server/music.ts`, `lavalink/Dockerfile`, `lavalink/entrypoint.sh`, `lavalink/application.yml`, `scripts/build-portable.ts`):
  - Pre-bundled **`sponsorblock-plugin`** (`3.0.1`) and **`lavadspx-plugin`** (`0.0.5`) across Docker and Portable builds (with JitPack `<release>` XML lookup), enabled Spotify/Deezer lyrics sources in `lavasrc-plugin`, and added `FLOWERY_TTS_ENABLED` gating.
  - Added SponsorBlock auto-skip (8 configurable segments) + **YouTube Chapters**, stackable filters across 10 `EQList` presets + 15-band custom EQ + LavaDSPX loudness `normalize`/`echo` + `Stereo`/`Mono`/`Left`/`Right` audio output, manual-only queue cleanup helpers, and safe radio/TTS hygiene (never polluting history, snapshots, or Autoplay).
- Added **Discord Activity (Embedded App SDK) & Security Hardening** (`web/src/utils/discordActivity.ts`, `server/auth.ts`, `server/web.ts`, `server/ws.ts`, `web/src/App.tsx`, `web/src/hooks/useCadenceSocket.ts`, `web/src/components/SettingsView.tsx`, `web/src/components/NowPlayingView.tsx`):
  - Integrated lazy-loaded `@discord/embedded-app-sdk@2.5.0` (separate chunk, zero initial bundle cost) with `POST /api/activity/token`, Bearer/`?token=` auth, and conditional `Content-Security-Policy` `frame-ancestors` for `discord.com` / `*.discordsays.com`.
  - Added bounded sliding-window rate limiting on `/api/setup/*`, `/api/auth/*`, and `/api/artwork`, new `/api/radio/stations`, `/api/stats/whoknows`, and `/api/stats/leaderboard` endpoints (with `hasGuildAccess` IDOR checks), auto-saving Server Settings controls for Voice Channel Status / SponsorBlock / Announce / TTS / Channel Whitelists, and expanded DSP / Audio Output / Chapter pill UI in `NowPlayingView.tsx`.
- Updated **Desktop App & Cadence Manager** (`desktop/`, `windows/manager.ts`, `windows/manager-ui.ts`, `docker-compose.yml`, `.env.example`):
  - Synced `desktop/src-tauri/tauri.conf.json` and `desktop/src-tauri/Cargo.toml` to `0.4.0`, displayed the polished `v0.4.0` splash screen immediately on launch, added **Check for Updates** and **Open Data Folder** tray actions + `POST /api/manager/open-data`, and exposed `DISCORD_ACTIVITY_ENABLED`, `FLOWERY_TTS_ENABLED`, and password-masked `ADDITIONAL_BOT_TOKENS` in Cadence Manager.
- Refreshed **Onboarding, Website, README & Real App Screenshots** (`web/src/components/OnboardingWizard.tsx`, `README.md`, `docs/`, `AGENTS.md`):
  - Removed the duplicate header logo and fixed `Offline (localhost:2333)` truncation in `OnboardingWizard.tsx`.
  - Replaced synthetic/outdated previews with 7 real app screenshots (`dashboard-overview.png`, `dashboard-home.png`, `dashboard-lyrics.png`, `portable-manager-preview.png`, `setup-step-{1,2,3}.png` / `onboarding-wizard-preview.png`) using real YouTube Music tracks and live synced LRCLIB lyrics.
  - Overhauled `README.md` with a screenshot showcase grid, redesigned `docs/index.html` and `docs/assets/site.{css,js}` with glass cards and interactive gallery tabs, added visual 3-step First-Launch Setup walkthroughs, and synchronized all docs guides and `AGENTS.md` for `v0.4.0`.

## [0.3.9] - 2026-12-20

- Updated **Agent Guidelines & Security Policy** (`AGENTS.md`, `SECURITY.md`, `README.md`, `CONTRIBUTING.md`, `.github/ISSUE_TEMPLATE/config.yml`, `docs/`):
  - Updated `AGENTS.md` to explicitly require keeping `package.json`, `CHANGELOG.md` + `docs/docs/reference/changelog/index.html` (`bun run sync:changelog`), and the documentation website (`docs/` + `README.md`) synchronized on every relevant commit, refreshed the directory ownership map, and documented the ES2023+ / Baseline browser support policy.
  - Added `SECURITY.md` documenting supported versions, GitHub Private Vulnerability Reporting, Cadence's built-in security controls (4-tier RBAC, signed cookies, timing-safe setup guard, signed internal audio cache, artwork proxy allowlist, HTTP security headers, log redaction, and loopback-only manager), and a self-hosting hardening checklist; linked from `README.md`, `CONTRIBUTING.md`, issue templates, and the RBAC docs guide.
- Upgraded **First-Launch Setup Wizard** (`web/src/components/OnboardingWizard.tsx`, `docs/assets/images/onboarding-wizard-preview.png`):
  - Converted Steps 1-3 into semantic `<form>` elements with `<nav aria-label="Setup steps">`, `aria-current="step"`, `aria-live="polite"` status announcements, and a 3-card System Check (`SQLite Storage`, `Lavalink Audio Engine`, and `Cadence Runtime`).
  - Added post-interaction validation (`aria-invalid` / `aria-describedby` linked only after blur/touch), `autoComplete="off"` on secret inputs, updated v0.3.x capability badges, a Bot Owner auto-detection badge / `OWNER_USER_ID` hint, a semantic `<details>`/`<summary>` optional `.env` snippet with v0.3.8 Spotify resilience keys + **Copy Snippet** button, and a **Cadence Manager** note; embedded a live first-launch preview screenshot in `Getting Started` and `Discord Bot Setup`.
- Hardened **Backend Security & Performance** (`server/web.ts`, `server/db.ts`, `server/bot.ts`, `server/music.ts`, `tsconfig.json`, `tsconfig.web.json`, `tests/security.test.ts`):
  - Added HTTP response security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy`) in `server/web.ts` and rejected `image/svg+xml` responses in `/api/artwork`, with new regression tests in `tests/security.test.ts`.
  - Enabled SQLite `PRAGMA temp_store = MEMORY` and `PRAGMA cache_size = -16000` in `server/db.ts`, replaced the O(N^2) lookup in `CadenceBot.syncSlashCommands` with a `Map`, and upgraded TypeScript config (`target`/`lib`) to `ES2023`.
- Applied **Modern Web Platform Upgrades** (`web/src/`, `docs/`, `scripts/sync-changelog-docs.ts`):
  - Adopted ES2023 `.toSorted()` and `.toReversed()` across server and frontend code, added IME-safe `Enter` guards (`isComposing || keyCode === 229`) in `NumericSlider.tsx` and `TopBar.tsx`, added `content-visibility: auto` on below-the-fold history and playlist rows, and added `fetchPriority="high"` on Now Playing hero artwork and the docs hero preview.
  - Synchronized `<meta name="color-scheme">` and cross-tab `storage` theme updates across the documentation site and `scripts/sync-changelog-docs.ts`.

## [0.3.8] - 2026-12-20

- Improved **Spotify & Music Provider Resilience** (`lavalink/application.yml`, `lavalink/Dockerfile`, `lavalink/entrypoint.sh`, `docker-compose.yml`, `.env.example`, `scripts/build-portable.ts`, `windows/manager.ts`, `windows/manager-ui.ts`):
  - Switched `lavasrc-plugin` to the latest snapshot (`d169a9f`) including Partner API HTTP-error fallback (`#352`), Spotify `/s/` short-link resolution (`#346`), and Partner artist/artwork fixes (`#359`), and updated the fallback `youtube-plugin` snapshot (`aec0f81f607d3a1a74065255d8b2e5557854cbe0`).
  - Added configurable `SPOTIFY_PREFER_PARTNER_API` (defaults to `true` in Docker Compose with `spotify-tokener`, and `false` in Portable/Desktop builds and staged `.env.example`) plus optional `SPOTIFY_SP_DC` and `SPOTIFY_TOKEN_ENDPOINT`.
  - Added a **Music Providers (Spotify, Deezer, Apple Music)** section to **Cadence Manager** (`windows/manager-ui.ts`) covering Spotify Client ID/Secret/Token Endpoint/Partner API, Deezer enable/Master Key/ARL, and Apple Music enable/token settings.
- Cleaned up and sped up **Test Suite & GitHub Actions Workflows** (`tests/*.test.ts`, `.github/workflows/release.yml`, `.github/workflows/docker-publish.yml`, `Dockerfile`, `desktop/src-tauri/Cargo.toml`):
  - Passed explicit `tempDir` to `CadenceDatabase(tempDir)` across DB-backed tests for strict cross-file isolation, replaced unnecessary real-time sleeps with deterministic deferred gates/event hooks, and silenced expected negative-test console output.
  - Added Bun dependency caching, `Swatinem/rust-cache@v2`, single-job `web/dist` and Lavalink/plugin artifact sharing (`--lavalink-cache-only` + `versions.json`), and `--no-install-recommends` Linux installs in `release.yml`, plus `lto = "thin"` / `codegen-units = 4` in `desktop/src-tauri/Cargo.toml`.
  - Added concurrency cancellation, parallel `build-cadence` and `build-lavalink` jobs, conditional QEMU setup for `arm64`, and BuildKit Bun cache mounts in `docker-publish.yml` and `Dockerfile`.

## [0.3.7] - 2026-12-09

- Added **Automatic Update Checks** across Cadence Manager and the Web Dashboard (`shared/update.ts`, `windows/manager.ts`, `windows/manager-ui.ts`, `server/web.ts`, `web/src/components/SettingsView.tsx`):
  - **Cadence Manager** now checks GitHub Releases automatically on launch (4s delay) and every 6 hours (`checkUpdatesOnLaunch`, enabled by default), adds an **Auto-Check for Updates** toggle in Settings, a **Check for Updates** button under Portable Tools, and shows an update badge + dismissible banner with release notes, direct download, and release page links.
  - Added `/api/manager/updates`, `/api/manager/updates/check`, and `/api/manager/open-update` Manager endpoints, plus `POST /api/system/check-updates` and an **Updates** status row in **Settings -> System**.
- Changed release `.zip` archive extraction to use a single stable `Cadence/` root folder (`PORTABLE_ARCHIVE_ROOT_FOLDER` in `scripts/build-portable.ts`):
  - While downloadable archives keep versioned filenames (`Cadence_<platform>_<arch>-v<version>.zip`), extracting any release now produces a consistent `Cadence/` folder instead of a version-specific folder name, so upgrading in place preserves `data/`, `.env`, `jre/`, and `logs/`.
  - Updated `scripts/extract-release-notes.ts` and `docs/docs/guides/portable/index.html` to document in-place upgrades and automatic update checks.

## [0.3.6] - 2026-12-09

- Fixed repeating visible Windows console (`cmd`) flashes in **Cadence Manager** (`windows/manager.ts`):
  - Added `buildHiddenSpawnOptions` (`windowsHide: true`, `stdin: "ignore"`) across every Windows child process spawn (`reg.exe`, `java.exe`, `powershell.exe`, `taskkill`, and `cadence-runtime.exe --server`), eliminating console windows when running under the GUI desktop app (`Cadence.exe`).
  - Replaced `cmd /c start` browser launches on Windows with `rundll32.exe url.dll,FileProtocolHandler` via `buildBrowserOpenCommand` so opening the Manager or Web App never flashes a shell window.
  - Added 30-second caching for `PortableManager.isAutostartEnabled()` (immediately updated on `setAutostart()`, with `GET /api/manager/autostart` still forcing a live check) so the 2-second Manager UI status poll no longer repeatedly spawns `reg.exe`.

## [0.3.5] - 2026-12-09

- Added the native **Tauri v2 Desktop App** (`desktop/`) for **Cadence Manager** across Windows, macOS, and Linux Desktop:
  - Launches **Cadence Manager** inside a standalone native OS WebView window (Edge WebView2 on Windows, WKWebView on macOS, WebKitGTK on Linux Desktop) with zero browser tabs/URL bar, single-instance focus handling (`tauri-plugin-single-instance`), native System Tray controls, and close-to-tray (`WindowEvent::CloseRequested`).
  - Added `POST /api/manager/open-web` (`windows/manager.ts`, `windows/manager-ui.ts`) so **Open Cadence Web App** opens the music dashboard in your system browser from the native desktop window, and updated macOS LaunchAgent / `runtime/` root path resolution.
  - Updated `scripts/build-portable.ts` (`--desktop-bin`) to package `Cadence.exe` (Windows), `Cadence.app` + `Cadence.command` (macOS), and `cadence` + `start-cadence.sh` (Linux Desktop) alongside `runtime/cadence-runtime`.
  - Updated `.github/workflows/release.yml` to compile native Tauri v2 binaries on all 6 GitHub-hosted runners (`windows-latest`, `windows-11-arm`, `macos-15-intel`, `macos-latest`, `ubuntu-24.04`, `ubuntu-24.04-arm`), and clearly separated **Desktop App Downloads** from **Linux Server / Docker Compose** in `scripts/extract-release-notes.ts`, `README.md`, and `docs/`.

## [0.3.4] - 2026-12-09

- Renamed **Cadence Portable Manager** to **Cadence Manager** across the manager dashboard (`windows/manager-ui.ts`) and desktop daemon/tray labels (`windows/manager.ts`).
- Replaced the top-left `C` placeholder logo in the Cadence Manager header with the official **Cadence icon-only brand mark** (`/brand/icon-accent-mask.png` and `/brand/icon-inner-mask.png`, served from `windows/manager.ts`) and updated the documentation screenshot (`docs/assets/images/portable-manager-preview.png`).

## [0.3.3] - 2026-12-09

- Replaced synthetic SVG UI mockups in the documentation site with **real app screenshots** (`docs/assets/images/dashboard-overview.png` and `docs/assets/images/portable-manager-preview.png`) in `docs/index.html` and `docs/docs/guides/portable/index.html`.
- Fixed text overflow, badge clipping, and connector arrow alignment across all architecture and feature SVG diagrams (`docs/assets/images/rbac-tiers.svg`, `docs/assets/images/architecture-overview.svg`, `docs/assets/images/audio-precache-flow.svg`, and `docs/assets/images/discord-controller-preview.svg`).

## [0.3.2] - 2026-12-09

- Unified the **Portable Desktop Edition** into a **single executable** across Windows, macOS, and Linux (`windows/entry.ts`, `windows/manager.ts`, `windows/manager-ui.ts`, `scripts/build-portable.ts`):
  - Collapsed the Windows portable distribution to **one executable (`Cadence.exe`)** with zero `.NET` SDK dependency (self-spawns `Cadence.exe --server`, embeds the application icon + `--windows-hide-console`, performs loopback single-instance focus detection, and spawns a built-in hidden Windows PowerShell WinForms `NotifyIcon` tray helper).
  - Added cross-platform builds across **64-bit** targets (`windows_x86-64`, `windows_arm64`, `mac_x86-64`, `mac_arm64`, `linux_x86-64`, `linux_arm64`) packaged as `Cadence_<platform>_<arch>-v<version>.zip` (32-bit `x86` is not supported by Bun or Lavalink v4).
  - Extended Portable Manager (`http://127.0.0.1:8787`) with cross-platform login autostart (Windows Registry Run, macOS `LaunchAgents` plist, Linux XDG `.desktop`), cross-platform Adoptium Temurin Java 21 `.zip`/`.tar.gz` installation, native `open`/`xdg-open`/`explorer.exe` integration, and macOS/Linux launch scripts (`Cadence.command` / `start-cadence.sh`).
- Added **Automatic GitHub Releases with Changelog Notes** (`.github/workflows/release.yml`, `scripts/extract-release-notes.ts`):
  - Automatically triggers on `package.json` / `CHANGELOG.md` updates on `main` (when the `v<version>` release does not yet exist), `v*.*.*` tags, or manual workflow dispatch.
  - Builds all 6 portable `Cadence_<platform>_<arch>-v<version>.zip` archives + `SHA256SUMS.txt` and publishes the GitHub Release using the matching release notes extracted directly from `CHANGELOG.md` (`Node 24`-native GitHub Actions throughout).
- Expanded and refreshed the **Documentation Site** (`docs/`):
  - Added 3 new guides: **Portable Desktop App** (`docs/docs/guides/portable/`), **Audio Pre-Caching & DSP** (`docs/docs/guides/audio-performance/`), and **Community, Live Lyrics & Wrapped** (`docs/docs/guides/community-and-wrapped/`).
  - Added 6 custom SVG architecture & UI preview diagrams (`docs/assets/images/*.svg`), refreshed all existing guides, updated the sidebar navigation across all pages + `scripts/sync-changelog-docs.ts`, and expanded the client-side docs search index (`docs/assets/site.js`).

## [0.3.1] - 2026-12-09

- Added **Next-Track Audio Pre-Caching** (`server/audioCache.ts`, `server/music.ts`, `server/web.ts`, `server/config.ts`) for near-instant track transitions:
  - Added bounded in-memory LRU audio pre-caching (`AUDIO_PRECACHE_ENABLED`, `AUDIO_PRECACHE_MAX_MB` default `64`, `AUDIO_PRECACHE_MAX_MINUTES` default `15`, and `INTERNAL_CALLBACK_URL`) that pre-fetches the next 1-2 upcoming resolved YouTube / YouTube Music audio streams (`ANDROID_VR` with `IOS` fallback, preferring Opus `251 -> 250 -> 249` then AAC `140`) in the background.
  - Added per-process HMAC-SHA256 signed `/api/internal/audio-cache/:key` `GET`/`HEAD` endpoints with full HTTP `Range` (`206 Partial Content` / `416`) support and compression bypass so Lavalink can stream and seek cached audio instantaneously.
  - Preserved `originalEncoded` in `trackToDTO()` so playlists, history, and session snapshots never persist ephemeral cache URLs, with automatic silent fallback to `originalEncoded` in `trackError` / `trackStuck` if a cached stream fails.
  - Updated `lavalink/application.yml` to skip failed playback lookups on the search-only `MUSIC` client (`clientOptions.MUSIC.playback: false`) and tuned `bufferDurationMs: 250` / `frameBufferDurationMs: 600` for snappier track startup.
- Added **Portable Windows Edition (`.zip`)** (`windows/manager.ts`, `windows/manager-ui.ts`, `windows/tray/CadenceTray.csproj`, `windows/tray/Program.cs`, `scripts/build-windows-portable.ts`):
  - Zero-install portable distribution bundling `Cadence.exe` (native `.NET 8` Windows System Tray launcher), `cadence-manager.exe`, `cadence-server.exe`, and `lavalink/`.
  - Added an offline-ready **Windows Manager Dashboard** (`http://127.0.0.1:8787`) with service Start/Stop/Restart controls, real-time redacted SSE logs, `.env` + `manager-config.json` editing, one-click Adoptium Temurin Java 21 portable installation, SQLite backups, Explorer shortcuts, and **Start with Windows** (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`) login autostart.
- Fixed GitHub Actions Node 20 deprecation warnings, GHCR `unknown/unknown` manifest entries, and added Windows CI releases:
  - Upgraded `.github/workflows/pages.yml` (`actions/checkout@v7`, `oven-sh/setup-bun@v2`, `actions/configure-pages@v6`, `actions/upload-pages-artifact@v5`, `actions/deploy-pages@v5`) and `.github/workflows/docker-publish.yml` (`checkout@v7`, `docker/setup-qemu-action@v4`, `setup-buildx-action@v4`, `login-action@v4`, `metadata-action@v6`, `build-push-action@v7`) to Node 24-native action versions.
  - Added `provenance: false` and `sbom: false` to both `docker/build-push-action@v7` steps in `.github/workflows/docker-publish.yml` to eliminate the extra `unknown/unknown` attestation manifest on GHCR.
  - Added `.github/workflows/windows-portable.yml` to build and upload `Cadence-v<version>-windows-portable.zip` on manual dispatch and attach it to `v*.*.*` GitHub Releases.

## [0.3.0] - 2026-12-09

- Fixed critical and high-severity RBAC, cross-guild IDOR, and Bot Owner privilege issues:
  - Fixed cross-guild IDOR in `CadenceBot.hasGuildAccess()` (`server/bot.ts`) and `/api/stats*` (`server/web.ts`) so non-members cannot read another server's Wrapped stats, PNG cards, or listener lists when `accessRoleIds` is empty.
  - Enforced guild membership and `hasGuildAccess()` checks on WebSocket `getLyrics`, `findInitialGuildForUser`, and `sendInitialSnapshot` (`server/ws.ts`).
  - Aligned Tier 2 DJ / Vote-Skip RBAC across WebSocket (`playTrack`, `playPrevious`, `restoreSession`, `seek`) and Discord (`/seek`, `/replay`, `/forward`, `/rewind`, `/restore`, `?replay`, `?ff`, `?rw`, `?restore`), and updated `/remove` (`server/bot.ts`) to use `canRemoveTrack()` so Tier 1 users can remove their own queued tracks.
  - Removed server-wide `guild_settings` (`pauseOnEmpty`, `pauseOnEmptySeconds`) mutation from WebSocket `updatePreferences` (`server/ws.ts`), keeping Empty VC Auto-Pause restricted to Tier 3 Server Settings.
  - Wired `MusicService.setBotOwnerChecker()` (`server/music.ts`, `server/bot.ts`) so Bot Owners configured via `.env` or Discord Teams pass `isPrivileged` checks.
- Fixed audio playback, queue, Autoplay, Sleep Timer, and Empty VC state bugs (`server/music.ts`):
  - Coordinated `trackStuck` one-shot stall recovery with `lavalink-client`'s `autoSkip` behavior so stalled recovery restores displaced upcoming tracks and avoids duplicate play history.
  - Updated `MusicService.shuffle()` (`shuffleManualQueue`) to shuffle only manual queue tracks while keeping Autoplay recommendations separated at the tail of the queue.
  - Fixed `allowDuplicates = false` in `enqueue()` so `blacklistedTerms` and `maxTrackDurationMinutes` guardrails are preserved instead of overwritten.
  - Enforced `blacklistedTerms`, `maxTrackDurationMinutes`, and `ytmHideMusicVideos` across `handleAutoplay()`, `populateAutoplayQueue()`, and `startMix()` with no unfiltered fallback, and keyed `autoplayInFlight` by generation to eliminate deadlocks after `dismissQueue()`, `startMix()`, or `toggleAutoplay(false)`.
  - Handled `end_of_track` Sleep Timers in `queueEnd`, preserved `trackStart` cleanup on `pendingSleepPause`, stopped marking manually paused players as `autoPausedByEmptyVc`, cleared `queueLoopWrapped` when leaving Queue Loop, validated `inlineVideos[0]` channel fallbacks in `getArtistProfile()`, and rejected deafened vote-skip attempts upfront when `ignoreDeafenedListeners` is enabled.
- Fixed Discord bot, auth, database, and logging edge cases:
  - Added `OWNER_USER_ID` env var support (`server/config.ts`) and stopped System Settings DB helpers (`server/db.ts`) from snapshotting `.env` credentials into `app_config` with `setup_completed = 1`; preserved explicit `"UTC"` server timezone (`timezone_explicit`) across restarts.
  - Guarded `startLiveLyricsSession` (`server/bot.ts`) with monotonic `liveLyricsGenerations` to prevent orphaned messages and leaked intervals, preserved `positionSync` / `lavalinkStatusChange` handlers across `CadenceBot.resetClient()`, fixed `cadence:stop` confirmation timing and `handleButton` auth/controller tracking, fixed `?related` in Dedicated Request Channel mode, and deduplicated Monthly Wrapped personal DMs (`last_wrapped_dm_month`).
  - Improved `resolveUserGuildContext()` uncached member fetching and OAuth admin fallback, hardened `server/logger.ts` secret redaction, standardized remaining plain-text bot replies and `?grab` DM onto `EmbedBuilder` cards, disconnected active WS sessions on `/api/auth/logout`, aligned `canAccessSystem` with `/api/system/*`, stripped `requester` from shared endpoint caches, bounded `dailyRecCache` with `TtlCache`, deduplicated concurrent OAuth2 token refreshes (`server/auth.ts`), and hydrated `botOwnerIds` on `Events.GuildCreate`.
- Fixed Web & Mobile UI, gesture, navigation, and accessibility bugs:
  - Fixed mobile Now Playing morph elements (`miniBarRef`, `miniBarBgRef`, `scrimRef`, `artRef`) flashing visible/unpositioned when opening from an idle `current === null` state (`web/src/components/NowPlayingView.tsx`).
  - Fixed boot/reconnect `/api/me` refresh throttling (`web/src/App.tsx`), artist/playlist drill-down `viewHistory` + `reconcilePopState` Back stack handling (`web/src/utils/navigation.ts`), `Escape` revert handling in `useVolumeControl` and `NumericSlider`, cross-guild `useCadenceSocket` isolation, `useGlobalLongPress` ContextMenu click exemption & native `contextmenu` cancellation, and debounced Server Settings flushing on unmount/server switch (`web/src/components/SettingsView.tsx`).
  - Improved accessibility (`aria-hidden` / `inert` on hidden mobile Now Playing layers, separated `<PlayerBar>` interactive buttons, disabled `ownerOnlyInvites` switch for non-bot-owners), added live mobile Sleep Timer countdown ticks and `MobileSeekBar` cancel handlers, gated Community Playlist creation when no server is selected, fixed `SwipeableQueueRow` swipe reset on duplicate tracks, and cleared stale subject tracks when closing Now Playing.
- Fixed Docker, Lavalink, CI, changelog rendering, and documentation issues:
  - Added `.dockerignore`, pruned `devDependencies` in `Dockerfile`, added `build:` keys, `./data` default mount, configurable port/env forwarding, and `service_healthy` in `docker-compose.yml`, added `HEALTHCHECK` to `lavalink/Dockerfile`, prevented duplicate plugin JARs in `lavalink/entrypoint.sh`, and restored `400ms`/`1000ms` Lavalink buffers in `lavalink/application.yml`.
  - Added a `verify` CI gate to `.github/workflows/docker-publish.yml`, expanded `.githooks/pre-commit` to run `typecheck` and `bun test`, fixed `renderInlineMarkdown` in `scripts/sync-changelog-docs.ts` for bold inline code, and updated `README.md`, `.env.example`, and `docs/` pages.

## [0.2.25] - 2026-12-08

- Fixed mutual Discord servers disappearing after a restart or once Discord's 7-day OAuth2 access token expires (forcing sign-out/sign-in while playback still worked):
  - Persisted OAuth2 `refresh_token` and `token_expires_at` on `sessions` (`server/db.ts`) and added automatic token refresh in `fetchDiscordUserGuilds` (`server/auth.ts`) before expiry or on `401`.
  - Added bot-side mutual guild fallback in `CadenceBot.getUserGuildContext` and `resolveUserGuildContext` (`server/bot.ts`) so active mutual servers from the bot's live guild cache are always returned even when OAuth `/users/@me/guilds` fails or for older sessions without a refresh token.
  - Auto-refreshed `/api/me` in `web/src/App.tsx` whenever the WebSocket reconnects after a restart or the bot finishes booting.
- Added **Bot Owner-Only Server Invites** (`ownerOnlyInvites` under **Settings -> System**, `app_config.owner_only_invites`, and `POST /api/system/invites` restricted to the Bot Owner):
  - Hides dashboard invite links and invitable servers in `TopBar` / `LoginView` for everyone except the Bot Owner (broadcast live over WebSocket via `wsHub.broadcastMeta`).
  - Enforces the restriction on Discord (`Events.GuildCreate` in `server/bot.ts`): automatically leaves any newly joined server not invited by a Bot Owner (verified via `AuditLogEvent.BotAdd` or guild ownership / ManageGuild fallback) and notifies the Bot Owner via DM embed.

## [0.2.24] - 2026-12-08

- Added background **next-track pre-resolution** (`MusicService.preloadNextTracks` and `pickTracksToPreload` in `server/music.ts`): while a song is playing or whenever the queue updates, Cadence automatically pre-resolves up to the next 2 upcoming `UnresolvedTrack`s (from Artist pages, Playlists, History, Restored sessions, Recommendations, or Spotify/Deezer, including Queue Loop wrap-around tracks) in the background so their Lavalink `encoded` payloads are ready before the current track finishes, preserving `userData` (`isAutoplay`, `addedBy`) and `requester`.

## [0.2.23] - 2026-12-08

- Silenced Discord **Live Synced Lyrics** chat messages (`startLiveLyricsSession` in `server/bot.ts`) using `MessageFlags.SuppressNotifications` (`@silent`) and `allowedMentions: { parse: [] }` on both initial posts and `liveLyricsRepostNewest` reposts so updating lyrics never triggers notification sounds, popups, or mentions for listeners in VC or Discord while preserving newest-message reposting.

## [0.2.22] - 2026-11-29

- Fixed **Popular** and **Recent** sorting in the Artist view across **Auto**, **YouTube Music**, and **YouTube** sources:
  - **Popular** now strictly sorts YouTube Music artist catalogs and YouTube channel videos by highest plays / views first (`formatPlayOrViewCount` displays `plays` for YouTube Music tracks and `views` for YouTube videos in `ArtistView.tsx`).
  - **Recent** now loads the artist's newest official **Singles & EPs** and **Albums** releases ordered by release year descending on YouTube Music, and chronological **Latest** channel uploads on YouTube / Auto.
  - Added automatic YouTube `@handle` channel discovery from an artist's official YouTube Music **Videos** shelf so switching between **YouTube Music**, **YouTube**, **Popular**, and **Recent** stays locked to the real creator channel even when opened without a seed track.

## [0.2.21] - 2026-11-29

- Reverted the `0.2.19` search-heuristic artist matcher (`doesTrackMatchArtist` / `<artist> - song name` title matching and `"<artist>" - Topic` / `"<artist>" music` video search queries) and replaced it with true **Artist Page** and **YouTube Channel Page** entity resolution.
- Added native YouTube Music Artist Page browsing in `server/music.ts` (`music.youtube.com/youtubei/v1/next` linked track artist `browseId` extraction, `music.youtube.com/youtubei/v1/search` Artists-only entity resolution when no seed track is present, and `music.youtube.com/youtubei/v1/browse` for the real Artist header, monthly audience / subscriber subtitle, full **Top songs** + **Videos** playlists, and **Fans might also like** related artists) paired with YouTube Channel `/videos` (`Popular` / `Latest`) resolution.
- Updated `ArtistView` (`web/src/components/ArtistView.tsx`) to display monthly audience / subscriber stats and clickable **Fans might also like** related artist cards that navigate directly by `browseId` to each related artist's real page.

## [0.2.20] - 2026-11-29

- Fixed Artist pages opening the wrong creator when multiple artists or channels share a name by passing the clicked song's track context (`trackId`, `trackUri`, `trackAuthor`) from every view (`ArtistLinks`, `ContextMenu`, `NowPlayingView`, `PlayerBar`, `HomeView`, `LibraryView`, `ExploreView`, `PlaylistDetailView`, `SearchResultsView`, `TopBar`, `ArtistView`) to `/api/artist`.
- Added exact YouTube channel resolution in `MusicService.getArtistProfile` (resolving the owning YouTube channel via video oEmbed / watch metadata, parsing both modern `lockupViewModel` and classic channel grids for **Recent** uploads and **Popular** chip continuations, and falling back cleanly on multi-artist collaborations or non-YouTube sources).
- Updated `ArtistView` to display the resolved channel's real avatar (via `/api/artwork`) and clickable `@handle` / channel link badge in the artist header.

## [0.2.19] - 2026-11-29

- Added an **Autoplay Refresh** button in the Now Playing Autoplay section (`refreshAutoplay` WebSocket action) to immediately generate a fresh batch of Autoplay suggestions for the current track and mood.
- Moved **Timezone & Live Clock** settings from **Settings -> Server** into **Settings -> System** (backed by `app_config.system_timezone` and `POST /api/system/timezone`), serving as the default timezone for date/time displays and Wrapped schedules.
- Fixed Artist matching returning unrelated superstring channels (such as `LimeAndToys` or `Super Lime` appearing on the `Lime` artist page) by adding strict artist boundary/tag matching (`doesTrackMatchArtist`) and music-focused YouTube queries in `MusicService.getArtistProfile`.
- Added **Hide Official / Music Videos on YouTube Music** (`ytmHideMusicVideos` server setting under **Settings -> Server** and `/settings ytmvideos`) to filter out Official Video, Music Video, and MV uploads from YouTube Music searches, Discord autocomplete, and Autoplay while still showing them in Artist Popular songs.
- Added **Make Community** for personal **local playlists only** (unavailable on synced playlists) in `PlaylistDetailView` and `ContextMenu` (`publishPlaylistToCommunity`), publishing a copy to the current server's Community Playlists with contributor attribution.
- Added **Make Local Copy** for synced playlists in `PlaylistDetailView` and `ContextMenu` (`duplicatePlaylistAsLocal`), creating an editable standalone local playlist detached from the synced URL.
- Added **Keep Live Lyrics as Newest Message** (`liveLyricsRepostNewest` toggle under **Settings -> Server** and `/settings lyrics keep_newest`) so when another message is sent after the live lyrics embed, the next line refresh deletes the older embed and posts a fresh one at the bottom of chat.
- Added **Queue History Snapshots & Session Restore** (`guild_queue_snapshots` SQLite table, automatic debounced + shutdown snapshot saving, a **Restore Last Session** button in Now Playing when the queue is empty, and Discord `/restore` + `?restore` commands, bringing Cadence to **42** global slash commands).
- Added **Queue Guardrails** (`maxTrackDurationMinutes` 0-360m cap and `blacklistedTerms` up to 50 track IDs, channels, or keywords) under **Settings -> Server** and `/settings guard`, enforced across manual enqueue and Autoplay.
- Added **Dedicated Music Request Channel Mode** (`requestChannelId` under **Settings -> Server** and `/settings requestchannel`), allowing members to type any song title or URL directly without `/` or a prefix while auto-cleaning user messages and keeping the Music Controller pinned at the bottom.

## [0.2.18] - 2026-11-29

- Fixed old Discord bot messages (including `/related` and `?related` menus and follow-up confirmations) not being deleted automatically by routing all non-controller public replies through `editAndTrackReply` / `trackBotReply` with self-delete protection.
- Standardized **all** Discord bot responses (slash replies, prefix commands, button/menu responses, and errors) onto consistent `EmbedBuilder` cards (`buildBotEmbed`), and documented this requirement in `AGENTS.md` and `CONTRIBUTING.md`.
- Added **Community Playlists** to the **Home** page (`HomeView.tsx`) directly under **Recommended for today** and above **Your playlists**.
- Added **Live Synced Lyrics in Discord Chat** (`liveLyricsInChat` server setting under **Settings -> Server** and `/settings lyrics`), editing a single live synced lyrics embed in place line-by-line during playback and automatically deleting it when the song finishes or the setting is toggled off.
- Added **Discord `/community` Slash Commands** (`/community list|view|create|add|savequeue|play`) synced live with the web dashboard, bringing Cadence to **41** global slash commands.
- Added **Listener Presence Pill** (live active VC listener avatar stack + popover in `TopBar` and `NowPlayingView`) and **Listener Vote-Skip** (`voteSkipEnabled` + `voteSkipPercent` threshold in **Settings -> Server**, `/settings voteskip`, Web PlayerBar, Discord `/skip`, `?skip`, and Music Controller button).
- Added **Track Request Limits** (`maxTracksPerUser`) and **Queue Fairness (Round-Robin Mode)** (`fairQueue` via `interleaveFairQueue` in `shared/queue.ts`), configurable in **Settings -> Server** and `/settings queue`.
- Added **Listening Stats & Server Wrapped** (`Library -> Wrapped` tab, `/api/stats`, `/api/stats/card.png`, `/api/stats/send-dm`, zero-dependency PNG card generator in `server/wrapped.ts`, Discord `/wrapped [scope] [period] [dm]`, and optional scheduled monthly Server Wrapped + DM delivery).
- Added **Server Timezone** (`timezone` IANA setting under **Settings -> Server** and `/settings timezone`) with a live-ticking **Server Date & Time** clock display.

## [0.2.17] - 2026-11-29

- Added per-server **Community Playlists** (`guild_playlists` table, real-time WebSocket sync, **Library -> Community** tab, and **Save to playlist** modal support) where members of a Discord server can collaborate on shared playlists and see contributor attribution (`Added by <username>`) on every track.
- Added a **Sleep Timer** across Discord (`/sleeptimer` slash command + `?sleeptimer`/`?sleep` prefix command) and the web dashboard (PlayerBar popover + Mobile Now Playing controls) supporting countdown durations (`1 - 480` min) or **End of current song**, with selectable **Pause** or **Disconnect** actions and live countdown badges.
- Fixed **Artist** view **Popular** (most watched) and **Recent** (upload date) sorting by querying YouTube search directly with view-count (`sp=CAMSAhAB`) and upload-date (`sp=CAISAhAB`) sort parameters and displaying formatted view counts and publish dates on artist tracks.
- Expanded localization coverage across all 6 supported languages (`en`, `es`, `ja`, `id`, `de`, `fr`) from 46 to 96 keys in `shared/i18n/locales/`, wiring translated strings into PlayerBar, Now Playing, Library, Community Playlists, Playlist Detail, Save to Playlist modal, and Artist views.
- Fixed the GitHub Pages documentation site's right-side **On this page** table of contents (`docs/assets/site.js`) so bottom headings highlight accurately when scrolled to the bottom of a page and active TOC links stay scrolled into view.
- Fixed wrong/unrelated track thumbnails (`TrackArtwork.tsx`, `server/music.ts`) by restricting YouTube video ID fallback strictly to genuine YouTube / YT Music tracks and resetting artwork candidate indices synchronously whenever the active track changes.
- Fixed Discord `/play` autocomplete "Loading options failed" timeouts and "Command is outdated" prompts after restarts by adding a 60s autocomplete cache with tight timeout guards + guaranteed fallback option, and skipping redundant global `commands.set()` overwrites when live command schemas already match.

## [0.2.16] - 2026-11-29

- Enabled global mobile touch long-press (`useGlobalLongPress`) across the entire dashboard so holding any track, playlist, card, search result, history entry, sidebar playlist, mobile mini-player bar, or mobile Now Playing cover art behaves just like desktop right-click and opens Cadence's action sheet using your configured **Long-Press Detector Delay** (`200ms - 1200ms`).
- Preserved queue row swipe-to-remove and drag-handle coordination without double-firing, suppressed trailing tap clicks and native browser image callouts after long-press, and added unit tests (`tests/longPress.test.ts`).

## [0.2.15] - 2026-11-29

- Fixed the **Current song** jump button flickering and disappearing after scrolling stops by switching to `IntersectionObserver`, keeping the button mounted with CSS transitions, removing `content-visibility: auto` from queue rows, and preventing viewport height resizes from re-triggering auto-scroll.
- Updated **Save** queue (both the web Now Playing view and Discord `/playlist savequeue`) to save the entire manual queue timeline in chronological order (previous tracks, current track, and upcoming manual tracks) while excluding Autoplay recommendations and live streams.
- Hardened Discord slash command registration so `/related` and all other commands appear reliably in Discord's `/` command picker: explicitly set Guild contexts and GuildInstall integration types on all 38 commands, run command sync independently of Lavalink initialization with retries and response verification, and clear stale guild-scoped commands on startup.
- Added automated regression tests covering Discord command API limits, definition/handler/`/help` parity, command sync retry & stale guild cleanup (`tests/bot.test.ts`), queue saving (`tests/queue.test.ts`), and changelog-to-docs sync (`tests/changelog.test.ts`).
- Revamped `CONTRIBUTING.md`, added `CODE_OF_CONDUCT.md`, added `CHANGELOG.md` with automated docs synchronization (`bun run sync:changelog`), updated `AGENTS.md`, and added GitHub Issue and Pull Request templates.

## [0.2.14] - 2026-11-29

- Replaced full-queue 1.5s `playerUpdate` WebSocket broadcasts with lightweight 4s `positionSync` heartbeats that skip React re-renders when client interpolation is already within 1.2s, and switched `broadcastGuild`, `broadcastPosition`, `broadcastToast`, and `broadcastMeta` to single-pass JSON serialization.
- Added bounded read-through in-memory caches for SQLite guild settings and user preferences alongside WAL tuning (`PRAGMA synchronous = NORMAL`, `PRAGMA busy_timeout = 5000`).
- Added HTTP compression (`hono/compress`, bypassing `/ws` and binary `/api/artwork`), `Cache-Control: public, max-age=31536000, immutable` for hashed Vite `/assets/*`, RAM-cached `index.html` with `mtime` revalidation, and bounded LRU/TTL caches with in-flight deduplication (`server/cache.ts`) for `/api/search/suggest`, `/api/explore`, `/api/artist`, and `/api/related`.
- Code-split secondary views and modals via `React.lazy()` (with idle prefetch for `NowPlayingView`) and configured Rolldown vendor chunking (`vendor-react`, `vendor-icons`), shrinking the main app chunk from 604.5 kB to 149.1 kB with zero chunk warnings.
- Memoized `TrackArtwork`, `ArtistLinks`, `Sidebar`, and `PlayerBar`, and stabilized callback props in `App.tsx`.

## [0.2.13] - 2026-11-29

- Added automatic scrolling to the currently playing track in the **Now Playing / Up Next** queue timeline along with a floating **Current song** jump button when scrolled away.
- Upgraded the **Artist** view and `/api/artist` endpoint with **Popular / Recent** sorting, an audio **Source** switcher (`Auto`, `YT Music`, `YouTube`, `Spotify`, `SoundCloud`, `Deezer`), inline refresh states, and moved **Show all / Show less** to the bottom of the songs catalog.
- Removed the Autoplay button from the bottom player bar controls, keeping Autoplay and mood filters inside the **Now Playing / Up Next** queue panel.
- Added the Discord `/related` slash command (and `?related` / `?rel` prefix command) displaying related tracks with interactive **Play Next** / **Add to Queue** toggle buttons and a dedicated server setting (`relatedPlayNext`) configurable under **Settings -> Server** and `/settings related`.

## [0.2.12] - 2026-11-29

- Extended the mobile **Now Playing** hero scrim across the full viewport to prevent hard edges behind the rounded sheet during vertical drag transitions.

## [0.2.11] - 2026-11-29

- Extended the mobile **Now Playing** hero scrim past rounded sheet corners for cleaner visual continuity.

## [0.2.10] - 2026-11-29

- Smoothed GPU-driven mobile animations, fixed mobile queue drag handling, and hid desktop hover row actions on touch mobile viewports.

## [0.2.9] - 2026-11-29

- Switched mobile **Now Playing** morph transitions to GPU-only transforms and refined predictable halfway vs fullscreen snapping thresholds.

## [0.2.8] - 2026-11-29

- Kept the bottom **Up Next / Lyrics / Related** tabs visible in the mobile **Now Playing** sheet and smoothed `requestAnimationFrame` artwork morphing.
- Upgraded GitHub Pages workflow (`pages.yml`) to `upload-pages-artifact` v4 with split build and deploy jobs.

## [0.2.7] - 2026-11-26

- Redesigned mobile **Now Playing** 3-state drag transitions (`collapsed`, `half`, and `full`) into a continuous 60fps morph powered by pure geometry helpers (`mobileSheet.ts`) and CSS custom properties.
- Anchored the title, seek bar, and transport buttons 4px above the rising sheet through halfway expansion while smoothly crossfading the artwork card into a full-bleed edge-to-edge top hero backdrop.
- Added a 68px fullscreen compact top mini-player bar with track art, title, play/pause, skip, and pull-down gesture support while preserving the **Up Next | Lyrics | Related** tabs underneath.

## [0.2.6] - 2026-11-26

- Centered toast notifications horizontally with even left/right gutters on mobile viewports while preserving top-right placement on desktop.
- Updated mobile **Now Playing** sheet dragging so the title, progress bar, and playback transport controls translate smoothly up and down with the sheet between collapsed and halfway states.
- Filled the played portion of the mobile **Now Playing** progress bar and volume slider with the active accent color across mobile WebKit/Chromium browsers.
- Disabled native HTML5 row hold-to-drag on coarse touch pointers so holding anywhere on a queue track only opens the long-press action menu, keeping the right-side two-bar handle dedicated to reordering.
- Made mobile swipe-to-remove trigger immediately with velocity flick support and constrained the red delete backdrop strictly to the exposed gap behind the sliding row.

## [0.2.5] - 2026-11-26

- Measured mobile **Now Playing** compact hero height dynamically with `ResizeObserver` so the halfway Up Next / Lyrics / Related sheet never overlaps playback controls or text.
- Rebuilt mobile sheet dragging around 60fps direct CSS-variable transforms with velocity flick thresholds, generous handle + tab bar touch zones, live cover art/hero drag follow, top-of-list pull-down handoff, and global `overscroll-behavior-y: none` to stop accidental pull-to-refresh.
- Replaced the single-sentinel history listener with a depth-synchronized Back button stack so Android/browser Back cleanly steps down through context menus, modals, full/half sheet states, Now Playing, and subviews.
- Fixed desktop TopBar search dropdowns overlapping Now Playing (header `z-30` vs desktop overlay `z-20`), prevented mobile virtual keyboard resize events from dismissing open bottom action sheets, and reduced Lavalink audio buffer & volume RPC latency.

## [0.2.4] - 2026-11-26

- Restored the v0.2.2 halfway-expanded mobile **Now Playing** queue, lyrics, and related sheet layout while adding 3-state vertical drag-to-full-screen (collapsed, halfway hero, and full-screen drawer) plus 3-step hardware Back button unwinding.
- Removed mini-player and artwork horizontal swipe gestures and fixed desktop grid column width containment (`min-w-0` / `max-lg:` mobile sheet scoping) so long track titles and mobile AMOLED backdrops never clip or bleed into the desktop Now Playing view.

## [0.2.3] - 2026-11-26

- Stabilized web and mobile volume sliders via shared debounced drag handling, optimistic client state locks, and initialized Lavalink volume tracking to eliminate stuttering and slider snap-backs.
- Added a typeable **Long-Press Detector Delay** slider (`200ms - 1200ms`) under **Settings -> Accessibility** controlling touch hold timing on queue tracks.
- Refined mobile **Now Playing** ergonomics: removed the top lyric pill toggle, disabled tap-to-pause/darkening/seek overlay on mobile cover art, added horizontal swipe gestures on mini-player and cover art for track skipping, and enabled full-screen sliding expansion for the **Up next**, **Lyrics**, and **Related** drawer with a compact mini-player header.
- Hid horizontal scrollbars beneath mobile mood and filter chips, enabled mobile virtual keyboard Search/Enter submission, and wired hardware Back button navigation across modals, sheets, Now Playing, and views.

## [0.2.2] - 2026-11-26

- Added horizontal swipe-left or swipe-right gestures to remove tracks from Previous, Manual, and Autoplay queues on touch devices (revealing a coral-red delete backdrop).
- Added long-press (`450ms`) gesture support on queue tracks and upgraded the mobile context menu into a YouTube Music style bottom action sheet with quick-action tiles (**Play next**, **Save to playlist**, **Share**).
- Upgraded the mobile **Now Playing** queue drawer to smoothly slide up and down interactively via touch drag or tap, with smooth slide-up and slide-down transitions when opening or closing Now Playing on both desktop web and mobile.

## [0.2.1] - 2026-11-26

- Fixed **Larger Interactive Touch Targets** layout stretching on inline artist links, circular footer/transport buttons, and toggle switches.
- Added right-click context menu support for playlist groups in **Library -> History** and unsaved playlists in **Listen again** (Play, Shuffle play, Add to queue, Save to Library, and Pin to Listen again).
- Redesigned the mobile (`< lg`) **Now Playing** deck into a full-bleed player with horizontal quick-action pills, inline collapsible volume bar, and a swipeable/tappable expandable bottom sheet for **Up next**, **Lyrics**, and **Related** with right-aligned touch drag handles.

## [0.2.0] - 2026-11-26

- Reordered **Settings -> Appearance** so **Ambience Mode** appears at the top and **Advanced · Custom Colors** sits directly beneath **Background Surface**.
- Eliminated color-wheel lag in Custom Colors with live `requestAnimationFrame` CSS variable previews, debounced preference commits, and cached dynamic favicon masks.
- Added pinning support to playlists in **Listen again** on Home (save & pin or toggle pins right from playlist cards).
- Added touch Pointer Events drag-and-drop and inline mobile Move Up / Move Down buttons to the **Now Playing** queue timeline.
- Automatically hid **Keyboard shortcuts** buttons on touch phones while keeping them visible on desktop computers and tablets.
- Updated the Accessibility icon to the Universal Access circular symbol, removed technical language-standard labels from the dashboard Language card, split the **Accessibility** and **Internationalization & Localization** documentation guides without numeronyms, and added `LOCALIZATION.md`.

## [0.1.9] - 2026-11-26

- Grouped playlist playback in **Listen again** on the Home dashboard so played playlists render as single playlist cards instead of individual tracks.
- Added **Max Play History** per-server auto-pruning slider under **Settings -> Server** and `/settings maxhistory` (0 = Unlimited, up to 10,000 tracks).
- Added configurable **Stuck-Track Recovery Timeout** (`5s - 60s`, default `20s`) under **Settings -> System**, automatic stalled-track recovery in Lavalink, and raised Lavalink audio buffers.
- Fixed audio stuttering while dragging volume sliders with a 150ms frontend throttle and >= 120ms coalesced Lavalink volume RPC loop, plus added inline typeable numeric inputs to all sliders via `<NumericSlider />`.
- Removed the redundant Settings shortcut inside the TopBar **Play on Server** popover and consolidated **Pause When Voice Channel is Empty** strictly inside **Settings -> Server**.
- Added collapsible **Advanced · Custom Colors** (Accent, Canvas, Surface hex pickers + WCAG contrast check) in Appearance, a new **Accessibility** settings tab (High Contrast, Reduce Motion, 90%-130% Text Scale, Enhanced Focus Rings, 44px Touch Targets, Screen Reader Announcements, Skip Link), and **BCP 47 Internationalization & Localization** across `en`, `es`, `ja`, `id`, `de`, and `fr`.
- Expanded isolated `bun test` coverage with translation key parity tests, WCAG/theme math tests, and mocked Discord slash-command & 4-tier RBAC tests (`tests/bot.test.ts`).

## [0.1.8] - 2026-11-26

- Fixed web player bar and mobile Now Playing controls remaining greyed out briefly after a track starts before Lavalink's first heartbeat arrives.
- Expanded Discord command parity to 35 global slash commands: added `/connect`, `/replay`, `/skipto`, `/forward`, `/rewind`, `/move`, `/swap`, `/history`, `/grab`, `/speed`, `/pitch`, `/cleareffect`, plus new subcommands for `/playlist` (`view`, `remove`, `rename`, `savequeue`) and `/settings` (`autoplay`, `reset`) with matching prefix aliases.
- Updated scrollbars in both the web dashboard and docs site to adapt dynamically to the active dark/light/AMOLED theme.
- Fixed Cadence logo rendering on nested documentation pages, added System/Dark/Light theme switcher, optimized docs mobile layout & drawer, upgraded search to full-content indexing with highlights, refreshed FAQ, and added this full Changelog.

## [0.1.7] - 2026-11-26

- Moved documentation from GitHub Wiki into a unified multi-page GitHub Pages site using Cadence's layered logo assets.
- Added live **Public Domain & Dashboard URL** configuration under **Settings -> System** (`POST /api/system/domain`) with copyable Discord OAuth2 Redirect URI.
- Added automatic **Play on Server** switching whenever a logged-in user joins or switches voice channels in Discord.

## [0.1.6] - 2026-11-26

- Styled Discord empty-VC pause, resume, and disconnect announcements as Music Controller embeds.
- Converted Server Settings to instant/debounced auto-save and redesigned the Text Command Prefix input into a clean card row.
- Added repository links in the dashboard footer, cleaned up `.gitignore`, and expanded `AGENTS.md` and `CONTRIBUTING.md`.

## [0.1.5] - 2026-11-26

- Added Empty Voice Channel Auto-Pause, Auto-Resume, configurable play-on-empty duration slider (`0s - 5m`), extended Auto-Disconnect slider (`Never`, `5m - 2h`), and **Ignore Deafened Listeners** toggle.
- Added `/playnext` (`?playnext` / `?pn`) and a server-wide **Default to Play Next** toggle.
- Added SQLite-paginated Library History with grouped playlist runs, Queue Loop history deduplication, automatic Discord reply cleanup, drag-and-drop boundary fixes, `bun test` suite, and `.githooks/pre-commit`.

## [0.1.4] - 2026-11-23

- Added repository contributor and agent guidelines (`AGENTS.md`, `CONTRIBUTING.md`) and documented Empty VC automation.

## [0.1.2] - 2026-11-23

- Expanded queue timeline history to unlimited played tracks with full queue management.
- Rebuilt Explore with per-platform interactive search catalogs, fallback recommendations, "View more" pagination, and right-click history entry removal.

## [0.1.1] - 2026-11-23

- Fixed Queue Loop wrapping past manual tracks so Autoplay tracks are ignored, added bottom queue drop zone, source labels in queue rows, and resilient artwork auto-retries.

## [0.0.18 - 0.0.19] - 2026-11-23

- Switched to a self-contained `cadence-lavalink` Docker image that resolves and pre-bundles the latest `youtube-plugin`, `LavaSrc`, and `LavaLyrics` JARs at build time for fast cold starts and reliable bind mounts.
- Updated `README.md` with copy-pasteable GHCR Docker Compose templates.

## [0.0.16 - 0.0.17] - 2026-11-23

- Replaced DM OTP verification with 4-tier cascading Discord Role-Based Access Control (User, DJ, Admin, Server/Bot Owner).
- Added non-interrupting drag-and-drop for the currently playing track across past and upcoming timeline positions.
- Added GitHub Actions workflow to build and publish multi-platform GHCR images for `cadence` and `cadence-lavalink`.

## [0.0.15] - 2026-11-23

- Introduced the interactive Discord VC Music Controller embed, perceptual `x^1.6` volume curve with instant throttling, `/help`, `/playnow`, autocomplete suggestions, and System Debug Logs with automatic PII/token redaction.

## [0.0.1 - 0.0.14] - 2026-11-21 - 2026-11-22

- Built the YouTube Music inspired React 19 + Tailwind CSS v4 dashboard with real-time 60fps progress interpolation, mobile PWA shell, Listen Again pins, Daily Recommendations, Artist pages, synced ELRC/LRC lyrics click-to-seek, 7 Autoplay moods, Liked Music, playlist import/sync/sorting, dynamic logo/favicon accent themes, and AMOLED surfaces.
- Added the 4-step Web Onboarding Wizard with live Discord Bot Token & Intent verification, YouTube playback/artwork proxy fixes, and initial Lavalink v4 YouTube plugin integration.

## [0.0.0] - 2026-11-21

- Initial commit: unified TypeScript, Bun, Hono, `discord.js` v14, `lavalink-client`, and `bun:sqlite` architecture paired with Dockerized Lavalink v4.
