# Security Policy

Thank you for helping keep **Cadence** and self-hosted deployments secure.

## Supported Versions

Security fixes are released on the latest minor branch of Cadence. Please upgrade to the newest release before reporting an issue that may already be patched.

| Version | Supported |
|---------|-----------|
| `0.3.x` (latest) | Yes |
| `< 0.3.0` | No |

## Reporting a Vulnerability

**Do not open a public GitHub issue for security vulnerabilities.** Never post exploit proof-of-concepts, bot tokens, OAuth2 secrets, session cookies, or private server IDs in public issues, discussions, or pull requests.

Please submit vulnerability reports privately using **GitHub Private Vulnerability Reporting**:

- [Report a vulnerability privately](https://github.com/towermom9/Cadence/security/advisories/new)

Include in your report:

1. Affected Cadence version and deployment mode (Docker Compose, Portable Desktop App, or bare-metal Bun).
2. Summary of the vulnerability and potential impact.
3. Steps to reproduce (or a minimal PoC using local/synthetic data).
4. Any suggested remediation or configuration workaround.

### Response Timeline

- **Acknowledgement:** Target within **72 hours** of submission.
- **Triage & Remediation:** Confirmed vulnerabilities are prioritized for a patch release and disclosed responsibly once a fix is available.

## Security Architecture & Built-In Controls

Cadence enforces defense-in-depth across its single-process backend, real-time WebSocket hub, desktop manager, and media proxies:

- **4-Tier Discord RBAC & Cross-Guild IDOR Protection (`server/bot.ts`, `server/ws.ts`, `server/web.ts`):** Every REST and WebSocket action checks the authenticated Discord user's guild membership and cascading role tier server-side (`User` -> `DJ` -> `Admin` -> `Owner`). Cross-guild requests (including `/api/stats*`, `/api/stats/card.png`, `/api/stats/send-dm`, and WebSocket guild operations) are rejected with `403`/error when the caller lacks guild access, and logging out (`POST /api/auth/logout`) terminates active WebSocket connections for that session (close code `4001`).
- **Signed Session Cookies & OAuth2 CSRF Protection (`server/auth.ts`, `server/config.ts`, `server/web.ts`):** Sessions use `HttpOnly`, `SameSite=Lax` cookies (`cadence_session`) signed with HMAC-SHA256 and verified using `timingSafeEqual`. If `SESSION_SECRET` is not supplied via environment variable, Cadence generates a random 32-byte key stored in `DATA_DIR/.session-secret` with `0o600` permissions. Discord OAuth2 login enforces a single-use `HttpOnly` `cadence_oauth_state` CSRF cookie and deduplicates concurrent `refresh_token` exchanges.
- **Timing-Safe Setup Guard & One-Time Setup Lock (`server/setup.ts`):** Once initial configuration is complete (`config.needsSetup === false`), `/api/setup/test-token` and `/api/setup/complete` are locked and return `403`. While unconfigured, optional `SETUP_TOKEN` passcodes are verified using `timingSafeEqual`.
- **Signed Internal Audio Pre-Cache Endpoints (`server/audioCache.ts`, `server/web.ts`):** `/api/internal/audio-cache/:key` requires a valid per-process HMAC-SHA256 signature (`?sig=...`) verified with `timingSafeEqual`, responds with `Cache-Control: private, no-store`, enforces per-entry and total memory byte caps, and returns `403` for invalid or missing signatures.
- **Hardened Artwork Proxy (`server/web.ts`):** `/api/artwork` restricts upstream fetches to an explicit HTTPS allowlist of known media CDNs, validates redirect targets manually (`redirect: "manual"`, up to 2 hops) against the same allowlist to mitigate SSRF, and rejects non-`image/*` and SVG (`image/svg+xml`) upstream responses.
- **HTTP Response Hardening Headers (`server/web.ts`):** HTTP responses include `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **Automatic Secret & PII Redaction (`server/logger.ts`):** In-memory debug logs and downloadable debug reports automatically redact Discord tokens, `Authorization` headers (`Bot`, `Bearer`, `Basic`), `SETUP_TOKEN`, OAuth2 secrets, passwords, session cookies, webhook URLs, email addresses, and external IPv4 addresses (preserving loopback `127.0.0.1` and `0.0.0.0`).
- **Loopback-Only Desktop Manager (`windows/manager.ts`):** The Portable Desktop **Cadence Manager** control server binds strictly to `127.0.0.1:8787` rather than exposing an unauthenticated control plane on LAN/public interfaces.

## Self-Hosting Hardening Checklist

When deploying Cadence outside your local machine:

- **Terminate TLS behind a reverse proxy:** Serve `DASHBOARD_URL` over `https://` (Caddy, Nginx, Traefik, or Cloudflare Tunnel) so session cookies are marked `Secure` and OAuth2 traffic stays encrypted.
- **Set `SETUP_TOKEN` on public hosts:** Configure a strong random `SETUP_TOKEN` before first boot on any internet-reachable host so nobody else can claim the onboarding wizard.
- **Use a strong `LAVALINK_PASSWORD`:** Replace the default `youshallnotpass` password and avoid exposing Lavalink (`2333`), `yt-cipher` (`8001`), or `spotify-tokener` (`49152`) ports publicly.
- **Protect secrets & state:** Never commit `.env`, `data/`, or `data/cadence.sqlite` to source control. Back up `data/cadence.sqlite` securely and restrict host filesystem permissions on the mounted data directory.
- **Restrict private instances:** Enable **Bot Owner-Only Server Invites** (`ownerOnlyInvites`) under **Settings -> System** (and set `OWNER_USER_ID` if needed) so unauthorized Discord servers cannot add your bot.
- **Stay updated:** Keep GHCR Docker images (`cadence`, `cadence-lavalink`, `yt-cipher`, `spotify-tokener`) and Portable Desktop builds updated to the latest `0.3.x` release.
