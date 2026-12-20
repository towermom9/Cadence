import type { UserProfileDTO } from "@shared/types";

export interface DiscordActivitySession {
  guildId: string | null;
  channelId: string | null;
  sessionToken: string;
  user: UserProfileDTO | null;
}

interface ActivityTokenResponse {
  access_token?: string;
  sessionToken?: string;
  user?: UserProfileDTO;
}

let activitySessionToken: string | null = null;
let initInFlight: Promise<DiscordActivitySession | null> | null = null;

export function isDiscordActivity(): boolean {
  if (typeof window === "undefined") return false;
  if (window.location.hostname.endsWith(".discordsays.com")) {
    return true;
  }
  return new URLSearchParams(window.location.search).has("frame_id");
}

export function getActivityAuthToken(): string | null {
  return activitySessionToken;
}

export function getActivityHeaders(): Record<string, string> {
  if (!activitySessionToken) {
    return {};
  }
  return { Authorization: `Bearer ${activitySessionToken}` };
}

export function resolveApiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (!isDiscordActivity()) {
    return normalized;
  }
  if (normalized === "/.proxy" || normalized.startsWith("/.proxy/")) {
    return normalized;
  }
  return `/.proxy${normalized}`;
}

export function resolveWsUrl(path = "/ws"): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (isDiscordActivity()) {
    const base = `wss://${window.location.host}/.proxy${normalized}`;
    if (!activitySessionToken) {
      return base;
    }
    const separator = normalized.includes("?") ? "&" : "?";
    return `${base}${separator}token=${encodeURIComponent(activitySessionToken)}`;
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${normalized}`;
}

function mapSdkUserToProfile(user: {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
}): UserProfileDTO {
  const avatarUrl = user.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith("a_") ? "gif" : "png"}?size=128`
    : null;
  return {
    id: user.id,
    username: user.username,
    globalName: user.global_name ?? null,
    avatarUrl,
  };
}

export async function initDiscordActivity(
  clientId: string
): Promise<DiscordActivitySession | null> {
  const cleanClientId = clientId.trim();
  if (!isDiscordActivity() || !cleanClientId) {
    return null;
  }

  if (initInFlight) {
    return initInFlight;
  }

  const run = (async (): Promise<DiscordActivitySession> => {
    const { DiscordSDK } = await import("@discord/embedded-app-sdk");
    const discordSdk = new DiscordSDK(cleanClientId);
    await discordSdk.ready();

    const { code } = await discordSdk.commands.authorize({
      client_id: cleanClientId,
      response_type: "code",
      state: "",
      prompt: "none",
      scope: ["identify", "guilds"],
    });

    const tokenRes = await fetch(resolveApiUrl("/api/activity/token"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });

    if (!tokenRes.ok) {
      throw new Error(`Discord Activity token exchange failed (HTTP ${tokenRes.status}).`);
    }

    const tokenData = (await tokenRes.json()) as ActivityTokenResponse;
    if (!tokenData.sessionToken || !tokenData.access_token) {
      throw new Error("Discord Activity token response is missing required credentials.");
    }

    activitySessionToken = tokenData.sessionToken;
    const authResult = await discordSdk.commands.authenticate({
      access_token: tokenData.access_token,
    });

    const user = tokenData.user ?? (authResult.user ? mapSdkUserToProfile(authResult.user) : null);

    return {
      guildId: discordSdk.guildId,
      channelId: discordSdk.channelId,
      sessionToken: activitySessionToken,
      user,
    };
  })();

  initInFlight = run;
  try {
    return await run;
  } finally {
    if (initInFlight === run) {
      initInFlight = null;
    }
  }
}
