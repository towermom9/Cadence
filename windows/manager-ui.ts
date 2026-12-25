export function renderManagerHtml(opts?: { version?: string }): string {
  const version = (opts?.version || "0.4.14").replace(/[<>&"']/g, "");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Cadence Manager</title>
  <link rel="icon" type="image/png" href="/brand/icon-accent-mask.png" />
  <style>
    :root {
      color-scheme: dark;
      --bg: #030303;
      --surface: #121212;
      --surface-2: #1a1a1a;
      --border: rgba(255, 255, 255, 0.1);
      --text: #f4f4f5;
      --muted: #a1a1aa;
      --accent: #ff0033;
      --accent-hover: #ff2450;
      --green: #34d399;
      --amber: #fbbf24;
      --red: #f87171;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background:
        radial-gradient(ellipse 65% 40% at 25% -5%, rgba(255, 0, 51, 0.18), transparent 70%),
        var(--bg);
      color: var(--text);
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
      font-size: 14px;
      line-height: 1.45;
      min-height: 100vh;
    }
    .wrap { max-width: 1200px; margin: 0 auto; padding: 20px 18px 40px; display: flex; flex-direction: column; gap: 18px; }
    header {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
      padding-bottom: 14px; border-bottom: 1px solid var(--border);
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .logo {
      position: relative; width: 38px; height: 38px; flex-shrink: 0;
      display: inline-block; user-select: none;
      filter: drop-shadow(0 4px 12px rgba(255, 0, 51, 0.28));
    }
    .logo-layer {
      position: absolute; inset: 0;
      mask-size: contain; -webkit-mask-size: contain;
      mask-repeat: no-repeat; -webkit-mask-repeat: no-repeat;
      mask-position: center; -webkit-mask-position: center;
    }
    .logo-accent {
      background: var(--accent);
      mask-image: url("/brand/icon-accent-mask.png");
      -webkit-mask-image: url("/brand/icon-accent-mask.png");
    }
    .logo-inner {
      background: #ffffff;
      mask-image: url("/brand/icon-inner-mask.png");
      -webkit-mask-image: url("/brand/icon-inner-mask.png");
    }
    .brand h1 { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.01em; }
    .brand .sub { font-size: 12px; color: var(--muted); }
    .badge {
      display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px;
      border-radius: 999px; font-size: 11px; font-weight: 600;
      border: 1px solid var(--border); background: rgba(255,255,255,0.05); color: #e4e4e7;
    }
    .badge.update-pill {
      border-color: rgba(52, 211, 153, 0.4); background: rgba(52, 211, 153, 0.14);
      color: #a7f3d0; cursor: pointer;
    }
    .badge.update-pill:hover { background: rgba(52, 211, 153, 0.24); }
    .dot { width: 7px; height: 7px; border-radius: 999px; background: var(--muted); }
    .dot.running { background: var(--green); box-shadow: 0 0 8px rgba(52, 211, 153, 0.6); }
    .dot.starting { background: var(--amber); }
    .dot.error { background: var(--red); }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    button, .btn {
      appearance: none; border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
      padding: 7px 13px; border-radius: 999px; font-size: 12px; font-weight: 600; cursor: pointer;
      display: inline-flex; align-items: center; gap: 6px; text-decoration: none;
      transition: background 120ms ease, border-color 120ms ease, opacity 120ms ease;
    }
    button:hover:not(:disabled), .btn:hover { background: #27272a; border-color: rgba(255,255,255,0.22); }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    button.primary, .btn.primary { background: var(--accent); border-color: transparent; color: #fff; }
    button.primary:hover:not(:disabled), .btn.primary:hover { background: var(--accent-hover); }
    button.white { background: #fff; color: #09090b; border-color: transparent; }
    button.white:hover:not(:disabled) { background: #e4e4e7; }
    button.danger { border-color: rgba(248, 113, 113, 0.3); color: #fecaca; background: rgba(248, 113, 113, 0.08); }
    button.danger:hover:not(:disabled) { background: rgba(248, 113, 113, 0.18); }

    .banner {
      border-radius: 14px; border: 1px solid rgba(251, 191, 36, 0.35);
      background: rgba(251, 191, 36, 0.08); padding: 14px 16px;
      display: none; flex-direction: column; gap: 10px;
    }
    .banner.visible { display: flex; }
    .banner.update {
      border-color: rgba(52, 211, 153, 0.35);
      background: rgba(52, 211, 153, 0.08);
    }
    .banner-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    .progress-track { height: 6px; width: 100%; border-radius: 999px; background: rgba(255,255,255,0.1); overflow: hidden; }
    .progress-fill { height: 100%; width: 0%; background: var(--accent); transition: width 150ms ease; }

    .grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; }
    .card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 16px;
      display: flex; flex-direction: column; gap: 12px;
    }
    .card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .card-head h2 { margin: 0; font-size: 15px; font-weight: 650; }
    .meta-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; font-size: 12px; }
    .meta-item { background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); border-radius: 10px; padding: 8px 10px; }
    .meta-label { display: block; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
    .meta-val { font-family: ui-monospace, Consolas, monospace; font-size: 12px; color: #fff; word-break: break-all; }

    .tabs { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .tab-btn { border-radius: 999px; padding: 5px 12px; font-size: 12px; background: rgba(255,255,255,0.05); }
    .tab-btn.active { background: #fff; color: #09090b; border-color: transparent; }

    .console-tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    .console-box {
      height: 310px; overflow-y: auto; background: #070708; border: 1px solid var(--border);
      border-radius: 12px; padding: 10px 12px; font-family: ui-monospace, Consolas, monospace; font-size: 11.5px;
      line-height: 1.5;
    }
    .log-line { display: flex; gap: 8px; padding: 2px 0; border-bottom: 1px solid rgba(255,255,255,0.03); }
    .log-ts { color: #71717a; flex-shrink: 0; }
    .log-src { width: 68px; flex-shrink: 0; font-weight: 700; text-transform: uppercase; }
    .log-src.cadence { color: #60a5fa; }
    .log-src.lavalink { color: #c084fc; }
    .log-src.manager { color: #34d399; }
    .log-msg { color: #e4e4e7; white-space: pre-wrap; word-break: break-word; min-width: 0; }
    .log-msg.error { color: #fca5a5; }
    .log-msg.warn { color: #fde68a; }

    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; }
    .field-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.07); background: #0b0b0d; }
    .field-label { font-size: 13px; font-weight: 600; }
    .field-desc { font-size: 11.5px; color: var(--muted); }
    .input-group { display: flex; flex-direction: column; gap: 5px; }
    .input-group label { font-size: 12px; font-weight: 600; color: #d4d4d8; }
    input[type="text"], input[type="number"], input[type="password"], input[type="url"] {
      width: 100%; background: #09090b; border: 1px solid rgba(255,255,255,0.14); border-radius: 10px;
      padding: 7px 10px; color: #fff; font-size: 12.5px; outline: none;
    }
    input:focus { border-color: rgba(255,255,255,0.42); }
    .switch {
      position: relative; width: 40px; height: 22px; flex-shrink: 0; border-radius: 999px;
      background: #3f3f46; border: none; padding: 0; cursor: pointer; transition: background 150ms ease;
    }
    .switch[aria-checked="true"] { background: var(--accent); }
    .switch span {
      position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 999px;
      background: #fff; transition: transform 150ms ease;
    }
    .switch[aria-checked="true"] span { transform: translateX(18px); }
    .status-note { font-size: 12px; color: var(--muted); min-height: 18px; }
    .status-note.ok { color: var(--green); }
    .status-note.err { color: var(--red); }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="brand">
        <div class="logo" aria-label="Cadence"><span class="logo-layer logo-accent" aria-hidden="true"></span><span class="logo-layer logo-inner" aria-hidden="true"></span></div>
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <h1>Cadence Manager</h1>
            <span class="badge">v${version}</span>
            <button id="update-badge" class="badge update-pill" type="button" style="display:none;"></button>
            <span id="platform-badge" class="badge">Portable</span>
            <span id="overall-badge" class="badge"><span class="dot"></span><span>Connecting...</span></span>
          </div>
          <div class="sub" id="root-path-label">Cross-platform portable runtime - Self-contained setup</div>
        </div>
      </div>

      <div class="actions">
        <a id="open-web-btn" class="btn white" href="http://localhost:8000" target="_blank" rel="noreferrer">Open Cadence Web App</a>
        <button id="btn-start-all" class="primary" type="button">Start All</button>
        <button id="btn-stop-all" type="button">Stop All</button>
        <button id="btn-restart-all" type="button">Restart All</button>
      </div>
    </header>

    <div id="update-banner" class="banner update">
      <div class="banner-row">
        <div style="min-width:0;flex:1;">
          <strong id="update-banner-title" style="color:#a7f3d0;">Update Available</strong>
          <div id="update-banner-desc" style="font-size:12px;color:#d1fae5;margin-top:2px;">
            Extract the new Cadence folder over your existing folder to update while preserving data/ and .env.
          </div>
        </div>
        <div class="actions">
          <button id="btn-download-update" class="primary" type="button">Download Update</button>
          <button id="btn-release-notes" type="button">Release Notes</button>
          <button id="btn-dismiss-update" type="button">Dismiss</button>
        </div>
      </div>
    </div>

    <div id="java-banner" class="banner">
      <div class="banner-row">
        <div>
          <strong style="color:#fde68a;">Java 17+ Required for Lavalink Audio Engine</strong>
          <div id="java-banner-desc" style="font-size:12px;color:#fef3c7;margin-top:2px;">
            No compatible Java runtime was found. Click below to download Portable Temurin Java 21 directly into this folder (no admin rights needed).
          </div>
        </div>
        <button id="btn-install-java" class="primary" type="button">Install Portable Java 21 (Temurin)</button>
      </div>
      <div id="java-progress-wrap" style="display:none;">
        <div class="progress-track"><div id="java-progress-fill" class="progress-fill"></div></div>
        <div id="java-progress-text" style="font-size:11.5px;color:#fde68a;margin-top:4px;">Preparing download...</div>
      </div>
    </div>

    <section class="grid-3">
      <div class="card">
        <div class="card-head">
          <h2>Cadence Server</h2>
          <span id="cadence-badge" class="badge"><span class="dot"></span><span>stopped</span></span>
        </div>
        <div class="meta-grid">
          <div class="meta-item"><span class="meta-label">PID</span><span id="cadence-pid" class="meta-val">-</span></div>
          <div class="meta-item"><span class="meta-label">Uptime</span><span id="cadence-uptime" class="meta-val">-</span></div>
          <div class="meta-item"><span class="meta-label">Port</span><span id="cadence-port" class="meta-val">8000</span></div>
          <div class="meta-item"><span class="meta-label">Health</span><span id="cadence-health" class="meta-val">offline</span></div>
        </div>
        <div class="actions">
          <button type="button" onclick="serviceAction('cadence','start')">Start</button>
          <button type="button" onclick="serviceAction('cadence','stop')">Stop</button>
          <button type="button" onclick="serviceAction('cadence','restart')">Restart</button>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>Lavalink v4 Audio</h2>
          <span id="lavalink-badge" class="badge"><span class="dot"></span><span>stopped</span></span>
        </div>
        <div class="meta-grid">
          <div class="meta-item"><span class="meta-label">PID</span><span id="lavalink-pid" class="meta-val">-</span></div>
          <div class="meta-item"><span class="meta-label">Uptime</span><span id="lavalink-uptime" class="meta-val">-</span></div>
          <div class="meta-item"><span class="meta-label">Port</span><span id="lavalink-port" class="meta-val">2333</span></div>
          <div class="meta-item"><span class="meta-label">Version</span><span id="lavalink-health" class="meta-val">offline</span></div>
        </div>
        <div class="actions">
          <button type="button" onclick="serviceAction('lavalink','start')">Start</button>
          <button type="button" onclick="serviceAction('lavalink','stop')">Stop</button>
          <button type="button" onclick="serviceAction('lavalink','restart')">Restart</button>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>Java Runtime</h2>
          <span id="java-badge" class="badge"><span class="dot"></span><span>checking</span></span>
        </div>
        <div class="meta-grid">
          <div class="meta-item"><span class="meta-label">Major Version</span><span id="java-major" class="meta-val">-</span></div>
          <div class="meta-item"><span class="meta-label">Source</span><span id="java-source" class="meta-val">-</span></div>
          <div class="meta-item" style="grid-column: span 2;"><span class="meta-label">Executable</span><span id="java-path" class="meta-val">-</span></div>
        </div>
        <div class="actions">
          <button id="btn-reinstall-java" type="button">Install / Refresh Portable Java 21</button>
        </div>
      </div>
    </section>

    <section class="card">
      <div class="console-tools">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <h2 style="margin:0;font-size:15px;">Live Console</h2>
          <div class="tabs" id="log-tabs">
            <button type="button" class="tab-btn active" data-source="all">All</button>
            <button type="button" class="tab-btn" data-source="cadence">Cadence</button>
            <button type="button" class="tab-btn" data-source="lavalink">Lavalink</button>
            <button type="button" class="tab-btn" data-source="manager">Manager</button>
          </div>
        </div>
        <div class="actions">
          <input id="log-filter" type="text" placeholder="Filter logs..." style="width:170px;" />
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--muted);cursor:pointer;">
            <input id="log-autoscroll" type="checkbox" checked /> Auto-scroll
          </label>
          <button id="btn-clear-logs" type="button">Clear</button>
          <button id="btn-copy-logs" type="button">Copy Redacted Logs</button>
        </div>
      </div>
      <div id="console-box" class="console-box"></div>
    </section>

    <section class="grid-2">
      <div class="card">
        <div class="card-head">
          <h2>Startup &amp; Runtime Settings</h2>
          <span id="cfg-status" class="status-note"></span>
        </div>

        <div class="field-row">
          <div>
            <div class="field-label" id="lbl-autostart">Start automatically at login</div>
            <div class="field-desc" id="desc-autostart">Launch Cadence minimized automatically when you sign in.</div>
          </div>
          <button id="sw-autostart" class="switch" type="button" role="switch" aria-checked="false" aria-label="Start automatically at login"><span></span></button>
        </div>

        <div class="field-row">
          <div>
            <div class="field-label">Auto-Start Services on Launch</div>
            <div class="field-desc">Start Lavalink and Cadence automatically when Manager opens.</div>
          </div>
          <button id="sw-autostart-svc" class="switch" type="button" role="switch" aria-checked="true" aria-label="Auto-start services"><span></span></button>
        </div>

        <div class="field-row">
          <div>
            <div class="field-label">Start Minimized</div>
            <div class="field-desc">Keep the Manager browser window closed on startup.</div>
          </div>
          <button id="sw-minimized" class="switch" type="button" role="switch" aria-checked="false" aria-label="Start minimized"><span></span></button>
        </div>

        <div class="field-row">
          <div>
            <div class="field-label">Open Browser on Launch</div>
            <div class="field-desc">Automatically open the Manager Dashboard when launched interactively.</div>
          </div>
          <button id="sw-open-browser" class="switch" type="button" role="switch" aria-checked="true" aria-label="Open browser on launch"><span></span></button>
        </div>

        <div class="field-row">
          <div>
            <div class="field-label">Auto-Restart on Crash</div>
            <div class="field-desc">Restart Cadence or Lavalink automatically if a process exits unexpectedly.</div>
          </div>
          <button id="sw-autorestart" class="switch" type="button" role="switch" aria-checked="true" aria-label="Auto-restart on crash"><span></span></button>
        </div>

        <div class="field-row">
          <div>
            <div class="field-label">Next-Track Audio Pre-Cache</div>
            <div class="field-desc">Pre-buffer upcoming YouTube tracks in memory for near-instant song transitions.</div>
          </div>
          <button id="sw-precache" class="switch" type="button" role="switch" aria-checked="true" aria-label="Next-track audio pre-cache"><span></span></button>
        </div>

        <div class="field-row">
          <div>
            <div class="field-label">Auto-Check for Updates</div>
            <div class="field-desc">Check GitHub Releases automatically on launch and every 6 hours.</div>
          </div>
          <button id="sw-check-updates" class="switch" type="button" role="switch" aria-checked="true" aria-label="Auto-check for updates"><span></span></button>
        </div>

        <div class="grid-2">
          <div class="input-group">
            <label for="in-cadence-port">Cadence Port</label>
            <input id="in-cadence-port" type="number" min="1024" max="65535" value="8000" />
          </div>
          <div class="input-group">
            <label for="in-lavalink-port">Lavalink Port</label>
            <input id="in-lavalink-port" type="number" min="1024" max="65535" value="2333" />
          </div>
          <div class="input-group">
            <label for="in-java-heap">Lavalink JVM Heap (MB)</label>
            <input id="in-java-heap" type="number" min="256" max="8192" step="128" value="1024" />
          </div>
          <div class="input-group">
            <label for="in-dashboard-url">Public Dashboard URL</label>
            <input id="in-dashboard-url" type="url" placeholder="http://localhost:8000" />
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>Discord, YouTube OAuth &amp; Portable Tools</h2>
        </div>

        <div class="grid-2">
          <div class="input-group">
            <label for="in-discord-token">Discord Bot Token</label>
            <input id="in-discord-token" type="password" placeholder="Optional if set in Web Setup" autocomplete="off" />
          </div>
          <div class="input-group">
            <label for="in-client-id">Discord Client ID</label>
            <input id="in-client-id" type="text" placeholder="Application ID" autocomplete="off" />
          </div>
          <div class="input-group">
            <label for="in-client-secret">Discord Client Secret</label>
            <input id="in-client-secret" type="password" placeholder="OAuth2 Client Secret" autocomplete="off" />
          </div>
          <div class="input-group">
            <label for="in-owner-id">Bot Owner User ID</label>
            <input id="in-owner-id" type="text" placeholder="Optional Discord User ID" autocomplete="off" />
          </div>
          <div class="input-group">
            <label for="in-ll-pass">Lavalink Password</label>
            <input id="in-ll-pass" type="password" placeholder="youshallnotpass" autocomplete="off" />
          </div>
          <div class="input-group">
            <label for="in-yt-refresh">YouTube OAuth Refresh Token</label>
            <input id="in-yt-refresh" type="password" placeholder="Optional refresh token" autocomplete="off" />
          </div>
          <div class="input-group" style="grid-column: span 2;">
            <label for="in-additional-bot-tokens">Additional Bot Tokens</label>
            <input id="in-additional-bot-tokens" type="password" placeholder="Optional comma-separated extra bot tokens" autocomplete="off" />
          </div>
        </div>

        <div class="field-row">
          <div>
            <div class="field-label">Discord Activity Enabled</div>
            <div class="field-desc">Enable Discord Embedded App / Activity mode support.</div>
          </div>
          <button id="sw-discord-activity" class="switch" type="button" role="switch" aria-checked="false" aria-label="Discord Activity enabled"><span></span></button>
        </div>

        <div class="field-row">
          <div>
            <div class="field-label">YouTube OAuth Enabled</div>
            <div class="field-desc">Enable only if YouTube blocks anonymous playback on your network.</div>
          </div>
          <button id="sw-yt-oauth" class="switch" type="button" role="switch" aria-checked="false" aria-label="YouTube OAuth enabled"><span></span></button>
        </div>

        <div style="border-top:1px solid var(--border);padding-top:12px;display:flex;flex-direction:column;gap:10px;">
          <div style="font-size:12px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:0.05em;">Music Providers (Spotify, Deezer, Apple Music, Flowery TTS)</div>
          <div class="grid-2">
            <div class="input-group">
              <label for="in-spotify-id">Spotify Client ID</label>
              <input id="in-spotify-id" type="text" placeholder="Optional Spotify Client ID" autocomplete="off" />
            </div>
            <div class="input-group">
              <label for="in-spotify-secret">Spotify Client Secret</label>
              <input id="in-spotify-secret" type="password" placeholder="Optional Spotify Client Secret" autocomplete="off" />
            </div>
            <div class="input-group" style="grid-column: span 2;">
              <label for="in-spotify-token-endpoint">Spotify Token Endpoint</label>
              <input id="in-spotify-token-endpoint" type="url" placeholder="Optional custom token endpoint" autocomplete="off" />
            </div>
          </div>
          <div class="field-row">
            <div>
              <div class="field-label">Spotify Partner API</div>
              <div class="field-desc">Enable only if using a custom token endpoint (default off in Portable).</div>
            </div>
            <button id="sw-spotify-partner" class="switch" type="button" role="switch" aria-checked="false" aria-label="Spotify Partner API"><span></span></button>
          </div>
          <div class="field-row">
            <div>
              <div class="field-label">Deezer Enabled</div>
              <div class="field-desc">Enable Deezer resolution using your Master Key and ARL cookie.</div>
            </div>
            <button id="sw-deezer-enabled" class="switch" type="button" role="switch" aria-checked="false" aria-label="Deezer enabled"><span></span></button>
          </div>
          <div class="grid-2">
            <div class="input-group">
              <label for="in-deezer-key">Deezer Master Key</label>
              <input id="in-deezer-key" type="password" placeholder="Optional Deezer Master Key" autocomplete="off" />
            </div>
            <div class="input-group">
              <label for="in-deezer-arl">Deezer ARL</label>
              <input id="in-deezer-arl" type="password" placeholder="Optional Deezer ARL" autocomplete="off" />
            </div>
          </div>
          <div class="field-row">
            <div>
              <div class="field-label">Apple Music Enabled</div>
              <div class="field-desc">Enable Apple Music catalog lookups and playlist loading.</div>
            </div>
            <button id="sw-apple-enabled" class="switch" type="button" role="switch" aria-checked="false" aria-label="Apple Music enabled"><span></span></button>
          </div>
          <div class="input-group">
            <label for="in-apple-token">Apple Music Token</label>
            <input id="in-apple-token" type="password" placeholder="Optional Media API token" autocomplete="off" />
          </div>
          <div class="field-row">
            <div>
              <div class="field-label">Flowery TTS Enabled</div>
              <div class="field-desc">Enable Flowery text-to-speech audio source in Lavalink (requires restart).</div>
            </div>
            <button id="sw-flowery-tts" class="switch" type="button" role="switch" aria-checked="false" aria-label="Flowery TTS enabled"><span></span></button>
          </div>
        </div>

        <div class="actions">
          <button id="btn-save-cfg" class="white" type="button">Save Settings</button>
          <button id="btn-save-restart" class="primary" type="button">Save &amp; Restart All</button>
        </div>

        <div style="border-top:1px solid var(--border);padding-top:12px;display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:12px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:0.05em;">Portable Tools</div>
          <div class="actions">
            <button id="btn-check-updates" type="button">Check for Updates</button>
            <button id="btn-backup" type="button">Backup SQLite Database</button>
            <button type="button" onclick="openFolder('root')">Open Portable Folder</button>
            <button type="button" onclick="openFolder('data')">Open Data Folder</button>
            <button type="button" onclick="openFolder('logs')">Open Logs Folder</button>
            <button id="btn-quit" class="danger" type="button">Quit Cadence Manager</button>
          </div>
          <div id="tools-status" class="status-note"></div>
        </div>
      </div>
    </section>
  </div>

  <script>
    const state = {
      logs: [],
      sourceFilter: "all",
      textFilter: "",
      status: null,
      configLoaded: false,
      dismissedUpdateVersion: null
    };

    const $ = (id) => document.getElementById(id);

    function setSwitch(el, val) {
      el.setAttribute("aria-checked", val ? "true" : "false");
    }
    function getSwitch(el) {
      return el.getAttribute("aria-checked") === "true";
    }
    document.querySelectorAll(".switch").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.id === "sw-autostart") return;
        setSwitch(btn, !getSwitch(btn));
      });
    });

    function fmtUptime(ms) {
      if (!ms || ms < 0) return "-";
      const s = Math.floor(ms / 1000);
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const sec = s % 60;
      if (h > 0) return h + "h " + m + "m";
      if (m > 0) return m + "m " + sec + "s";
      return sec + "s";
    }

    function setBadge(el, label, kind) {
      el.innerHTML = '<span class="dot ' + (kind || "") + '"></span><span>' + label + '</span>';
    }

    function renderLogs() {
      const box = $("console-box");
      const filter = state.textFilter.trim().toLowerCase();
      const filtered = state.logs.filter((l) => {
        if (state.sourceFilter !== "all" && l.source !== state.sourceFilter) return false;
        if (filter && !l.message.toLowerCase().includes(filter) && !l.source.toLowerCase().includes(filter)) return false;
        return true;
      });
      box.innerHTML = "";
      const frag = document.createDocumentFragment();
      for (const l of filtered.slice(-400)) {
        const row = document.createElement("div");
        row.className = "log-line";
        const ts = document.createElement("span");
        ts.className = "log-ts";
        ts.textContent = new Date(l.ts).toISOString().slice(11, 19);
        const src = document.createElement("span");
        src.className = "log-src " + l.source;
        src.textContent = l.source;
        const msg = document.createElement("span");
        msg.className = "log-msg " + (l.level || "");
        msg.textContent = l.message;
        row.append(ts, src, msg);
        frag.appendChild(row);
      }
      box.appendChild(frag);
      if ($("log-autoscroll").checked) {
        box.scrollTop = box.scrollHeight;
      }
    }

    function formatPlatformLabel(platform, arch) {
      const p = platform === "win32" ? "Windows" : platform === "darwin" ? "macOS" : "Linux";
      const a = arch === "arm64" ? (platform === "darwin" ? "Apple Silicon" : "ARM64") : "x64";
      return p + " " + a;
    }

    function applyStatus(data) {
      state.status = data;
      $("root-path-label").textContent = "Root: " + data.rootDir;
      if (data.platform) {
        $("platform-badge").textContent = formatPlatformLabel(data.platform, data.arch || "x64");
        if (data.platform === "win32") {
          $("lbl-autostart").textContent = "Start with Windows";
          $("desc-autostart").textContent = "Launch Cadence minimized in your Windows System Tray on login (no UAC prompt).";
        } else if (data.platform === "darwin") {
          $("lbl-autostart").textContent = "Start at macOS Login";
          $("desc-autostart").textContent = "Install LaunchAgent so Cadence starts automatically when you sign in.";
        } else {
          $("lbl-autostart").textContent = "Start at Linux Login";
          $("desc-autostart").textContent = "Install XDG autostart desktop entry for automatic login launch.";
        }
      }
      const webUrl = (data.config && data.config.dashboardUrl) ? data.config.dashboardUrl : ("http://localhost:" + data.cadence.port);
      $("open-web-btn").href = webUrl;

      setBadge($("cadence-badge"), data.cadence.state, data.cadence.state === "running" ? "running" : data.cadence.state === "starting" ? "starting" : data.cadence.state === "error" ? "error" : "");
      $("cadence-pid").textContent = data.cadence.pid ? String(data.cadence.pid) : "-";
      $("cadence-uptime").textContent = fmtUptime(data.cadence.uptimeMs);
      $("cadence-port").textContent = String(data.cadence.port);
      $("cadence-health").textContent = data.cadence.healthy ? "online" : "offline";

      setBadge($("lavalink-badge"), data.lavalink.state, data.lavalink.state === "running" ? "running" : data.lavalink.state === "starting" ? "starting" : data.lavalink.state === "error" ? "error" : "");
      $("lavalink-pid").textContent = data.lavalink.pid ? String(data.lavalink.pid) : "-";
      $("lavalink-uptime").textContent = fmtUptime(data.lavalink.uptimeMs);
      $("lavalink-port").textContent = String(data.lavalink.port);
      $("lavalink-health").textContent = data.lavalink.version ? ("v" + data.lavalink.version) : (data.lavalink.healthy ? "online" : "offline");

      const bothUp = data.cadence.state === "running" && data.lavalink.state === "running";
      const anyStarting = data.cadence.state === "starting" || data.lavalink.state === "starting";
      setBadge($("overall-badge"), bothUp ? "Online" : anyStarting ? "Starting" : "Idle", bothUp ? "running" : anyStarting ? "starting" : "");

      const j = data.java;
      setBadge($("java-badge"), j.ok ? "Ready" : "Missing 17+", j.ok ? "running" : "error");
      $("java-major").textContent = j.majorVersion ? ("Java " + j.majorVersion) : "Not found";
      $("java-source").textContent = j.source || "-";
      $("java-path").textContent = j.executable || "-";
      $("java-banner").classList.toggle("visible", !j.ok || (data.javaInstall && data.javaInstall.active));

      const ji = data.javaInstall;
      if (ji && (ji.active || ji.status === "failed" || ji.status === "completed")) {
        $("java-progress-wrap").style.display = "block";
        $("java-progress-fill").style.width = Math.max(0, Math.min(100, ji.progressPct || 0)) + "%";
        $("java-progress-text").textContent = ji.message || "";
        $("btn-install-java").disabled = Boolean(ji.active);
        $("btn-reinstall-java").disabled = Boolean(ji.active);
      } else {
        $("java-progress-wrap").style.display = "none";
        $("btn-install-java").disabled = false;
        $("btn-reinstall-java").disabled = false;
      }

      setSwitch($("sw-autostart"), Boolean(data.autostartEnabled));
      renderUpdateStatus(data.update);
    }

    function renderUpdateStatus(u) {
      const badge = $("update-badge");
      const banner = $("update-banner");
      if (!u || !u.updateAvailable || !u.latestVersion) {
        badge.style.display = "none";
        banner.classList.remove("visible");
        return;
      }

      badge.textContent = "Update v" + u.latestVersion;
      badge.style.display = "inline-flex";

      const isDismissed = state.dismissedUpdateVersion === u.latestVersion;
      banner.classList.toggle("visible", !isDismissed);

      $("update-banner-title").textContent =
        "Update Available: v" + u.latestVersion + " (current v" + u.currentVersion + ")";
      const note = u.releaseNotes ? (u.releaseNotes + " - ") : "";
      $("update-banner-desc").textContent =
        note + "Extract the new Cadence folder over your existing folder to keep data/ and .env.";
      $("btn-download-update").style.display = (u.assetDownloadUrl || u.releaseUrl) ? "inline-flex" : "none";
      $("btn-release-notes").style.display = u.releaseUrl ? "inline-flex" : "none";
    }

    async function loadStatus() {
      try {
        const res = await fetch("/api/manager/status");
        if (res.ok) applyStatus(await res.json());
      } catch {}
    }

    async function loadConfig() {
      try {
        const res = await fetch("/api/manager/config");
        if (!res.ok) return;
        const data = await res.json();
        const c = data.config;
        const e = data.env || {};
        setSwitch($("sw-autostart-svc"), c.autoStartServices);
        setSwitch($("sw-minimized"), c.startMinimized);
        setSwitch($("sw-open-browser"), c.openBrowserOnLaunch);
        setSwitch($("sw-autorestart"), c.autoRestartOnCrash);
        setSwitch($("sw-precache"), c.audioPrecacheEnabled);
        setSwitch($("sw-check-updates"), c.checkUpdatesOnLaunch !== false);
        $("in-cadence-port").value = c.cadencePort;
        $("in-lavalink-port").value = c.lavalinkPort;
        $("in-java-heap").value = c.javaHeapMb;
        $("in-dashboard-url").value = c.dashboardUrl || "";
        $("in-discord-token").value = e.DISCORD_TOKEN || "";
        $("in-client-id").value = e.DISCORD_CLIENT_ID || "";
        $("in-client-secret").value = e.DISCORD_CLIENT_SECRET || "";
        $("in-owner-id").value = e.OWNER_USER_ID || "";
        $("in-ll-pass").value = e.LAVALINK_PASSWORD || "";
        $("in-yt-refresh").value = e.YT_OAUTH_REFRESH_TOKEN || "";
        $("in-additional-bot-tokens").value = e.ADDITIONAL_BOT_TOKENS || "";
        setSwitch($("sw-discord-activity"), String(e.DISCORD_ACTIVITY_ENABLED || "").toLowerCase() === "true");
        setSwitch($("sw-yt-oauth"), String(e.YT_OAUTH_ENABLED || "").toLowerCase() === "true");
        $("in-spotify-id").value = e.SPOTIFY_CLIENT_ID || "";
        $("in-spotify-secret").value = e.SPOTIFY_CLIENT_SECRET || "";
        $("in-spotify-token-endpoint").value = e.SPOTIFY_TOKEN_ENDPOINT || "";
        setSwitch($("sw-spotify-partner"), String(e.SPOTIFY_PREFER_PARTNER_API || "").toLowerCase() === "true");
        setSwitch($("sw-deezer-enabled"), String(e.DEEZER_ENABLED || "").toLowerCase() === "true");
        $("in-deezer-key").value = e.DEEZER_MASTER_KEY || "";
        $("in-deezer-arl").value = e.DEEZER_ARL || "";
        setSwitch($("sw-apple-enabled"), String(e.APPLE_MUSIC_ENABLED || "").toLowerCase() === "true");
        $("in-apple-token").value = e.APPLE_MUSIC_TOKEN || "";
        setSwitch($("sw-flowery-tts"), String(e.FLOWERY_TTS_ENABLED || "").toLowerCase() === "true");
        state.configLoaded = true;
      } catch {}
    }

    async function serviceAction(target, action) {
      try {
        await fetch("/api/manager/services/" + target + "/" + action, { method: "POST" });
        await loadStatus();
      } catch {}
    }
    window.serviceAction = serviceAction;

    async function openFolder(target) {
      const res = await fetch("/api/manager/open-folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target })
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        $("tools-status").className = "status-note err";
        $("tools-status").textContent = d.error || "Could not open folder.";
      }
    }
    window.openFolder = openFolder;

    $("btn-start-all").addEventListener("click", () => serviceAction("all", "start"));
    $("btn-stop-all").addEventListener("click", () => serviceAction("all", "stop"));
    $("btn-restart-all").addEventListener("click", () => serviceAction("all", "restart"));
    $("open-web-btn").addEventListener("click", async (ev) => {
      try {
        const res = await fetch("/api/manager/open-web", { method: "POST" });
        if (res.ok) ev.preventDefault();
      } catch {}
    });

    $("sw-autostart").addEventListener("click", async () => {
      const next = !getSwitch($("sw-autostart"));
      setSwitch($("sw-autostart"), next);
      const res = await fetch("/api/manager/autostart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next })
      });
      if (!res.ok) {
        setSwitch($("sw-autostart"), !next);
      }
      await loadStatus();
    });

    async function saveConfig(andRestart) {
      $("cfg-status").className = "status-note";
      $("cfg-status").textContent = "Saving...";
      const payload = {
        config: {
          autoStartServices: getSwitch($("sw-autostart-svc")),
          startMinimized: getSwitch($("sw-minimized")),
          openBrowserOnLaunch: getSwitch($("sw-open-browser")),
          autoRestartOnCrash: getSwitch($("sw-autorestart")),
          audioPrecacheEnabled: getSwitch($("sw-precache")),
          checkUpdatesOnLaunch: getSwitch($("sw-check-updates")),
          cadencePort: Number($("in-cadence-port").value),
          lavalinkPort: Number($("in-lavalink-port").value),
          javaHeapMb: Number($("in-java-heap").value),
          dashboardUrl: $("in-dashboard-url").value.trim()
        },
        env: {
          DISCORD_TOKEN: $("in-discord-token").value.trim(),
          DISCORD_CLIENT_ID: $("in-client-id").value.trim(),
          DISCORD_CLIENT_SECRET: $("in-client-secret").value.trim(),
          OWNER_USER_ID: $("in-owner-id").value.trim(),
          LAVALINK_PASSWORD: $("in-ll-pass").value.trim() || "youshallnotpass",
          ADDITIONAL_BOT_TOKENS: $("in-additional-bot-tokens").value.trim(),
          DISCORD_ACTIVITY_ENABLED: getSwitch($("sw-discord-activity")) ? "true" : "false",
          YT_OAUTH_ENABLED: getSwitch($("sw-yt-oauth")) ? "true" : "false",
          YT_OAUTH_REFRESH_TOKEN: $("in-yt-refresh").value.trim(),
          SPOTIFY_CLIENT_ID: $("in-spotify-id").value.trim(),
          SPOTIFY_CLIENT_SECRET: $("in-spotify-secret").value.trim(),
          SPOTIFY_TOKEN_ENDPOINT: $("in-spotify-token-endpoint").value.trim(),
          SPOTIFY_PREFER_PARTNER_API: getSwitch($("sw-spotify-partner")) ? "true" : "false",
          DEEZER_ENABLED: getSwitch($("sw-deezer-enabled")) ? "true" : "false",
          DEEZER_MASTER_KEY: $("in-deezer-key").value.trim(),
          DEEZER_ARL: $("in-deezer-arl").value.trim(),
          APPLE_MUSIC_ENABLED: getSwitch($("sw-apple-enabled")) ? "true" : "false",
          APPLE_MUSIC_TOKEN: $("in-apple-token").value.trim(),
          FLOWERY_TTS_ENABLED: getSwitch($("sw-flowery-tts")) ? "true" : "false"
        }
      };
      try {
        const res = await fetch("/api/manager/config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error("Save failed");
        $("cfg-status").className = "status-note ok";
        $("cfg-status").textContent = andRestart ? "Saved. Restarting services..." : "Settings saved to data/manager-config.json & .env";
        if (andRestart) {
          await serviceAction("all", "restart");
        } else {
          await loadStatus();
        }
      } catch (err) {
        $("cfg-status").className = "status-note err";
        $("cfg-status").textContent = err.message || "Failed to save.";
      }
    }

    $("btn-save-cfg").addEventListener("click", () => saveConfig(false));
    $("btn-save-restart").addEventListener("click", () => saveConfig(true));

    async function installJava() {
      $("java-progress-wrap").style.display = "block";
      await fetch("/api/manager/install-java", { method: "POST" });
      await loadStatus();
    }
    $("btn-install-java").addEventListener("click", installJava);
    $("btn-reinstall-java").addEventListener("click", installJava);

    async function openUpdateUrl(mode) {
      const res = await fetch("/api/manager/open-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode })
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        $("tools-status").className = "status-note err";
        $("tools-status").textContent = d.error || "Could not open update URL.";
      }
    }

    $("update-badge").addEventListener("click", () => {
      state.dismissedUpdateVersion = null;
      if (state.status && state.status.update) renderUpdateStatus(state.status.update);
    });
    $("btn-download-update").addEventListener("click", () => openUpdateUrl("download"));
    $("btn-release-notes").addEventListener("click", () => openUpdateUrl("release"));
    $("btn-dismiss-update").addEventListener("click", () => {
      if (state.status && state.status.update && state.status.update.latestVersion) {
        state.dismissedUpdateVersion = state.status.update.latestVersion;
      }
      $("update-banner").classList.remove("visible");
    });

    $("btn-check-updates").addEventListener("click", async () => {
      const btn = $("btn-check-updates");
      btn.disabled = true;
      $("tools-status").className = "status-note";
      $("tools-status").textContent = "Checking GitHub Releases for updates...";
      try {
        const res = await fetch("/api/manager/updates/check", { method: "POST" });
        const data = await res.json().catch(() => ({}));
        const u = data.update;
        if (u && u.updateAvailable && u.latestVersion) {
          state.dismissedUpdateVersion = null;
          $("tools-status").className = "status-note ok";
          $("tools-status").textContent = "Update available: v" + u.latestVersion;
        } else if (u && u.status === "up_to_date") {
          $("tools-status").className = "status-note ok";
          $("tools-status").textContent = "You are up to date (v" + u.currentVersion + ").";
        } else {
          $("tools-status").className = "status-note err";
          $("tools-status").textContent = (u && u.error) || "Update check failed.";
        }
        await loadStatus();
      } catch (err) {
        $("tools-status").className = "status-note err";
        $("tools-status").textContent = err.message || "Update check failed.";
      } finally {
        btn.disabled = false;
      }
    });

    $("btn-backup").addEventListener("click", async () => {
      const res = await fetch("/api/manager/backup", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        $("tools-status").className = "status-note ok";
        $("tools-status").textContent = "Backup created: " + data.backupPath;
      } else {
        $("tools-status").className = "status-note err";
        $("tools-status").textContent = data.error || "Backup failed.";
      }
    });

    $("btn-quit").addEventListener("click", async () => {
      $("tools-status").className = "status-note";
      $("tools-status").textContent = "Stopping services and shutting down Manager...";
      await fetch("/api/manager/quit", { method: "POST" }).catch(() => {});
      setBadge($("overall-badge"), "Stopped", "");
    });

    document.querySelectorAll("#log-tabs .tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#log-tabs .tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.sourceFilter = btn.dataset.source || "all";
        renderLogs();
      });
    });

    $("log-filter").addEventListener("input", (e) => {
      state.textFilter = e.target.value;
      renderLogs();
    });
    $("btn-clear-logs").addEventListener("click", () => {
      state.logs = [];
      renderLogs();
    });
    $("btn-copy-logs").addEventListener("click", async () => {
      const text = state.logs.map((l) => "[" + new Date(l.ts).toISOString() + "] [" + l.source.toUpperCase() + "] " + l.message).join("\\n");
      try {
        await navigator.clipboard.writeText(text);
        $("tools-status").className = "status-note ok";
        $("tools-status").textContent = "Copied " + state.logs.length + " redacted log lines to clipboard.";
      } catch {}
    });

    async function initLogs() {
      try {
        const res = await fetch("/api/manager/logs");
        if (res.ok) {
          const data = await res.json();
          state.logs = data.logs || [];
          renderLogs();
        }
      } catch {}
      const es = new EventSource("/api/manager/logs/stream");
      es.onmessage = (ev) => {
        try {
          const entry = JSON.parse(ev.data);
          state.logs.push(entry);
          if (state.logs.length > 1500) state.logs.splice(0, state.logs.length - 1500);
          renderLogs();
        } catch {}
      };
    }

    loadStatus();
    loadConfig();
    initLogs();
    setInterval(loadStatus, 2000);
  </script>
</body>
</html>`;
}
