import type {
  BackupAppConfigRecord,
  BackupGuildPlaylistRecord,
  BackupGuildSettingsRecord,
  BackupHistoryRecord,
  BackupImportSummaryDTO,
  BackupPinnedTrackRecord,
  BackupPlaylistRecord,
  BackupUserPreferencesRecord,
  CadenceBackupBundleDTO,
  CadenceSettingsExportDTO,
  GuildSettingsDTO,
  UserPreferencesDTO,
} from "./types";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const PERSONAL_PREF_KEYS: readonly (keyof UserPreferencesDTO)[] = [
  "playlistSort",
  "themeAccent",
  "backgroundMode",
  "ambienceMode",
  "artworkSeekButtons",
  "artworkSeekSeconds",
  "lyricsAutoScroll",
  "autoplayClickBehavior",
  "defaultSearchSource",
  "pauseOnEmpty",
  "pauseOnEmptySeconds",
  "customAccentHex",
  "customBgHex",
  "customSurfaceHex",
  "highContrast",
  "reducedMotion",
  "textScale",
  "enhancedFocusRings",
  "largerTouchTargets",
  "longPressMs",
  "screenReaderAnnouncements",
  "locale",
  "monthlyWrappedDm",
];

const SERVER_PORTABLE_KEYS: readonly (keyof GuildSettingsDTO)[] = [
  "prefix",
  "defaultVolume",
  "stay247",
  "autoplay",
  "allowDuplicates",
  "pauseOnEmpty",
  "pauseOnEmptySeconds",
  "emptyVcDisconnectMinutes",
  "ignoreDeafenedListeners",
  "defaultPlayNext",
  "relatedPlayNext",
  "maxHistory",
  "liveLyricsInChat",
  "liveLyricsRepostNewest",
  "ytmHideMusicVideos",
  "voteSkipEnabled",
  "voteSkipPercent",
  "maxTracksPerUser",
  "fairQueue",
  "maxTrackDurationMinutes",
  "blacklistedTerms",
  "timezone",
  "monthlyWrappedEnabled",
  "voiceChannelStatusEnabled",
  "voiceChannelStatusTemplate",
  "announceNowPlaying",
  "sponsorBlockEnabled",
  "sponsorBlockSegments",
  "ttsAnnouncements",
];

const SERVER_GUILD_ID_KEYS: readonly (keyof GuildSettingsDTO)[] = [
  "djRoleId",
  "accessRoleIds",
  "adminRoleIds",
  "requestChannelId",
  "monthlyWrappedChannelId",
  "allowedTextChannelIds",
  "allowedVoiceChannelIds",
];

const SERVER_ALLOWED_KEYS = new Set<string>([
  ...SERVER_PORTABLE_KEYS,
  ...SERVER_GUILD_ID_KEYS,
]);

const SERVER_GUILD_ID_KEY_SET = new Set<string>(SERVER_GUILD_ID_KEYS);
const PERSONAL_PREF_KEY_SET = new Set<string>(PERSONAL_PREF_KEYS);

const APP_CONFIG_KEYS: readonly (keyof BackupAppConfigRecord)[] = [
  "dashboardUrl",
  "botPrefix",
  "defaultSearchSource",
  "trackStuckTimeoutMs",
  "trackStuckTimeoutCustom",
  "systemTimezone",
  "ownerOnlyInvites",
  "ownerUserId",
  "setupCompleted",
  "updatedAt",
  "discordToken",
  "discordClientId",
  "discordClientSecret",
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isSafeStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function copySafeObject<T>(
  source: Record<string, unknown>,
  allowedKeys: Set<string>
): T {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(source)) {
    if (FORBIDDEN_KEYS.has(key) || !allowedKeys.has(key)) continue;
    const val = source[key];
    if (
      val === null ||
      typeof val === "boolean" ||
      typeof val === "string" ||
      (typeof val === "number" && Number.isFinite(val)) ||
      isSafeStringArray(val)
    ) {
      out[key] = Array.isArray(val) ? [...val] : val;
    }
  }
  return out as T;
}

export function validateBackupBundle(
  raw: unknown
): { ok: true; bundle: CadenceBackupBundleDTO } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "Backup file must be a valid JSON object." };
  }
  if (raw.format !== "cadence-backup") {
    return { ok: false, error: 'Invalid backup format. Expected "cadence-backup".' };
  }
  if (raw.schemaVersion !== 1) {
    return { ok: false, error: `Unsupported backup schema version: ${String(raw.schemaVersion)}.` };
  }
  if (!isPlainObject(raw.data)) {
    return { ok: false, error: 'Backup file is missing a valid "data" object.' };
  }

  const rawData = raw.data;
  const data: CadenceBackupBundleDTO["data"] = {};

  const arrayFields = [
    "guildSettings",
    "playlists",
    "guildPlaylists",
    "pinnedTracks",
    "userPreferences",
    "playHistory",
  ] as const;

  for (const field of arrayFields) {
    const val = rawData[field];
    if (val === undefined || val === null) continue;
    if (!Array.isArray(val)) {
      return { ok: false, error: `Backup field "data.${field}" must be an array.` };
    }
    for (let i = 0; i < val.length; i++) {
      if (!isPlainObject(val[i])) {
        return { ok: false, error: `Invalid entry at "data.${field}[${i}]".` };
      }
    }
  }

  if (Array.isArray(rawData.guildSettings)) {
    data.guildSettings = rawData.guildSettings as unknown as BackupGuildSettingsRecord[];
  }
  if (Array.isArray(rawData.playlists)) {
    data.playlists = rawData.playlists as unknown as BackupPlaylistRecord[];
  }
  if (Array.isArray(rawData.guildPlaylists)) {
    data.guildPlaylists = rawData.guildPlaylists as unknown as BackupGuildPlaylistRecord[];
  }
  if (Array.isArray(rawData.pinnedTracks)) {
    data.pinnedTracks = rawData.pinnedTracks as unknown as BackupPinnedTrackRecord[];
  }
  if (Array.isArray(rawData.userPreferences)) {
    data.userPreferences = rawData.userPreferences as unknown as BackupUserPreferencesRecord[];
  }
  if (Array.isArray(rawData.playHistory)) {
    data.playHistory = rawData.playHistory as unknown as BackupHistoryRecord[];
  }

  if (rawData.appConfig !== undefined && rawData.appConfig !== null) {
    if (!isPlainObject(rawData.appConfig)) {
      return { ok: false, error: 'Backup field "data.appConfig" must be an object.' };
    }
    const cleanConfig: BackupAppConfigRecord = {};
    for (const key of APP_CONFIG_KEYS) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      if (key in rawData.appConfig) {
        const value = rawData.appConfig[key];
        if (
          value === null ||
          typeof value === "boolean" ||
          typeof value === "string" ||
          (typeof value === "number" && Number.isFinite(value))
        ) {
          (cleanConfig as Record<string, unknown>)[key] = value;
        }
      }
    }
    data.appConfig = cleanConfig;
  }

  const exportedAt =
    typeof raw.exportedAt === "string" && raw.exportedAt.trim()
      ? raw.exportedAt.trim()
      : new Date().toISOString();
  const appVersion =
    typeof raw.appVersion === "string" && raw.appVersion.trim()
      ? raw.appVersion.trim().slice(0, 32)
      : "unknown";

  return {
    ok: true,
    bundle: {
      format: "cadence-backup",
      schemaVersion: 1,
      exportedAt,
      appVersion,
      includesCredentials: Boolean(raw.includesCredentials),
      includesHistory: raw.includesHistory !== false,
      data,
    },
  };
}

export function summarizeBackupBundle(bundle: CadenceBackupBundleDTO): BackupImportSummaryDTO {
  const appCfg = bundle.data.appConfig;
  const hasCredentials = Boolean(
    appCfg &&
      ((typeof appCfg.discordToken === "string" && appCfg.discordToken.trim().length > 0) ||
        (typeof appCfg.discordClientId === "string" && appCfg.discordClientId.trim().length > 0) ||
        (typeof appCfg.discordClientSecret === "string" &&
          appCfg.discordClientSecret.trim().length > 0))
  );

  return {
    guildSettings: Array.isArray(bundle.data.guildSettings) ? bundle.data.guildSettings.length : 0,
    playlists: Array.isArray(bundle.data.playlists) ? bundle.data.playlists.length : 0,
    guildPlaylists: Array.isArray(bundle.data.guildPlaylists)
      ? bundle.data.guildPlaylists.length
      : 0,
    pinnedTracks: Array.isArray(bundle.data.pinnedTracks) ? bundle.data.pinnedTracks.length : 0,
    userPreferences: Array.isArray(bundle.data.userPreferences)
      ? bundle.data.userPreferences.length
      : 0,
    playHistory: Array.isArray(bundle.data.playHistory) ? bundle.data.playHistory.length : 0,
    hasAppConfig: Boolean(appCfg && Object.keys(appCfg).length > 0),
    hasCredentials,
  };
}

export function buildPersonalSettingsExport(
  prefs: Partial<UserPreferencesDTO>,
  appVersion: string
): CadenceSettingsExportDTO {
  const filtered = isPlainObject(prefs)
    ? copySafeObject<Partial<UserPreferencesDTO>>(
        prefs as Record<string, unknown>,
        PERSONAL_PREF_KEY_SET
      )
    : {};

  return {
    format: "cadence-settings",
    schemaVersion: 1,
    scope: "personal",
    exportedAt: new Date().toISOString(),
    appVersion,
    preferences: filtered,
  };
}

export function buildServerSettingsExport(
  settings: Partial<GuildSettingsDTO>,
  guildName: string | undefined,
  includeGuildIds: boolean,
  appVersion: string
): CadenceSettingsExportDTO {
  const allowed = includeGuildIds
    ? SERVER_ALLOWED_KEYS
    : new Set<string>(SERVER_PORTABLE_KEYS);

  const filtered = isPlainObject(settings)
    ? copySafeObject<Partial<GuildSettingsDTO>>(settings as Record<string, unknown>, allowed)
    : {};

  // Explicitly ensure guildId and UI metadata never leak into portable exports
  delete (filtered as Record<string, unknown>).guildId;
  delete (filtered as Record<string, unknown>).roles;
  delete (filtered as Record<string, unknown>).textChannels;
  delete (filtered as Record<string, unknown>).voiceChannels;
  if (!includeGuildIds) {
    for (const idKey of SERVER_GUILD_ID_KEY_SET) {
      delete (filtered as Record<string, unknown>)[idKey];
    }
  }

  return {
    format: "cadence-settings",
    schemaVersion: 1,
    scope: "server",
    exportedAt: new Date().toISOString(),
    appVersion,
    ...(guildName?.trim() ? { guildName: guildName.trim().slice(0, 100) } : {}),
    guildSettings: filtered,
  };
}

export function validateSettingsExport(
  raw: unknown,
  expectedScope: "personal" | "server"
): { ok: true; data: CadenceSettingsExportDTO } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "Settings file must be a valid JSON object." };
  }
  if (raw.format !== "cadence-settings") {
    return { ok: false, error: 'Invalid settings file format. Expected "cadence-settings".' };
  }
  if (raw.schemaVersion !== 1) {
    return {
      ok: false,
      error: `Unsupported settings schema version: ${String(raw.schemaVersion)}.`,
    };
  }
  if (raw.scope !== expectedScope) {
    return {
      ok: false,
      error: `Expected "${expectedScope}" settings export, got "${String(raw.scope)}".`,
    };
  }

  const exportedAt =
    typeof raw.exportedAt === "string" && raw.exportedAt.trim()
      ? raw.exportedAt.trim()
      : new Date().toISOString();
  const appVersion =
    typeof raw.appVersion === "string" && raw.appVersion.trim()
      ? raw.appVersion.trim().slice(0, 32)
      : "unknown";

  if (expectedScope === "personal") {
    if (!isPlainObject(raw.preferences)) {
      return { ok: false, error: 'Settings file is missing a valid "preferences" object.' };
    }
    const preferences = copySafeObject<Partial<UserPreferencesDTO>>(
      raw.preferences,
      PERSONAL_PREF_KEY_SET
    );
    return {
      ok: true,
      data: {
        format: "cadence-settings",
        schemaVersion: 1,
        scope: "personal",
        exportedAt,
        appVersion,
        preferences,
      },
    };
  }

  if (!isPlainObject(raw.guildSettings)) {
    return { ok: false, error: 'Settings file is missing a valid "guildSettings" object.' };
  }
  const guildSettings = copySafeObject<Partial<GuildSettingsDTO>>(
    raw.guildSettings,
    SERVER_ALLOWED_KEYS
  );
  const guildName =
    typeof raw.guildName === "string" && raw.guildName.trim()
      ? raw.guildName.trim().slice(0, 100)
      : undefined;

  return {
    ok: true,
    data: {
      format: "cadence-settings",
      schemaVersion: 1,
      scope: "server",
      exportedAt,
      appVersion,
      ...(guildName ? { guildName } : {}),
      guildSettings,
    },
  };
}
