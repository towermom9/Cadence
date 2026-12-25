import type { UpdateStatusDTO } from "./update";
export type { UpdateStatusDTO } from "./update";

export type SearchSource = "auto" | "ytsearch" | "ytmsearch" | "spsearch" | "dzsearch" | "scsearch";

export type RepeatModeType = "off" | "track" | "queue";

export type AutoplayMood =
  | "all"
  | "familiar"
  | "discover"
  | "popular"
  | "deep_cuts"
  | "chill"
  | "upbeat";

export type PlaylistSortMode =
  | "recent_activity"
  | "recently_saved"
  | "recently_played"
  | "recent_sync"
  | "manual"
  | "alphabetical";

export type ThemeAccentId =
  | "red"
  | "rose"
  | "violet"
  | "indigo"
  | "blue"
  | "cyan"
  | "emerald"
  | "amber"
  | "monochrome";

export type BackgroundMode = "amoled" | "dark" | "elevated";

export type SupportedLocale = "auto" | "en" | "es" | "ja" | "id" | "de" | "fr";

export type AutoplayClickBehavior =
  | "play_now_here"
  | "play_now_end"
  | "queue_next"
  | "queue_end";

export interface UserPreferencesDTO {
  playlistSort: PlaylistSortMode;
  themeAccent: ThemeAccentId;
  backgroundMode: BackgroundMode;
  ambienceMode: boolean;
  artworkSeekButtons: boolean;
  artworkSeekSeconds: number;
  lyricsAutoScroll: boolean;
  autoplayClickBehavior: AutoplayClickBehavior;
  defaultSearchSource: SearchSource;
  pauseOnEmpty: boolean;
  pauseOnEmptySeconds: number;
  customAccentHex?: string | null;
  customBgHex?: string | null;
  customSurfaceHex?: string | null;
  highContrast?: boolean;
  reducedMotion?: boolean;
  textScale?: number;
  enhancedFocusRings?: boolean;
  largerTouchTargets?: boolean;
  longPressMs?: number;
  screenReaderAnnouncements?: boolean;
  locale?: SupportedLocale;
  monthlyWrappedDm?: boolean;
}

export type SponsorBlockSegment =
  | "sponsor"
  | "selfpromo"
  | "interaction"
  | "intro"
  | "outro"
  | "preview"
  | "music_offtopic"
  | "filler";

export type AudioOutputMode = "stereo" | "mono" | "left" | "right";

export interface EqualizerBandDTO {
  band: number;
  gain: number;
}

export interface TrackChapterDTO {
  name: string;
  start: number;
  end: number;
  duration: number;
}

export type VoteActionType = "skip" | "pause" | "stop" | "loop";

export interface RadioStationDTO {
  id: string;
  name: string;
  genre: string;
  description: string;
  streamUrl: string;
  homepage?: string;
}

export interface WhoKnowsEntryDTO {
  userId: string;
  username: string;
  avatarUrl: string | null;
  plays: number;
  durationMs: number;
}

export interface WhoKnowsDTO {
  guildId: string;
  artist: string;
  totalPlays: number;
  crownUserId: string | null;
  topTrackTitle: string | null;
  entries: WhoKnowsEntryDTO[];
}

export interface ServerLeaderboardDTO {
  guildId: string;
  period: WrappedPeriod;
  totalPlays: number;
  totalDurationMs: number;
  topListeners: WhoKnowsEntryDTO[];
  topArtists: { name: string; plays: number }[];
  topTracks: { title: string; author: string; plays: number }[];
}

export type FilterPreset =
  | "none"
  | "bassboost"
  | "bassboost_low"
  | "bassboost_high"
  | "better_music"
  | "rock"
  | "pop"
  | "electronic"
  | "classic"
  | "gaming"
  | "full_sound"
  | "nightcore"
  | "vaporwave"
  | "8d"
  | "karaoke"
  | "lowpass"
  | "tremolo"
  | "vibrato"
  | "normalize"
  | "echo";

export interface TrackContributorDTO {
  id: string;
  username: string;
  avatarUrl: string | null;
}

export interface TrackDTO {
  encoded: string;
  identifier: string;
  title: string;
  author: string;
  duration: number;
  uri: string | null;
  artworkUrl: string | null;
  sourceName: string;
  isStream: boolean;
  isAutoplay?: boolean;
  viewCount?: number;
  publishedText?: string;
  requester?: TrackContributorDTO;
  addedBy?: TrackContributorDTO;
  addedAt?: number;
}

export type SleepTimerMode = "duration" | "end_of_track";
export type SleepTimerAction = "pause" | "disconnect";

export interface SleepTimerDTO {
  mode: SleepTimerMode;
  action: SleepTimerAction;
  endsAt: number | null;
  setBy?: string | null;
}

export interface ListenerDTO {
  id: string;
  username: string;
  avatarUrl: string | null;
  deafened?: boolean;
}

export interface VoteSkipStateDTO {
  enabled: boolean;
  active: boolean;
  voters: string[];
  required: number;
  thresholdPercent: number;
}

export interface PlayerStateDTO {
  guildId: string;
  guildName: string;
  queueName: string | null;
  voiceChannelId: string | null;
  voiceChannelName: string | null;
  connected: boolean;
  playing: boolean;
  paused: boolean;
  autoPausedEmptyVc?: boolean;
  emptyVcPauseAt?: number | null;
  position: number;
  volume: number;
  repeatMode: RepeatModeType;
  autoplay: boolean;
  autoplayMood: AutoplayMood;
  activeFilter: FilterPreset;
  activeFilters?: FilterPreset[];
  eqBands?: EqualizerBandDTO[];
  audioOutput?: AudioOutputMode;
  currentChapter?: TrackChapterDTO | null;
  chapters?: TrackChapterDTO[];
  sponsorBlockEnabled?: boolean;
  sleepTimer?: SleepTimerDTO | null;
  voteSkip?: VoteSkipStateDTO | null;
  hasSavedSession?: boolean;
  savedSessionCount?: number;
  current: TrackDTO | null;
  queue: TrackDTO[];
  previous: TrackDTO[];
  listeners: ListenerDTO[];
  isPrivileged: boolean;
  updatedAt: number;
}

export type AccessTier =
  | "bot_owner"
  | "server_owner"
  | "admin"
  | "dj"
  | "user"
  | "none";

export interface GuildSummaryDTO {
  id: string;
  name: string;
  iconUrl: string | null;
  botPresent: boolean;
  canManage: boolean;
  isOwner?: boolean;
  hasAccess?: boolean;
  accessTier?: AccessTier;
  inVoice: boolean;
  hasActivePlayer: boolean;
  memberCount?: number;
}

export interface GuildSettingsDTO {
  guildId: string;
  prefix: string;
  defaultVolume: number;
  djRoleId: string | null;
  accessRoleIds?: string[];
  adminRoleIds?: string[];
  stay247: boolean;
  autoplay: boolean;
  allowDuplicates: boolean;
  pauseOnEmpty: boolean;
  pauseOnEmptySeconds: number;
  emptyVcDisconnectMinutes: number;
  ignoreDeafenedListeners: boolean;
  defaultPlayNext: boolean;
  relatedPlayNext: boolean;
  maxHistory: number;
  liveLyricsInChat: boolean;
  liveLyricsRepostNewest: boolean;
  ytmHideMusicVideos: boolean;
  voteSkipEnabled: boolean;
  voteSkipPercent: number;
  maxTracksPerUser: number;
  fairQueue: boolean;
  maxTrackDurationMinutes: number;
  blacklistedTerms: string[];
  requestChannelId: string | null;
  timezone: string;
  monthlyWrappedEnabled: boolean;
  monthlyWrappedChannelId: string | null;
  voiceChannelStatusEnabled: boolean;
  voiceChannelStatusTemplate: string;
  announceNowPlaying: boolean;
  allowedTextChannelIds: string[];
  allowedVoiceChannelIds: string[];
  sponsorBlockEnabled: boolean;
  sponsorBlockSegments: SponsorBlockSegment[];
  ttsAnnouncements: boolean;
  roles?: { id: string; name: string }[];
  textChannels?: { id: string; name: string }[];
  voiceChannels?: { id: string; name: string }[];
}

export interface BackupGuildSettingsRecord
  extends Omit<GuildSettingsDTO, "roles" | "textChannels" | "voiceChannels"> {
  timezoneExplicit?: boolean;
  lastWrappedMonth?: string | null;
}

export interface BackupPlaylistRecord {
  id: string;
  userId: string;
  name: string;
  tracks: TrackDTO[];
  sourceUrl?: string | null;
  lastSyncedAt?: number | null;
  lastPlayedAt?: number | null;
  isLiked?: boolean;
  isPinned?: boolean;
  sortOrder?: number;
  createdAt: number;
  updatedAt: number;
}

export interface BackupGuildPlaylistRecord {
  id: string;
  guildId: string;
  name: string;
  tracks: TrackDTO[];
  createdById: string;
  createdByName: string;
  createdByAvatar?: string | null;
  lastPlayedAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface BackupPinnedTrackRecord {
  userId: string;
  trackId: string;
  track: TrackDTO;
  pinnedAt: number;
  sortOrder?: number;
}

export interface BackupUserPreferencesRecord {
  userId: string;
  playlistSort?: PlaylistSortMode;
  preferences: Partial<UserPreferencesDTO>;
  lastWrappedDmMonth?: string | null;
  updatedAt?: number;
}

export interface BackupHistoryRecord {
  id?: number;
  userId: string;
  track: TrackDTO;
  playedAt: number;
  playlistName?: string | null;
  guildId?: string | null;
  requesterName?: string | null;
  requesterAvatar?: string | null;
}

export interface BackupAppConfigRecord {
  dashboardUrl?: string;
  botPrefix?: string;
  defaultSearchSource?: SearchSource;
  trackStuckTimeoutMs?: number;
  trackStuckTimeoutCustom?: boolean;
  systemTimezone?: string;
  ownerOnlyInvites?: boolean;
  ownerUserId?: string | null;
  setupCompleted?: boolean;
  updatedAt?: number;
  discordToken?: string;
  discordClientId?: string;
  discordClientSecret?: string;
}

export interface CadenceBackupBundleDTO {
  format: "cadence-backup";
  schemaVersion: 1;
  exportedAt: string;
  appVersion: string;
  includesCredentials: boolean;
  includesHistory: boolean;
  data: {
    guildSettings?: BackupGuildSettingsRecord[];
    playlists?: BackupPlaylistRecord[];
    guildPlaylists?: BackupGuildPlaylistRecord[];
    pinnedTracks?: BackupPinnedTrackRecord[];
    userPreferences?: BackupUserPreferencesRecord[];
    playHistory?: BackupHistoryRecord[];
    appConfig?: BackupAppConfigRecord;
  };
}

export interface CadenceSettingsExportDTO {
  format: "cadence-settings";
  schemaVersion: 1;
  scope: "personal" | "server";
  exportedAt: string;
  appVersion: string;
  guildName?: string;
  preferences?: Partial<UserPreferencesDTO>;
  guildSettings?: Partial<GuildSettingsDTO>;
}

export interface BackupImportSummaryDTO {
  guildSettings: number;
  playlists: number;
  guildPlaylists: number;
  pinnedTracks: number;
  userPreferences: number;
  playHistory: number;
  hasAppConfig: boolean;
  hasCredentials: boolean;
}

export interface BackupImportPrefillDTO {
  dashboardUrl?: string;
  botPrefix?: string;
  defaultSearchSource?: SearchSource;
  clientId?: string;
  clientSecret?: string;
  botToken?: string;
  lavalinkHost?: string;
  lavalinkPort?: number;
  lavalinkPassword?: string;
  lavalinkSecure?: boolean;
}

export interface BackupImportResultDTO {
  mode: "merge" | "replace";
  imported: BackupImportSummaryDTO;
  prefill?: BackupImportPrefillDTO;
}

export interface QueueSnapshotDTO {
  guildId: string;
  voiceChannelId: string | null;
  textChannelId: string | null;
  queueName: string | null;
  repeatMode: RepeatModeType;
  volume: number;
  positionMs: number;
  current: TrackDTO | null;
  queue: TrackDTO[];
  previous: TrackDTO[];
  updatedAt: number;
}

export type WrappedPeriod = "month" | "year" | "all";
export type WrappedScope = "user" | "guild";

export interface ListeningStatsTrackDTO {
  title: string;
  author: string;
  identifier: string;
  artworkUrl: string | null;
  sourceName: string;
  plays: number;
  durationMs: number;
}

export interface ListeningStatsArtistDTO {
  name: string;
  plays: number;
  durationMs: number;
}

export interface ListeningStatsListenerDTO {
  userId: string;
  username: string;
  avatarUrl: string | null;
  plays: number;
  durationMs: number;
}

export interface ListeningStatsDTO {
  scope: WrappedScope;
  period: WrappedPeriod;
  periodLabel: string;
  timezone: string;
  title: string;
  subtitle: string;
  totalPlays: number;
  totalDurationMs: number;
  uniqueTracks: number;
  uniqueArtists: number;
  activeDays: number;
  peakHour: number | null;
  topTracks: ListeningStatsTrackDTO[];
  topArtists: ListeningStatsArtistDTO[];
  topListeners: ListeningStatsListenerDTO[];
}

export interface PlaylistDTO {
  id: string;
  name: string;
  tracks: TrackDTO[];
  guildId?: string | null;
  isCommunity?: boolean;
  createdBy?: TrackContributorDTO | null;
  sourceUrl?: string | null;
  lastSyncedAt?: number | null;
  lastPlayedAt?: number | null;
  isLiked?: boolean;
  isPinned?: boolean;
  sortOrder?: number;
  createdAt: number;
  updatedAt: number;
}

export interface PinnedTrackDTO {
  track: TrackDTO;
  pinnedAt: number;
}

export interface DailyRecommendationsDTO {
  tracks: TrackDTO[];
  basedOn: string[];
  date: string;
}

export interface HistoryEntryDTO {
  id: number;
  track: TrackDTO;
  playedAt: number;
  playlistName?: string | null;
}

export interface LyricsDTO {
  title: string;
  artist: string;
  plainLyrics: string | null;
  syncedLyrics: string | null;
  source: string;
}

export interface UserProfileDTO {
  id: string;
  username: string;
  globalName: string | null;
  avatarUrl: string | null;
}

export interface AppMetaDTO {
  botReady: boolean;
  botId: string | null;
  botName: string;
  botAvatarUrl: string | null;
  inviteUrl: string | null;
  ownerOnlyInvites?: boolean;
  lavalinkConnected: boolean;
  lavalinkVersion: string | null;
  needsSetup: boolean;
  setupTokenRequired: boolean;
  oauthConfigured: boolean;
  redirectUri: string;
  appVersion?: string;
  discordActivityEnabled?: boolean;
  multiBotCount?: number;
}

export interface SetupStatusDTO {
  needsSetup: boolean;
  setupTokenRequired: boolean;
  lavalinkReachable: boolean;
  lavalinkVersion: string | null;
  lavalinkHost: string;
  lavalinkPort: number;
  defaults: {
    dashboardUrl: string;
    botPrefix: string;
    defaultSearchSource: SearchSource;
  };
}

export interface TokenTestResultDTO {
  valid: boolean;
  botId: string;
  botUsername: string;
  botAvatarUrl: string | null;
  clientId: string;
  appName: string;
  ownerUserId: string | null;
  membersIntentEnabled: boolean;
  messageContentIntentEnabled: boolean;
}

export interface SetupCompletePayload {
  setupToken?: string;
  discordToken: string;
  discordClientId: string;
  discordClientSecret: string;
  dashboardUrl: string;
  botPrefix: string;
  defaultSearchSource: SearchSource;
}

export type EnqueueMode = "end" | "next" | "now" | "replace";

export type ArtistSortMode = "popular" | "recent";

export interface RelatedArtistDTO {
  name: string;
  browseId: string;
  artworkUrl: string | null;
  subtitle?: string;
}

export interface ArtistProfileDTO {
  name: string;
  artworkUrl: string | null;
  browseId?: string | null;
  channelUrl?: string | null;
  channelHandle?: string | null;
  subtitle?: string | null;
  trackCount: number;
  topSongs: TrackDTO[];
  relatedTracks: TrackDTO[];
  relatedArtists?: RelatedArtistDTO[];
  sort?: ArtistSortMode;
  source?: SearchSource;
}

export interface SearchSuggestResponseDTO {
  query: string;
  suggestions: string[];
  tracks: TrackDTO[];
}

export interface DebugLogEntryDTO {
  ts: number;
  level: "log" | "info" | "warn" | "error";
  message: string;
}

export interface LogSummaryDTO {
  total: number;
  error: number;
  warn: number;
  info: number;
  log: number;
}

export interface LavalinkNodeStatsDTO {
  players: number;
  playingPlayers: number;
  uptimeMs: number;
  cpuLoad: number;
  memoryUsedMb: number;
  memoryReservableMb: number;
  frameDeficit: number | null;
  frameNulled: number | null;
}

export interface ActivePlayerDiagnosticDTO {
  guildId: string;
  guildName: string;
  playerVoiceChannelId: string | null;
  botMemberVoiceChannelId: string | null;
  voiceChannelName: string | null;
  connected: boolean;
  playing: boolean;
  paused: boolean;
  autoPausedEmptyVc: boolean;
  holdingPausedTrack: boolean;
  emptyVcPauseAt: number | null;
  hasEmptyVcTimer: boolean;
  hasEmptyVcDisconnectTimer: boolean;
  hasInactivityTimer: boolean;
  listeners: {
    totalInVc: number;
    humans: number;
    bots: number;
    deafenedHumans: number;
    eligibleHumans: number;
  };
  currentTrack: {
    title: string;
    author: string;
    sourceName: string;
    durationMs: number;
    positionMs: number;
    isStream: boolean;
  } | null;
  queueLength: number;
  manualQueueLength: number;
  autoplayQueueLength: number;
  previousLength: number;
  repeatMode: RepeatModeType;
  autoplay: boolean;
  volume: number;
  lavalinkVolume: number | null;
  settings: {
    pauseOnEmpty: boolean;
    pauseOnEmptySeconds: number;
    emptyVcDisconnectMinutes: number;
    ignoreDeafenedListeners: boolean;
    stay247: boolean;
    autoplay: boolean;
    voiceChannelStatusEnabled: boolean;
    sponsorBlockEnabled: boolean;
  };
}

export interface SystemInfoDTO {
  appVersion: string;
  trackStuckTimeoutMs: number;
  timezone: string;
  ownerOnlyInvites: boolean;
  domain: {
    dashboardUrl: string;
    redirectUri: string;
    isHttps: boolean;
  };
  runtime: {
    name: string;
    version: string;
    platform: string;
    arch: string;
    uptimeSeconds: number;
    memoryRssMb: number;
  };
  bot?: {
    ready: boolean;
    guildCount: number;
    wsPingMs: number | null;
    wsStatus: number | null;
  };
  lavalink: {
    connected: boolean;
    version: string | null;
    lavaplayer: string | null;
    jvm: string | null;
    plugins: { name: string; version: string }[];
    stats?: LavalinkNodeStatsDTO | null;
  };
  activePlayers?: ActivePlayerDiagnosticDTO[];
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  logCount: number;
  logSummary?: LogSummaryDTO;
  update?: UpdateStatusDTO;
  discordActivityEnabled?: boolean;
  multiBotCount?: number;
}

export type WsClientMessage =
  | { type: "selectGuild"; guildId: string }
  | { type: "search"; query: string; source: SearchSource }
  | { type: "enqueue"; guildId: string; tracks: TrackDTO[]; mode: EnqueueMode; queueName?: string }
  | { type: "startMix"; guildId: string; track: TrackDTO }
  | { type: "playTrack"; guildId: string; index: number }
  | { type: "playPrevious"; guildId: string; index: number }
  | { type: "pause"; guildId: string }
  | { type: "resume"; guildId: string }
  | { type: "skip"; guildId: string }
  | { type: "previous"; guildId: string }
  | { type: "seek"; guildId: string; position: number }
  | { type: "volume"; guildId: string; volume: number }
  | { type: "repeat"; guildId: string; mode: RepeatModeType }
  | { type: "shuffle"; guildId: string }
  | { type: "moveTrack"; guildId: string; from: number; to: number }
  | { type: "movePreviousTrack"; guildId: string; from: number; to: number }
  | { type: "movePreviousToQueue"; guildId: string; previousIndex: number; queueIndex: number }
  | { type: "moveQueueToPrevious"; guildId: string; queueIndex: number; previousIndex: number }
  | { type: "moveCurrentToQueue"; guildId: string; queueIndex: number }
  | { type: "moveCurrentToPrevious"; guildId: string; previousIndex: number }
  | { type: "removeTrack"; guildId: string; index: number }
  | { type: "removePreviousTrack"; guildId: string; index: number }
  | { type: "clearQueue"; guildId: string }
  | { type: "dismissQueue"; guildId: string }
  | { type: "stop"; guildId: string }
  | { type: "toggleAutoplay"; guildId: string; enabled: boolean }
  | { type: "setAutoplayMood"; guildId: string; mood: AutoplayMood }
  | { type: "refreshAutoplay"; guildId: string }
  | { type: "restoreSession"; guildId: string }
  | { type: "setFilter"; guildId: string; preset: FilterPreset }
  | { type: "setEq"; guildId: string; bands: EqualizerBandDTO[] }
  | { type: "setAudioOutput"; guildId: string; output: AudioOutputMode }
  | { type: "toggleFilter"; guildId: string; preset: FilterPreset }
  | { type: "clearFilters"; guildId: string }
  | { type: "playRadio"; guildId: string; stationId?: string; url?: string; name?: string }
  | {
      type: "setSleepTimer";
      guildId: string;
      mode: SleepTimerMode | "off";
      minutes?: number;
      action?: SleepTimerAction;
    }
  | { type: "getLyrics"; guildId: string; title?: string; artist?: string; duration?: number }
  | { type: "getSettings"; guildId: string }
  | {
      type: "updateSettings";
      guildId: string;
      settings: Partial<Omit<GuildSettingsDTO, "guildId" | "roles">>;
      silent?: boolean;
    }
  | { type: "resetSettings"; guildId: string }
  | { type: "getPlaylists" }
  | { type: "getCommunityPlaylists"; guildId: string }
  | { type: "createCommunityPlaylist"; guildId: string; name: string; tracks?: TrackDTO[] }
  | { type: "renameCommunityPlaylist"; guildId: string; playlistId: string; name: string }
  | { type: "deleteCommunityPlaylist"; guildId: string; playlistId: string }
  | { type: "addTracksToCommunityPlaylist"; guildId: string; playlistId: string; tracks: TrackDTO[] }
  | { type: "removeTrackFromCommunityPlaylist"; guildId: string; playlistId: string; index: number }
  | {
      type: "reorderCommunityPlaylistTracks";
      guildId: string;
      playlistId: string;
      fromIndex: number;
      toIndex: number;
    }
  | {
      type: "playCommunityPlaylist";
      guildId: string;
      playlistId: string;
      shuffle?: boolean;
      startIndex?: number;
    }
  | { type: "createPlaylist"; name: string }
  | { type: "createPlaylistWithTracks"; name: string; tracks: TrackDTO[]; pin?: boolean }
  | { type: "importPlaylist"; url: string; name?: string }
  | { type: "syncPlaylist"; playlistId: string; url?: string }
  | { type: "publishPlaylistToCommunity"; guildId: string; playlistId: string }
  | { type: "duplicatePlaylistAsLocal"; playlistId: string }
  | { type: "renamePlaylist"; playlistId: string; name: string }
  | { type: "deletePlaylist"; playlistId: string }
  | { type: "togglePinPlaylist"; playlistId: string }
  | { type: "addTrackToPlaylist"; playlistId: string; track: TrackDTO }
  | { type: "addTracksToPlaylist"; playlistId: string; tracks: TrackDTO[] }
  | { type: "removeTrackFromPlaylist"; playlistId: string; index: number }
  | { type: "reorderPlaylistTracks"; playlistId: string; fromIndex: number; toIndex: number }
  | { type: "toggleLike"; track: TrackDTO }
  | { type: "togglePinTrack"; track: TrackDTO }
  | { type: "reorderPinnedTracks"; trackIds: string[] }
  | {
      type: "playPlaylist";
      guildId: string;
      playlistId: string;
      shuffle?: boolean;
      startIndex?: number;
    }
  | { type: "setPlaylistSort"; sort: PlaylistSortMode }
  | { type: "reorderPlaylists"; playlistIds: string[] }
  | { type: "updatePreferences"; preferences: Partial<UserPreferencesDTO> }
  | { type: "getHistory"; limit?: number; offset?: number }
  | { type: "clearHistory" }
  | { type: "removeHistoryEntry"; historyId?: number; trackIdentifier?: string }
  | { type: "ping" };

export type ToastLevel = "info" | "success" | "error";

export type WsServerMessage =
  | { type: "ready"; selectedGuildId: string | null }
  | { type: "meta"; meta: AppMetaDTO }
  | { type: "playerState"; state: PlayerStateDTO }
  | {
      type: "positionSync";
      guildId: string;
      position: number;
      playing: boolean;
      paused: boolean;
      updatedAt: number;
    }
  | {
      type: "searchResults";
      query: string;
      source: SearchSource;
      tracks: TrackDTO[];
      playlistName?: string | null;
    }
  | { type: "lyrics"; guildId: string; lyrics: LyricsDTO | null; title?: string; artist?: string }
  | { type: "settings"; settings: GuildSettingsDTO }
  | { type: "playlists"; playlists: PlaylistDTO[]; playlistSort?: PlaylistSortMode }
  | { type: "communityPlaylists"; guildId: string; playlists: PlaylistDTO[] }
  | { type: "pinnedTracks"; tracks: PinnedTrackDTO[] }
  | { type: "preferences"; preferences: UserPreferencesDTO }
  | { type: "history"; entries: HistoryEntryDTO[]; total?: number; hasMore?: boolean }
  | { type: "toast"; level: ToastLevel; message: string }
  | { type: "pong" };
