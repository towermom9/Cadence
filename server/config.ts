import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { SearchSource } from "@shared/types";
import type { StoredAppConfig } from "./db";

export const VALID_SEARCH_SOURCES = new Set<SearchSource>([
  "auto",
  "ytsearch",
  "ytmsearch",
  "spsearch",
  "dzsearch",
  "scsearch",
]);

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (!raw) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
  if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  return fallback;
}

function parseTokenList(raw: string | undefined, primaryToken: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const primary = primaryToken.trim();
  if (primary) seen.add(primary);
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const token = part.trim();
    if (!isConfiguredValue(token) || seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

function resolveSessionSecret(dataDir: string): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret !== "change-me" && envSecret !== "change-me-to-a-random-string") {
    return envSecret;
  }

  mkdirSync(dataDir, { recursive: true });
  const secretPath = join(dataDir, ".session-secret");
  if (existsSync(secretPath)) {
    const stored = readFileSync(secretPath, "utf8").trim();
    if (stored.length >= 32) {
      return stored;
    }
  }

  const generated = randomBytes(32).toString("hex");
  writeFileSync(secretPath, generated, { encoding: "utf8", mode: 0o600 });
  return generated;
}

export function isConfiguredValue(value: string | undefined | null): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const upper = trimmed.toUpperCase();
  return (
    !upper.startsWith("YOUR_") &&
    !upper.includes("REPLACE_WITH") &&
    trimmed !== "changeme"
  );
}

const dataDir = resolve(process.env.DATA_DIR?.trim() || "./data");
const port = parsePositiveInt(process.env.PORT, 8000);
const host = process.env.HOST?.trim() || "0.0.0.0";

const envDashboardUrl = (process.env.DASHBOARD_URL?.trim() || `http://localhost:${port}`).replace(
  /\/+$/,
  ""
);
const envRedirectUri = process.env.DISCORD_REDIRECT_URI?.trim() || "";
const rawSearchSource = process.env.DEFAULT_SEARCH_SOURCE?.trim() as SearchSource | undefined;
const envSearchSource: SearchSource =
  rawSearchSource && VALID_SEARCH_SOURCES.has(rawSearchSource) ? rawSearchSource : "ytmsearch";

const envToken = process.env.DISCORD_TOKEN?.trim() || "";
const envClientId = process.env.DISCORD_CLIENT_ID?.trim() || "";
const envClientSecret = process.env.DISCORD_CLIENT_SECRET?.trim() || "";
const envOwnerUserId = process.env.OWNER_USER_ID?.trim() || null;
const envPrefix = process.env.BOT_PREFIX?.trim() || "?";
const envSetupToken = process.env.SETUP_TOKEN?.trim() || "";

export interface RuntimeConfig {
  host: string;
  port: number;
  dashboardUrl: string;
  dataDir: string;
  sessionSecret: string;
  setupToken: string;
  discordToken: string;
  discordClientId: string;
  discordClientSecret: string;
  discordRedirectUri: string;
  hasBotToken: boolean;
  hasOAuthConfig: boolean;
  setupCompleted: boolean;
  needsSetup: boolean;
  ownerUserId: string | null;
  botPrefix: string;
  defaultSearchSource: SearchSource;
  trackStuckTimeoutMs: number;
  discordActivityEnabled: boolean;
  floweryTtsEnabled: boolean;
  additionalBotTokens: string[];
  audioPrecache: {
    enabled: boolean;
    maxMb: number;
    maxTrackDurationMs: number;
    internalCallbackUrl: string;
  };
  lavalink: {
    host: string;
    port: number;
    password: string;
    secure: boolean;
  };
  isSecureCookie: boolean;
}

function buildConfigState(stored: StoredAppConfig | null): Omit<RuntimeConfig, "host" | "port" | "dataDir" | "sessionSecret" | "setupToken" | "audioPrecache" | "lavalink"> {
  const useStored = Boolean(stored?.setupCompleted);

  const discordToken =
    useStored && isConfiguredValue(stored?.discordToken)
      ? stored!.discordToken.trim()
      : envToken;
  const discordClientId =
    useStored && isConfiguredValue(stored?.discordClientId)
      ? stored!.discordClientId.trim()
      : envClientId;
  const discordClientSecret =
    useStored && isConfiguredValue(stored?.discordClientSecret)
      ? stored!.discordClientSecret.trim()
      : envClientSecret;

  const dashboardUrl = (
    stored?.dashboardUrl.trim() ||
    envDashboardUrl
  ).replace(/\/+$/, "");

  const botPrefix = (useStored && stored?.botPrefix.trim()) || envPrefix;
  const candidateSource = useStored ? stored?.defaultSearchSource : envSearchSource;
  const defaultSearchSource: SearchSource =
    candidateSource && VALID_SEARCH_SOURCES.has(candidateSource) ? candidateSource : envSearchSource;

  const envStuckTimeout = parsePositiveInt(process.env.TRACK_STUCK_THRESHOLD_MS, 20000);
  const rawStuckTimeout = stored?.trackStuckTimeoutMs;
  const useStoredTimeout = Boolean(stored?.setupCompleted || stored?.trackStuckTimeoutCustom);
  const trackStuckTimeoutMs =
    useStoredTimeout && typeof rawStuckTimeout === "number" && Number.isFinite(rawStuckTimeout)
      ? Math.max(5000, Math.min(60000, Math.round(rawStuckTimeout)))
      : Math.max(5000, Math.min(60000, envStuckTimeout));

  const discordActivityEnabled = parseBoolean(process.env.DISCORD_ACTIVITY_ENABLED, false);
  const floweryTtsEnabled = parseBoolean(process.env.FLOWERY_TTS_ENABLED, false);
  const additionalBotTokens = parseTokenList(process.env.ADDITIONAL_BOT_TOKENS, discordToken);

  const hasBotToken = isConfiguredValue(discordToken);
  const hasOAuthConfig =
    isConfiguredValue(discordClientId) && isConfiguredValue(discordClientSecret);
  const setupCompleted = Boolean(stored?.setupCompleted) || (hasBotToken && hasOAuthConfig);
  const needsSetup = !(hasBotToken && hasOAuthConfig);

  return {
    dashboardUrl,
    discordToken,
    discordClientId,
    discordClientSecret,
    discordRedirectUri: envRedirectUri || `${dashboardUrl}/api/auth/callback`,
    hasBotToken,
    hasOAuthConfig,
    setupCompleted,
    needsSetup,
    ownerUserId: (useStored && stored?.ownerUserId) || envOwnerUserId,
    botPrefix,
    defaultSearchSource,
    trackStuckTimeoutMs,
    discordActivityEnabled,
    floweryTtsEnabled,
    additionalBotTokens,
    isSecureCookie: dashboardUrl.startsWith("https://"),
  };
}

const lavalinkHost = process.env.LAVALINK_HOST?.trim() || "localhost";
const isLocalLavalinkHost =
  lavalinkHost.toLowerCase() === "localhost" ||
  lavalinkHost === "127.0.0.1" ||
  lavalinkHost === "::1";
const envInternalCallbackUrl = process.env.INTERNAL_CALLBACK_URL?.trim().replace(/\/+$/, "") || "";
const precacheMaxMb = Math.max(
  16,
  Math.min(512, parsePositiveInt(process.env.AUDIO_PRECACHE_MAX_MB, 64))
);
const precacheMaxMinutes = Math.max(
  1,
  Math.min(60, parsePositiveInt(process.env.AUDIO_PRECACHE_MAX_MINUTES, 15))
);

export const config: RuntimeConfig = {
  host,
  port,
  dataDir,
  sessionSecret: resolveSessionSecret(dataDir),
  setupToken: envSetupToken,
  audioPrecache: {
    enabled: parseBoolean(process.env.AUDIO_PRECACHE_ENABLED, true),
    maxMb: precacheMaxMb,
    maxTrackDurationMs: precacheMaxMinutes * 60_000,
    internalCallbackUrl:
      envInternalCallbackUrl ||
      (isLocalLavalinkHost ? `http://127.0.0.1:${port}` : `http://cadence:${port}`),
  },
  lavalink: {
    host: lavalinkHost,
    port: parsePositiveInt(process.env.LAVALINK_PORT, 2333),
    password: process.env.LAVALINK_PASSWORD?.trim() || "youshallnotpass",
    secure: parseBoolean(process.env.LAVALINK_SECURE, false),
  },
  ...buildConfigState(null),
};

export function applyStoredConfig(stored: StoredAppConfig | null): void {
  Object.assign(config, buildConfigState(stored));
}
