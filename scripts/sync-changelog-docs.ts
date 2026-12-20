import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export interface ChangelogRelease {
  versionLabel: string;
  anchorId: string;
  date: string;
  items: string[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderInlineMarkdown(raw: string): string {
  // Replace inline code spans with null-delimited placeholders first so **...**
  // wrapping code spans still converts to <strong>...<code>...</code>...</strong>
  const codeSpans: string[] = [];
  const withPlaceholders = raw
    .replace(/\u0000/g, "")
    .replace(/`([^`]+)`/g, (_match, inner: string) => {
      const idx = codeSpans.length;
      codeSpans.push(`<code>${escapeHtml(inner)}</code>`);
      return `\u0000CODE${idx}\u0000`;
    });
  const withBold = escapeHtml(withPlaceholders).replace(
    /\*\*([^*]+)\*\*/g,
    "<strong>$1</strong>"
  );
  return withBold.replace(/\u0000CODE(\d+)\u0000/g, (_match, idxStr: string) => {
    return codeSpans[Number(idxStr)] ?? "";
  });
}

function toVersionDisplay(rawVersion: string): string {
  const parts = rawVersion.split(/\s*-\s*/).map((part) => {
    const trimmed = part.trim();
    return trimmed.startsWith("v") ? trimmed : `v${trimmed}`;
  });
  return parts.join(" - ");
}

function toAnchorId(rawVersion: string): string {
  const first = rawVersion.split(/\s*-\s*/)[0]?.trim() || rawVersion;
  const prefixed = first.startsWith("v") ? first : `v${first}`;
  return prefixed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function parseChangelogMarkdown(markdown: string): ChangelogRelease[] {
  const releases: ChangelogRelease[] = [];
  let current: ChangelogRelease | null = null;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    const headingMatch = line.match(/^##\s+\[([^\]]+)\]\s*-\s*(.+)$/);
    if (headingMatch) {
      current = {
        versionLabel: toVersionDisplay(headingMatch[1]),
        anchorId: toAnchorId(headingMatch[1]),
        date: headingMatch[2].trim(),
        items: [],
      };
      releases.push(current);
      continue;
    }

    if (current && line.startsWith("- ")) {
      current.items.push(line.slice(2).trim());
    }
  }

  return releases;
}

export function renderChangelogDocsHtml(markdown: string): string {
  const releases = parseChangelogMarkdown(markdown);
  const sections = releases
    .map((release, idx) => {
      const latestBadge = idx === 0 ? ` <span class="release-badge">Latest</span>` : "";
      const listItems = release.items
        .map((item) => `          <li>${renderInlineMarkdown(item)}</li>`)
        .join("\n");
      return [
        `        <h2 id="${release.anchorId}">${escapeHtml(release.versionLabel)}${latestBadge} <span class="release-date">${escapeHtml(release.date)}</span></h2>`,
        `        <ul>`,
        listItems,
        `        </ul>`,
      ].join("\n");
    })
    .join("\n\n");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Changelog | Cadence Docs</title>
    <link rel="icon" type="image/png" href="../../../assets/favicon.png" />
    <meta name="color-scheme" content="light dark" />
    <script>try{var t=localStorage.getItem("cadence-docs-theme");if(t==="dark"||t==="light"){document.documentElement.dataset.theme=t;var m=document.querySelector('meta[name="color-scheme"]');if(m)m.content=t;}}catch(e){}</script>
    <link rel="stylesheet" href="../../../assets/site.css" />
  </head>
  <body data-root="../../..">
    <!-- Auto-generated from CHANGELOG.md via \`bun run sync:changelog\` -->
    <header class="site-nav">
      <div class="nav-inner">
        <div class="nav-left">
          <button type="button" class="menu-toggle" data-menu-toggle aria-label="Open menu">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
          </button>
          <a class="brand-link" href="../../../">
            <span class="cadence-mark cadence-icon" aria-hidden="true">
              <span class="layer layer-accent"></span>
              <span class="layer layer-inner"></span>
            </span>
            <span>Cadence</span>
          </a>
        </div>
        <div class="nav-right">
          <button type="button" class="search-trigger" data-open-search aria-label="Search documentation">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            <span>Search</span>
            <kbd>Ctrl K</kbd>
          </button>
          <nav class="nav-links">
            <a href="../../guides/getting-started/">Guides</a>
            <a href="../commands/">Commands</a>
            <a class="active" href="../changelog/">Changelog</a>
            <a href="../troubleshooting/">FAQ</a>
          </nav>
          <button type="button" class="theme-btn" data-theme-toggle aria-label="Switch theme"></button>
          <a class="icon-btn" href="https://github.com/towermom9/Cadence" target="_blank" rel="noopener noreferrer" aria-label="GitHub">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.69-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.08 11.08 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.4-5.26 5.68.41.36.78 1.06.78 2.14 0 1.55-.01 2.79-.01 3.17 0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" /></svg>
          </a>
        </div>
      </div>
    </header>

    <div class="docs-shell">
      <aside class="docs-sidebar">
        <div class="sidebar-group">
          <div class="sidebar-group-title">Guides</div>
          <a class="sidebar-link" href="../../guides/getting-started/">Getting Started</a>
          <a class="sidebar-link" href="../../guides/installation/">Installation &amp; Deployment</a>
          <a class="sidebar-link" href="../../guides/portable/">Portable Desktop App</a>
          <a class="sidebar-link" href="../../guides/discord-setup/">Discord Bot Setup</a>
          <a class="sidebar-link" href="../../guides/playback/">Playback &amp; Empty VC</a>
          <a class="sidebar-link" href="../../guides/audio-performance/">Audio Pre-Caching &amp; DSP</a>
          <a class="sidebar-link" href="../../guides/community-and-wrapped/">Community, Live Lyrics &amp; Wrapped</a>
          <a class="sidebar-link" href="../../guides/rbac/">Role-Based Access &amp; Domains</a>
          <a class="sidebar-link" href="../../guides/accessibility/">Accessibility</a>
          <a class="sidebar-link" href="../../guides/localization/">Internationalization &amp; Localization</a>
        </div>
        <div class="sidebar-group">
          <div class="sidebar-group-title">Reference</div>
          <a class="sidebar-link" href="../commands/">Commands &amp; Shortcuts</a>
          <a class="sidebar-link active" href="../changelog/">Changelog</a>
          <a class="sidebar-link" href="../troubleshooting/">Troubleshooting &amp; FAQ</a>
        </div>
      </aside>

      <main class="docs-content">
        <h1>Changelog</h1>
        <p class="docs-lead">Complete release history for Cadence from v0.0.0 through the latest release, synchronized directly from <code>CHANGELOG.md</code>.</p>

${sections}

        <div class="pager">
          <a class="pager-link prev" href="../commands/">
            <span class="pager-label">Previous page</span>
            <span class="pager-title">&larr; Commands &amp; Shortcuts</span>
          </a>
          <a class="pager-link next" href="../troubleshooting/">
            <span class="pager-label">Next page</span>
            <span class="pager-title">Troubleshooting &amp; FAQ &rarr;</span>
          </a>
        </div>
      </main>

      <aside class="docs-toc">
        <div class="toc-title">On this page</div>
        <ul class="toc-list"></ul>
      </aside>
    </div>

    <script src="../../../assets/site.js"></script>
  </body>
</html>
`;
}

if (import.meta.main) {
  const rootDir = resolve(import.meta.dir, "..");
  const changelogPath = resolve(rootDir, "CHANGELOG.md");
  const docsHtmlPath = resolve(rootDir, "docs/docs/reference/changelog/index.html");
  const markdown = readFileSync(changelogPath, "utf8");
  const html = renderChangelogDocsHtml(markdown);
  writeFileSync(docsHtmlPath, html, "utf8");
  const releases = parseChangelogMarkdown(markdown);
  console.log(
    `[Changelog] Synced ${releases.length} releases from CHANGELOG.md to docs/docs/reference/changelog/index.html`
  );
}
