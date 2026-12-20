(() => {
  const rootPrefix = (document.body.dataset.root || ".").replace(/\/+$/, "");
  const THEME_STORAGE_KEY = "cadence-docs-theme";

  const THEME_ICONS = {
    system: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`,
    dark: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></svg>`,
    light: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
  };

  const getSavedTheme = () => {
    try {
      const val = localStorage.getItem(THEME_STORAGE_KEY);
      if (val === "dark" || val === "light" || val === "system") return val;
    } catch {
      // Ignore storage blocks
    }
    return "system";
  };

  const applyTheme = (mode, persist = true) => {
    const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (mode === "dark" || mode === "light") {
      document.documentElement.dataset.theme = mode;
      if (colorSchemeMeta) colorSchemeMeta.setAttribute("content", mode);
    } else {
      delete document.documentElement.dataset.theme;
      if (colorSchemeMeta) colorSchemeMeta.setAttribute("content", "light dark");
    }
    if (persist) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, mode);
      } catch {
        // Ignore storage blocks
      }
    }
    for (const btn of document.querySelectorAll("[data-theme-toggle]")) {
      const label = mode === "system" ? "Auto" : mode === "dark" ? "Dark" : "Light";
      btn.setAttribute("aria-label", `Theme: ${label} (click to switch)`);
      btn.setAttribute("title", `Theme: ${label} (System / Dark / Light)`);
      btn.innerHTML = `${THEME_ICONS[mode]}<span class="theme-label">${label}</span>`;
    }
  };

  applyTheme(getSavedTheme());

  window.addEventListener("storage", (e) => {
    if (e.key === THEME_STORAGE_KEY || e.key === null) {
      applyTheme(getSavedTheme(), false);
    }
  });

  for (const btn of document.querySelectorAll("[data-theme-toggle]")) {
    btn.addEventListener("click", () => {
      const cur = getSavedTheme();
      const next = cur === "system" ? "dark" : cur === "dark" ? "light" : "system";
      applyTheme(next);
    });
  }

  // Full-content search index across all docs pages & major sections
  const STATIC_INDEX = [
    {
      section: "Guides / Getting Started",
      title: "What is Cadence & Prerequisites",
      path: "docs/guides/getting-started/#overview",
      content: "Single process TypeScript Bun Hono React 19 Lavalink v4 SQLite no MongoDB Docker Compose Developer Portal token Client ID Client Secret.",
    },
    {
      section: "Guides / Getting Started",
      title: "Quick Launch & Web Onboarding Wizard",
      path: "docs/guides/getting-started/#quick-launch",
      content: "git clone docker compose up -d localhost 8000 8686 4-step Web Onboarding Wizard validate Discord Bot Token intents OAuth2 Redirect URI.",
    },
    {
      section: "Guides / Installation",
      title: "Pre-Built GHCR Docker Compose Stack",
      path: "docs/guides/installation/#docker-compose",
      content: "ghcr.io/towermom9/cadence ghcr.io/towermom9/cadence-lavalink yt-cipher spotify-tokener _JAVA_OPTIONS DATA_DIR CADENCE_PORT CADENCE_DATA_DIR OWNER_USER_ID INTERNAL_CALLBACK_URL AUDIO_PRECACHE_ENABLED TRACK_STUCK_THRESHOLD_MS Portainer Dokploy Coolify.",
    },
    {
      section: "Guides / Installation",
      title: "Local Development & Reverse Proxy HTTPS",
      path: "docs/guides/installation/#local-dev",
      content: "bun install bun run dev bun run dev:web Vite HMR reverse proxy WebSocket /ws upgrade HTTPS DASHBOARD_URL.",
    },
    {
      section: "Guides / Portable Desktop App",
      title: "Single-Executable Portable Releases (Windows, macOS & Linux)",
      path: "docs/guides/portable/#downloads",
      content: "Portable Desktop App single-exe standalone zip Windows x86-64 ARM64 macOS Apple Silicon Intel Linux Cadence.exe Cadence.command cadence tar bun compile zero dependencies.",
    },
    {
      section: "Guides / Portable Desktop App",
      title: "Portable Manager Dashboard, Tray & Autostart",
      path: "docs/guides/portable/#manager-dashboard",
      content: "Windows System Tray Manager Dashboard 127.0.0.1 8787 Install Portable Java 21 Temurin jre Start with Windows login autostart redacted logs backup cadence.sqlite macOS LaunchAgent Linux systemd.",
    },
    {
      section: "Guides / Discord Setup",
      title: "Privileged Gateway Intents & OAuth2 Redirects",
      path: "docs/guides/discord-setup/#developer-portal",
      content: "Discord Developer Portal Server Members Intent Message Content Intent OAuth2 callback /api/auth/callback invite link.",
    },
    {
      section: "Guides / Playback & Empty VC",
      title: "Timeline Queue & Non-Interrupting Drag-and-Drop",
      path: "docs/guides/playback/#timeline-queue",
      content: "previous current manual queue autoplay timeline drag and drop reorder without interrupting playback.",
    },
    {
      section: "Guides / Playback & Empty VC",
      title: "Auto Server Switch, Artist Profiles & Session Restore",
      path: "docs/guides/playback/#vc-auto-switch",
      content: "Automatically switches Play on Server dashboard Queue Loop skips Autoplay 7 Autoplay moods All Familiar Discover Popular Deep Cuts Chill Upbeat Artist profile Popular Recent browseId /restore Vote-Skip Fair Queue Sleep Timer.",
    },
    {
      section: "Guides / Playback & Empty VC",
      title: "Empty VC Auto-Pause, Auto-Resume & Disconnect",
      path: "docs/guides/playback/#empty-vc",
      content: "Pause when voice channel is empty continue playing delay 0s 5m auto-disconnect 24/7 mode ignore deafened listeners auto-resume.",
    },
    {
      section: "Guides / Audio Pre-Caching & DSP",
      title: "Next-Track Audio Pre-Caching & Local Stream Proxy",
      path: "docs/guides/audio-performance/#pre-resolution-and-precache",
      content: "AudioCacheService next-track pre-resolution local audio proxy /api/internal/audio-cache AUDIO_PRECACHE_ENABLED AUDIO_PRECACHE_MAX_MB AUDIO_PRECACHE_MAX_MINUTES INTERNAL_CALLBACK_URL zero-stutter gapless handoff.",
    },
    {
      section: "Guides / Audio Pre-Caching & DSP",
      title: "Real-Time DSP Audio Filters, Speed & Pitch",
      path: "docs/guides/audio-performance/#dsp-effects",
      content: "/filter /speed /pitch /cleareffect Nightcore Bass Boost Soft Vocal Vibrato Vaporwave Karaoke 8D Audio timescale.",
    },
    {
      section: "Guides / Community, Live Lyrics & Wrapped",
      title: "Community Playlists, Live Chat Lyrics & Monthly Wrapped",
      path: "docs/guides/community-and-wrapped/#community-playlists",
      content: "/community guild playlists public DJ editable /lyrics live synced chat lyrics SuppressNotifications liveLyricsRepostNewest /wrapped timezone monthly stats Music Controller.",
    },
    {
      section: "Guides / RBAC & Domains",
      title: "4-Tier Permission Matrix & Owner-Only Server Invites",
      path: "docs/guides/rbac/#permission-matrix",
      content: "Tier 1 User Basic Access Roles Tier 2 DJ Role alone in VC Tier 3 Admin Manage Server Server Settings Tier 4 Server Owner Bot Owner System Settings ownerOnlyInvites OWNER_USER_ID Events.GuildCreate AuditLogEvent.BotAdd DM notification.",
    },
    {
      section: "Guides / RBAC & Domains",
      title: "Change Public Domain & Stuck-Track Timeout Under System Settings",
      path: "docs/guides/rbac/#domain-settings",
      content: "Settings System Public Domain Dashboard URL Use Current URL Save Domain OAuth2 Redirect URI Stuck-Track Recovery Timeout 5s 60s.",
    },
    {
      section: "Guides / RBAC & Security",
      title: "Security Policy, Built-In Controls & Vulnerability Reporting",
      path: "docs/guides/rbac/#security",
      content: "SECURITY.md vulnerability reporting private advisory HMAC-SHA256 HttpOnly SameSite Lax session cookie OAuth2 CSRF SETUP_TOKEN audio-cache SSRF artwork proxy non-SVG security headers X-Content-Type-Options X-Frame-Options Permissions-Policy Referrer-Policy redaction loopback 127.0.0.1 8787.",
    },
    {
      section: "Guides / Accessibility",
      title: "Accessibility Settings, Custom Colors & Touch Queue Drag",
      path: "docs/guides/accessibility/#a11y-controls",
      content: "Material 3 WCAG 2.2 High Contrast Reduce Motion Text Size Scale Focus Rings 44px Touch Targets Screen Reader Track Announcements Skip Link Custom Colors hex contrast Typeable Sliders touch drag queue mobile.",
    },
    {
      section: "Guides / Internationalization & Localization",
      title: "Internationalization, Localization, BCP 47 & Languages",
      path: "docs/guides/localization/#standards",
      content: "Internationalization Localization BCP 47 RFC 5646 browser language detection ICU placeholders LOCALIZATION.md English Spanish Japanese Indonesian German French.",
    },
    {
      section: "Reference / Commands",
      title: "Discord Slash Commands & Prefix Aliases",
      path: "docs/reference/commands/#slash-commands",
      content: "/play /playnext /playnow /search /connect /pause /resume /skip /skipto /back /replay /seek /forward /rewind /stop /restore /volume /loop /shuffle /move /swap /remove /clear /history /grab /autoplay /sleeptimer /related /community /wrapped /filter /speed /pitch /cleareffect /queue /nowplaying /lyrics /playlist /settings maxhistory voteskip fairqueue timezone live lyrics ytmvideos guard blacklist requestchannel /dashboard /help /ping community playlist.",
    },
    {
      section: "Reference / Commands",
      title: "Playlist & Settings Subcommands & Hotkeys",
      path: "docs/reference/commands/#playlist-commands",
      content: "playlist list view create add savequeue remove rename play delete settings view volume 247 autoplay dj duplicates prefix emptyvc playnext maxhistory reset keyboard shortcuts Space Left Right = - m s r + g h.",
    },
    {
      section: "Reference / Troubleshooting",
      title: "Bot Won't Join VC, No Audio, or Greyed Controls",
      path: "docs/reference/troubleshooting/#no-audio",
      content: "Connect Speak permissions Lavalink online /api/system/logs Debug Report.",
    },
    {
      section: "Reference / Troubleshooting",
      title: "YouTube Blocked / AllClientsFailed / OAuth2 & Proxy Issues",
      path: "docs/reference/troubleshooting/#youtube-errors",
      content: "YouTube requires login AllClientsFailed YT_OAUTH_ENABLED YT_OAUTH_REFRESH_TOKEN yt-cipher reverse proxy /ws WebSocket upgrade redirect_uri mismatch.",
    },
    {
      section: "Reference / Troubleshooting",
      title: "Permissions, SQLite Backups & Docker Bind Mounts",
      path: "docs/reference/troubleshooting/#backups",
      content: "Server Members Intent Message Content Intent data cadence.sqlite backup volume permissions.",
    },
    {
      section: "Reference / Changelog",
      title: "Release Changelogs",
      path: "docs/reference/changelog/",
      content: "CHANGELOG.md release history updates fixes features Discord slash commands web dashboard Lavalink.",
    },
  ];

  // Dynamically index headings and paragraph text on the current page
  const content = document.querySelector(".docs-content");
  const livePageEntries = [];
  if (content) {
    const pageTitle = document.querySelector("h1")?.textContent?.trim() || document.title;
    const headings = [...content.querySelectorAll("h2[id], h3[id]")];
    headings.forEach((h) => {
      const parts = [];
      let sib = h.nextElementSibling;
      while (sib && !/^H[123]$/.test(sib.tagName)) {
        const txt = sib.textContent?.replace(/\s+/g, " ").trim();
        if (txt) parts.push(txt);
        sib = sib.nextElementSibling;
      }
      livePageEntries.push({
        section: `Current Page / ${pageTitle}`,
        title: h.textContent?.trim() || "",
        path: `#${h.id}`,
        content: parts.join(" "),
        isLocalHash: true,
      });
    });
  }

  // Mobile sidebar drawer + backdrop
  const sidebar = document.querySelector(".docs-sidebar");
  const menuBtn = document.querySelector("[data-menu-toggle]");
  let sidebarBackdrop = document.querySelector(".sidebar-backdrop");
  if (sidebar && !sidebarBackdrop) {
    sidebarBackdrop = document.createElement("div");
    sidebarBackdrop.className = "sidebar-backdrop";
    document.body.appendChild(sidebarBackdrop);
  }

  const closeSidebar = () => {
    sidebar?.classList.remove("open");
    sidebarBackdrop?.classList.remove("open");
  };

  if (sidebar && menuBtn) {
    menuBtn.addEventListener("click", () => {
      const next = !sidebar.classList.contains("open");
      sidebar.classList.toggle("open", next);
      sidebarBackdrop?.classList.toggle("open", next);
    });
    sidebarBackdrop?.addEventListener("click", closeSidebar);
    for (const link of sidebar.querySelectorAll("a")) {
      link.addEventListener("click", closeSidebar);
    }
  }

  // Build "On this page" TOC & scrollspy
  const tocList = document.querySelector(".toc-list");
  if (tocList && content) {
    const getCleanHeadingText = (heading) => {
      const clone = heading.cloneNode(true);
      for (const extra of clone.querySelectorAll(".release-badge, .release-date")) {
        extra.remove();
      }
      return (clone.textContent || heading.textContent || "").replace(/\s+/g, " ").trim();
    };

    const headings = [...content.querySelectorAll("h2[id], h3[id]")];
    const links = headings.map((h) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = `#${h.id}`;
      const label = getCleanHeadingText(h);
      a.textContent = label;
      a.title = label;
      if (h.tagName === "H3") {
        a.style.paddingLeft = "24px";
      }
      li.appendChild(a);
      tocList.appendChild(li);
      return { id: h.id, el: h, link: a };
    });

    if (links.length > 0) {
      const tocContainer = tocList.closest(".docs-toc");
      let activeItem = null;
      let lockedItem = null;
      let lockExpiresAt = 0;
      let rafId = null;

      // Scroll ONLY the .docs-toc sidebar container (never scrollIntoView, which hijacks window scroll)
      const keepTocLinkInView = (linkEl) => {
        if (!tocContainer || !linkEl) return;
        const cRect = tocContainer.getBoundingClientRect();
        const lRect = linkEl.getBoundingClientRect();
        const topPad = 48;
        const bottomPad = 24;
        if (lRect.top < cRect.top + topPad) {
          tocContainer.scrollTop -= cRect.top + topPad - lRect.top;
        } else if (lRect.bottom > cRect.bottom - bottomPad) {
          tocContainer.scrollTop += lRect.bottom - (cRect.bottom - bottomPad);
        }
      };

      const applyActive = (next) => {
        if (!next || next === activeItem) return;
        activeItem = next;
        for (const item of links) {
          item.link.classList.toggle("active", item === next);
        }
        keepTocLinkInView(next.link);
      };

      const computeActiveFromScroll = () => {
        if (lockedItem && Date.now() < lockExpiresAt) {
          applyActive(lockedItem);
          return;
        }
        lockedItem = null;

        const doc = document.documentElement;
        const atBottom =
          window.scrollY > 0 && Math.ceil(window.scrollY + window.innerHeight) >= doc.scrollHeight - 4;

        let next = links[0];
        if (atBottom) {
          next = links[links.length - 1];
        } else {
          const threshold = 116;
          for (const item of links) {
            if (item.el.getBoundingClientRect().top <= threshold) {
              next = item;
            } else {
              break;
            }
          }
        }
        applyActive(next);
      };

      const scheduleTocUpdate = () => {
        if (rafId !== null) return;
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          computeActiveFromScroll();
        });
      };

      const activateByHash = (hash) => {
        const id = decodeURIComponent((hash || "").replace(/^#/, ""));
        if (!id) return;
        const match = links.find((item) => item.id === id);
        if (match) {
          lockedItem = match;
          lockExpiresAt = Date.now() + 900;
          applyActive(match);
        }
      };

      for (const item of links) {
        item.link.addEventListener("click", () => {
          lockedItem = item;
          lockExpiresAt = Date.now() + 900;
          applyActive(item);
        });
      }

      // Release click lock immediately when the user manually scrolls with wheel/touch
      const clearClickLock = () => {
        if (lockedItem) {
          lockedItem = null;
          lockExpiresAt = 0;
        }
      };
      window.addEventListener("wheel", clearClickLock, { passive: true });
      window.addEventListener("touchmove", clearClickLock, { passive: true });
      window.addEventListener("scroll", scheduleTocUpdate, { passive: true });
      window.addEventListener("resize", scheduleTocUpdate, { passive: true });
      window.addEventListener("hashchange", () => activateByHash(window.location.hash));

      if (window.location.hash) {
        activateByHash(window.location.hash);
      } else {
        computeActiveFromScroll();
      }
    }
  }

  // Copy buttons for code blocks
  for (const wrap of document.querySelectorAll(".code-wrap")) {
    const codeEl = wrap.querySelector("pre code");
    if (!codeEl) continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy-btn";
    btn.textContent = "Copy";
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(codeEl.textContent || "");
        btn.textContent = "Copied";
        setTimeout(() => {
          btn.textContent = "Copy";
        }, 1600);
      } catch {
        btn.textContent = "Error";
      }
    });
    wrap.appendChild(btn);
  }

  // Search Modal (Ctrl+K / Cmd+K)
  const backdrop = document.createElement("div");
  backdrop.className = "search-backdrop";
  backdrop.innerHTML = `
    <div class="search-modal" role="dialog" aria-modal="true" aria-label="Search documentation">
      <div class="search-input-row">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--text-muted);flex-shrink:0"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input type="text" placeholder="Search guides, commands, FAQ, and changelogs..." aria-label="Search documentation" />
      </div>
      <div class="search-results"></div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const searchInput = backdrop.querySelector("input");
  const resultsEl = backdrop.querySelector(".search-results");
  let selectedIdx = 0;

  const escapeHtml = (str) =>
    str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const buildSnippet = (entry, terms) => {
    const text = entry.content || "";
    if (!terms.length) return escapeHtml(text.slice(0, 145) + (text.length > 145 ? "..." : ""));
    const lower = text.toLowerCase();
    let firstPos = -1;
    for (const t of terms) {
      const idx = lower.indexOf(t);
      if (idx !== -1 && (firstPos === -1 || idx < firstPos)) {
        firstPos = idx;
      }
    }
    const start = Math.max(0, firstPos - 45);
    const slice = text.slice(start, start + 150);
    let safe = escapeHtml((start > 0 ? "..." : "") + slice + (start + 150 < text.length ? "..." : ""));
    for (const t of terms) {
      if (t.length < 2) continue;
      const re = new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "ig");
      safe = safe.replace(re, "<mark>$1</mark>");
    }
    return safe;
  };

  const combinedEntries = () => {
    const seen = new Set();
    const merged = [];
    for (const item of [...livePageEntries, ...STATIC_INDEX]) {
      const key = `${item.title.toLowerCase()}|${item.section.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
    return merged;
  };

  const renderSearch = (query) => {
    const raw = (query || "").trim().toLowerCase();
    const terms = raw ? raw.split(/\s+/).filter(Boolean) : [];
    const pool = combinedEntries();

    const scored = [];
    for (const entry of pool) {
      const haystack = `${entry.section} ${entry.title} ${entry.content}`.toLowerCase();
      if (terms.length === 0) {
        if (!entry.isLocalHash) scored.push({ entry, score: 1 });
        continue;
      }
      if (!terms.every((t) => haystack.includes(t))) continue;
      let score = 0;
      const titleL = entry.title.toLowerCase();
      for (const t of terms) {
        if (titleL.includes(t)) score += 6;
        if (entry.section.toLowerCase().includes(t)) score += 2;
        if (entry.content.toLowerCase().includes(t)) score += 1;
      }
      if (entry.isLocalHash) score += 1;
      scored.push({ entry, score });
    }

    scored.sort((a, b) => b.score - a.score);
    const matches = scored.slice(0, 14).map((s) => s.entry);
    selectedIdx = 0;

    if (matches.length === 0) {
      resultsEl.innerHTML = `<div style="padding:18px;text-align:center;color:var(--text-dim);font-size:0.88rem">No matching documentation content found.</div>`;
      return;
    }

    resultsEl.innerHTML = matches
      .map((item, i) => {
        const href = item.isLocalHash ? item.path : `${rootPrefix}/${item.path}`;
        return `
          <a class="search-item${i === 0 ? " selected" : ""}" href="${href}">
            <div class="search-item-head">
              <span class="search-item-section">${escapeHtml(item.section)}</span>
              <span class="search-item-title">${escapeHtml(item.title)}</span>
            </div>
            <div class="search-item-desc">${buildSnippet(item, terms)}</div>
          </a>
        `;
      })
      .join("");

    for (const link of resultsEl.querySelectorAll(".search-item")) {
      link.addEventListener("click", () => closeSearch());
    }
  };

  const openSearch = () => {
    backdrop.classList.add("open");
    renderSearch("");
    setTimeout(() => searchInput.focus(), 20);
  };

  const closeSearch = () => {
    backdrop.classList.remove("open");
    searchInput.value = "";
  };

  for (const trigger of document.querySelectorAll("[data-open-search]")) {
    trigger.addEventListener("click", openSearch);
  }

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeSearch();
  });

  searchInput.addEventListener("input", (e) => renderSearch(e.target.value));

  searchInput.addEventListener("keydown", (e) => {
    const items = [...resultsEl.querySelectorAll(".search-item")];
    if (items.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      selectedIdx = (selectedIdx + 1) % items.length;
      items.forEach((el, idx) => el.classList.toggle("selected", idx === selectedIdx));
      items[selectedIdx]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      selectedIdx = (selectedIdx - 1 + items.length) % items.length;
      items.forEach((el, idx) => el.classList.toggle("selected", idx === selectedIdx));
      items[selectedIdx]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      items[selectedIdx]?.click();
    }
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (backdrop.classList.contains("open")) closeSearch();
      else openSearch();
    } else if (e.key === "Escape" && backdrop.classList.contains("open")) {
      closeSearch();
    }
  });
})();
