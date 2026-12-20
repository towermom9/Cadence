import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type {
  AutoplayClickBehavior,
  BackgroundMode,
  BackupAppConfigRecord,
  BackupGuildPlaylistRecord,
  BackupGuildSettingsRecord,
  BackupHistoryRecord,
  BackupImportPrefillDTO,
  BackupImportResultDTO,
  BackupPinnedTrackRecord,
  BackupPlaylistRecord,
  BackupUserPreferencesRecord,
  CadenceBackupBundleDTO,
  GuildSettingsDTO,
  HistoryEntryDTO,
  ListeningStatsArtistDTO,
  ListeningStatsDTO,
  ListeningStatsListenerDTO,
  ListeningStatsTrackDTO,
  PinnedTrackDTO,
  PlaylistDTO,
  PlaylistSortMode,
  QueueSnapshotDTO,
  RepeatModeType,
  SearchSource,
  ServerLeaderboardDTO,
  SponsorBlockSegment,
  SupportedLocale,
  ThemeAccentId,
  TrackContributorDTO,
  TrackDTO,
  UserPreferencesDTO,
  UserProfileDTO,
  WhoKnowsDTO,
  WhoKnowsEntryDTO,
  WrappedPeriod,
  WrappedScope,
} from "@shared/types";
import { splitArtists } from "@shared/artists";
import { VALID_LOCALES } from "@shared/i18n";
import { getZonedDateTime, isValidTimeZone, normalizeTimeZone } from "@shared/timezone";
import { config, VALID_SEARCH_SOURCES } from "./config";

const VALID_PLAYLIST_SORTS = new Set<PlaylistSortMode>([
  "recent_activity",
  "recently_saved",
  "recently_played",
  "recent_sync",
  "manual",
  "alphabetical",
]);

const VALID_THEME_ACCENTS = new Set<ThemeAccentId>([
  "red",
  "rose",
  "violet",
  "indigo",
  "blue",
  "cyan",
  "emerald",
  "amber",
  "monochrome",
]);

const VALID_BG_MODES = new Set<BackgroundMode>(["amoled", "dark", "elevated"]);

const VALID_AUTOPLAY_CLICKS = new Set<AutoplayClickBehavior>([
  "play_now_here",
  "play_now_end",
  "queue_next",
  "queue_end",
]);

const VALID_SPONSORBLOCK_SEGMENTS = new Set<SponsorBlockSegment>([
  "sponsor",
  "selfpromo",
  "interaction",
  "intro",
  "outro",
  "preview",
  "music_offtopic",
  "filler",
]);

const DEFAULT_SPONSORBLOCK_SEGMENTS: SponsorBlockSegment[] = [
  "sponsor",
  "selfpromo",
  "interaction",
  "music_offtopic",
];

const DEFAULT_VC_STATUS_TEMPLATE = "🎵 {title} - {artist}";

const DEFAULT_USER_PREFERENCES: UserPreferencesDTO = {
  playlistSort: "recent_activity",
  themeAccent: "red",
  backgroundMode: "dark",
  ambienceMode: true,
  artworkSeekButtons: true,
  artworkSeekSeconds: 10,
  lyricsAutoScroll: true,
  autoplayClickBehavior: "play_now_here",
  defaultSearchSource: "ytmsearch",
  pauseOnEmpty: true,
  pauseOnEmptySeconds: 0,
  customAccentHex: null,
  customBgHex: null,
  customSurfaceHex: null,
  highContrast: false,
  reducedMotion: false,
  textScale: 100,
  enhancedFocusRings: false,
  largerTouchTargets: false,
  longPressMs: 450,
  screenReaderAnnouncements: true,
  locale: "auto",
  monthlyWrappedDm: false,
};

function normalizeSeekSeconds(value: unknown, fallback = 10): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(5, Math.min(30, Math.round(value)));
}

function normalizeEmptyPauseSeconds(value: unknown, fallback = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(300, Math.round(value)));
}

function normalizeEmptyDisconnectMinutes(value: unknown, fallback = 30): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(120, Math.round(value)));
}

function normalizeMaxHistory(value: unknown, fallback = 500): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(10000, Math.round(value)));
}

function normalizeVoteSkipPercent(value: unknown, fallback = 50): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(10, Math.min(100, Math.round(value)));
}

function normalizeMaxTracksPerUser(value: unknown, fallback = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function normalizeMaxTrackDurationMinutes(value: unknown, fallback = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(360, Math.round(value)));
}

function normalizeBlacklistedTerms(value: unknown, fallback: string[] = []): string[] {
  if (!Array.isArray(value)) return fallback;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const clean = item.trim().slice(0, 80);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 50) break;
  }
  return out;
}

function normalizeSponsorBlockSegments(
  value: unknown,
  fallback: SponsorBlockSegment[] = [...DEFAULT_SPONSORBLOCK_SEGMENTS]
): SponsorBlockSegment[] {
  if (!Array.isArray(value)) return [...fallback];
  const out: SponsorBlockSegment[] = [];
  const seen = new Set<SponsorBlockSegment>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const seg = item.trim() as SponsorBlockSegment;
    if (!VALID_SPONSORBLOCK_SEGMENTS.has(seg) || seen.has(seg)) continue;
    seen.add(seg);
    out.push(seg);
  }
  return out;
}

function normalizeVoiceStatusTemplate(value: unknown, fallback = DEFAULT_VC_STATUS_TEMPLATE): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim().slice(0, 200);
  return trimmed || DEFAULT_VC_STATUS_TEMPLATE;
}

function normalizeTrackStuckTimeoutMs(value: unknown, fallback = 20000): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(5000, Math.min(60000, Math.round(value)));
}

function normalizeTextScale(value: unknown, fallback = 100): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(90, Math.min(130, Math.round(value)));
}

function normalizeLongPressMs(value: unknown, fallback = 450): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(200, Math.min(1200, Math.round(value)));
}

function normalizeHexPref(value: unknown, fallback: string | null = null): string | null {
  if (value === null) return null;
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

export interface StoredAppConfig {
  discordToken: string;
  discordClientId: string;
  discordClientSecret: string;
  dashboardUrl: string;
  botPrefix: string;
  defaultSearchSource: SearchSource;
  trackStuckTimeoutMs?: number;
  trackStuckTimeoutCustom?: boolean;
  systemTimezone?: string;
  ownerOnlyInvites?: boolean;
  ownerUserId: string | null;
  setupCompleted: boolean;
  updatedAt: number;
}

interface AppConfigRow {
  discord_token: string;
  discord_client_id: string;
  discord_client_secret: string;
  dashboard_url: string;
  bot_prefix: string;
  default_search_source: string;
  track_stuck_timeout_ms?: number;
  track_stuck_timeout_custom?: number;
  system_timezone?: string | null;
  owner_only_invites?: number;
  owner_user_id: string | null;
  setup_completed: number;
  updated_at: number;
}

export interface SessionRecord {
  id: string;
  user: UserProfileDTO;
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: number | null;
  expiresAt: number;
}

interface GuildSettingsRow {
  guild_id: string;
  prefix: string;
  default_volume: number;
  dj_role_id: string | null;
  access_role_ids_json?: string | null;
  admin_role_ids_json?: string | null;
  stay_247: number;
  autoplay: number;
  allow_duplicates: number;
  pause_on_empty?: number;
  pause_on_empty_seconds?: number;
  empty_vc_disconnect_minutes?: number;
  ignore_deafened_listeners?: number;
  default_play_next?: number;
  related_play_next?: number;
  max_history?: number;
  live_lyrics_in_chat?: number;
  live_lyrics_repost_newest?: number;
  ytm_hide_music_videos?: number;
  vote_skip_enabled?: number;
  vote_skip_percent?: number;
  max_tracks_per_user?: number;
  fair_queue?: number;
  max_track_duration_minutes?: number;
  blacklisted_terms_json?: string | null;
  request_channel_id?: string | null;
  timezone?: string | null;
  timezone_explicit?: number;
  monthly_wrapped_enabled?: number;
  monthly_wrapped_channel_id?: string | null;
  last_wrapped_month?: string | null;
  voice_channel_status_enabled?: number;
  voice_channel_status_template?: string | null;
  announce_now_playing?: number;
  allowed_text_channel_ids_json?: string | null;
  allowed_voice_channel_ids_json?: string | null;
  sponsorblock_enabled?: number;
  sponsorblock_segments_json?: string | null;
  tts_announcements?: number;
}

interface PlaylistRow {
  id: string;
  user_id: string;
  name: string;
  tracks_json: string;
  source_url: string | null;
  last_synced_at: number | null;
  last_played_at: number | null;
  is_liked: number;
  is_pinned: number;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

interface PinnedTrackRow {
  user_id: string;
  track_id: string;
  track_json: string;
  pinned_at: number;
}

interface GuildPlaylistRow {
  id: string;
  guild_id: string;
  name: string;
  tracks_json: string;
  created_by_id: string;
  created_by_name: string;
  created_by_avatar: string | null;
  last_played_at?: number | null;
  created_at: number;
  updated_at: number;
}

interface HistoryRow {
  id: number;
  user_id: string;
  track_json: string;
  played_at: number;
  playlist_name?: string | null;
  guild_id?: string | null;
  requester_name?: string | null;
  requester_avatar?: string | null;
}

interface SessionRow {
  id: string;
  user_id: string;
  username: string;
  global_name: string | null;
  avatar_url: string | null;
  access_token: string;
  refresh_token?: string | null;
  token_expires_at?: number | null;
  expires_at: number;
}

export class CadenceDatabase {
  private db: Database;
  private guildSettingsCache = new Map<string, GuildSettingsDTO>();
  private userPreferencesCache = new Map<string, UserPreferencesDTO>();

  constructor(dataDir: string = config.dataDir) {
    mkdirSync(dataDir, { recursive: true });
    const dbPath = join(dataDir, "cadence.sqlite");
    this.db = new Database(dbPath, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = NORMAL;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec("PRAGMA temp_store = MEMORY;");
    this.db.exec("PRAGMA cache_size = -16000;");
    this.initSchema();
  }

  private cloneGuildSettings(s: GuildSettingsDTO): GuildSettingsDTO {
    return {
      ...s,
      accessRoleIds: [...(s.accessRoleIds ?? [])],
      adminRoleIds: [...(s.adminRoleIds ?? [])],
      blacklistedTerms: [...(s.blacklistedTerms ?? [])],
      allowedTextChannelIds: [...(s.allowedTextChannelIds ?? [])],
      allowedVoiceChannelIds: [...(s.allowedVoiceChannelIds ?? [])],
      sponsorBlockSegments: [...(s.sponsorBlockSegments ?? DEFAULT_SPONSORBLOCK_SEGMENTS)],
    };
  }

  private cacheGuildSettings(guildId: string, settings: GuildSettingsDTO): GuildSettingsDTO {
    if (this.guildSettingsCache.size >= 500 && !this.guildSettingsCache.has(guildId)) {
      const oldest = this.guildSettingsCache.keys().next().value;
      if (oldest !== undefined) this.guildSettingsCache.delete(oldest);
    }
    const stored = this.cloneGuildSettings(settings);
    this.guildSettingsCache.set(guildId, stored);
    return this.cloneGuildSettings(stored);
  }

  private cacheUserPreferences(userId: string, prefs: UserPreferencesDTO): UserPreferencesDTO {
    if (this.userPreferencesCache.size >= 1000 && !this.userPreferencesCache.has(userId)) {
      const oldest = this.userPreferencesCache.keys().next().value;
      if (oldest !== undefined) this.userPreferencesCache.delete(oldest);
    }
    const stored = { ...prefs };
    this.userPreferencesCache.set(userId, stored);
    return { ...stored };
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS guild_settings (
        guild_id TEXT PRIMARY KEY,
        prefix TEXT NOT NULL,
        default_volume INTEGER NOT NULL DEFAULT 100,
        dj_role_id TEXT,
        stay_247 INTEGER NOT NULL DEFAULT 0,
        autoplay INTEGER NOT NULL DEFAULT 0,
        allow_duplicates INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS playlists (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        tracks_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_playlists_user ON playlists(user_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS guild_playlists (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        tracks_json TEXT NOT NULL DEFAULT '[]',
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_by_avatar TEXT,
        last_played_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_guild_playlists_guild ON guild_playlists(guild_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS play_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        track_json TEXT NOT NULL,
        played_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_history_user ON play_history(user_id, played_at DESC);

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        global_name TEXT,
        avatar_url TEXT,
        access_token TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

      CREATE TABLE IF NOT EXISTS app_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        discord_token TEXT NOT NULL DEFAULT '',
        discord_client_id TEXT NOT NULL DEFAULT '',
        discord_client_secret TEXT NOT NULL DEFAULT '',
        dashboard_url TEXT NOT NULL DEFAULT '',
        bot_prefix TEXT NOT NULL DEFAULT '?',
        default_search_source TEXT NOT NULL DEFAULT 'ytmsearch',
        owner_user_id TEXT,
        setup_completed INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS user_preferences (
        user_id TEXT PRIMARY KEY,
        playlist_sort TEXT NOT NULL DEFAULT 'recent_activity',
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS pinned_tracks (
        user_id TEXT NOT NULL,
        track_id TEXT NOT NULL,
        track_json TEXT NOT NULL,
        pinned_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, track_id)
      );

      CREATE INDEX IF NOT EXISTS idx_pinned_tracks_user ON pinned_tracks(user_id, pinned_at DESC);
    `);

    const playlistCols = this.db
      .query<{ name: string }, []>(`PRAGMA table_info(playlists)`)
      .all()
      .map((col) => col.name);
    if (!playlistCols.includes("source_url")) {
      this.db.exec(`ALTER TABLE playlists ADD COLUMN source_url TEXT`);
    }
    if (!playlistCols.includes("last_synced_at")) {
      this.db.exec(`ALTER TABLE playlists ADD COLUMN last_synced_at INTEGER`);
    }
    if (!playlistCols.includes("is_liked")) {
      this.db.exec(`ALTER TABLE playlists ADD COLUMN is_liked INTEGER NOT NULL DEFAULT 0`);
    }
    if (!playlistCols.includes("is_pinned")) {
      this.db.exec(`ALTER TABLE playlists ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0`);
    }
    if (!playlistCols.includes("last_played_at")) {
      this.db.exec(`ALTER TABLE playlists ADD COLUMN last_played_at INTEGER`);
    }
    if (!playlistCols.includes("sort_order")) {
      this.db.exec(`ALTER TABLE playlists ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`);
    }

    const prefCols = this.db
      .query<{ name: string }, []>(`PRAGMA table_info(user_preferences)`)
      .all()
      .map((col) => col.name);
    if (!prefCols.includes("preferences_json")) {
      this.db.exec(`ALTER TABLE user_preferences ADD COLUMN preferences_json TEXT`);
    }
    if (!prefCols.includes("last_wrapped_dm_month")) {
      this.db.exec(`ALTER TABLE user_preferences ADD COLUMN last_wrapped_dm_month TEXT`);
    }

    const pinnedCols = this.db
      .query<{ name: string }, []>(`PRAGMA table_info(pinned_tracks)`)
      .all()
      .map((col) => col.name);
    if (!pinnedCols.includes("sort_order")) {
      this.db.exec(`ALTER TABLE pinned_tracks ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`);
    }

    const guildCols = this.db
      .query<{ name: string }, []>(`PRAGMA table_info(guild_settings)`)
      .all()
      .map((col) => col.name);
    if (!guildCols.includes("access_role_ids_json")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN access_role_ids_json TEXT NOT NULL DEFAULT '[]'`
      );
    }
    if (!guildCols.includes("admin_role_ids_json")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN admin_role_ids_json TEXT NOT NULL DEFAULT '[]'`
      );
    }
    if (!guildCols.includes("pause_on_empty")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN pause_on_empty INTEGER NOT NULL DEFAULT 1`
      );
    }
    if (!guildCols.includes("pause_on_empty_seconds")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN pause_on_empty_seconds INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("empty_vc_disconnect_minutes")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN empty_vc_disconnect_minutes INTEGER NOT NULL DEFAULT 30`
      );
    }
    if (!guildCols.includes("ignore_deafened_listeners")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN ignore_deafened_listeners INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("default_play_next")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN default_play_next INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("related_play_next")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN related_play_next INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("max_history")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN max_history INTEGER NOT NULL DEFAULT 500`
      );
    }
    if (!guildCols.includes("live_lyrics_in_chat")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN live_lyrics_in_chat INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("live_lyrics_repost_newest")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN live_lyrics_repost_newest INTEGER NOT NULL DEFAULT 1`
      );
    }
    if (!guildCols.includes("ytm_hide_music_videos")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN ytm_hide_music_videos INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("vote_skip_enabled")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN vote_skip_enabled INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("vote_skip_percent")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN vote_skip_percent INTEGER NOT NULL DEFAULT 50`
      );
    }
    if (!guildCols.includes("max_tracks_per_user")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN max_tracks_per_user INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("fair_queue")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN fair_queue INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("max_track_duration_minutes")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN max_track_duration_minutes INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("blacklisted_terms_json")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN blacklisted_terms_json TEXT NOT NULL DEFAULT '[]'`
      );
    }
    if (!guildCols.includes("request_channel_id")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN request_channel_id TEXT`
      );
    }
    if (!guildCols.includes("timezone")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN timezone TEXT NOT NULL DEFAULT 'UTC'`
      );
    }
    if (!guildCols.includes("timezone_explicit")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN timezone_explicit INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("monthly_wrapped_enabled")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN monthly_wrapped_enabled INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("monthly_wrapped_channel_id")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN monthly_wrapped_channel_id TEXT`
      );
    }
    if (!guildCols.includes("last_wrapped_month")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN last_wrapped_month TEXT`
      );
    }
    if (!guildCols.includes("voice_channel_status_enabled")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN voice_channel_status_enabled INTEGER NOT NULL DEFAULT 1`
      );
    }
    if (!guildCols.includes("voice_channel_status_template")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN voice_channel_status_template TEXT NOT NULL DEFAULT '🎵 {title} - {artist}'`
      );
    }
    if (!guildCols.includes("announce_now_playing")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN announce_now_playing INTEGER NOT NULL DEFAULT 1`
      );
    }
    if (!guildCols.includes("allowed_text_channel_ids_json")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN allowed_text_channel_ids_json TEXT NOT NULL DEFAULT '[]'`
      );
    }
    if (!guildCols.includes("allowed_voice_channel_ids_json")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN allowed_voice_channel_ids_json TEXT NOT NULL DEFAULT '[]'`
      );
    }
    if (!guildCols.includes("sponsorblock_enabled")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN sponsorblock_enabled INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!guildCols.includes("sponsorblock_segments_json")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN sponsorblock_segments_json TEXT NOT NULL DEFAULT '["sponsor","selfpromo","interaction","music_offtopic"]'`
      );
    }
    if (!guildCols.includes("tts_announcements")) {
      this.db.exec(
        `ALTER TABLE guild_settings ADD COLUMN tts_announcements INTEGER NOT NULL DEFAULT 0`
      );
    }

    const appConfigCols = this.db
      .query<{ name: string }, []>(`PRAGMA table_info(app_config)`)
      .all()
      .map((col) => col.name);
    if (!appConfigCols.includes("track_stuck_timeout_ms")) {
      this.db.exec(
        `ALTER TABLE app_config ADD COLUMN track_stuck_timeout_ms INTEGER NOT NULL DEFAULT 20000`
      );
    }
    if (!appConfigCols.includes("track_stuck_timeout_custom")) {
      this.db.exec(
        `ALTER TABLE app_config ADD COLUMN track_stuck_timeout_custom INTEGER NOT NULL DEFAULT 0`
      );
    }
    if (!appConfigCols.includes("system_timezone")) {
      this.db.exec(
        `ALTER TABLE app_config ADD COLUMN system_timezone TEXT NOT NULL DEFAULT 'UTC'`
      );
    }
    if (!appConfigCols.includes("owner_only_invites")) {
      this.db.exec(
        `ALTER TABLE app_config ADD COLUMN owner_only_invites INTEGER NOT NULL DEFAULT 0`
      );
    }

    const sessionCols = this.db
      .query<{ name: string }, []>(`PRAGMA table_info(sessions)`)
      .all()
      .map((col) => col.name);
    if (!sessionCols.includes("refresh_token")) {
      this.db.exec(`ALTER TABLE sessions ADD COLUMN refresh_token TEXT`);
    }
    if (!sessionCols.includes("token_expires_at")) {
      this.db.exec(`ALTER TABLE sessions ADD COLUMN token_expires_at INTEGER`);
    }

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS guild_queue_snapshots (
        guild_id TEXT PRIMARY KEY,
        voice_channel_id TEXT,
        text_channel_id TEXT,
        queue_name TEXT,
        repeat_mode TEXT NOT NULL DEFAULT 'off',
        volume INTEGER NOT NULL DEFAULT 100,
        position_ms INTEGER NOT NULL DEFAULT 0,
        current_json TEXT,
        queue_json TEXT NOT NULL DEFAULT '[]',
        previous_json TEXT NOT NULL DEFAULT '[]',
        updated_at INTEGER NOT NULL
      );
    `);

    const historyCols = this.db
      .query<{ name: string }, []>(`PRAGMA table_info(play_history)`)
      .all()
      .map((col) => col.name);
    if (!historyCols.includes("playlist_name")) {
      this.db.exec(`ALTER TABLE play_history ADD COLUMN playlist_name TEXT`);
    }
    if (!historyCols.includes("guild_id")) {
      this.db.exec(`ALTER TABLE play_history ADD COLUMN guild_id TEXT`);
    }
    if (!historyCols.includes("requester_name")) {
      this.db.exec(`ALTER TABLE play_history ADD COLUMN requester_name TEXT`);
    }
    if (!historyCols.includes("requester_avatar")) {
      this.db.exec(`ALTER TABLE play_history ADD COLUMN requester_avatar TEXT`);
    }
    this.db.exec(
      `CREATE INDEX IF NOT EXISTS idx_play_history_guild_played ON play_history(guild_id, played_at DESC)`
    );
  }

  private parseRoleIdList(raw: string | null | undefined): string[] {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const unique: string[] = [];
      const seen = new Set<string>();
      for (const id of parsed) {
        if (typeof id === "string" && id.trim().length > 0 && !seen.has(id.trim())) {
          seen.add(id.trim());
          unique.push(id.trim());
          if (unique.length >= 25) break;
        }
      }
      return unique;
    } catch {
      return [];
    }
  }

  getGuildSettings(guildId: string): GuildSettingsDTO {
    const cached = this.guildSettingsCache.get(guildId);
    if (cached) {
      return this.cloneGuildSettings(cached);
    }

    const row = this.db
      .query<GuildSettingsRow, [string]>(
        `SELECT guild_id, prefix, default_volume, dj_role_id, access_role_ids_json, admin_role_ids_json, stay_247, autoplay, allow_duplicates, pause_on_empty, pause_on_empty_seconds, empty_vc_disconnect_minutes, ignore_deafened_listeners, default_play_next, related_play_next, max_history, live_lyrics_in_chat, live_lyrics_repost_newest, ytm_hide_music_videos, vote_skip_enabled, vote_skip_percent, max_tracks_per_user, fair_queue, max_track_duration_minutes, blacklisted_terms_json, request_channel_id, timezone, timezone_explicit, monthly_wrapped_enabled, monthly_wrapped_channel_id, voice_channel_status_enabled, voice_channel_status_template, announce_now_playing, allowed_text_channel_ids_json, allowed_voice_channel_ids_json, sponsorblock_enabled, sponsorblock_segments_json, tts_announcements
         FROM guild_settings WHERE guild_id = ?`
      )
      .get(guildId);

    const sysTz = this.getSystemTimezone();

    if (!row) {
      return this.cacheGuildSettings(guildId, {
        guildId,
        prefix: config.botPrefix,
        defaultVolume: 100,
        djRoleId: null,
        accessRoleIds: [],
        adminRoleIds: [],
        stay247: false,
        autoplay: false,
        allowDuplicates: true,
        pauseOnEmpty: true,
        pauseOnEmptySeconds: 0,
        emptyVcDisconnectMinutes: 30,
        ignoreDeafenedListeners: false,
        defaultPlayNext: false,
        relatedPlayNext: false,
        maxHistory: 500,
        liveLyricsInChat: false,
        liveLyricsRepostNewest: true,
        ytmHideMusicVideos: false,
        voteSkipEnabled: false,
        voteSkipPercent: 50,
        maxTracksPerUser: 0,
        fairQueue: false,
        maxTrackDurationMinutes: 0,
        blacklistedTerms: [],
        requestChannelId: null,
        timezone: sysTz,
        monthlyWrappedEnabled: false,
        monthlyWrappedChannelId: null,
        voiceChannelStatusEnabled: true,
        voiceChannelStatusTemplate: DEFAULT_VC_STATUS_TEMPLATE,
        announceNowPlaying: true,
        allowedTextChannelIds: [],
        allowedVoiceChannelIds: [],
        sponsorBlockEnabled: false,
        sponsorBlockSegments: [...DEFAULT_SPONSORBLOCK_SEGMENTS],
        ttsAnnouncements: false,
      });
    }

    let parsedBlacklist: string[] = [];
    if (row.blacklisted_terms_json) {
      try {
        parsedBlacklist = normalizeBlacklistedTerms(JSON.parse(row.blacklisted_terms_json), []);
      } catch {
        parsedBlacklist = [];
      }
    }

    let parsedSponsorSegments: SponsorBlockSegment[] = [...DEFAULT_SPONSORBLOCK_SEGMENTS];
    if (row.sponsorblock_segments_json) {
      try {
        parsedSponsorSegments = normalizeSponsorBlockSegments(
          JSON.parse(row.sponsorblock_segments_json),
          DEFAULT_SPONSORBLOCK_SEGMENTS
        );
      } catch {
        parsedSponsorSegments = [...DEFAULT_SPONSORBLOCK_SEGMENTS];
      }
    }

    return this.cacheGuildSettings(guildId, {
      guildId: row.guild_id,
      prefix: row.prefix || config.botPrefix,
      defaultVolume: Math.max(0, Math.min(100, row.default_volume)),
      djRoleId: row.dj_role_id,
      accessRoleIds: this.parseRoleIdList(row.access_role_ids_json),
      adminRoleIds: this.parseRoleIdList(row.admin_role_ids_json),
      stay247: row.stay_247 === 1,
      autoplay: row.autoplay === 1,
      allowDuplicates: row.allow_duplicates === 1,
      pauseOnEmpty: row.pause_on_empty === undefined ? true : row.pause_on_empty === 1,
      pauseOnEmptySeconds: normalizeEmptyPauseSeconds(row.pause_on_empty_seconds, 0),
      emptyVcDisconnectMinutes: normalizeEmptyDisconnectMinutes(
        row.empty_vc_disconnect_minutes,
        30
      ),
      ignoreDeafenedListeners: row.ignore_deafened_listeners === 1,
      defaultPlayNext: row.default_play_next === 1,
      relatedPlayNext: row.related_play_next === 1,
      maxHistory: normalizeMaxHistory(row.max_history, 500),
      liveLyricsInChat: row.live_lyrics_in_chat === 1,
      liveLyricsRepostNewest:
        row.live_lyrics_repost_newest === undefined ? true : row.live_lyrics_repost_newest === 1,
      ytmHideMusicVideos: row.ytm_hide_music_videos === 1,
      voteSkipEnabled: row.vote_skip_enabled === 1,
      voteSkipPercent: normalizeVoteSkipPercent(row.vote_skip_percent, 50),
      maxTracksPerUser: normalizeMaxTracksPerUser(row.max_tracks_per_user, 0),
      fairQueue: row.fair_queue === 1,
      maxTrackDurationMinutes: normalizeMaxTrackDurationMinutes(row.max_track_duration_minutes, 0),
      blacklistedTerms: parsedBlacklist,
      requestChannelId: row.request_channel_id ?? null,
      timezone:
        row.timezone_explicit === 1
          ? normalizeTimeZone(row.timezone, sysTz)
          : row.timezone && row.timezone !== "UTC"
            ? normalizeTimeZone(row.timezone, sysTz)
            : sysTz,
      monthlyWrappedEnabled: row.monthly_wrapped_enabled === 1,
      monthlyWrappedChannelId: row.monthly_wrapped_channel_id ?? null,
      voiceChannelStatusEnabled:
        row.voice_channel_status_enabled === undefined
          ? true
          : row.voice_channel_status_enabled === 1,
      voiceChannelStatusTemplate: normalizeVoiceStatusTemplate(
        row.voice_channel_status_template,
        DEFAULT_VC_STATUS_TEMPLATE
      ),
      announceNowPlaying:
        row.announce_now_playing === undefined ? true : row.announce_now_playing === 1,
      allowedTextChannelIds: this.parseRoleIdList(row.allowed_text_channel_ids_json),
      allowedVoiceChannelIds: this.parseRoleIdList(row.allowed_voice_channel_ids_json),
      sponsorBlockEnabled: row.sponsorblock_enabled === 1,
      sponsorBlockSegments: parsedSponsorSegments,
      ttsAnnouncements: row.tts_announcements === 1,
    });
  }

  updateGuildSettings(
    guildId: string,
    patch: Partial<Omit<GuildSettingsDTO, "guildId" | "roles" | "textChannels">>
  ): GuildSettingsDTO {
    const current = this.getGuildSettings(guildId);
    const existingTzRow = this.db
      .query<{ timezone: string | null; timezone_explicit: number | null }, [string]>(
        `SELECT timezone, timezone_explicit FROM guild_settings WHERE guild_id = ?`
      )
      .get(guildId);
    const sysTz = this.getSystemTimezone();
    let storedTimezone = existingTzRow?.timezone ?? "";
    let timezoneExplicit = existingTzRow?.timezone_explicit === 1;
    let resolvedTimezone = current.timezone;
    if (typeof patch.timezone === "string") {
      const trimmedTz = patch.timezone.trim();
      if (!trimmedTz) {
        storedTimezone = "";
        timezoneExplicit = false;
        resolvedTimezone = sysTz;
      } else if (isValidTimeZone(trimmedTz)) {
        storedTimezone = normalizeTimeZone(trimmedTz, current.timezone);
        timezoneExplicit = true;
        resolvedTimezone = storedTimezone;
      }
    }
    const sanitizeRoleList = (list: unknown, fallback: string[]) =>
      Array.isArray(list)
        ? Array.from(
            new Set(
              list
                .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
                .map((id) => id.trim())
            )
          ).slice(0, 25)
        : fallback;
    const sanitizedAccessRoles = sanitizeRoleList(patch.accessRoleIds, current.accessRoleIds ?? []);
    const sanitizedAdminRoles = sanitizeRoleList(patch.adminRoleIds, current.adminRoleIds ?? []);
    const sanitizedAllowedTextChannels = sanitizeRoleList(
      patch.allowedTextChannelIds,
      current.allowedTextChannelIds ?? []
    );
    const sanitizedAllowedVoiceChannels = sanitizeRoleList(
      patch.allowedVoiceChannelIds,
      current.allowedVoiceChannelIds ?? []
    );
    const next: GuildSettingsDTO = {
      guildId,
      prefix:
        typeof patch.prefix === "string" && patch.prefix.trim().length > 0
          ? patch.prefix.trim().slice(0, 5)
          : current.prefix,
      defaultVolume:
        typeof patch.defaultVolume === "number" && Number.isFinite(patch.defaultVolume)
          ? Math.max(0, Math.min(100, Math.round(patch.defaultVolume)))
          : current.defaultVolume,
      djRoleId: patch.djRoleId === undefined ? current.djRoleId : patch.djRoleId,
      accessRoleIds: sanitizedAccessRoles,
      adminRoleIds: sanitizedAdminRoles,
      stay247: typeof patch.stay247 === "boolean" ? patch.stay247 : current.stay247,
      autoplay: typeof patch.autoplay === "boolean" ? patch.autoplay : current.autoplay,
      allowDuplicates:
        typeof patch.allowDuplicates === "boolean"
          ? patch.allowDuplicates
          : current.allowDuplicates,
      pauseOnEmpty:
        typeof patch.pauseOnEmpty === "boolean" ? patch.pauseOnEmpty : current.pauseOnEmpty,
      pauseOnEmptySeconds: normalizeEmptyPauseSeconds(
        patch.pauseOnEmptySeconds,
        current.pauseOnEmptySeconds
      ),
      emptyVcDisconnectMinutes: normalizeEmptyDisconnectMinutes(
        patch.emptyVcDisconnectMinutes,
        current.emptyVcDisconnectMinutes
      ),
      ignoreDeafenedListeners:
        typeof patch.ignoreDeafenedListeners === "boolean"
          ? patch.ignoreDeafenedListeners
          : current.ignoreDeafenedListeners,
      defaultPlayNext:
        typeof patch.defaultPlayNext === "boolean"
          ? patch.defaultPlayNext
          : current.defaultPlayNext,
      relatedPlayNext:
        typeof patch.relatedPlayNext === "boolean"
          ? patch.relatedPlayNext
          : current.relatedPlayNext,
      maxHistory: normalizeMaxHistory(patch.maxHistory, current.maxHistory),
      liveLyricsInChat:
        typeof patch.liveLyricsInChat === "boolean"
          ? patch.liveLyricsInChat
          : current.liveLyricsInChat,
      liveLyricsRepostNewest:
        typeof patch.liveLyricsRepostNewest === "boolean"
          ? patch.liveLyricsRepostNewest
          : current.liveLyricsRepostNewest,
      ytmHideMusicVideos:
        typeof patch.ytmHideMusicVideos === "boolean"
          ? patch.ytmHideMusicVideos
          : current.ytmHideMusicVideos,
      voteSkipEnabled:
        typeof patch.voteSkipEnabled === "boolean"
          ? patch.voteSkipEnabled
          : current.voteSkipEnabled,
      voteSkipPercent: normalizeVoteSkipPercent(patch.voteSkipPercent, current.voteSkipPercent),
      maxTracksPerUser: normalizeMaxTracksPerUser(patch.maxTracksPerUser, current.maxTracksPerUser),
      fairQueue: typeof patch.fairQueue === "boolean" ? patch.fairQueue : current.fairQueue,
      maxTrackDurationMinutes: normalizeMaxTrackDurationMinutes(
        patch.maxTrackDurationMinutes,
        current.maxTrackDurationMinutes
      ),
      blacklistedTerms:
        patch.blacklistedTerms !== undefined
          ? normalizeBlacklistedTerms(patch.blacklistedTerms, current.blacklistedTerms)
          : current.blacklistedTerms,
      requestChannelId:
        patch.requestChannelId === undefined
          ? current.requestChannelId
          : patch.requestChannelId?.trim() || null,
      timezone: resolvedTimezone,
      monthlyWrappedEnabled:
        typeof patch.monthlyWrappedEnabled === "boolean"
          ? patch.monthlyWrappedEnabled
          : current.monthlyWrappedEnabled,
      monthlyWrappedChannelId:
        patch.monthlyWrappedChannelId === undefined
          ? current.monthlyWrappedChannelId
          : patch.monthlyWrappedChannelId?.trim() || null,
      voiceChannelStatusEnabled:
        typeof patch.voiceChannelStatusEnabled === "boolean"
          ? patch.voiceChannelStatusEnabled
          : current.voiceChannelStatusEnabled,
      voiceChannelStatusTemplate: normalizeVoiceStatusTemplate(
        patch.voiceChannelStatusTemplate,
        current.voiceChannelStatusTemplate
      ),
      announceNowPlaying:
        typeof patch.announceNowPlaying === "boolean"
          ? patch.announceNowPlaying
          : current.announceNowPlaying,
      allowedTextChannelIds: sanitizedAllowedTextChannels,
      allowedVoiceChannelIds: sanitizedAllowedVoiceChannels,
      sponsorBlockEnabled:
        typeof patch.sponsorBlockEnabled === "boolean"
          ? patch.sponsorBlockEnabled
          : current.sponsorBlockEnabled,
      sponsorBlockSegments:
        patch.sponsorBlockSegments !== undefined
          ? normalizeSponsorBlockSegments(patch.sponsorBlockSegments, current.sponsorBlockSegments)
          : current.sponsorBlockSegments,
      ttsAnnouncements:
        typeof patch.ttsAnnouncements === "boolean"
          ? patch.ttsAnnouncements
          : current.ttsAnnouncements,
    };

    this.db
      .query(
        `INSERT INTO guild_settings (guild_id, prefix, default_volume, dj_role_id, access_role_ids_json, admin_role_ids_json, stay_247, autoplay, allow_duplicates, pause_on_empty, pause_on_empty_seconds, empty_vc_disconnect_minutes, ignore_deafened_listeners, default_play_next, related_play_next, max_history, live_lyrics_in_chat, live_lyrics_repost_newest, ytm_hide_music_videos, vote_skip_enabled, vote_skip_percent, max_tracks_per_user, fair_queue, max_track_duration_minutes, blacklisted_terms_json, request_channel_id, timezone, timezone_explicit, monthly_wrapped_enabled, monthly_wrapped_channel_id, voice_channel_status_enabled, voice_channel_status_template, announce_now_playing, allowed_text_channel_ids_json, allowed_voice_channel_ids_json, sponsorblock_enabled, sponsorblock_segments_json, tts_announcements)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(guild_id) DO UPDATE SET
           prefix = excluded.prefix,
           default_volume = excluded.default_volume,
           dj_role_id = excluded.dj_role_id,
           access_role_ids_json = excluded.access_role_ids_json,
           admin_role_ids_json = excluded.admin_role_ids_json,
           stay_247 = excluded.stay_247,
           autoplay = excluded.autoplay,
           allow_duplicates = excluded.allow_duplicates,
           pause_on_empty = excluded.pause_on_empty,
           pause_on_empty_seconds = excluded.pause_on_empty_seconds,
           empty_vc_disconnect_minutes = excluded.empty_vc_disconnect_minutes,
           ignore_deafened_listeners = excluded.ignore_deafened_listeners,
           default_play_next = excluded.default_play_next,
           related_play_next = excluded.related_play_next,
           max_history = excluded.max_history,
           live_lyrics_in_chat = excluded.live_lyrics_in_chat,
           live_lyrics_repost_newest = excluded.live_lyrics_repost_newest,
           ytm_hide_music_videos = excluded.ytm_hide_music_videos,
           vote_skip_enabled = excluded.vote_skip_enabled,
           vote_skip_percent = excluded.vote_skip_percent,
           max_tracks_per_user = excluded.max_tracks_per_user,
           fair_queue = excluded.fair_queue,
           max_track_duration_minutes = excluded.max_track_duration_minutes,
           blacklisted_terms_json = excluded.blacklisted_terms_json,
           request_channel_id = excluded.request_channel_id,
           timezone = excluded.timezone,
           timezone_explicit = excluded.timezone_explicit,
           monthly_wrapped_enabled = excluded.monthly_wrapped_enabled,
           monthly_wrapped_channel_id = excluded.monthly_wrapped_channel_id,
           voice_channel_status_enabled = excluded.voice_channel_status_enabled,
           voice_channel_status_template = excluded.voice_channel_status_template,
           announce_now_playing = excluded.announce_now_playing,
           allowed_text_channel_ids_json = excluded.allowed_text_channel_ids_json,
           allowed_voice_channel_ids_json = excluded.allowed_voice_channel_ids_json,
           sponsorblock_enabled = excluded.sponsorblock_enabled,
           sponsorblock_segments_json = excluded.sponsorblock_segments_json,
           tts_announcements = excluded.tts_announcements`
      )
      .run(
        next.guildId,
        next.prefix,
        next.defaultVolume,
        next.djRoleId,
        JSON.stringify(next.accessRoleIds ?? []),
        JSON.stringify(next.adminRoleIds ?? []),
        next.stay247 ? 1 : 0,
        next.autoplay ? 1 : 0,
        next.allowDuplicates ? 1 : 0,
        next.pauseOnEmpty ? 1 : 0,
        next.pauseOnEmptySeconds,
        next.emptyVcDisconnectMinutes,
        next.ignoreDeafenedListeners ? 1 : 0,
        next.defaultPlayNext ? 1 : 0,
        next.relatedPlayNext ? 1 : 0,
        next.maxHistory,
        next.liveLyricsInChat ? 1 : 0,
        next.liveLyricsRepostNewest ? 1 : 0,
        next.ytmHideMusicVideos ? 1 : 0,
        next.voteSkipEnabled ? 1 : 0,
        next.voteSkipPercent,
        next.maxTracksPerUser,
        next.fairQueue ? 1 : 0,
        next.maxTrackDurationMinutes,
        JSON.stringify(next.blacklistedTerms ?? []),
        next.requestChannelId,
        storedTimezone,
        timezoneExplicit ? 1 : 0,
        next.monthlyWrappedEnabled ? 1 : 0,
        next.monthlyWrappedChannelId,
        next.voiceChannelStatusEnabled ? 1 : 0,
        next.voiceChannelStatusTemplate,
        next.announceNowPlaying ? 1 : 0,
        JSON.stringify(next.allowedTextChannelIds ?? []),
        JSON.stringify(next.allowedVoiceChannelIds ?? []),
        next.sponsorBlockEnabled ? 1 : 0,
        JSON.stringify(next.sponsorBlockSegments ?? DEFAULT_SPONSORBLOCK_SEGMENTS),
        next.ttsAnnouncements ? 1 : 0
      );

    return this.cacheGuildSettings(guildId, next);
  }

  resetGuildSettings(guildId: string): GuildSettingsDTO {
    this.db.query(`DELETE FROM guild_settings WHERE guild_id = ?`).run(guildId);
    this.guildSettingsCache.delete(guildId);
    return this.getGuildSettings(guildId);
  }

  private rowToPlaylist(row: PlaylistRow): PlaylistDTO {
    return {
      id: row.id,
      name: row.name,
      tracks: this.safeParseTracks(row.tracks_json),
      sourceUrl: row.source_url ?? null,
      lastSyncedAt: row.last_synced_at ?? null,
      lastPlayedAt: row.last_played_at ?? null,
      isLiked: row.is_liked === 1,
      isPinned: row.is_pinned === 1,
      sortOrder: row.sort_order ?? 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  ensureLikedPlaylist(userId: string): PlaylistDTO {
    const existing = this.db
      .query<PlaylistRow, [string]>(
        `SELECT id, user_id, name, tracks_json, source_url, last_synced_at,
                last_played_at, is_liked, is_pinned, sort_order, created_at, updated_at
         FROM playlists WHERE user_id = ? AND is_liked = 1 LIMIT 1`
      )
      .get(userId);
    if (existing) {
      return this.rowToPlaylist(existing);
    }

    const now = Date.now();
    const id = randomUUID();
    const sortOrder = -1_000_000;
    this.db
      .query(
        `INSERT INTO playlists (id, user_id, name, tracks_json, is_liked, is_pinned, sort_order, created_at, updated_at)
         VALUES (?, ?, 'Liked Music', '[]', 1, 1, ?, ?, ?)`
      )
      .run(id, userId, sortOrder, now, now);

    return {
      id,
      name: "Liked Music",
      tracks: [],
      sourceUrl: null,
      lastSyncedAt: null,
      lastPlayedAt: null,
      isLiked: true,
      isPinned: true,
      sortOrder,
      createdAt: now,
      updatedAt: now,
    };
  }

  getUserPlaylists(userId: string): PlaylistDTO[] {
    this.ensureLikedPlaylist(userId);
    const rows = this.db
      .query<PlaylistRow, [string]>(
        `SELECT id, user_id, name, tracks_json, source_url, last_synced_at,
                last_played_at, is_liked, is_pinned, sort_order, created_at, updated_at
         FROM playlists WHERE user_id = ? ORDER BY is_liked DESC, is_pinned DESC, updated_at DESC`
      )
      .all(userId);

    return rows.map((row) => this.rowToPlaylist(row));
  }

  getPlaylist(userId: string, playlistId: string): PlaylistDTO | null {
    const row = this.db
      .query<PlaylistRow, [string, string]>(
        `SELECT id, user_id, name, tracks_json, source_url, last_synced_at,
                last_played_at, is_liked, is_pinned, sort_order, created_at, updated_at
         FROM playlists WHERE id = ? AND user_id = ?`
      )
      .get(playlistId, userId);

    return row ? this.rowToPlaylist(row) : null;
  }

  findPlaylistByName(userId: string, name: string): PlaylistDTO | null {
    const row = this.db
      .query<PlaylistRow, [string, string]>(
        `SELECT id, user_id, name, tracks_json, source_url, last_synced_at,
                last_played_at, is_liked, is_pinned, sort_order, created_at, updated_at
         FROM playlists WHERE user_id = ? AND lower(name) = lower(?) LIMIT 1`
      )
      .get(userId, name.trim());

    return row ? this.rowToPlaylist(row) : null;
  }

  createPlaylist(userId: string, rawName: string): PlaylistDTO {
    const name = rawName.trim().slice(0, 60);
    if (!name) {
      throw new Error("Playlist name cannot be empty.");
    }

    const existing = this.getUserPlaylists(userId);
    if (existing.filter((p) => !p.isLiked).length >= 25) {
      throw new Error("Maximum of 25 playlists reached.");
    }
    if (existing.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`Playlist "${name}" already exists.`);
    }

    const minOrder = existing
      .filter((p) => !p.isLiked)
      .reduce((min, p) => Math.min(min, p.sortOrder ?? 0), 0);
    const sortOrder = minOrder - 1;

    const now = Date.now();
    const id = randomUUID();
    this.db
      .query(
        `INSERT INTO playlists (id, user_id, name, tracks_json, is_liked, is_pinned, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, '[]', 0, 0, ?, ?, ?)`
      )
      .run(id, userId, name, sortOrder, now, now);

    return {
      id,
      name,
      tracks: [],
      sourceUrl: null,
      lastSyncedAt: null,
      lastPlayedAt: null,
      isLiked: false,
      isPinned: false,
      sortOrder,
      createdAt: now,
      updatedAt: now,
    };
  }

  createSyncedPlaylist(
    userId: string,
    rawName: string,
    sourceUrl: string,
    tracks: TrackDTO[],
    customName = false
  ): PlaylistDTO {
    const existing = this.getUserPlaylists(userId);
    if (existing.filter((p) => !p.isLiked).length >= 25) {
      throw new Error("Maximum of 25 playlists reached.");
    }

    let baseName = rawName.trim().slice(0, 60) || "Imported Playlist";
    if (customName) {
      if (existing.some((p) => p.name.toLowerCase() === baseName.toLowerCase())) {
        throw new Error(`Playlist "${baseName}" already exists.`);
      }
    } else {
      let candidate = baseName;
      let suffix = 2;
      const lowerNames = new Set(existing.map((p) => p.name.toLowerCase()));
      while (lowerNames.has(candidate.toLowerCase())) {
        const tag = ` (${suffix++})`;
        candidate = `${baseName.slice(0, Math.max(1, 60 - tag.length))}${tag}`;
      }
      baseName = candidate;
    }

    const minOrder = existing
      .filter((p) => !p.isLiked)
      .reduce((min, p) => Math.min(min, p.sortOrder ?? 0), 0);
    const sortOrder = minOrder - 1;

    const saveable = tracks.filter((t) => !t.isStream).slice(0, 500);
    const now = Date.now();
    const id = randomUUID();
    this.db
      .query(
        `INSERT INTO playlists (id, user_id, name, tracks_json, source_url, last_synced_at, is_liked, is_pinned, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`
      )
      .run(id, userId, baseName, JSON.stringify(saveable), sourceUrl, now, sortOrder, now, now);

    return {
      id,
      name: baseName,
      tracks: saveable,
      sourceUrl,
      lastSyncedAt: now,
      lastPlayedAt: null,
      isLiked: false,
      isPinned: false,
      sortOrder,
      createdAt: now,
      updatedAt: now,
    };
  }

  syncPlaylistTracks(
    userId: string,
    playlistId: string,
    tracks: TrackDTO[],
    sourceUrl?: string
  ): { playlist: PlaylistDTO; added: number; removed: number; total: number } {
    const playlist = this.getPlaylist(userId, playlistId);
    if (!playlist) {
      throw new Error("Playlist not found.");
    }

    const nextTracks = tracks.filter((t) => !t.isStream).slice(0, 500);
    const oldIds = new Set(playlist.tracks.map((t) => t.identifier));
    const newIds = new Set(nextTracks.map((t) => t.identifier));

    let added = 0;
    for (const id of newIds) {
      if (!oldIds.has(id)) added++;
    }
    let removed = 0;
    for (const id of oldIds) {
      if (!newIds.has(id)) removed++;
    }

    const resolvedUrl = sourceUrl?.trim() || playlist.sourceUrl || null;
    const now = Date.now();
    this.db
      .query(
        `UPDATE playlists
         SET tracks_json = ?,
             source_url = COALESCE(?, source_url),
             last_synced_at = ?,
             updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(JSON.stringify(nextTracks), resolvedUrl, now, now, playlistId, userId);

    return {
      playlist: {
        ...playlist,
        tracks: nextTracks,
        sourceUrl: resolvedUrl,
        lastSyncedAt: now,
        updatedAt: now,
      },
      added,
      removed,
      total: nextTracks.length,
    };
  }

  renamePlaylist(userId: string, playlistId: string, rawName: string): PlaylistDTO {
    const name = rawName.trim().slice(0, 60);
    if (!name) {
      throw new Error("Playlist name cannot be empty.");
    }

    const existing = this.getUserPlaylists(userId);
    const target = existing.find((p) => p.id === playlistId);
    if (!target) {
      throw new Error("Playlist not found.");
    }
    if (target.isLiked) {
      throw new Error("Liked Music is an auto-playlist and cannot be renamed.");
    }
    if (existing.some((p) => p.id !== playlistId && p.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`Playlist "${name}" already exists.`);
    }

    const now = Date.now();
    this.db
      .query(`UPDATE playlists SET name = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(name, now, playlistId, userId);

    return { ...target, name, updatedAt: now };
  }

  deletePlaylist(userId: string, playlistId: string): boolean {
    const target = this.getPlaylist(userId, playlistId);
    if (target?.isLiked) {
      throw new Error("Liked Music is an auto-playlist and cannot be deleted.");
    }
    const result = this.db
      .query(`DELETE FROM playlists WHERE id = ? AND user_id = ?`)
      .run(playlistId, userId);
    return result.changes > 0;
  }

  togglePinPlaylist(
    userId: string,
    playlistId: string
  ): { playlist: PlaylistDTO; pinned: boolean } {
    const target = this.getPlaylist(userId, playlistId);
    if (!target) {
      throw new Error("Playlist not found.");
    }
    if (target.isLiked) {
      throw new Error("Liked Music is always pinned.");
    }
    const nextPinned = !Boolean(target.isPinned);
    this.db
      .query(`UPDATE playlists SET is_pinned = ? WHERE id = ? AND user_id = ?`)
      .run(nextPinned ? 1 : 0, playlistId, userId);

    return {
      playlist: { ...target, isPinned: nextPinned },
      pinned: nextPinned,
    };
  }

  getPinnedTracks(userId: string, limit = 20): PinnedTrackDTO[] {
    const rows = this.db
      .query<PinnedTrackRow, [string, number]>(
        `SELECT user_id, track_id, track_json, pinned_at
         FROM pinned_tracks
         WHERE user_id = ?
         ORDER BY sort_order ASC, pinned_at DESC
         LIMIT ?`
      )
      .all(userId, limit);

    const pinned: PinnedTrackDTO[] = [];
    for (const row of rows) {
      try {
        const track = JSON.parse(row.track_json) as TrackDTO;
        pinned.push({ track, pinnedAt: row.pinned_at });
      } catch {
        // Ignore corrupted pinned track JSON
      }
    }
    return pinned;
  }

  togglePinTrack(
    userId: string,
    track: TrackDTO
  ): { pinnedTracks: PinnedTrackDTO[]; pinned: boolean } {
    if (track.isStream) {
      throw new Error("Live streams cannot be pinned to Listen again.");
    }
    const existing = this.db
      .query<{ track_id: string }, [string, string]>(
        `SELECT track_id FROM pinned_tracks WHERE user_id = ? AND track_id = ? LIMIT 1`
      )
      .get(userId, track.identifier);

    if (existing) {
      this.db
        .query(`DELETE FROM pinned_tracks WHERE user_id = ? AND track_id = ?`)
        .run(userId, track.identifier);
      return { pinnedTracks: this.getPinnedTracks(userId), pinned: false };
    }

    const currentCount = this.db
      .query<{ cnt: number }, [string]>(
        `SELECT COUNT(*) AS cnt FROM pinned_tracks WHERE user_id = ?`
      )
      .get(userId)?.cnt ?? 0;

    if (currentCount >= 20) {
      throw new Error("Maximum of 20 pinned tracks reached.");
    }

    const tx = this.db.transaction(() => {
      this.db.query(`UPDATE pinned_tracks SET sort_order = sort_order + 1 WHERE user_id = ?`).run(userId);
      this.db
        .query(
          `INSERT INTO pinned_tracks (user_id, track_id, track_json, pinned_at, sort_order)
           VALUES (?, ?, ?, ?, 0)`
        )
        .run(userId, track.identifier, JSON.stringify(track), Date.now());
    });
    tx();

    return { pinnedTracks: this.getPinnedTracks(userId), pinned: true };
  }

  reorderPinnedTracks(userId: string, orderedTrackIds: string[]): PinnedTrackDTO[] {
    const current = this.getPinnedTracks(userId, 50);
    const validIds = new Set(current.map((p) => p.track.identifier));
    const nextOrder: string[] = [];
    const seen = new Set<string>();

    for (const id of orderedTrackIds) {
      if (!seen.has(id) && validIds.has(id)) {
        seen.add(id);
        nextOrder.push(id);
      }
    }
    for (const item of current) {
      if (!seen.has(item.track.identifier)) {
        seen.add(item.track.identifier);
        nextOrder.push(item.track.identifier);
      }
    }

    const updateStmt = this.db.query(
      `UPDATE pinned_tracks SET sort_order = ? WHERE user_id = ? AND track_id = ?`
    );
    const tx = this.db.transaction((ids: string[]) => {
      ids.forEach((id, idx) => {
        updateStmt.run(idx, userId, id);
      });
    });
    tx(nextOrder);
    return this.getPinnedTracks(userId);
  }

  toggleLikedTrack(
    userId: string,
    track: TrackDTO
  ): { playlist: PlaylistDTO; liked: boolean } {
    if (track.isStream) {
      throw new Error("Live streams cannot be saved to Liked Music.");
    }
    const playlist = this.ensureLikedPlaylist(userId);
    const alreadyLiked = playlist.tracks.some((t) => t.identifier === track.identifier);
    const nextTracks = alreadyLiked
      ? playlist.tracks.filter((t) => t.identifier !== track.identifier)
      : [track, ...playlist.tracks].slice(0, 500);
    const now = Date.now();
    this.db
      .query(`UPDATE playlists SET tracks_json = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(JSON.stringify(nextTracks), now, playlist.id, userId);

    return {
      playlist: { ...playlist, tracks: nextTracks, updatedAt: now },
      liked: !alreadyLiked,
    };
  }

  markPlaylistPlayed(userId: string, playlistId: string): void {
    this.db
      .query(`UPDATE playlists SET last_played_at = ? WHERE id = ? AND user_id = ?`)
      .run(Date.now(), playlistId, userId);
  }

  getUserPlaylistSort(userId: string): PlaylistSortMode {
    return this.getUserPreferences(userId).playlistSort;
  }

  setUserPlaylistSort(userId: string, sort: PlaylistSortMode): PlaylistSortMode {
    const safeSort: PlaylistSortMode = VALID_PLAYLIST_SORTS.has(sort) ? sort : "recent_activity";
    const current = this.getUserPreferences(userId);
    const updated: UserPreferencesDTO = { ...current, playlistSort: safeSort };
    const now = Date.now();
    this.db
      .query(
        `INSERT INTO user_preferences (user_id, playlist_sort, preferences_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           playlist_sort = excluded.playlist_sort,
           preferences_json = excluded.preferences_json,
           updated_at = excluded.updated_at`
      )
      .run(userId, safeSort, JSON.stringify(updated), now);
    this.cacheUserPreferences(userId, updated);
    return safeSort;
  }

  hasStoredUserPreferences(userId: string): boolean {
    const row = this.db
      .query<{ user_id: string }, [string]>(
        `SELECT user_id FROM user_preferences WHERE user_id = ? LIMIT 1`
      )
      .get(userId);
    return Boolean(row);
  }

  getUserPreferences(userId: string): UserPreferencesDTO {
    const cached = this.userPreferencesCache.get(userId);
    if (cached) {
      return { ...cached };
    }

    const row = this.db
      .query<{ playlist_sort: string; preferences_json: string | null }, [string]>(
        `SELECT playlist_sort, preferences_json FROM user_preferences WHERE user_id = ?`
      )
      .get(userId);

    if (!row) {
      return this.cacheUserPreferences(userId, { ...DEFAULT_USER_PREFERENCES });
    }

    let parsed: Partial<UserPreferencesDTO> = {};
    if (row.preferences_json) {
      try {
        const raw = JSON.parse(row.preferences_json);
        if (raw && typeof raw === "object") {
          parsed = raw as Partial<UserPreferencesDTO>;
        }
      } catch {
        // Ignore corrupted JSON preferences
      }
    }

    const colSort = VALID_PLAYLIST_SORTS.has(row.playlist_sort as PlaylistSortMode)
      ? (row.playlist_sort as PlaylistSortMode)
      : DEFAULT_USER_PREFERENCES.playlistSort;

    const resolved: UserPreferencesDTO = {
      playlistSort:
        parsed.playlistSort && VALID_PLAYLIST_SORTS.has(parsed.playlistSort)
          ? parsed.playlistSort
          : colSort,
      themeAccent:
        parsed.themeAccent && VALID_THEME_ACCENTS.has(parsed.themeAccent)
          ? parsed.themeAccent
          : DEFAULT_USER_PREFERENCES.themeAccent,
      backgroundMode:
        parsed.backgroundMode && VALID_BG_MODES.has(parsed.backgroundMode)
          ? parsed.backgroundMode
          : DEFAULT_USER_PREFERENCES.backgroundMode,
      ambienceMode:
        typeof parsed.ambienceMode === "boolean"
          ? parsed.ambienceMode
          : DEFAULT_USER_PREFERENCES.ambienceMode,
      artworkSeekButtons:
        typeof parsed.artworkSeekButtons === "boolean"
          ? parsed.artworkSeekButtons
          : DEFAULT_USER_PREFERENCES.artworkSeekButtons,
      artworkSeekSeconds: normalizeSeekSeconds(
        parsed.artworkSeekSeconds,
        DEFAULT_USER_PREFERENCES.artworkSeekSeconds
      ),
      lyricsAutoScroll:
        typeof parsed.lyricsAutoScroll === "boolean"
          ? parsed.lyricsAutoScroll
          : DEFAULT_USER_PREFERENCES.lyricsAutoScroll,
      autoplayClickBehavior:
        parsed.autoplayClickBehavior && VALID_AUTOPLAY_CLICKS.has(parsed.autoplayClickBehavior)
          ? parsed.autoplayClickBehavior
          : DEFAULT_USER_PREFERENCES.autoplayClickBehavior,
      defaultSearchSource:
        parsed.defaultSearchSource && VALID_SEARCH_SOURCES.has(parsed.defaultSearchSource)
          ? parsed.defaultSearchSource
          : DEFAULT_USER_PREFERENCES.defaultSearchSource,
      pauseOnEmpty:
        typeof parsed.pauseOnEmpty === "boolean"
          ? parsed.pauseOnEmpty
          : DEFAULT_USER_PREFERENCES.pauseOnEmpty,
      pauseOnEmptySeconds: normalizeEmptyPauseSeconds(
        parsed.pauseOnEmptySeconds,
        DEFAULT_USER_PREFERENCES.pauseOnEmptySeconds
      ),
      customAccentHex: normalizeHexPref(
        parsed.customAccentHex,
        DEFAULT_USER_PREFERENCES.customAccentHex ?? null
      ),
      customBgHex: normalizeHexPref(
        parsed.customBgHex,
        DEFAULT_USER_PREFERENCES.customBgHex ?? null
      ),
      customSurfaceHex: normalizeHexPref(
        parsed.customSurfaceHex,
        DEFAULT_USER_PREFERENCES.customSurfaceHex ?? null
      ),
      highContrast:
        typeof parsed.highContrast === "boolean"
          ? parsed.highContrast
          : DEFAULT_USER_PREFERENCES.highContrast,
      reducedMotion:
        typeof parsed.reducedMotion === "boolean"
          ? parsed.reducedMotion
          : DEFAULT_USER_PREFERENCES.reducedMotion,
      textScale: normalizeTextScale(
        parsed.textScale,
        DEFAULT_USER_PREFERENCES.textScale ?? 100
      ),
      enhancedFocusRings:
        typeof parsed.enhancedFocusRings === "boolean"
          ? parsed.enhancedFocusRings
          : DEFAULT_USER_PREFERENCES.enhancedFocusRings,
      largerTouchTargets:
        typeof parsed.largerTouchTargets === "boolean"
          ? parsed.largerTouchTargets
          : DEFAULT_USER_PREFERENCES.largerTouchTargets,
      longPressMs: normalizeLongPressMs(
        parsed.longPressMs,
        DEFAULT_USER_PREFERENCES.longPressMs ?? 450
      ),
      screenReaderAnnouncements:
        typeof parsed.screenReaderAnnouncements === "boolean"
          ? parsed.screenReaderAnnouncements
          : DEFAULT_USER_PREFERENCES.screenReaderAnnouncements,
      locale:
        parsed.locale && VALID_LOCALES.has(parsed.locale)
          ? (parsed.locale as SupportedLocale)
          : DEFAULT_USER_PREFERENCES.locale,
      monthlyWrappedDm:
        typeof parsed.monthlyWrappedDm === "boolean"
          ? parsed.monthlyWrappedDm
          : DEFAULT_USER_PREFERENCES.monthlyWrappedDm,
    };
    return this.cacheUserPreferences(userId, resolved);
  }

  updateUserPreferences(
    userId: string,
    patch: Partial<UserPreferencesDTO>
  ): UserPreferencesDTO {
    const current = this.getUserPreferences(userId);
    const next: UserPreferencesDTO = {
      playlistSort:
        patch.playlistSort && VALID_PLAYLIST_SORTS.has(patch.playlistSort)
          ? patch.playlistSort
          : current.playlistSort,
      themeAccent:
        patch.themeAccent && VALID_THEME_ACCENTS.has(patch.themeAccent)
          ? patch.themeAccent
          : current.themeAccent,
      backgroundMode:
        patch.backgroundMode && VALID_BG_MODES.has(patch.backgroundMode)
          ? patch.backgroundMode
          : current.backgroundMode,
      ambienceMode:
        typeof patch.ambienceMode === "boolean"
          ? patch.ambienceMode
          : current.ambienceMode,
      artworkSeekButtons:
        typeof patch.artworkSeekButtons === "boolean"
          ? patch.artworkSeekButtons
          : current.artworkSeekButtons,
      artworkSeekSeconds: normalizeSeekSeconds(
        patch.artworkSeekSeconds,
        current.artworkSeekSeconds
      ),
      lyricsAutoScroll:
        typeof patch.lyricsAutoScroll === "boolean"
          ? patch.lyricsAutoScroll
          : current.lyricsAutoScroll,
      autoplayClickBehavior:
        patch.autoplayClickBehavior && VALID_AUTOPLAY_CLICKS.has(patch.autoplayClickBehavior)
          ? patch.autoplayClickBehavior
          : current.autoplayClickBehavior,
      defaultSearchSource:
        patch.defaultSearchSource && VALID_SEARCH_SOURCES.has(patch.defaultSearchSource)
          ? patch.defaultSearchSource
          : current.defaultSearchSource,
      pauseOnEmpty:
        typeof patch.pauseOnEmpty === "boolean"
          ? patch.pauseOnEmpty
          : current.pauseOnEmpty,
      pauseOnEmptySeconds: normalizeEmptyPauseSeconds(
        patch.pauseOnEmptySeconds,
        current.pauseOnEmptySeconds
      ),
      customAccentHex: normalizeHexPref(patch.customAccentHex, current.customAccentHex ?? null),
      customBgHex: normalizeHexPref(patch.customBgHex, current.customBgHex ?? null),
      customSurfaceHex: normalizeHexPref(patch.customSurfaceHex, current.customSurfaceHex ?? null),
      highContrast:
        typeof patch.highContrast === "boolean" ? patch.highContrast : current.highContrast,
      reducedMotion:
        typeof patch.reducedMotion === "boolean" ? patch.reducedMotion : current.reducedMotion,
      textScale: normalizeTextScale(patch.textScale, current.textScale ?? 100),
      enhancedFocusRings:
        typeof patch.enhancedFocusRings === "boolean"
          ? patch.enhancedFocusRings
          : current.enhancedFocusRings,
      largerTouchTargets:
        typeof patch.largerTouchTargets === "boolean"
          ? patch.largerTouchTargets
          : current.largerTouchTargets,
      longPressMs: normalizeLongPressMs(patch.longPressMs, current.longPressMs ?? 450),
      screenReaderAnnouncements:
        typeof patch.screenReaderAnnouncements === "boolean"
          ? patch.screenReaderAnnouncements
          : current.screenReaderAnnouncements,
      locale:
        patch.locale && VALID_LOCALES.has(patch.locale)
          ? (patch.locale as SupportedLocale)
          : current.locale,
      monthlyWrappedDm:
        typeof patch.monthlyWrappedDm === "boolean"
          ? patch.monthlyWrappedDm
          : current.monthlyWrappedDm,
    };

    const now = Date.now();
    this.db
      .query(
        `INSERT INTO user_preferences (user_id, playlist_sort, preferences_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           playlist_sort = excluded.playlist_sort,
           preferences_json = excluded.preferences_json,
           updated_at = excluded.updated_at`
      )
      .run(userId, next.playlistSort, JSON.stringify(next), now);

    return this.cacheUserPreferences(userId, next);
  }

  reorderPlaylists(userId: string, orderedIds: string[]): PlaylistDTO[] {
    const custom = this.getUserPlaylists(userId).filter((p) => !p.isLiked);
    const byId = new Map(custom.map((p) => [p.id, p]));
    const nextOrder: string[] = [];
    const seen = new Set<string>();

    for (const id of orderedIds) {
      if (!seen.has(id) && byId.has(id)) {
        seen.add(id);
        nextOrder.push(id);
      }
    }
    for (const p of custom) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        nextOrder.push(p.id);
      }
    }

    const updateStmt = this.db.query(
      `UPDATE playlists SET sort_order = ? WHERE id = ? AND user_id = ?`
    );
    const tx = this.db.transaction((ids: string[]) => {
      ids.forEach((id, idx) => {
        updateStmt.run(idx, id, userId);
      });
    });
    tx(nextOrder);
    this.setUserPlaylistSort(userId, "manual");
    return this.getUserPlaylists(userId);
  }

  addTrackToPlaylist(userId: string, playlistId: string, track: TrackDTO): PlaylistDTO {
    return this.addTracksToPlaylist(userId, playlistId, [track]).playlist;
  }

  addTracksToPlaylist(
    userId: string,
    playlistId: string,
    tracks: TrackDTO[]
  ): { playlist: PlaylistDTO; added: number } {
    const playlist = this.getPlaylist(userId, playlistId);
    if (!playlist) {
      throw new Error("Playlist not found.");
    }
    const saveable = tracks.filter((t) => !t.isStream);
    if (tracks.length > 0 && saveable.length === 0) {
      throw new Error("Live streams cannot be saved to a playlist.");
    }
    const remaining = Math.max(0, 500 - playlist.tracks.length);
    if (tracks.length > 0 && remaining === 0) {
      throw new Error("Playlist limit of 500 tracks reached.");
    }

    const toAppend = saveable.slice(0, remaining);
    if (tracks.length > 0 && toAppend.length === 0) {
      throw new Error("No eligible tracks to save to playlist.");
    }

    const updatedTracks = [...playlist.tracks, ...toAppend];
    const now = Date.now();
    this.db
      .query(`UPDATE playlists SET tracks_json = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(JSON.stringify(updatedTracks), now, playlistId, userId);

    return {
      playlist: { ...playlist, tracks: updatedTracks, updatedAt: now },
      added: toAppend.length,
    };
  }

  removeTrackFromPlaylist(userId: string, playlistId: string, index: number): PlaylistDTO {
    const playlist = this.getPlaylist(userId, playlistId);
    if (!playlist) {
      throw new Error("Playlist not found.");
    }
    if (index < 0 || index >= playlist.tracks.length) {
      throw new Error("Track position is out of range.");
    }

    const updatedTracks = playlist.tracks.filter((_, idx) => idx !== index);
    const now = Date.now();
    this.db
      .query(`UPDATE playlists SET tracks_json = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(JSON.stringify(updatedTracks), now, playlistId, userId);

    return { ...playlist, tracks: updatedTracks, updatedAt: now };
  }

  reorderPlaylistTracks(
    userId: string,
    playlistId: string,
    fromIndex: number,
    toIndex: number
  ): PlaylistDTO {
    const playlist = this.getPlaylist(userId, playlistId);
    if (!playlist) {
      throw new Error("Playlist not found.");
    }
    const len = playlist.tracks.length;
    if (fromIndex < 0 || fromIndex >= len || toIndex < 0 || toIndex >= len) {
      throw new Error("Track position is out of range.");
    }
    if (fromIndex === toIndex) {
      return playlist;
    }

    const updatedTracks = [...playlist.tracks];
    const [moved] = updatedTracks.splice(fromIndex, 1);
    updatedTracks.splice(toIndex, 0, moved);
    const now = Date.now();
    this.db
      .query(`UPDATE playlists SET tracks_json = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(JSON.stringify(updatedTracks), now, playlistId, userId);

    return { ...playlist, tracks: updatedTracks, updatedAt: now };
  }

  recordPlayHistory(
    userId: string,
    track: TrackDTO,
    playlistName?: string | null,
    maxHistory?: number,
    meta?: {
      guildId?: string | null;
      username?: string | null;
      avatarUrl?: string | null;
      playedAt?: number;
    }
  ): void {
    const now = typeof meta?.playedAt === "number" && Number.isFinite(meta.playedAt) ? meta.playedAt : Date.now();
    const cleanPlaylistName = playlistName?.trim() || null;
    const cleanGuildId = meta?.guildId?.trim() || null;
    const cleanUsername =
      meta?.username?.trim() || track.requester?.username?.trim() || null;
    const cleanAvatar =
      meta?.avatarUrl ?? track.requester?.avatarUrl ?? null;

    this.db
      .query(
        `INSERT INTO play_history (user_id, track_json, played_at, playlist_name, guild_id, requester_name, requester_avatar)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        JSON.stringify(track),
        now,
        cleanPlaylistName,
        cleanGuildId,
        cleanUsername,
        cleanAvatar
      );

    if (typeof maxHistory === "number" && maxHistory > 0) {
      const limit = Math.max(1, Math.min(10000, Math.round(maxHistory)));
      this.db
        .query(
          `DELETE FROM play_history
           WHERE user_id = ?
             AND id NOT IN (
               SELECT id FROM play_history
               WHERE user_id = ?
               ORDER BY played_at DESC, id DESC
               LIMIT ?
             )`
        )
        .run(userId, userId, limit);
    }
  }

  getPlayHistoryCount(userId: string): number {
    const row = this.db
      .query<{ cnt: number }, [string]>(
        `SELECT COUNT(*) AS cnt FROM play_history WHERE user_id = ?`
      )
      .get(userId);
    return row?.cnt ?? 0;
  }

  getPlayHistory(userId: string, limit = 100, offset = 0): HistoryEntryDTO[] {
    const safeLimit = Math.max(1, Math.min(1000, Math.round(limit)));
    const safeOffset = Math.max(0, Math.round(offset));
    const rows = this.db
      .query<HistoryRow, [string, number, number]>(
        `SELECT id, user_id, track_json, played_at, playlist_name
         FROM play_history
         WHERE user_id = ?
         ORDER BY played_at DESC, id DESC
         LIMIT ? OFFSET ?`
      )
      .all(userId, safeLimit, safeOffset);

    const entries: HistoryEntryDTO[] = [];
    for (const row of rows) {
      try {
        const track = JSON.parse(row.track_json) as TrackDTO;
        entries.push({
          id: row.id,
          track,
          playedAt: row.played_at,
          playlistName: row.playlist_name ?? null,
        });
      } catch {
        // Ignore corrupted history rows
      }
    }
    return entries;
  }

  removePlayHistoryEntry(
    userId: string,
    options: { historyId?: number; trackIdentifier?: string }
  ): boolean {
    if (typeof options.historyId === "number") {
      const res = this.db
        .query(`DELETE FROM play_history WHERE user_id = ? AND id = ?`)
        .run(userId, options.historyId);
      if (res.changes > 0) return true;
    }
    if (options.trackIdentifier) {
      const rows = this.db
        .query<HistoryRow, [string]>(
          `SELECT id, user_id, track_json, played_at FROM play_history WHERE user_id = ?`
        )
        .all(userId);
      const idsToDelete: number[] = [];
      for (const row of rows) {
        try {
          const track = JSON.parse(row.track_json) as TrackDTO;
          if (track.identifier === options.trackIdentifier) {
            idsToDelete.push(row.id);
          }
        } catch {
          // Ignore malformed row
        }
      }
      if (idsToDelete.length > 0) {
        const delStmt = this.db.query(`DELETE FROM play_history WHERE user_id = ? AND id = ?`);
        const tx = this.db.transaction((ids: number[]) => {
          for (const id of ids) {
            delStmt.run(userId, id);
          }
        });
        tx(idsToDelete);
        return true;
      }
    }
    return false;
  }

  clearPlayHistory(userId: string): void {
    this.db.query(`DELETE FROM play_history WHERE user_id = ?`).run(userId);
  }

  createSession(
    user: UserProfileDTO,
    accessToken: string,
    ttlMs = 30 * 24 * 60 * 60 * 1000,
    tokens?: { refreshToken?: string | null; tokenExpiresAt?: number | null }
  ): SessionRecord {
    const id = randomUUID();
    const expiresAt = Date.now() + ttlMs;
    const refreshToken = tokens?.refreshToken ?? null;
    const tokenExpiresAt =
      typeof tokens?.tokenExpiresAt === "number" && Number.isFinite(tokens.tokenExpiresAt)
        ? Math.round(tokens.tokenExpiresAt)
        : null;
    this.db
      .query(
        `INSERT INTO sessions (id, user_id, username, global_name, avatar_url, access_token, refresh_token, token_expires_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        user.id,
        user.username,
        user.globalName,
        user.avatarUrl,
        accessToken,
        refreshToken,
        tokenExpiresAt,
        expiresAt
      );

    return { id, user, accessToken, refreshToken, tokenExpiresAt, expiresAt };
  }

  updateSessionTokens(
    sessionId: string,
    accessToken: string,
    refreshToken: string | null,
    tokenExpiresAt: number | null
  ): void {
    this.db
      .query(
        `UPDATE sessions
         SET access_token = ?, refresh_token = ?, token_expires_at = ?
         WHERE id = ?`
      )
      .run(accessToken, refreshToken, tokenExpiresAt, sessionId);
  }

  getSession(sessionId: string): SessionRecord | null {
    const row = this.db
      .query<SessionRow, [string]>(
        `SELECT id, user_id, username, global_name, avatar_url, access_token, refresh_token, token_expires_at, expires_at
         FROM sessions WHERE id = ?`
      )
      .get(sessionId);

    if (!row) return null;
    if (row.expires_at <= Date.now()) {
      this.deleteSession(sessionId);
      return null;
    }

    return {
      id: row.id,
      user: {
        id: row.user_id,
        username: row.username,
        globalName: row.global_name,
        avatarUrl: row.avatar_url,
      },
      accessToken: row.access_token,
      refreshToken: row.refresh_token ?? null,
      tokenExpiresAt: typeof row.token_expires_at === "number" ? row.token_expires_at : null,
      expiresAt: row.expires_at,
    };
  }

  deleteSession(sessionId: string): void {
    this.db.query(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
  }

  pruneExpiredSessions(): void {
    this.db.query(`DELETE FROM sessions WHERE expires_at <= ?`).run(Date.now());
  }

  getAppConfig(): StoredAppConfig | null {
    const row = this.db
      .query<AppConfigRow, []>(
        `SELECT discord_token, discord_client_id, discord_client_secret, dashboard_url,
                bot_prefix, default_search_source, track_stuck_timeout_ms, track_stuck_timeout_custom, system_timezone, owner_only_invites, owner_user_id, setup_completed, updated_at
         FROM app_config WHERE id = 1`
      )
      .get();

    if (!row) return null;

    return {
      discordToken: row.discord_token,
      discordClientId: row.discord_client_id,
      discordClientSecret: row.discord_client_secret,
      dashboardUrl: row.dashboard_url,
      botPrefix: row.bot_prefix || "?",
      defaultSearchSource: (row.default_search_source || "ytmsearch") as SearchSource,
      trackStuckTimeoutMs: normalizeTrackStuckTimeoutMs(row.track_stuck_timeout_ms, 20000),
      trackStuckTimeoutCustom: row.track_stuck_timeout_custom === 1,
      systemTimezone: normalizeTimeZone(row.system_timezone, "UTC"),
      ownerOnlyInvites: row.owner_only_invites === 1,
      ownerUserId: row.owner_user_id,
      setupCompleted: row.setup_completed === 1,
      updatedAt: row.updated_at,
    };
  }

  getSystemTimezone(): string {
    const row = this.db
      .query<{ system_timezone: string | null }, []>(
        `SELECT system_timezone FROM app_config WHERE id = 1`
      )
      .get();
    return normalizeTimeZone(row?.system_timezone, "UTC");
  }

  getOwnerOnlyInvites(): boolean {
    const row = this.db
      .query<{ owner_only_invites: number | null }, []>(
        `SELECT owner_only_invites FROM app_config WHERE id = 1`
      )
      .get();
    return row?.owner_only_invites === 1;
  }

  saveAppConfig(cfg: Omit<StoredAppConfig, "updatedAt">): StoredAppConfig {
    const updatedAt = Date.now();
    const stuckTimeoutMs = normalizeTrackStuckTimeoutMs(
      cfg.trackStuckTimeoutMs,
      config.trackStuckTimeoutMs
    );
    const trackStuckTimeoutCustom = Boolean(cfg.trackStuckTimeoutCustom);
    const systemTimezone = normalizeTimeZone(cfg.systemTimezone, "UTC");
    const ownerOnlyInvites = Boolean(cfg.ownerOnlyInvites);
    this.db
      .query(
        `INSERT INTO app_config (
           id, discord_token, discord_client_id, discord_client_secret,
           dashboard_url, bot_prefix, default_search_source, track_stuck_timeout_ms, track_stuck_timeout_custom, system_timezone, owner_only_invites, owner_user_id,
           setup_completed, updated_at
         ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           discord_token = excluded.discord_token,
           discord_client_id = excluded.discord_client_id,
           discord_client_secret = excluded.discord_client_secret,
           dashboard_url = excluded.dashboard_url,
           bot_prefix = excluded.bot_prefix,
           default_search_source = excluded.default_search_source,
           track_stuck_timeout_ms = excluded.track_stuck_timeout_ms,
           track_stuck_timeout_custom = excluded.track_stuck_timeout_custom,
           system_timezone = excluded.system_timezone,
           owner_only_invites = excluded.owner_only_invites,
           owner_user_id = excluded.owner_user_id,
           setup_completed = excluded.setup_completed,
           updated_at = excluded.updated_at`
      )
      .run(
        cfg.discordToken,
        cfg.discordClientId,
        cfg.discordClientSecret,
        cfg.dashboardUrl,
        cfg.botPrefix,
        cfg.defaultSearchSource,
        stuckTimeoutMs,
        trackStuckTimeoutCustom ? 1 : 0,
        systemTimezone,
        ownerOnlyInvites ? 1 : 0,
        cfg.ownerUserId,
        cfg.setupCompleted ? 1 : 0,
        updatedAt
      );

    return {
      ...cfg,
      trackStuckTimeoutMs: stuckTimeoutMs,
      trackStuckTimeoutCustom,
      systemTimezone,
      ownerOnlyInvites,
      updatedAt,
    };
  }

  private updateSystemAppConfig(
    patch: Partial<
      Pick<
        StoredAppConfig,
        "dashboardUrl" | "trackStuckTimeoutMs" | "trackStuckTimeoutCustom" | "systemTimezone" | "ownerOnlyInvites"
      >
    >
  ): StoredAppConfig {
    const existing = this.getAppConfig();
    return this.saveAppConfig({
      discordToken: existing?.discordToken ?? "",
      discordClientId: existing?.discordClientId ?? "",
      discordClientSecret: existing?.discordClientSecret ?? "",
      dashboardUrl: patch.dashboardUrl ?? existing?.dashboardUrl ?? "",
      botPrefix: existing?.botPrefix || "?",
      defaultSearchSource: existing?.defaultSearchSource || "ytmsearch",
      trackStuckTimeoutMs:
        patch.trackStuckTimeoutMs ?? existing?.trackStuckTimeoutMs ?? config.trackStuckTimeoutMs,
      trackStuckTimeoutCustom:
        patch.trackStuckTimeoutCustom ?? existing?.trackStuckTimeoutCustom ?? false,
      systemTimezone: patch.systemTimezone ?? existing?.systemTimezone ?? "UTC",
      ownerOnlyInvites: patch.ownerOnlyInvites ?? existing?.ownerOnlyInvites ?? false,
      ownerUserId: existing?.ownerUserId ?? null,
      setupCompleted: Boolean(existing?.setupCompleted),
    });
  }

  updateDashboardUrl(dashboardUrl: string): StoredAppConfig {
    const normalized = dashboardUrl.trim().replace(/\/+$/, "");
    return this.updateSystemAppConfig({ dashboardUrl: normalized });
  }

  updateTrackStuckTimeoutMs(timeoutMs: number): StoredAppConfig {
    const clamped = normalizeTrackStuckTimeoutMs(timeoutMs, 20000);
    return this.updateSystemAppConfig({
      trackStuckTimeoutMs: clamped,
      trackStuckTimeoutCustom: true,
    });
  }

  updateSystemTimezone(timezone: string): StoredAppConfig {
    const normalized = normalizeTimeZone(timezone, "UTC");
    this.guildSettingsCache.clear();
    return this.updateSystemAppConfig({ systemTimezone: normalized });
  }

  updateOwnerOnlyInvites(enabled: boolean): StoredAppConfig {
    return this.updateSystemAppConfig({ ownerOnlyInvites: Boolean(enabled) });
  }

  duplicatePlaylistAsLocal(userId: string, playlistId: string): PlaylistDTO {
    const source = this.getPlaylist(userId, playlistId);
    if (!source) {
      throw new Error("Playlist not found.");
    }
    const baseName = source.name.replace(/\s*\(Local Copy\)\s*$/i, "").trim().slice(0, 50);
    const copyName = `${baseName || "Playlist"} (Local Copy)`;
    const created = this.createPlaylist(userId, copyName);
    if (source.tracks.length > 0) {
      const saveable = source.tracks.filter((t) => !t.isStream).slice(0, 500);
      if (saveable.length > 0) {
        return this.addTracksToPlaylist(userId, created.id, saveable).playlist;
      }
    }
    return created;
  }

  saveQueueSnapshot(snapshot: Omit<QueueSnapshotDTO, "updatedAt">): void {
    const now = Date.now();
    this.db
      .query(
        `INSERT INTO guild_queue_snapshots (
           guild_id, voice_channel_id, text_channel_id, queue_name, repeat_mode,
           volume, position_ms, current_json, queue_json, previous_json, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(guild_id) DO UPDATE SET
           voice_channel_id = excluded.voice_channel_id,
           text_channel_id = excluded.text_channel_id,
           queue_name = excluded.queue_name,
           repeat_mode = excluded.repeat_mode,
           volume = excluded.volume,
           position_ms = excluded.position_ms,
           current_json = excluded.current_json,
           queue_json = excluded.queue_json,
           previous_json = excluded.previous_json,
           updated_at = excluded.updated_at`
      )
      .run(
        snapshot.guildId,
        snapshot.voiceChannelId,
        snapshot.textChannelId,
        snapshot.queueName,
        snapshot.repeatMode,
        Math.max(0, Math.min(100, Math.round(snapshot.volume))),
        Math.max(0, Math.round(snapshot.positionMs)),
        snapshot.current ? JSON.stringify(snapshot.current) : null,
        JSON.stringify(snapshot.queue.slice(0, 250)),
        JSON.stringify(snapshot.previous.slice(0, 100)),
        now
      );
  }

  getQueueSnapshot(guildId: string): QueueSnapshotDTO | null {
    const row = this.db
      .query<
        {
          guild_id: string;
          voice_channel_id: string | null;
          text_channel_id: string | null;
          queue_name: string | null;
          repeat_mode: string;
          volume: number;
          position_ms: number;
          current_json: string | null;
          queue_json: string;
          previous_json: string;
          updated_at: number;
        },
        [string]
      >(
        `SELECT guild_id, voice_channel_id, text_channel_id, queue_name, repeat_mode,
                volume, position_ms, current_json, queue_json, previous_json, updated_at
         FROM guild_queue_snapshots
         WHERE guild_id = ?`
      )
      .get(guildId);
    if (!row) return null;
    let current: TrackDTO | null = null;
    if (row.current_json) {
      try {
        current = JSON.parse(row.current_json) as TrackDTO;
      } catch {
        current = null;
      }
    }
    const queue = this.safeParseTracks(row.queue_json);
    const previous = this.safeParseTracks(row.previous_json);
    if (!current && queue.length === 0 && previous.length === 0) return null;
    return {
      guildId: row.guild_id,
      voiceChannelId: row.voice_channel_id ?? null,
      textChannelId: row.text_channel_id ?? null,
      queueName: row.queue_name ?? null,
      repeatMode:
        row.repeat_mode === "track" || row.repeat_mode === "queue"
          ? (row.repeat_mode as RepeatModeType)
          : "off",
      volume: Math.max(0, Math.min(100, row.volume)),
      positionMs: Math.max(0, row.position_ms),
      current,
      queue,
      previous,
      updatedAt: row.updated_at,
    };
  }

  clearQueueSnapshot(guildId: string): void {
    this.db.query(`DELETE FROM guild_queue_snapshots WHERE guild_id = ?`).run(guildId);
  }

  private rowToGuildPlaylist(row: GuildPlaylistRow): PlaylistDTO {
    return {
      id: row.id,
      name: row.name,
      tracks: this.safeParseTracks(row.tracks_json),
      guildId: row.guild_id,
      isCommunity: true,
      createdBy: {
        id: row.created_by_id,
        username: row.created_by_name,
        avatarUrl: row.created_by_avatar ?? null,
      },
      lastPlayedAt: row.last_played_at ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  getGuildPlaylists(guildId: string): PlaylistDTO[] {
    const rows = this.db
      .query<GuildPlaylistRow, [string]>(
        `SELECT id, guild_id, name, tracks_json, created_by_id, created_by_name, created_by_avatar, last_played_at, created_at, updated_at
         FROM guild_playlists
         WHERE guild_id = ?
         ORDER BY updated_at DESC`
      )
      .all(guildId);
    return rows.map((row) => this.rowToGuildPlaylist(row));
  }

  getGuildPlaylist(guildId: string, playlistId: string): PlaylistDTO | null {
    const row = this.db
      .query<GuildPlaylistRow, [string, string]>(
        `SELECT id, guild_id, name, tracks_json, created_by_id, created_by_name, created_by_avatar, last_played_at, created_at, updated_at
         FROM guild_playlists
         WHERE guild_id = ? AND id = ?`
      )
      .get(guildId, playlistId);
    return row ? this.rowToGuildPlaylist(row) : null;
  }

  createGuildPlaylist(
    guildId: string,
    name: string,
    creator: TrackContributorDTO,
    initialTracks: TrackDTO[] = []
  ): PlaylistDTO {
    const trimmed = name.trim().slice(0, 64);
    if (!trimmed) {
      throw new Error("Community playlist name cannot be empty.");
    }
    const now = Date.now();
    const id = `c_${randomUUID()}`;
    const stamped = initialTracks
      .filter((t) => !t.isStream)
      .map((t) => ({
        ...t,
        addedBy: t.addedBy ?? creator,
        addedAt: t.addedAt ?? now,
      }));
    this.db
      .query(
        `INSERT INTO guild_playlists (id, guild_id, name, tracks_json, created_by_id, created_by_name, created_by_avatar, last_played_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      )
      .run(
        id,
        guildId,
        trimmed,
        JSON.stringify(stamped),
        creator.id,
        creator.username,
        creator.avatarUrl ?? null,
        now,
        now
      );

    return {
      id,
      name: trimmed,
      tracks: stamped,
      guildId,
      isCommunity: true,
      createdBy: creator,
      lastPlayedAt: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  renameGuildPlaylist(guildId: string, playlistId: string, name: string): PlaylistDTO | null {
    const trimmed = name.trim().slice(0, 64);
    if (!trimmed) {
      throw new Error("Community playlist name cannot be empty.");
    }
    const now = Date.now();
    const res = this.db
      .query(
        `UPDATE guild_playlists SET name = ?, updated_at = ? WHERE guild_id = ? AND id = ?`
      )
      .run(trimmed, now, guildId, playlistId);
    if (res.changes === 0) return null;
    return this.getGuildPlaylist(guildId, playlistId);
  }

  deleteGuildPlaylist(guildId: string, playlistId: string): boolean {
    const res = this.db
      .query(`DELETE FROM guild_playlists WHERE guild_id = ? AND id = ?`)
      .run(guildId, playlistId);
    return res.changes > 0;
  }

  addTracksToGuildPlaylist(
    guildId: string,
    playlistId: string,
    tracks: TrackDTO[],
    addedBy: TrackContributorDTO
  ): { playlist: PlaylistDTO; added: number } | null {
    const playlist = this.getGuildPlaylist(guildId, playlistId);
    if (!playlist) return null;

    const existingIds = new Set(playlist.tracks.map((t) => t.identifier));
    const now = Date.now();
    const toAdd: TrackDTO[] = [];
    for (const track of tracks) {
      if (track.isStream) continue;
      if (track.identifier && existingIds.has(track.identifier)) continue;
      if (track.identifier) existingIds.add(track.identifier);
      toAdd.push({
        ...track,
        addedBy,
        addedAt: now,
      });
    }

    if (toAdd.length === 0) {
      return { playlist, added: 0 };
    }

    const updatedTracks = [...playlist.tracks, ...toAdd];
    this.db
      .query(
        `UPDATE guild_playlists SET tracks_json = ?, updated_at = ? WHERE guild_id = ? AND id = ?`
      )
      .run(JSON.stringify(updatedTracks), now, guildId, playlistId);

    return {
      playlist: { ...playlist, tracks: updatedTracks, updatedAt: now },
      added: toAdd.length,
    };
  }

  removeTrackFromGuildPlaylist(
    guildId: string,
    playlistId: string,
    index: number
  ): { playlist: PlaylistDTO; removed: TrackDTO } | null {
    const playlist = this.getGuildPlaylist(guildId, playlistId);
    if (!playlist || index < 0 || index >= playlist.tracks.length) return null;
    const tracks = [...playlist.tracks];
    const [removed] = tracks.splice(index, 1);
    const now = Date.now();
    this.db
      .query(
        `UPDATE guild_playlists SET tracks_json = ?, updated_at = ? WHERE guild_id = ? AND id = ?`
      )
      .run(JSON.stringify(tracks), now, guildId, playlistId);
    return { playlist: { ...playlist, tracks, updatedAt: now }, removed };
  }

  reorderGuildPlaylistTracks(
    guildId: string,
    playlistId: string,
    fromIndex: number,
    toIndex: number
  ): PlaylistDTO | null {
    const playlist = this.getGuildPlaylist(guildId, playlistId);
    if (
      !playlist ||
      fromIndex < 0 ||
      fromIndex >= playlist.tracks.length ||
      toIndex < 0 ||
      toIndex >= playlist.tracks.length
    ) {
      return playlist;
    }
    if (fromIndex === toIndex) return playlist;
    const tracks = [...playlist.tracks];
    const [moved] = tracks.splice(fromIndex, 1);
    tracks.splice(toIndex, 0, moved);
    const now = Date.now();
    this.db
      .query(
        `UPDATE guild_playlists SET tracks_json = ?, updated_at = ? WHERE guild_id = ? AND id = ?`
      )
      .run(JSON.stringify(tracks), now, guildId, playlistId);
    return { ...playlist, tracks, updatedAt: now };
  }

  markGuildPlaylistPlayed(guildId: string, playlistId: string): void {
    const now = Date.now();
    this.db
      .query(`UPDATE guild_playlists SET last_played_at = ? WHERE guild_id = ? AND id = ?`)
      .run(now, guildId, playlistId);
  }

  getListeningStats(opts: {
    scope: WrappedScope;
    period: WrappedPeriod;
    userId?: string;
    guildId?: string;
    title?: string;
    timezone?: string;
    targetMonthKey?: string; // e.g. "2026-10" for scheduled monthly wrapped
    limit?: number;
  }): ListeningStatsDTO {
    const tz = normalizeTimeZone(opts.timezone, "UTC");
    const now = new Date();
    const nowZoned = getZonedDateTime(now, tz);

    let minPlayedAt = 0;
    let periodLabel = "All Time";
    const filterMonthKey = opts.targetMonthKey?.trim() || null;

    if (filterMonthKey) {
      const [yStr, mStr] = filterMonthKey.split("-");
      const y = Number(yStr) || nowZoned.year;
      const m = Number(mStr) || nowZoned.month;
      minPlayedAt = Date.UTC(y, m - 1, 1) - 24 * 60 * 60 * 1000;
      const monthName = new Intl.DateTimeFormat("en-US", {
        timeZone: "UTC",
        month: "long",
        year: "numeric",
      }).format(new Date(Date.UTC(y, m - 1, 15)));
      periodLabel = monthName;
    } else if (opts.period === "month") {
      // Generous 32-day lower bound, refined by zoned monthKey below
      minPlayedAt = now.getTime() - 33 * 24 * 60 * 60 * 1000;
      periodLabel = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        month: "long",
        year: "numeric",
      }).format(now);
    } else if (opts.period === "year") {
      minPlayedAt = Date.UTC(nowZoned.year - 1, 11, 30);
      periodLabel = String(nowZoned.year);
    }

    let rows: HistoryRow[] = [];
    if (opts.scope === "guild" && opts.guildId) {
      rows = this.db
        .query<HistoryRow, [string, number]>(
          `SELECT id, user_id, track_json, played_at, playlist_name, guild_id, requester_name, requester_avatar
           FROM play_history
           WHERE guild_id = ? AND played_at >= ?
           ORDER BY played_at DESC
           LIMIT 25000`
        )
        .all(opts.guildId, minPlayedAt);
    } else if (opts.userId) {
      rows = this.db
        .query<HistoryRow, [string, number]>(
          `SELECT id, user_id, track_json, played_at, playlist_name, guild_id, requester_name, requester_avatar
           FROM play_history
           WHERE user_id = ? AND played_at >= ?
           ORDER BY played_at DESC
           LIMIT 25000`
        )
        .all(opts.userId, minPlayedAt);
    }

    const trackMap = new Map<string, ListeningStatsTrackDTO>();
    const artistMap = new Map<string, ListeningStatsArtistDTO>();
    const listenerMap = new Map<string, ListeningStatsListenerDTO>();
    const daySet = new Set<string>();
    const hourBuckets = new Array<number>(24).fill(0);

    let totalPlays = 0;
    let totalDurationMs = 0;

    const targetMonth = filterMonthKey ?? (opts.period === "month" ? nowZoned.monthKey : null);
    const targetYear = !filterMonthKey && opts.period === "year" ? nowZoned.year : null;

    for (const row of rows) {
      const zoned = getZonedDateTime(new Date(row.played_at), tz);
      if (targetMonth && zoned.monthKey !== targetMonth) continue;
      if (targetYear !== null && zoned.year !== targetYear) continue;

      let track: TrackDTO;
      try {
        track = JSON.parse(row.track_json) as TrackDTO;
      } catch {
        continue;
      }
      if (!track || !track.title) continue;

      const dur = track.isStream ? 0 : Math.max(0, Number(track.duration) || 0);
      totalPlays += 1;
      totalDurationMs += dur;
      daySet.add(`${zoned.year}-${zoned.month}-${zoned.day}`);
      if (zoned.hour >= 0 && zoned.hour < 24) {
        hourBuckets[zoned.hour] += 1;
      }

      const trackKey = track.identifier || `${track.title.toLowerCase()}|${(track.author || "").toLowerCase()}`;
      const existingTrack = trackMap.get(trackKey);
      if (existingTrack) {
        existingTrack.plays += 1;
        existingTrack.durationMs += dur;
        if (!existingTrack.artworkUrl && track.artworkUrl) {
          existingTrack.artworkUrl = track.artworkUrl;
        }
      } else {
        trackMap.set(trackKey, {
          title: track.title,
          author: track.author || "Unknown Artist",
          identifier: track.identifier || trackKey,
          artworkUrl: track.artworkUrl ?? null,
          sourceName: track.sourceName || "youtube",
          plays: 1,
          durationMs: dur,
        });
      }

      const artists = splitArtists(track.author || "Unknown Artist");
      const artistList = artists.length > 0 ? artists : [track.author || "Unknown Artist"];
      for (const artistName of artistList) {
        const cleanArtist = artistName.trim();
        if (!cleanArtist) continue;
        const aKey = cleanArtist.toLowerCase();
        const existingArtist = artistMap.get(aKey);
        if (existingArtist) {
          existingArtist.plays += 1;
          existingArtist.durationMs += dur;
        } else {
          artistMap.set(aKey, {
            name: cleanArtist,
            plays: 1,
            durationMs: dur,
          });
        }
      }

      const listenerId = row.user_id;
      const listenerName =
        row.requester_name?.trim() ||
        track.requester?.username?.trim() ||
        `User ${listenerId.slice(-4)}`;
      const listenerAvatar = row.requester_avatar ?? track.requester?.avatarUrl ?? null;
      const existingListener = listenerMap.get(listenerId);
      if (existingListener) {
        existingListener.plays += 1;
        existingListener.durationMs += dur;
        if (listenerName && existingListener.username.startsWith("User ")) {
          existingListener.username = listenerName;
        }
        if (!existingListener.avatarUrl && listenerAvatar) {
          existingListener.avatarUrl = listenerAvatar;
        }
      } else {
        listenerMap.set(listenerId, {
          userId: listenerId,
          username: listenerName,
          avatarUrl: listenerAvatar,
          plays: 1,
          durationMs: dur,
        });
      }
    }

    let peakHour: number | null = null;
    let peakCount = 0;
    for (let h = 0; h < 24; h++) {
      if (hourBuckets[h] > peakCount) {
        peakCount = hourBuckets[h];
        peakHour = h;
      }
    }

    const topLimit = Math.max(1, Math.min(50, Math.round(opts.limit ?? 10)));
    const topTracks = [...trackMap.values()]
      .sort((a, b) => b.plays - a.plays || b.durationMs - a.durationMs)
      .slice(0, topLimit);
    const topArtists = [...artistMap.values()]
      .sort((a, b) => b.plays - a.plays || b.durationMs - a.durationMs)
      .slice(0, topLimit);
    const topListeners = [...listenerMap.values()]
      .sort((a, b) => b.plays - a.plays || b.durationMs - a.durationMs)
      .slice(0, topLimit);

    return {
      scope: opts.scope,
      period: opts.period,
      periodLabel,
      timezone: tz,
      title: opts.title?.trim() || (opts.scope === "guild" ? "Server Wrapped" : "Your Wrapped"),
      subtitle: `${periodLabel} · ${tz}`,
      totalPlays,
      totalDurationMs,
      uniqueTracks: trackMap.size,
      uniqueArtists: artistMap.size,
      activeDays: daySet.size,
      peakHour,
      topTracks,
      topArtists,
      topListeners,
    };
  }

  getWhoKnowsArtist(guildId: string, artistQuery: string, limit = 10): WhoKnowsDTO {
    const query = artistQuery.trim();
    const qLower = query.toLowerCase();
    const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
    if (!qLower) {
      return {
        guildId,
        artist: "",
        totalPlays: 0,
        crownUserId: null,
        topTrackTitle: null,
        entries: [],
      };
    }

    const rows = this.db
      .query<HistoryRow, [string]>(
        `SELECT id, user_id, track_json, played_at, playlist_name, guild_id, requester_name, requester_avatar
         FROM play_history
         WHERE guild_id = ?
         ORDER BY played_at DESC
         LIMIT 25000`
      )
      .all(guildId);

    interface MatchRecord {
      row: HistoryRow;
      track: TrackDTO;
      displayArtist: string;
    }

    const exactMatches: MatchRecord[] = [];
    const partialMatches: MatchRecord[] = [];

    for (const row of rows) {
      let track: TrackDTO;
      try {
        track = JSON.parse(row.track_json) as TrackDTO;
      } catch {
        continue;
      }
      if (!track || !track.title) continue;

      const rawAuthor = (track.author || "").trim();
      if (!rawAuthor) continue;

      const artists = splitArtists(rawAuthor);
      const candidates = artists.length > 0 ? artists : [rawAuthor];
      const exactArtist = candidates.find((a) => a.trim().toLowerCase() === qLower);
      if (exactArtist) {
        exactMatches.push({ row, track, displayArtist: exactArtist.trim() });
        continue;
      }
      const partialArtist = candidates.find((a) => a.trim().toLowerCase().includes(qLower));
      if (partialArtist) {
        partialMatches.push({ row, track, displayArtist: partialArtist.trim() });
      } else if (rawAuthor.toLowerCase().includes(qLower)) {
        partialMatches.push({ row, track, displayArtist: rawAuthor });
      }
    }

    const matched = exactMatches.length > 0 ? exactMatches : partialMatches;
    const entryMap = new Map<string, WhoKnowsEntryDTO>();
    const trackCounts = new Map<string, { title: string; plays: number }>();
    const displayCounts = new Map<string, number>();
    let totalPlays = 0;

    for (const { row, track, displayArtist } of matched) {
      const dur = track.isStream ? 0 : Math.max(0, Number(track.duration) || 0);
      totalPlays += 1;
      displayCounts.set(displayArtist, (displayCounts.get(displayArtist) ?? 0) + 1);

      const tKey = track.identifier || track.title.toLowerCase();
      const existingTrack = trackCounts.get(tKey);
      if (existingTrack) {
        existingTrack.plays += 1;
      } else {
        trackCounts.set(tKey, { title: track.title, plays: 1 });
      }

      const listenerId = row.user_id;
      const listenerName =
        row.requester_name?.trim() ||
        track.requester?.username?.trim() ||
        `User ${listenerId.slice(-4)}`;
      const listenerAvatar = row.requester_avatar ?? track.requester?.avatarUrl ?? null;
      const existing = entryMap.get(listenerId);
      if (existing) {
        existing.plays += 1;
        existing.durationMs += dur;
        if (listenerName && existing.username.startsWith("User ")) {
          existing.username = listenerName;
        }
        if (!existing.avatarUrl && listenerAvatar) {
          existing.avatarUrl = listenerAvatar;
        }
      } else {
        entryMap.set(listenerId, {
          userId: listenerId,
          username: listenerName,
          avatarUrl: listenerAvatar,
          plays: 1,
          durationMs: dur,
        });
      }
    }

    const entries = [...entryMap.values()]
      .sort((a, b) => b.plays - a.plays || b.durationMs - a.durationMs)
      .slice(0, safeLimit);

    let topDisplayArtist = query;
    let topDisplayCount = 0;
    for (const [name, count] of displayCounts.entries()) {
      if (count > topDisplayCount) {
        topDisplayCount = count;
        topDisplayArtist = name;
      }
    }

    let topTrackTitle: string | null = null;
    let topTrackPlays = 0;
    for (const t of trackCounts.values()) {
      if (t.plays > topTrackPlays) {
        topTrackPlays = t.plays;
        topTrackTitle = t.title;
      }
    }

    return {
      guildId,
      artist: topDisplayArtist,
      totalPlays,
      crownUserId: entries.length > 0 ? entries[0].userId : null,
      topTrackTitle,
      entries,
    };
  }

  getServerLeaderboard(
    guildId: string,
    period: WrappedPeriod = "all",
    limit = 10
  ): ServerLeaderboardDTO {
    const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
    const timezone = this.getGuildSettings(guildId).timezone;
    const stats = this.getListeningStats({
      scope: "guild",
      period,
      guildId,
      timezone,
      limit: safeLimit,
    });
    return {
      guildId,
      period,
      totalPlays: stats.totalPlays,
      totalDurationMs: stats.totalDurationMs,
      topListeners: stats.topListeners,
      topArtists: stats.topArtists.map((a) => ({ name: a.name, plays: a.plays })),
      topTracks: stats.topTracks.map((t) => ({ title: t.title, author: t.author, plays: t.plays })),
    };
  }

  getMonthlyWrappedGuilds(): {
    guildId: string;
    channelId: string | null;
    timezone: string;
    lastWrappedMonth: string | null;
  }[] {
    const rows = this.db
      .query<
        {
          guild_id: string;
          monthly_wrapped_channel_id: string | null;
          timezone: string | null;
          timezone_explicit: number | null;
          last_wrapped_month: string | null;
        },
        []
      >(
        `SELECT guild_id, monthly_wrapped_channel_id, timezone, timezone_explicit, last_wrapped_month
         FROM guild_settings
         WHERE monthly_wrapped_enabled = 1`
      )
      .all();

    const sysTz = this.getSystemTimezone();
    return rows.map((r) => ({
      guildId: r.guild_id,
      channelId: r.monthly_wrapped_channel_id ?? null,
      timezone:
        r.timezone_explicit === 1
          ? normalizeTimeZone(r.timezone, sysTz)
          : r.timezone && r.timezone !== "UTC"
            ? normalizeTimeZone(r.timezone, sysTz)
            : sysTz,
      lastWrappedMonth: r.last_wrapped_month ?? null,
    }));
  }

  markGuildWrappedSent(guildId: string, monthKey: string): void {
    this.db
      .query(`UPDATE guild_settings SET last_wrapped_month = ? WHERE guild_id = ?`)
      .run(monthKey, guildId);
  }

  getMonthlyWrappedDmUserIds(): string[] {
    const rows = this.db
      .query<{ user_id: string; preferences_json: string | null }, []>(
        `SELECT user_id, preferences_json FROM user_preferences`
      )
      .all();
    const ids: string[] = [];
    for (const r of rows) {
      if (!r.preferences_json) continue;
      try {
        const parsed = JSON.parse(r.preferences_json) as Partial<UserPreferencesDTO>;
        if (parsed.monthlyWrappedDm === true) {
          ids.push(r.user_id);
        }
      } catch {
        // Ignore malformed preference JSON
      }
    }
    return ids;
  }

  getPendingMonthlyWrappedDmUsers(monthKey: string): string[] {
    const rows = this.db
      .query<{ user_id: string; preferences_json: string | null; last_wrapped_dm_month: string | null }, []>(
        `SELECT user_id, preferences_json, last_wrapped_dm_month FROM user_preferences`
      )
      .all();
    const ids: string[] = [];
    for (const r of rows) {
      if (!r.preferences_json || r.last_wrapped_dm_month === monthKey) continue;
      try {
        const parsed = JSON.parse(r.preferences_json) as Partial<UserPreferencesDTO>;
        if (parsed.monthlyWrappedDm === true) {
          ids.push(r.user_id);
        }
      } catch {
        // Ignore malformed preference JSON
      }
    }
    return ids;
  }

  markUserWrappedDmSent(userId: string, monthKey: string): void {
    this.db
      .query(`UPDATE user_preferences SET last_wrapped_dm_month = ? WHERE user_id = ?`)
      .run(monthKey, userId);
  }

  private normalizePreferencesPatch(
    base: UserPreferencesDTO,
    patch: Partial<UserPreferencesDTO>
  ): UserPreferencesDTO {
    return {
      playlistSort:
        patch.playlistSort && VALID_PLAYLIST_SORTS.has(patch.playlistSort)
          ? patch.playlistSort
          : base.playlistSort,
      themeAccent:
        patch.themeAccent && VALID_THEME_ACCENTS.has(patch.themeAccent)
          ? patch.themeAccent
          : base.themeAccent,
      backgroundMode:
        patch.backgroundMode && VALID_BG_MODES.has(patch.backgroundMode)
          ? patch.backgroundMode
          : base.backgroundMode,
      ambienceMode:
        typeof patch.ambienceMode === "boolean" ? patch.ambienceMode : base.ambienceMode,
      artworkSeekButtons:
        typeof patch.artworkSeekButtons === "boolean"
          ? patch.artworkSeekButtons
          : base.artworkSeekButtons,
      artworkSeekSeconds: normalizeSeekSeconds(
        patch.artworkSeekSeconds,
        base.artworkSeekSeconds
      ),
      lyricsAutoScroll:
        typeof patch.lyricsAutoScroll === "boolean"
          ? patch.lyricsAutoScroll
          : base.lyricsAutoScroll,
      autoplayClickBehavior:
        patch.autoplayClickBehavior && VALID_AUTOPLAY_CLICKS.has(patch.autoplayClickBehavior)
          ? patch.autoplayClickBehavior
          : base.autoplayClickBehavior,
      defaultSearchSource:
        patch.defaultSearchSource && VALID_SEARCH_SOURCES.has(patch.defaultSearchSource)
          ? patch.defaultSearchSource
          : base.defaultSearchSource,
      pauseOnEmpty:
        typeof patch.pauseOnEmpty === "boolean" ? patch.pauseOnEmpty : base.pauseOnEmpty,
      pauseOnEmptySeconds: normalizeEmptyPauseSeconds(
        patch.pauseOnEmptySeconds,
        base.pauseOnEmptySeconds
      ),
      customAccentHex: normalizeHexPref(patch.customAccentHex, base.customAccentHex ?? null),
      customBgHex: normalizeHexPref(patch.customBgHex, base.customBgHex ?? null),
      customSurfaceHex: normalizeHexPref(patch.customSurfaceHex, base.customSurfaceHex ?? null),
      highContrast:
        typeof patch.highContrast === "boolean" ? patch.highContrast : base.highContrast,
      reducedMotion:
        typeof patch.reducedMotion === "boolean" ? patch.reducedMotion : base.reducedMotion,
      textScale: normalizeTextScale(patch.textScale, base.textScale ?? 100),
      enhancedFocusRings:
        typeof patch.enhancedFocusRings === "boolean"
          ? patch.enhancedFocusRings
          : base.enhancedFocusRings,
      largerTouchTargets:
        typeof patch.largerTouchTargets === "boolean"
          ? patch.largerTouchTargets
          : base.largerTouchTargets,
      longPressMs: normalizeLongPressMs(patch.longPressMs, base.longPressMs ?? 450),
      screenReaderAnnouncements:
        typeof patch.screenReaderAnnouncements === "boolean"
          ? patch.screenReaderAnnouncements
          : base.screenReaderAnnouncements,
      locale:
        patch.locale && VALID_LOCALES.has(patch.locale)
          ? (patch.locale as SupportedLocale)
          : base.locale,
      monthlyWrappedDm:
        typeof patch.monthlyWrappedDm === "boolean"
          ? patch.monthlyWrappedDm
          : base.monthlyWrappedDm,
    };
  }

  private sanitizeTrackObject(raw: unknown): TrackDTO | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const rec = raw as Record<string, unknown>;
    if (typeof rec.title !== "string" || !rec.title.trim()) return null;
    return {
      encoded: typeof rec.encoded === "string" ? rec.encoded : "",
      identifier: typeof rec.identifier === "string" ? rec.identifier : "",
      title: rec.title,
      author: typeof rec.author === "string" ? rec.author : "Unknown Artist",
      duration:
        typeof rec.duration === "number" && Number.isFinite(rec.duration)
          ? Math.max(0, Math.round(rec.duration))
          : 0,
      uri: typeof rec.uri === "string" ? rec.uri : null,
      artworkUrl: typeof rec.artworkUrl === "string" ? rec.artworkUrl : null,
      sourceName: typeof rec.sourceName === "string" ? rec.sourceName : "youtube",
      isStream: Boolean(rec.isStream),
      ...(typeof rec.isAutoplay === "boolean" ? { isAutoplay: rec.isAutoplay } : {}),
      ...(typeof rec.viewCount === "number" && Number.isFinite(rec.viewCount)
        ? { viewCount: rec.viewCount }
        : {}),
      ...(typeof rec.publishedText === "string" ? { publishedText: rec.publishedText } : {}),
      ...(rec.requester && typeof rec.requester === "object" && !Array.isArray(rec.requester)
        ? { requester: rec.requester as TrackContributorDTO }
        : {}),
      ...(rec.addedBy && typeof rec.addedBy === "object" && !Array.isArray(rec.addedBy)
        ? { addedBy: rec.addedBy as TrackContributorDTO }
        : {}),
      ...(typeof rec.addedAt === "number" && Number.isFinite(rec.addedAt)
        ? { addedAt: Math.round(rec.addedAt) }
        : {}),
    };
  }

  exportFullBackup(opts: {
    appVersion: string;
    includeHistory?: boolean;
    includeCredentials?: boolean;
  }): CadenceBackupBundleDTO {
    const includeHistory = opts.includeHistory !== false;
    const includeCredentials = opts.includeCredentials === true;
    const sysTz = this.getSystemTimezone();

    const guildRows = this.db
      .query<GuildSettingsRow, []>(
        `SELECT guild_id, prefix, default_volume, dj_role_id, access_role_ids_json, admin_role_ids_json,
                stay_247, autoplay, allow_duplicates, pause_on_empty, pause_on_empty_seconds,
                empty_vc_disconnect_minutes, ignore_deafened_listeners, default_play_next,
                related_play_next, max_history, live_lyrics_in_chat, live_lyrics_repost_newest,
                ytm_hide_music_videos, vote_skip_enabled, vote_skip_percent, max_tracks_per_user,
                fair_queue, max_track_duration_minutes, blacklisted_terms_json, request_channel_id,
                timezone, timezone_explicit, monthly_wrapped_enabled, monthly_wrapped_channel_id,
                last_wrapped_month, voice_channel_status_enabled, voice_channel_status_template,
                announce_now_playing, allowed_text_channel_ids_json, allowed_voice_channel_ids_json,
                sponsorblock_enabled, sponsorblock_segments_json, tts_announcements
         FROM guild_settings
         ORDER BY guild_id ASC`
      )
      .all();

    const guildSettings: BackupGuildSettingsRecord[] = guildRows.map((row) => {
      let blacklistedTerms: string[] = [];
      if (row.blacklisted_terms_json) {
        try {
          blacklistedTerms = normalizeBlacklistedTerms(JSON.parse(row.blacklisted_terms_json), []);
        } catch {
          blacklistedTerms = [];
        }
      }
      let sponsorBlockSegments: SponsorBlockSegment[] = [...DEFAULT_SPONSORBLOCK_SEGMENTS];
      if (row.sponsorblock_segments_json) {
        try {
          sponsorBlockSegments = normalizeSponsorBlockSegments(
            JSON.parse(row.sponsorblock_segments_json),
            DEFAULT_SPONSORBLOCK_SEGMENTS
          );
        } catch {
          sponsorBlockSegments = [...DEFAULT_SPONSORBLOCK_SEGMENTS];
        }
      }
      return {
        guildId: row.guild_id,
        prefix: row.prefix || config.botPrefix,
        defaultVolume: Math.max(0, Math.min(100, row.default_volume)),
        djRoleId: row.dj_role_id,
        accessRoleIds: this.parseRoleIdList(row.access_role_ids_json),
        adminRoleIds: this.parseRoleIdList(row.admin_role_ids_json),
        stay247: row.stay_247 === 1,
        autoplay: row.autoplay === 1,
        allowDuplicates: row.allow_duplicates === 1,
        pauseOnEmpty: row.pause_on_empty === undefined ? true : row.pause_on_empty === 1,
        pauseOnEmptySeconds: normalizeEmptyPauseSeconds(row.pause_on_empty_seconds, 0),
        emptyVcDisconnectMinutes: normalizeEmptyDisconnectMinutes(
          row.empty_vc_disconnect_minutes,
          30
        ),
        ignoreDeafenedListeners: row.ignore_deafened_listeners === 1,
        defaultPlayNext: row.default_play_next === 1,
        relatedPlayNext: row.related_play_next === 1,
        maxHistory: normalizeMaxHistory(row.max_history, 500),
        liveLyricsInChat: row.live_lyrics_in_chat === 1,
        liveLyricsRepostNewest:
          row.live_lyrics_repost_newest === undefined ? true : row.live_lyrics_repost_newest === 1,
        ytmHideMusicVideos: row.ytm_hide_music_videos === 1,
        voteSkipEnabled: row.vote_skip_enabled === 1,
        voteSkipPercent: normalizeVoteSkipPercent(row.vote_skip_percent, 50),
        maxTracksPerUser: normalizeMaxTracksPerUser(row.max_tracks_per_user, 0),
        fairQueue: row.fair_queue === 1,
        maxTrackDurationMinutes: normalizeMaxTrackDurationMinutes(
          row.max_track_duration_minutes,
          0
        ),
        blacklistedTerms,
        requestChannelId: row.request_channel_id ?? null,
        timezone:
          row.timezone_explicit === 1
            ? normalizeTimeZone(row.timezone, sysTz)
            : row.timezone && row.timezone !== "UTC"
              ? normalizeTimeZone(row.timezone, sysTz)
              : sysTz,
        timezoneExplicit: row.timezone_explicit === 1,
        monthlyWrappedEnabled: row.monthly_wrapped_enabled === 1,
        monthlyWrappedChannelId: row.monthly_wrapped_channel_id ?? null,
        lastWrappedMonth: row.last_wrapped_month ?? null,
        voiceChannelStatusEnabled:
          row.voice_channel_status_enabled === undefined
            ? true
            : row.voice_channel_status_enabled === 1,
        voiceChannelStatusTemplate: normalizeVoiceStatusTemplate(
          row.voice_channel_status_template,
          DEFAULT_VC_STATUS_TEMPLATE
        ),
        announceNowPlaying:
          row.announce_now_playing === undefined ? true : row.announce_now_playing === 1,
        allowedTextChannelIds: this.parseRoleIdList(row.allowed_text_channel_ids_json),
        allowedVoiceChannelIds: this.parseRoleIdList(row.allowed_voice_channel_ids_json),
        sponsorBlockEnabled: row.sponsorblock_enabled === 1,
        sponsorBlockSegments,
        ttsAnnouncements: row.tts_announcements === 1,
      };
    });

    const playlistRows = this.db
      .query<PlaylistRow, []>(
        `SELECT id, user_id, name, tracks_json, source_url, last_synced_at,
                last_played_at, is_liked, is_pinned, sort_order, created_at, updated_at
         FROM playlists
         ORDER BY user_id ASC, sort_order ASC, created_at ASC`
      )
      .all();

    const playlists: BackupPlaylistRecord[] = playlistRows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      name: row.name,
      tracks: this.safeParseTracks(row.tracks_json),
      sourceUrl: row.source_url ?? null,
      lastSyncedAt: row.last_synced_at ?? null,
      lastPlayedAt: row.last_played_at ?? null,
      isLiked: row.is_liked === 1,
      isPinned: row.is_pinned === 1,
      sortOrder: row.sort_order ?? 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));

    const guildPlaylistRows = this.db
      .query<GuildPlaylistRow, []>(
        `SELECT id, guild_id, name, tracks_json, created_by_id, created_by_name,
                created_by_avatar, last_played_at, created_at, updated_at
         FROM guild_playlists
         ORDER BY guild_id ASC, created_at ASC`
      )
      .all();

    const guildPlaylists: BackupGuildPlaylistRecord[] = guildPlaylistRows.map((row) => ({
      id: row.id,
      guildId: row.guild_id,
      name: row.name,
      tracks: this.safeParseTracks(row.tracks_json),
      createdById: row.created_by_id,
      createdByName: row.created_by_name,
      createdByAvatar: row.created_by_avatar ?? null,
      lastPlayedAt: row.last_played_at ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));

    const pinnedRows = this.db
      .query<PinnedTrackRow & { sort_order?: number }, []>(
        `SELECT user_id, track_id, track_json, pinned_at, sort_order
         FROM pinned_tracks
         ORDER BY user_id ASC, sort_order ASC, pinned_at DESC`
      )
      .all();

    const pinnedTracks: BackupPinnedTrackRecord[] = [];
    for (const row of pinnedRows) {
      try {
        const track = this.sanitizeTrackObject(JSON.parse(row.track_json));
        if (!track) continue;
        pinnedTracks.push({
          userId: row.user_id,
          trackId: row.track_id,
          track,
          pinnedAt: row.pinned_at,
          sortOrder: row.sort_order ?? 0,
        });
      } catch {
        // Ignore corrupted pinned track row
      }
    }

    const prefRows = this.db
      .query<
        {
          user_id: string;
          playlist_sort: string;
          preferences_json: string | null;
          last_wrapped_dm_month: string | null;
          updated_at: number;
        },
        []
      >(
        `SELECT user_id, playlist_sort, preferences_json, last_wrapped_dm_month, updated_at
         FROM user_preferences
         ORDER BY user_id ASC`
      )
      .all();

    const userPreferences: BackupUserPreferencesRecord[] = prefRows.map((row) => {
      let parsed: Partial<UserPreferencesDTO> = {};
      if (row.preferences_json) {
        try {
          const raw = JSON.parse(row.preferences_json);
          if (raw && typeof raw === "object" && !Array.isArray(raw)) {
            parsed = raw as Partial<UserPreferencesDTO>;
          }
        } catch {
          parsed = {};
        }
      }
      const colSort = VALID_PLAYLIST_SORTS.has(row.playlist_sort as PlaylistSortMode)
        ? (row.playlist_sort as PlaylistSortMode)
        : DEFAULT_USER_PREFERENCES.playlistSort;
      return {
        userId: row.user_id,
        playlistSort: colSort,
        preferences: this.normalizePreferencesPatch(
          { ...DEFAULT_USER_PREFERENCES, playlistSort: colSort },
          parsed
        ),
        lastWrappedDmMonth: row.last_wrapped_dm_month ?? null,
        updatedAt: row.updated_at,
      };
    });

    let playHistory: BackupHistoryRecord[] | undefined;
    if (includeHistory) {
      const historyRows = this.db
        .query<HistoryRow, []>(
          `SELECT id, user_id, track_json, played_at, playlist_name, guild_id, requester_name, requester_avatar
           FROM play_history
           ORDER BY played_at ASC, id ASC`
        )
        .all();
      playHistory = [];
      for (const row of historyRows) {
        try {
          const track = this.sanitizeTrackObject(JSON.parse(row.track_json));
          if (!track) continue;
          playHistory.push({
            id: row.id,
            userId: row.user_id,
            track,
            playedAt: row.played_at,
            playlistName: row.playlist_name ?? null,
            guildId: row.guild_id ?? null,
            requesterName: row.requester_name ?? null,
            requesterAvatar: row.requester_avatar ?? null,
          });
        } catch {
          // Ignore corrupted history row
        }
      }
    }

    const storedCfg = this.getAppConfig();
    let appConfig: BackupAppConfigRecord | undefined;
    if (storedCfg) {
      appConfig = {
        dashboardUrl: storedCfg.dashboardUrl,
        botPrefix: storedCfg.botPrefix,
        defaultSearchSource: storedCfg.defaultSearchSource,
        trackStuckTimeoutMs: storedCfg.trackStuckTimeoutMs,
        trackStuckTimeoutCustom: storedCfg.trackStuckTimeoutCustom,
        systemTimezone: storedCfg.systemTimezone,
        ownerOnlyInvites: storedCfg.ownerOnlyInvites,
        ownerUserId: storedCfg.ownerUserId,
        setupCompleted: storedCfg.setupCompleted,
        updatedAt: storedCfg.updatedAt,
      };
      if (includeCredentials) {
        if (storedCfg.discordToken) appConfig.discordToken = storedCfg.discordToken;
        if (storedCfg.discordClientId) appConfig.discordClientId = storedCfg.discordClientId;
        if (storedCfg.discordClientSecret) {
          appConfig.discordClientSecret = storedCfg.discordClientSecret;
        }
      }
    }

    return {
      format: "cadence-backup",
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      appVersion: opts.appVersion,
      includesCredentials: includeCredentials && Boolean(appConfig?.discordToken || appConfig?.discordClientId || appConfig?.discordClientSecret),
      includesHistory: includeHistory,
      data: {
        guildSettings,
        playlists,
        guildPlaylists,
        pinnedTracks,
        userPreferences,
        ...(includeHistory && playHistory ? { playHistory } : {}),
        ...(appConfig ? { appConfig } : {}),
      },
    };
  }

  importFullBackup(
    bundle: CadenceBackupBundleDTO,
    opts?: {
      mode?: "merge" | "replace";
      includeCredentials?: boolean;
      includeHistory?: boolean;
      skipSetupCompleted?: boolean;
    }
  ): BackupImportResultDTO {
    const mode: "merge" | "replace" = opts?.mode === "replace" ? "replace" : "merge";
    const includeCredentials = opts?.includeCredentials === true;
    const includeHistory = opts?.includeHistory !== false;
    const skipSetupCompleted = opts?.skipSetupCompleted === true;

    const imported = {
      guildSettings: 0,
      playlists: 0,
      guildPlaylists: 0,
      pinnedTracks: 0,
      userPreferences: 0,
      playHistory: 0,
      hasAppConfig: false,
      hasCredentials: false,
    };

    let prefill: BackupImportPrefillDTO | undefined;

    const tx = this.db.transaction(() => {
      if (mode === "replace") {
        // NEVER clear or touch sessions table
        if (Array.isArray(bundle.data.guildSettings)) {
          this.db.exec(`DELETE FROM guild_settings`);
        }
        if (Array.isArray(bundle.data.playlists)) {
          this.db.exec(`DELETE FROM playlists`);
        }
        if (Array.isArray(bundle.data.guildPlaylists)) {
          this.db.exec(`DELETE FROM guild_playlists`);
        }
        if (Array.isArray(bundle.data.pinnedTracks)) {
          this.db.exec(`DELETE FROM pinned_tracks`);
        }
        if (Array.isArray(bundle.data.userPreferences)) {
          this.db.exec(`DELETE FROM user_preferences`);
        }
        if (includeHistory && Array.isArray(bundle.data.playHistory)) {
          this.db.exec(`DELETE FROM play_history`);
        }
      }

      const sanitizeIdList = (list: unknown): string[] =>
        Array.isArray(list)
          ? Array.from(
              new Set(
                list
                  .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
                  .map((id) => id.trim())
              )
            ).slice(0, 25)
          : [];

      // 1. appConfig (import before guildSettings so system timezone defaults match)
      const rawAppCfg = bundle.data.appConfig;
      if (rawAppCfg && typeof rawAppCfg === "object") {
        const existingCfg = this.getAppConfig();
        const nextDashboardUrl =
          typeof rawAppCfg.dashboardUrl === "string" &&
          (rawAppCfg.dashboardUrl.trim() === "" || /^https?:\/\/\S+$/i.test(rawAppCfg.dashboardUrl.trim()))
            ? rawAppCfg.dashboardUrl.trim().replace(/\/+$/, "")
            : existingCfg?.dashboardUrl ?? "";
        const nextBotPrefix =
          typeof rawAppCfg.botPrefix === "string" && rawAppCfg.botPrefix.trim().length > 0
            ? rawAppCfg.botPrefix.trim().slice(0, 5)
            : existingCfg?.botPrefix || "?";
        const nextDefaultSearchSource: SearchSource =
          rawAppCfg.defaultSearchSource && VALID_SEARCH_SOURCES.has(rawAppCfg.defaultSearchSource)
            ? rawAppCfg.defaultSearchSource
            : existingCfg?.defaultSearchSource || "ytmsearch";
        const nextTrackStuckTimeoutMs = normalizeTrackStuckTimeoutMs(
          rawAppCfg.trackStuckTimeoutMs,
          existingCfg?.trackStuckTimeoutMs ?? config.trackStuckTimeoutMs
        );
        const nextTrackStuckTimeoutCustom =
          typeof rawAppCfg.trackStuckTimeoutCustom === "boolean"
            ? rawAppCfg.trackStuckTimeoutCustom
            : existingCfg?.trackStuckTimeoutCustom ?? false;
        const nextSystemTimezone =
          typeof rawAppCfg.systemTimezone === "string" && isValidTimeZone(rawAppCfg.systemTimezone.trim())
            ? normalizeTimeZone(rawAppCfg.systemTimezone.trim(), "UTC")
            : existingCfg?.systemTimezone ?? "UTC";
        const nextOwnerOnlyInvites =
          typeof rawAppCfg.ownerOnlyInvites === "boolean"
            ? rawAppCfg.ownerOnlyInvites
            : existingCfg?.ownerOnlyInvites ?? false;
        const nextOwnerUserId =
          rawAppCfg.ownerUserId === null
            ? null
            : typeof rawAppCfg.ownerUserId === "string" && rawAppCfg.ownerUserId.trim()
              ? rawAppCfg.ownerUserId.trim()
              : existingCfg?.ownerUserId ?? null;

        let nextDiscordToken = existingCfg?.discordToken ?? "";
        let nextDiscordClientId = existingCfg?.discordClientId ?? "";
        let nextDiscordClientSecret = existingCfg?.discordClientSecret ?? "";
        let restoredAnyCredential = false;

        if (includeCredentials) {
          if (typeof rawAppCfg.discordToken === "string" && rawAppCfg.discordToken.trim()) {
            nextDiscordToken = rawAppCfg.discordToken.trim();
            restoredAnyCredential = true;
          }
          if (typeof rawAppCfg.discordClientId === "string" && rawAppCfg.discordClientId.trim()) {
            nextDiscordClientId = rawAppCfg.discordClientId.trim();
            restoredAnyCredential = true;
          }
          if (
            typeof rawAppCfg.discordClientSecret === "string" &&
            rawAppCfg.discordClientSecret.trim()
          ) {
            nextDiscordClientSecret = rawAppCfg.discordClientSecret.trim();
            restoredAnyCredential = true;
          }
        }

        const nextSetupCompleted = skipSetupCompleted
          ? Boolean(existingCfg?.setupCompleted)
          : Boolean(existingCfg?.setupCompleted || rawAppCfg.setupCompleted);

        this.saveAppConfig({
          discordToken: nextDiscordToken,
          discordClientId: nextDiscordClientId,
          discordClientSecret: nextDiscordClientSecret,
          dashboardUrl: nextDashboardUrl,
          botPrefix: nextBotPrefix,
          defaultSearchSource: nextDefaultSearchSource,
          trackStuckTimeoutMs: nextTrackStuckTimeoutMs,
          trackStuckTimeoutCustom: nextTrackStuckTimeoutCustom,
          systemTimezone: nextSystemTimezone,
          ownerOnlyInvites: nextOwnerOnlyInvites,
          ownerUserId: nextOwnerUserId,
          setupCompleted: nextSetupCompleted,
        });

        imported.hasAppConfig = true;
        imported.hasCredentials = restoredAnyCredential;

        prefill = {};
        if (nextDashboardUrl) prefill.dashboardUrl = nextDashboardUrl;
        if (nextBotPrefix) prefill.botPrefix = nextBotPrefix;
        if (nextDefaultSearchSource) prefill.defaultSearchSource = nextDefaultSearchSource;
        if (includeCredentials && restoredAnyCredential) {
          if (typeof rawAppCfg.discordClientId === "string" && rawAppCfg.discordClientId.trim()) {
            prefill.clientId = rawAppCfg.discordClientId.trim();
          }
          if (
            typeof rawAppCfg.discordClientSecret === "string" &&
            rawAppCfg.discordClientSecret.trim()
          ) {
            prefill.clientSecret = rawAppCfg.discordClientSecret.trim();
          }
          if (typeof rawAppCfg.discordToken === "string" && rawAppCfg.discordToken.trim()) {
            prefill.botToken = rawAppCfg.discordToken.trim();
          }
        }
      }

      // 2. guildSettings
      if (Array.isArray(bundle.data.guildSettings)) {
        const upsertGuild = this.db.query(
          `INSERT INTO guild_settings (
             guild_id, prefix, default_volume, dj_role_id, access_role_ids_json, admin_role_ids_json,
             stay_247, autoplay, allow_duplicates, pause_on_empty, pause_on_empty_seconds,
             empty_vc_disconnect_minutes, ignore_deafened_listeners, default_play_next,
             related_play_next, max_history, live_lyrics_in_chat, live_lyrics_repost_newest,
             ytm_hide_music_videos, vote_skip_enabled, vote_skip_percent, max_tracks_per_user,
             fair_queue, max_track_duration_minutes, blacklisted_terms_json, request_channel_id,
             timezone, timezone_explicit, monthly_wrapped_enabled, monthly_wrapped_channel_id,
             last_wrapped_month, voice_channel_status_enabled, voice_channel_status_template,
             announce_now_playing, allowed_text_channel_ids_json, allowed_voice_channel_ids_json,
             sponsorblock_enabled, sponsorblock_segments_json, tts_announcements
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(guild_id) DO UPDATE SET
             prefix = excluded.prefix,
             default_volume = excluded.default_volume,
             dj_role_id = excluded.dj_role_id,
             access_role_ids_json = excluded.access_role_ids_json,
             admin_role_ids_json = excluded.admin_role_ids_json,
             stay_247 = excluded.stay_247,
             autoplay = excluded.autoplay,
             allow_duplicates = excluded.allow_duplicates,
             pause_on_empty = excluded.pause_on_empty,
             pause_on_empty_seconds = excluded.pause_on_empty_seconds,
             empty_vc_disconnect_minutes = excluded.empty_vc_disconnect_minutes,
             ignore_deafened_listeners = excluded.ignore_deafened_listeners,
             default_play_next = excluded.default_play_next,
             related_play_next = excluded.related_play_next,
             max_history = excluded.max_history,
             live_lyrics_in_chat = excluded.live_lyrics_in_chat,
             live_lyrics_repost_newest = excluded.live_lyrics_repost_newest,
             ytm_hide_music_videos = excluded.ytm_hide_music_videos,
             vote_skip_enabled = excluded.vote_skip_enabled,
             vote_skip_percent = excluded.vote_skip_percent,
             max_tracks_per_user = excluded.max_tracks_per_user,
             fair_queue = excluded.fair_queue,
             max_track_duration_minutes = excluded.max_track_duration_minutes,
             blacklisted_terms_json = excluded.blacklisted_terms_json,
             request_channel_id = excluded.request_channel_id,
             timezone = excluded.timezone,
             timezone_explicit = excluded.timezone_explicit,
             monthly_wrapped_enabled = excluded.monthly_wrapped_enabled,
             monthly_wrapped_channel_id = excluded.monthly_wrapped_channel_id,
             last_wrapped_month = excluded.last_wrapped_month,
             voice_channel_status_enabled = excluded.voice_channel_status_enabled,
             voice_channel_status_template = excluded.voice_channel_status_template,
             announce_now_playing = excluded.announce_now_playing,
             allowed_text_channel_ids_json = excluded.allowed_text_channel_ids_json,
             allowed_voice_channel_ids_json = excluded.allowed_voice_channel_ids_json,
             sponsorblock_enabled = excluded.sponsorblock_enabled,
             sponsorblock_segments_json = excluded.sponsorblock_segments_json,
             tts_announcements = excluded.tts_announcements`
        );

        for (const rec of bundle.data.guildSettings) {
          if (!rec || typeof rec !== "object") continue;
          const guildId = typeof rec.guildId === "string" ? rec.guildId.trim() : "";
          if (!guildId) continue;

          const rawTz = typeof rec.timezone === "string" ? rec.timezone.trim() : "";
          const validTz = rawTz && isValidTimeZone(rawTz) ? normalizeTimeZone(rawTz, "UTC") : "";
          const tzExplicit =
            typeof rec.timezoneExplicit === "boolean"
              ? rec.timezoneExplicit && Boolean(validTz)
              : Boolean(validTz && validTz !== "UTC");

          upsertGuild.run(
            guildId,
            typeof rec.prefix === "string" && rec.prefix.trim().length > 0
              ? rec.prefix.trim().slice(0, 5)
              : config.botPrefix,
            typeof rec.defaultVolume === "number" && Number.isFinite(rec.defaultVolume)
              ? Math.max(0, Math.min(100, Math.round(rec.defaultVolume)))
              : 100,
            typeof rec.djRoleId === "string" && rec.djRoleId.trim() ? rec.djRoleId.trim() : null,
            JSON.stringify(sanitizeIdList(rec.accessRoleIds)),
            JSON.stringify(sanitizeIdList(rec.adminRoleIds)),
            rec.stay247 ? 1 : 0,
            rec.autoplay ? 1 : 0,
            rec.allowDuplicates === false ? 0 : 1,
            rec.pauseOnEmpty === false ? 0 : 1,
            normalizeEmptyPauseSeconds(rec.pauseOnEmptySeconds, 0),
            normalizeEmptyDisconnectMinutes(rec.emptyVcDisconnectMinutes, 30),
            rec.ignoreDeafenedListeners ? 1 : 0,
            rec.defaultPlayNext ? 1 : 0,
            rec.relatedPlayNext ? 1 : 0,
            normalizeMaxHistory(rec.maxHistory, 500),
            rec.liveLyricsInChat ? 1 : 0,
            rec.liveLyricsRepostNewest === false ? 0 : 1,
            rec.ytmHideMusicVideos ? 1 : 0,
            rec.voteSkipEnabled ? 1 : 0,
            normalizeVoteSkipPercent(rec.voteSkipPercent, 50),
            normalizeMaxTracksPerUser(rec.maxTracksPerUser, 0),
            rec.fairQueue ? 1 : 0,
            normalizeMaxTrackDurationMinutes(rec.maxTrackDurationMinutes, 0),
            JSON.stringify(normalizeBlacklistedTerms(rec.blacklistedTerms, [])),
            typeof rec.requestChannelId === "string" && rec.requestChannelId.trim()
              ? rec.requestChannelId.trim()
              : null,
            tzExplicit ? validTz : validTz || "UTC",
            tzExplicit ? 1 : 0,
            rec.monthlyWrappedEnabled ? 1 : 0,
            typeof rec.monthlyWrappedChannelId === "string" && rec.monthlyWrappedChannelId.trim()
              ? rec.monthlyWrappedChannelId.trim()
              : null,
            typeof rec.lastWrappedMonth === "string" && rec.lastWrappedMonth.trim()
              ? rec.lastWrappedMonth.trim()
              : null,
            rec.voiceChannelStatusEnabled === false ? 0 : 1,
            normalizeVoiceStatusTemplate(rec.voiceChannelStatusTemplate, DEFAULT_VC_STATUS_TEMPLATE),
            rec.announceNowPlaying === false ? 0 : 1,
            JSON.stringify(sanitizeIdList(rec.allowedTextChannelIds)),
            JSON.stringify(sanitizeIdList(rec.allowedVoiceChannelIds)),
            rec.sponsorBlockEnabled ? 1 : 0,
            JSON.stringify(
              normalizeSponsorBlockSegments(rec.sponsorBlockSegments, DEFAULT_SPONSORBLOCK_SEGMENTS)
            ),
            rec.ttsAnnouncements ? 1 : 0
          );
          imported.guildSettings += 1;
        }
      }

      // 3. playlists
      if (Array.isArray(bundle.data.playlists)) {
        const deleteOtherLiked = this.db.query(
          `DELETE FROM playlists WHERE user_id = ? AND is_liked = 1 AND id != ?`
        );
        const upsertPlaylist = this.db.query(
          `INSERT INTO playlists (
             id, user_id, name, tracks_json, source_url, last_synced_at,
             last_played_at, is_liked, is_pinned, sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             user_id = excluded.user_id,
             name = excluded.name,
             tracks_json = excluded.tracks_json,
             source_url = excluded.source_url,
             last_synced_at = excluded.last_synced_at,
             last_played_at = excluded.last_played_at,
             is_liked = excluded.is_liked,
             is_pinned = excluded.is_pinned,
             sort_order = excluded.sort_order,
             created_at = excluded.created_at,
             updated_at = excluded.updated_at`
        );

        const now = Date.now();
        for (const rec of bundle.data.playlists) {
          if (!rec || typeof rec !== "object") continue;
          const id = typeof rec.id === "string" ? rec.id.trim() : "";
          const userId = typeof rec.userId === "string" ? rec.userId.trim() : "";
          const name = typeof rec.name === "string" ? rec.name.trim().slice(0, 60) : "";
          if (!id || !userId || !name) continue;

          const tracks: TrackDTO[] = [];
          if (Array.isArray(rec.tracks)) {
            for (const t of rec.tracks) {
              const clean = this.sanitizeTrackObject(t);
              if (clean && !clean.isStream) tracks.push(clean);
              if (tracks.length >= 500) break;
            }
          }

          const isLiked = Boolean(rec.isLiked);
          if (isLiked) {
            deleteOtherLiked.run(userId, id);
          }

          const createdAt =
            typeof rec.createdAt === "number" && Number.isFinite(rec.createdAt)
              ? Math.round(rec.createdAt)
              : now;
          const updatedAt =
            typeof rec.updatedAt === "number" && Number.isFinite(rec.updatedAt)
              ? Math.round(rec.updatedAt)
              : createdAt;

          upsertPlaylist.run(
            id,
            userId,
            name,
            JSON.stringify(tracks),
            typeof rec.sourceUrl === "string" && rec.sourceUrl.trim() ? rec.sourceUrl.trim() : null,
            typeof rec.lastSyncedAt === "number" && Number.isFinite(rec.lastSyncedAt)
              ? Math.round(rec.lastSyncedAt)
              : null,
            typeof rec.lastPlayedAt === "number" && Number.isFinite(rec.lastPlayedAt)
              ? Math.round(rec.lastPlayedAt)
              : null,
            isLiked ? 1 : 0,
            rec.isPinned || isLiked ? 1 : 0,
            typeof rec.sortOrder === "number" && Number.isFinite(rec.sortOrder)
              ? Math.round(rec.sortOrder)
              : 0,
            createdAt,
            updatedAt
          );
          imported.playlists += 1;
        }
      }

      // 4. guildPlaylists
      if (Array.isArray(bundle.data.guildPlaylists)) {
        const upsertGuildPlaylist = this.db.query(
          `INSERT INTO guild_playlists (
             id, guild_id, name, tracks_json, created_by_id, created_by_name,
             created_by_avatar, last_played_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             guild_id = excluded.guild_id,
             name = excluded.name,
             tracks_json = excluded.tracks_json,
             created_by_id = excluded.created_by_id,
             created_by_name = excluded.created_by_name,
             created_by_avatar = excluded.created_by_avatar,
             last_played_at = excluded.last_played_at,
             created_at = excluded.created_at,
             updated_at = excluded.updated_at`
        );

        const now = Date.now();
        for (const rec of bundle.data.guildPlaylists) {
          if (!rec || typeof rec !== "object") continue;
          const id = typeof rec.id === "string" ? rec.id.trim() : "";
          const guildId = typeof rec.guildId === "string" ? rec.guildId.trim() : "";
          const name = typeof rec.name === "string" ? rec.name.trim().slice(0, 64) : "";
          const createdById = typeof rec.createdById === "string" ? rec.createdById.trim() : "";
          if (!id || !guildId || !name || !createdById) continue;

          const tracks: TrackDTO[] = [];
          if (Array.isArray(rec.tracks)) {
            for (const t of rec.tracks) {
              const clean = this.sanitizeTrackObject(t);
              if (clean && !clean.isStream) tracks.push(clean);
            }
          }

          const createdAt =
            typeof rec.createdAt === "number" && Number.isFinite(rec.createdAt)
              ? Math.round(rec.createdAt)
              : now;
          const updatedAt =
            typeof rec.updatedAt === "number" && Number.isFinite(rec.updatedAt)
              ? Math.round(rec.updatedAt)
              : createdAt;

          upsertGuildPlaylist.run(
            id,
            guildId,
            name,
            JSON.stringify(tracks),
            createdById,
            typeof rec.createdByName === "string" && rec.createdByName.trim()
              ? rec.createdByName.trim()
              : "Unknown",
            typeof rec.createdByAvatar === "string" ? rec.createdByAvatar : null,
            typeof rec.lastPlayedAt === "number" && Number.isFinite(rec.lastPlayedAt)
              ? Math.round(rec.lastPlayedAt)
              : null,
            createdAt,
            updatedAt
          );
          imported.guildPlaylists += 1;
        }
      }

      // 5. pinnedTracks
      if (Array.isArray(bundle.data.pinnedTracks)) {
        const upsertPinned = this.db.query(
          `INSERT INTO pinned_tracks (user_id, track_id, track_json, pinned_at, sort_order)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id, track_id) DO UPDATE SET
             track_json = excluded.track_json,
             pinned_at = excluded.pinned_at,
             sort_order = excluded.sort_order`
        );

        const now = Date.now();
        for (const rec of bundle.data.pinnedTracks) {
          if (!rec || typeof rec !== "object") continue;
          const userId = typeof rec.userId === "string" ? rec.userId.trim() : "";
          const trackId = typeof rec.trackId === "string" ? rec.trackId.trim() : "";
          const track = this.sanitizeTrackObject(rec.track);
          if (!userId || !trackId || !track || track.isStream) continue;

          upsertPinned.run(
            userId,
            trackId,
            JSON.stringify(track),
            typeof rec.pinnedAt === "number" && Number.isFinite(rec.pinnedAt)
              ? Math.round(rec.pinnedAt)
              : now,
            typeof rec.sortOrder === "number" && Number.isFinite(rec.sortOrder)
              ? Math.round(rec.sortOrder)
              : 0
          );
          imported.pinnedTracks += 1;
        }
      }

      // 6. userPreferences
      if (Array.isArray(bundle.data.userPreferences)) {
        const selectExistingPref = this.db.query<
          { playlist_sort: string; preferences_json: string | null; last_wrapped_dm_month: string | null },
          [string]
        >(
          `SELECT playlist_sort, preferences_json, last_wrapped_dm_month
           FROM user_preferences WHERE user_id = ?`
        );
        const upsertPref = this.db.query(
          `INSERT INTO user_preferences (user_id, playlist_sort, preferences_json, last_wrapped_dm_month, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             playlist_sort = excluded.playlist_sort,
             preferences_json = excluded.preferences_json,
             last_wrapped_dm_month = excluded.last_wrapped_dm_month,
             updated_at = excluded.updated_at`
        );

        const now = Date.now();
        for (const rec of bundle.data.userPreferences) {
          if (!rec || typeof rec !== "object") continue;
          const userId = typeof rec.userId === "string" ? rec.userId.trim() : "";
          if (!userId) continue;

          let base: UserPreferencesDTO = { ...DEFAULT_USER_PREFERENCES };
          let existingLastDm: string | null = null;
          if (mode === "merge") {
            const existingRow = selectExistingPref.get(userId);
            if (existingRow) {
              existingLastDm = existingRow.last_wrapped_dm_month ?? null;
              if (existingRow.preferences_json) {
                try {
                  const parsed = JSON.parse(existingRow.preferences_json);
                  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                    base = this.normalizePreferencesPatch(base, parsed as Partial<UserPreferencesDTO>);
                  }
                } catch {
                  // Ignore malformed existing JSON
                }
              }
            }
          }

          const incomingPatch: Partial<UserPreferencesDTO> =
            rec.preferences && typeof rec.preferences === "object" && !Array.isArray(rec.preferences)
              ? { ...rec.preferences }
              : {};
          if (!incomingPatch.playlistSort && rec.playlistSort && VALID_PLAYLIST_SORTS.has(rec.playlistSort)) {
            incomingPatch.playlistSort = rec.playlistSort;
          }

          const normalized = this.normalizePreferencesPatch(base, incomingPatch);
          const lastDmMonth =
            typeof rec.lastWrappedDmMonth === "string" && rec.lastWrappedDmMonth.trim()
              ? rec.lastWrappedDmMonth.trim()
              : existingLastDm;
          const updatedAt =
            typeof rec.updatedAt === "number" && Number.isFinite(rec.updatedAt)
              ? Math.round(rec.updatedAt)
              : now;

          upsertPref.run(userId, normalized.playlistSort, JSON.stringify(normalized), lastDmMonth, updatedAt);
          imported.userPreferences += 1;
        }
      }

      // 7. playHistory
      if (includeHistory && Array.isArray(bundle.data.playHistory)) {
        const findDup = this.db.query<{ id: number }, [string, number, string]>(
          `SELECT id FROM play_history WHERE user_id = ? AND played_at = ? AND track_json = ? LIMIT 1`
        );
        const insertHistory = this.db.query(
          `INSERT INTO play_history (user_id, track_json, played_at, playlist_name, guild_id, requester_name, requester_avatar)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        );

        for (const rec of bundle.data.playHistory) {
          if (!rec || typeof rec !== "object") continue;
          const userId = typeof rec.userId === "string" ? rec.userId.trim() : "";
          const track = this.sanitizeTrackObject(rec.track);
          if (!userId || !track) continue;

          const playedAt =
            typeof rec.playedAt === "number" && Number.isFinite(rec.playedAt)
              ? Math.round(rec.playedAt)
              : Date.now();
          const trackJson = JSON.stringify(track);

          if (mode === "merge") {
            const dup = findDup.get(userId, playedAt, trackJson);
            if (dup) continue;
          }

          insertHistory.run(
            userId,
            trackJson,
            playedAt,
            typeof rec.playlistName === "string" && rec.playlistName.trim()
              ? rec.playlistName.trim()
              : null,
            typeof rec.guildId === "string" && rec.guildId.trim() ? rec.guildId.trim() : null,
            typeof rec.requesterName === "string" && rec.requesterName.trim()
              ? rec.requesterName.trim()
              : null,
            typeof rec.requesterAvatar === "string" ? rec.requesterAvatar : null
          );
          imported.playHistory += 1;
        }
      }
    });

    tx();
    this.guildSettingsCache.clear();
    this.userPreferencesCache.clear();

    return {
      mode,
      imported,
      ...(prefill ? { prefill } : {}),
    };
  }

  close(): void {
    this.guildSettingsCache.clear();
    this.userPreferencesCache.clear();
    this.db.close();
  }

  private safeParseTracks(raw: string): TrackDTO[] {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as TrackDTO[]) : [];
    } catch {
      return [];
    }
  }
}
