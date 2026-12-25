import pkg from "../package.json";
import {
  ActionRowBuilder,
  ActivityType,
  ApplicationIntegrationType,
  AttachmentBuilder,
  AuditLogEvent,
  type AutocompleteInteraction,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  InteractionContextType,
  type MessageActionRowComponentBuilder,
  MessageFlags,
  PermissionFlagsBits,
  PermissionsBitField,
  Routes,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  type ButtonInteraction,
  type ChannelSelectMenuInteraction,
  type ChatInputCommandInteraction,
  type GuildMember,
  type Interaction,
  type LocalizationMap,
  type Message,
  type ModalSubmitInteraction,
  type RoleSelectMenuInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import { splitArtists } from "@shared/artists";
import { DISCORD_COMMAND_LOCALIZATIONS, dt, resolveDiscordLocale } from "@shared/i18n/discord";
import { parseSyncedLyrics, type SyncedLine } from "@shared/lrc";
import { collectSaveableQueueTracks } from "@shared/queue";
import { RADIO_STATIONS, findRadioStation } from "@shared/radio";
import { getZonedDateTime, isValidTimeZone } from "@shared/timezone";
import type {
  AppMetaDTO,
  AudioOutputMode,
  EqualizerBandDTO,
  FilterPreset,
  GuildSummaryDTO,
  ListeningStatsDTO,
  RepeatModeType,
  SearchSource,
  SleepTimerAction,
  SponsorBlockSegment,
  SupportedLocale,
  ToastLevel,
  TrackDTO,
  WrappedPeriod,
  WrappedScope,
} from "@shared/types";
import type { SearchPlatform } from "lavalink-client";
import {
  buildLeaderboardEmbed,
  buildPaginatedHistoryPayload,
  buildPaginatedQueuePayload,
  buildQuickAddModal,
  buildQuizRoundPayload,
  buildQuizScoreboardEmbed,
  buildSettingsPanelComponentsV2,
  buildWhoKnowsEmbed,
  PANEL_TOGGLE_KEYS,
  type PanelToggleKey,
} from "./botUi";
import { TtlCache } from "./cache";
import { config } from "./config";
import type { CadenceDatabase } from "./db";
import { fetchLyrics, stripEnhancedLrcTags } from "./lyrics";
import type { WorkerBotSummary } from "./multiBot";
import { MusicService, trackToDTO, userToRequester } from "./music";
import { MusicQuizManager, type QuizSource } from "./quiz";
import { formatListeningHours, renderWrappedCardPng } from "./wrapped";

export interface DiscordOAuthGuild {
  id: string;
  name: string;
  icon: string | null;
  owner?: boolean;
  permissions: string;
}

const BRAND_COLOR = 0xff0033;
const SUCCESS_COLOR = 0x22c55e;
const WARN_COLOR = 0xf59e0b;
const ERROR_COLOR = 0xef4444;
const INACTIVE_COLOR = 0xb3b3b3;

function getSourceColor(sourceName: string): number {
  switch (sourceName.toLowerCase().trim()) {
    case "youtube":
    case "youtubemusic":
      return 0xff0000;
    case "spotify":
      return 0x1db954;
    case "soundcloud":
      return 0xff7700;
    case "deezer":
      return 0xa238ff;
    case "applemusic":
      return 0xe298c4;
    default:
      return 0xb3b3b3;
  }
}

const SEARCH_SOURCES: { name: string; value: SearchSource }[] = [
  { name: "Auto (URL or Default)", value: "auto" },
  { name: "YouTube Music", value: "ytmsearch" },
  { name: "YouTube", value: "ytsearch" },
  { name: "Spotify", value: "spsearch" },
  { name: "Deezer", value: "dzsearch" },
  { name: "SoundCloud", value: "scsearch" },
];

const FILTER_CHOICES: { name: string; value: FilterPreset }[] = [
  { name: "Off (Reset)", value: "none" },
  { name: "Bass Boost (Medium)", value: "bassboost" },
  { name: "Bass Boost (Low)", value: "bassboost_low" },
  { name: "Bass Boost (High)", value: "bassboost_high" },
  { name: "Better Music", value: "better_music" },
  { name: "Rock", value: "rock" },
  { name: "Pop", value: "pop" },
  { name: "Electronic", value: "electronic" },
  { name: "Classic", value: "classic" },
  { name: "Gaming", value: "gaming" },
  { name: "Full Sound", value: "full_sound" },
  { name: "Nightcore", value: "nightcore" },
  { name: "Vaporwave", value: "vaporwave" },
  { name: "8D Rotation", value: "8d" },
  { name: "Karaoke", value: "karaoke" },
  { name: "Low Pass", value: "lowpass" },
  { name: "Tremolo", value: "tremolo" },
  { name: "Vibrato", value: "vibrato" },
  { name: "Normalize", value: "normalize" },
  { name: "Echo", value: "echo" },
];

const EQ_PRESET_CHOICES: { name: string; value: FilterPreset }[] = [
  { name: "Flat (Reset)", value: "none" },
  { name: "Bass Boost (Medium)", value: "bassboost" },
  { name: "Bass Boost (Low)", value: "bassboost_low" },
  { name: "Bass Boost (High)", value: "bassboost_high" },
  { name: "Better Music", value: "better_music" },
  { name: "Rock", value: "rock" },
  { name: "Pop", value: "pop" },
  { name: "Electronic", value: "electronic" },
  { name: "Classic", value: "classic" },
  { name: "Gaming", value: "gaming" },
  { name: "Full Sound", value: "full_sound" },
];

const QUIZ_SOURCE_CHOICES: { name: string; value: QuizSource }[] = [
  { name: "Server History", value: "history" },
  { name: "Pop Hits", value: "pop" },
  { name: "Rock Anthems", value: "rock" },
  { name: "Electronic / EDM", value: "electronic" },
  { name: "Anime Openings", value: "anime" },
  { name: "Hip-Hop", value: "hiphop" },
  { name: "K-Pop", value: "kpop" },
  { name: "2000s Throwbacks", value: "2000s" },
  { name: "2010s Hits", value: "2010s" },
  { name: "Personal Playlist", value: "playlist" },
];

const SPONSORBLOCK_VALID_SEGMENTS = new Set<SponsorBlockSegment>([
  "sponsor",
  "selfpromo",
  "interaction",
  "intro",
  "outro",
  "preview",
  "music_offtopic",
  "filler",
]);

const BOT_INVITE_PERMISSIONS = (
  BigInt(36700160) | PermissionFlagsBits.SetVoiceChannelStatus
).toString();

const PANEL_TOGGLE_KEY_SET = new Set<string>(PANEL_TOGGLE_KEYS);

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

interface PendingRelatedSession {
  guildId: string;
  userId: string;
  seedTitle: string;
  seedAuthor: string;
  seedArtworkUrl: string | null;
  seedSourceName: string;
  tracks: TrackDTO[];
  mode: "next" | "end";
  createdAt: number;
}

export interface InviteAuthCheckInput {
  ownerOnlyInvites: boolean;
  botOwnerIds: string[];
  guildOwnerId: string;
  auditLogAvailable: boolean;
  auditLogExecutorId: string | null;
  ownerCanManageInGuild: boolean;
}

/**
 * Pure policy check for whether Cadence is allowed to remain in a newly joined Discord server
 * when "Only Bot Owner can invite" mode is enabled.
 */
export function isGuildInviteAuthorized(input: InviteAuthCheckInput): boolean {
  if (!input.ownerOnlyInvites) return true;
  if (input.botOwnerIds.length === 0) return true;
  if (input.botOwnerIds.includes(input.guildOwnerId)) return true;
  if (input.auditLogAvailable && input.auditLogExecutorId) {
    return input.botOwnerIds.includes(input.auditLogExecutorId);
  }
  return input.ownerCanManageInGuild;
}

export class CadenceBot {
  client!: Client;
  music!: MusicService;
  private ready = false;
  private botOwnerIds = new Set<string>();
  private pendingSearchCache = new Map<string, TrackDTO[]>();
  private pendingRelatedCache = new Map<string, PendingRelatedSession>();
  private autocompleteCache = new TtlCache<{ tracks: TrackDTO[]; suggestions: string[] }>(60_000, 120);
  private controllerMessages = new Map<string, { channelId: string; messageId: string }>();
  private controllerTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private controllerQueues = new Map<string, Promise<void>>();
  private statusMessages = new Map<string, { channelId: string; messageId: string }>();
  private statusMessageTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private recentBotReplies = new Map<
    string,
    { channelId: string; messageId: string; timer?: ReturnType<typeof setTimeout> }[]
  >();
  private liveLyricsSessions = new Map<
    string,
    {
      channelId: string;
      messageId: string | null;
      trackId: string;
      title: string;
      author: string;
      sourceName: string;
      lines: SyncedLine[];
      lastLineIdx: number;
      timer?: ReturnType<typeof setInterval>;
      stopped: boolean;
      editing: boolean;
    }
  >();
  private liveLyricsGenerations = new Map<string, number>();
  private wrappedSchedulerTimer: ReturnType<typeof setInterval> | null = null;
  private buttonCooldowns = new Map<string, number>();
  private quiz!: MusicQuizManager;
  private quizRoundMessages = new Map<string, { channelId: string; messageId: string }>();
  private lastVoiceStatuses = new Map<string, { status: string; updatedAt: number }>();
  private lastStageTopics = new Map<string, string>();
  private lastPresenceUpdate = 0;
  private lastPresenceSignature = "";
  private presenceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly isWorkerInstance: boolean;
  private readonly workerIndex: number;
  private onGuildStateChange: (guildId: string) => void;
  private onGuildToast: (guildId: string, level: ToastLevel, message: string) => void;
  private onPositionSync?: (guildId: string, position: number, playing: boolean, paused: boolean) => void;
  private onLavalinkStatusChange?: () => void;
  private onUserPlaylistsChange: (userId: string) => void = () => {};
  private onGuildCommunityPlaylistsChange: (guildId: string) => void = () => {};
  private onUserVoiceGuildChange: (userId: string, guildId: string) => void = () => {};

  constructor(
    private db: CadenceDatabase,
    onGuildStateChange?: (guildId: string) => void,
    onGuildToast?: (guildId: string, level: ToastLevel, message: string) => void,
    opts?: { isWorkerInstance?: boolean; workerIndex?: number }
  ) {
    this.onGuildStateChange = onGuildStateChange ?? (() => {});
    this.onGuildToast = onGuildToast ?? (() => {});
    this.isWorkerInstance = Boolean(opts?.isWorkerInstance);
    this.workerIndex = opts?.workerIndex ?? 0;
    this.initClientAndMusic();
  }

  getWorkerSummary(): WorkerBotSummary {
    return {
      index: this.workerIndex,
      ready: this.isReady(),
      username: this.client.user?.username ?? null,
      guildCount: this.client.guilds.cache.size,
    };
  }

  private initClientAndMusic(): void {
    this.client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
      ],
    });

    this.music = new MusicService(
      this.client,
      this.db,
      (guildId) => {
        this.onGuildStateChange(guildId);
      },
      (guildId, level, message) => {
        this.onGuildToast(guildId, level, message);
      }
    );
    this.music.setBotOwnerChecker((userId) => this.isBotOwner(userId));
    this.music.setVoiceConnectedHandler((guildId, voiceChannelId) =>
      this.handleVoiceConnected(guildId, voiceChannelId)
    );
    if (this.onPositionSync) {
      this.music.setPositionSyncHandler(this.onPositionSync);
    }
    if (this.onLavalinkStatusChange) {
      this.music.setLavalinkStatusChangeHandler(this.onLavalinkStatusChange);
    }

    this.quiz = new MusicQuizManager(this.music, {
      onRoundStart: async (guildId, textChannelId, view) => {
        const ch = await this.fetchSendableChannel(textChannelId);
        if (!ch) return;
        const sent = await ch.send(buildQuizRoundPayload(view, guildId)).catch(() => null);
        if (sent) {
          this.quizRoundMessages.set(guildId, { channelId: sent.channelId, messageId: sent.id });
        }
      },
      onCorrectGuess: async (_guildId, textChannelId, guess) => {
        if (guess.via !== "artist") return;
        const ch = await this.fetchSendableChannel(textChannelId);
        if (!ch) return;
        const msg = await ch
          .send({
            embeds: [
              this.buildBotEmbed(
                `**${guess.username}** guessed the artist! **+${guess.points} pt** bonus.`,
                { tone: "success", guildId: _guildId }
              ),
            ],
          })
          .catch(() => null);
        if (msg) {
          this.trackBotReply(_guildId, msg.channelId, msg.id, 10_000);
        }
      },
      onRoundEnd: async (guildId, textChannelId, result) => {
        const prevRef = this.quizRoundMessages.get(guildId);
        this.quizRoundMessages.delete(guildId);
        if (prevRef) {
          const oldCh = await this.fetchSendableChannel(prevRef.channelId);
          if (oldCh && "messages" in oldCh) {
            const oldMsg = await oldCh.messages.fetch(prevRef.messageId).catch(() => null);
            if (oldMsg) {
              await oldMsg.edit({ components: [] }).catch(() => {});
            }
          }
        }
        if (result.reason === "stopped") return;
        const ch = await this.fetchSendableChannel(textChannelId);
        if (!ch) return;
        const answer = `Answer: **${result.track.title}** by *${result.track.author}*`;
        const detail = result.winner
          ? `**${result.winner.username}** got it via ${result.winner.via} (**+${result.winner.points} pt${result.winner.points === 1 ? "" : "s"}**).\n${answer}`
          : `Time is up!\n${answer}`;
        await ch
          .send({
            embeds: [
              buildQuizScoreboardEmbed(
                `Round ${result.round}/${result.totalRounds} Complete`,
                result.scores,
                detail
              ),
            ],
          })
          .catch(() => {});
      },
      onQuizEnd: async (_guildId, textChannelId, result) => {
        const ch = await this.fetchSendableChannel(textChannelId);
        if (!ch) return;
        const title =
          result.reason === "completed"
            ? "Music Quiz Finished!"
            : result.reason === "stopped"
              ? "Music Quiz Stopped"
              : "Music Quiz Ended";
        await ch
          .send({
            embeds: [buildQuizScoreboardEmbed(title, result.scores)],
          })
          .catch(() => {});
      },
    });

    this.music.setControllerEventHandler((event, guildId) => {
      if (event === "trackStart") {
        const settings = this.db.getGuildSettings(guildId);
        if (settings.announceNowPlaying) {
          void this.invokeController(guildId, { repostIfStale: true });
        }
        if (settings.liveLyricsInChat) {
          void this.startLiveLyricsSession(guildId);
        } else {
          void this.stopLiveLyricsSession(guildId);
        }
        void this.updateVoiceChannelStatusForCurrentTrack(guildId);
        this.schedulePresenceRefresh();
      } else if (event === "stateChange") {
        this.scheduleControllerUpdate(guildId);
        this.schedulePresenceRefresh();
      } else if (event === "queueEnd") {
        void this.invokeController(guildId, { repostIfStale: false });
        void this.stopLiveLyricsSession(guildId);
        void this.updateVoiceChannelStatus(guildId, null);
        this.schedulePresenceRefresh();
      } else if (event === "playerDestroy") {
        void this.deleteControllerMessage(guildId);
        void this.clearStatusMessage(guildId);
        void this.clearBotReplies(guildId);
        void this.stopLiveLyricsSession(guildId);
        void this.updateVoiceChannelStatus(guildId, null);
        this.schedulePresenceRefresh();
      }
    });

    this.music.setVoiceStatusHandler((guildId, message) => {
      void this.postVoiceStatusMessage(guildId, message);
    });

    this.registerDiscordListeners();
  }

  private clearControllerState(): void {
    for (const timer of this.controllerTimers.values()) {
      clearTimeout(timer);
    }
    for (const timer of this.statusMessageTimers.values()) {
      clearTimeout(timer);
    }
    for (const list of this.recentBotReplies.values()) {
      for (const item of list) {
        if (item.timer) clearTimeout(item.timer);
      }
    }
    for (const [guildId, session] of this.liveLyricsSessions.entries()) {
      this.liveLyricsGenerations.set(guildId, (this.liveLyricsGenerations.get(guildId) ?? 0) + 1);
      session.stopped = true;
      if (session.timer) clearInterval(session.timer);
    }
    for (const guildId of [...this.liveLyricsGenerations.keys()]) {
      this.liveLyricsGenerations.set(guildId, (this.liveLyricsGenerations.get(guildId) ?? 0) + 1);
    }
    if (this.wrappedSchedulerTimer) {
      clearInterval(this.wrappedSchedulerTimer);
      this.wrappedSchedulerTimer = null;
    }
    if (this.presenceTimer) {
      clearTimeout(this.presenceTimer);
      this.presenceTimer = null;
    }
    if (this.quiz) {
      this.quiz.destroy();
    }
    this.controllerTimers.clear();
    this.controllerMessages.clear();
    this.controllerQueues.clear();
    this.statusMessages.clear();
    this.statusMessageTimers.clear();
    this.recentBotReplies.clear();
    this.liveLyricsSessions.clear();
    this.quizRoundMessages.clear();
    this.lastVoiceStatuses.clear();
    this.lastStageTopics.clear();
  }

  private async resetClient(): Promise<void> {
    this.ready = false;
    this.clearControllerState();
    await this.music.destroy().catch(() => {});
    await this.client.destroy().catch(() => {});
    this.initClientAndMusic();
  }

  setStateChangeHandler(handler: (guildId: string) => void): void {
    this.onGuildStateChange = handler;
    this.music.setStateChangeHandler(handler);
  }

  setUserPlaylistsChangeHandler(handler: (userId: string) => void): void {
    this.onUserPlaylistsChange = handler;
  }

  setGuildCommunityPlaylistsChangeHandler(handler: (guildId: string) => void): void {
    this.onGuildCommunityPlaylistsChange = handler;
  }

  setUserVoiceGuildChangeHandler(handler: (userId: string, guildId: string) => void): void {
    this.onUserVoiceGuildChange = handler;
  }

  setToastHandler(handler: (guildId: string, level: ToastLevel, message: string) => void): void {
    this.onGuildToast = handler;
    this.music.setToastHandler(handler);
  }

  setPositionSyncHandler(
    handler: (guildId: string, position: number, playing: boolean, paused: boolean) => void
  ): void {
    this.onPositionSync = handler;
    this.music.setPositionSyncHandler(handler);
  }

  setLavalinkStatusChangeHandler(handler: () => void): void {
    this.onLavalinkStatusChange = handler;
    this.music.setLavalinkStatusChangeHandler(handler);
  }

  isReady(): boolean {
    return this.ready && Boolean(this.client.user);
  }

  getBotOwnerIds(): string[] {
    const ids = new Set<string>(this.botOwnerIds);
    if (config.ownerUserId) ids.add(config.ownerUserId);
    return [...ids];
  }

  isBotOwner(userId: string): boolean {
    if (!userId) return false;
    if (config.ownerUserId && config.ownerUserId === userId) return true;
    return this.botOwnerIds.has(userId);
  }

  isGuildOwner(guildId: string, userId: string): boolean {
    if (!guildId || !userId) return false;
    const guild = this.client.guilds.cache.get(guildId);
    return Boolean(guild && guild.ownerId === userId);
  }

  isAnyGuildOwner(userId: string): boolean {
    if (!userId) return false;
    for (const guild of this.client.guilds.cache.values()) {
      if (guild.ownerId === userId) return true;
    }
    return false;
  }

  isGuildAdmin(guildId: string, userId: string): boolean {
    if (this.isBotOwner(userId) || this.isGuildOwner(guildId, userId)) {
      return true;
    }
    const guild = this.client.guilds.cache.get(guildId);
    const member = guild?.members.cache.get(userId);
    if (!member) return false;
    if (
      member.permissions.has(PermissionsBitField.Flags.Administrator) ||
      member.permissions.has(PermissionsBitField.Flags.ManageGuild)
    ) {
      return true;
    }
    const settings = this.db.getGuildSettings(guildId);
    return (settings.adminRoleIds ?? []).some((roleId) => member.roles.cache.has(roleId));
  }

  hasGuildAccess(guildId: string, userId: string): boolean {
    if (!guildId || !userId) return false;
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) return false;
    if (this.isBotOwner(userId) || guild.ownerId === userId) {
      return true;
    }
    const member = guild.members.cache.get(userId);
    if (!member) return false;
    if (
      member.permissions.has(PermissionsBitField.Flags.Administrator) ||
      member.permissions.has(PermissionsBitField.Flags.ManageGuild)
    ) {
      return true;
    }
    const settings = this.db.getGuildSettings(guildId);
    if ((settings.adminRoleIds ?? []).some((roleId) => member.roles.cache.has(roleId))) {
      return true;
    }
    const allowedRoles = settings.accessRoleIds ?? [];
    if (allowedRoles.length === 0) {
      return true;
    }
    if (settings.djRoleId && member.roles.cache.has(settings.djRoleId)) {
      return true;
    }
    return allowedRoles.some((roleId) => member.roles.cache.has(roleId));
  }

  async ensureGuildAccess(guildId: string, userId: string): Promise<boolean> {
    if (!guildId || !userId) return false;
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) return false;
    if (this.isBotOwner(userId) || guild.ownerId === userId) {
      return true;
    }
    if (!guild.members.cache.has(userId)) {
      await guild.members.fetch(userId).catch(() => null);
    }
    return this.hasGuildAccess(guildId, userId);
  }

  getUserAccessTier(guildId: string, userId: string): import("@shared/types").AccessTier {
    if (this.isBotOwner(userId)) return "bot_owner";
    if (this.isGuildOwner(guildId, userId)) return "server_owner";
    if (this.isGuildAdmin(guildId, userId)) return "admin";
    const settings = this.db.getGuildSettings(guildId);
    const guild = this.client.guilds.cache.get(guildId);
    const member = guild?.members.cache.get(userId);
    if (settings.djRoleId && member?.roles.cache.has(settings.djRoleId)) {
      return "dj";
    }
    if (this.hasGuildAccess(guildId, userId)) return "user";
    return "none";
  }

  async probeLavalink(): Promise<{ reachable: boolean; version: string | null }> {
    for (const node of this.music.manager.nodeManager.nodes.values()) {
      if (node.connected) {
        return {
          reachable: true,
          version: node.info?.version?.semver ?? "4.x",
        };
      }
    }

    const protocol = config.lavalink.secure ? "https" : "http";
    try {
      const res = await fetch(
        `${protocol}://${config.lavalink.host}:${config.lavalink.port}/version`,
        {
          headers: { Authorization: config.lavalink.password },
          signal: AbortSignal.timeout(2000),
        }
      );
      if (res.ok) {
        const versionText = (await res.text()).trim();
        return { reachable: true, version: versionText || "4.x" };
      }
    } catch {
      // Lavalink not reachable yet
    }

    return { reachable: false, version: null };
  }

  getBotMeta(
    lavalinkProbe?: { reachable: boolean; version: string | null },
    options?: { isBotOwner?: boolean }
  ): AppMetaDTO {
    const user = this.client.user;
    const clientId = user?.id || config.discordClientId || null;
    const ownerOnlyInvites = this.db.getOwnerOnlyInvites();
    const canInvite = !ownerOnlyInvites || Boolean(options?.isBotOwner);
    const inviteUrl =
      clientId && canInvite
        ? `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=${BOT_INVITE_PERMISSIONS}&scope=bot%20applications.commands`
        : null;

    const managerConnected = this.music.isLavalinkConnected();
    let connectedVersion: string | null = null;
    if (managerConnected) {
      for (const node of this.music.manager.nodeManager.nodes.values()) {
        if (node.connected) {
          connectedVersion = node.info?.version?.semver ?? "4.x";
          break;
        }
      }
    }

    return {
      botReady: this.isReady(),
      botId: clientId,
      botName: user?.username || "Cadence",
      botAvatarUrl: user ? user.displayAvatarURL({ size: 256 }) : null,
      inviteUrl,
      ownerOnlyInvites,
      lavalinkConnected: managerConnected || Boolean(lavalinkProbe?.reachable),
      lavalinkVersion: connectedVersion ?? lavalinkProbe?.version ?? null,
      needsSetup: config.needsSetup,
      setupTokenRequired: Boolean(config.setupToken),
      oauthConfigured: config.hasOAuthConfig,
      redirectUri: config.discordRedirectUri,
      appVersion: pkg.version || "1.0.0",
      discordActivityEnabled: config.discordActivityEnabled,
    };
  }

  private async fetchSendableChannel(channelId: string) {
    const ch =
      this.client.channels.cache.get(channelId) ??
      (await this.client.channels.fetch(channelId).catch(() => null));
    if (!ch || !ch.isTextBased() || !("send" in ch)) return null;
    return ch;
  }

  private renderVoiceStatusTemplate(template: string, track: TrackDTO): string {
    const raw = (template || "{title} - {artist}").trim();
    const duration = track.isStream ? "LIVE" : formatDuration(track.duration);
    const artist = (track.author || "Unknown Artist").replace(/\s*-\s*topic$/i, "").trim();
    const interpolated = raw
      .replace(/\{title\}/gi, track.title || "Track")
      .replace(/\{artist\}/gi, artist)
      .replace(/\{duration\}/gi, duration)
      .trim();
    return interpolated.slice(0, 500);
  }

  private async updateStageTopic(
    guild: import("discord.js").Guild,
    channelId: string,
    topic: string | null
  ): Promise<void> {
    const nextTopic = topic ? topic.trim().slice(0, 120) : "";
    if (this.lastStageTopics.get(channelId) === nextTopic) return;
    const ch = guild.channels.cache.get(channelId);
    if (!ch || ch.type !== ChannelType.GuildStageVoice) return;
    const me = guild.members.me;
    if (
      !me ||
      (!me.permissionsIn(ch).has(PermissionFlagsBits.ManageChannels) &&
        !me.permissionsIn(ch).has(PermissionFlagsBits.MuteMembers) &&
        !me.permissionsIn(ch).has(PermissionFlagsBits.MoveMembers))
    ) {
      return;
    }
    const stageInstance = ch.stageInstance;
    if (!stageInstance) return;
    this.lastStageTopics.set(channelId, nextTopic);
    await stageInstance.setTopic(nextTopic || "Music playback").catch(() => {});
  }

  private async handleVoiceConnected(guildId: string, voiceChannelId: string): Promise<void> {
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) return;
    const ch =
      guild.channels.cache.get(voiceChannelId) ??
      (await guild.channels.fetch(voiceChannelId).catch(() => null));
    if (!ch || ch.type !== ChannelType.GuildStageVoice) return;
    const me = guild.members.me;
    if (!me) return;
    try {
      await me.voice.setSuppressed(false);
    } catch {
      await me.voice.setRequestToSpeak(true).catch(() => {});
    }
    const settings = this.db.getGuildSettings(guildId);
    const current = this.music.serializePlayer(guildId).current;
    if (settings.voiceChannelStatusEnabled && current) {
      await this.updateStageTopic(
        guild,
        voiceChannelId,
        this.renderVoiceStatusTemplate(settings.voiceChannelStatusTemplate, current)
      );
    }
  }

  private async updateVoiceChannelStatusForCurrentTrack(guildId: string): Promise<void> {
    const settings = this.db.getGuildSettings(guildId);
    if (!settings.voiceChannelStatusEnabled) return;
    const current = this.music.serializePlayer(guildId).current;
    if (!current) {
      await this.updateVoiceChannelStatus(guildId, null);
      return;
    }
    const text = this.renderVoiceStatusTemplate(settings.voiceChannelStatusTemplate, current);
    await this.updateVoiceChannelStatus(guildId, text);
  }

  async updateVoiceChannelStatus(guildId: string, statusText: string | null): Promise<void> {
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) return;
    const vcId =
      this.music.getPlayer(guildId)?.voiceChannelId ??
      guild.members.me?.voice.channelId ??
      null;
    if (!vcId) return;

    const settings = this.db.getGuildSettings(guildId);
    const prev = this.lastVoiceStatuses.get(vcId);
    if (statusText !== null && !settings.voiceChannelStatusEnabled) return;
    if (statusText === null && !prev && !this.lastStageTopics.has(vcId)) return;

    const ch =
      guild.channels.cache.get(vcId) ??
      (await guild.channels.fetch(vcId).catch(() => null));
    if (!ch) return;

    if (ch.type === ChannelType.GuildStageVoice) {
      await this.updateStageTopic(guild, vcId, statusText);
      return;
    }
    if (ch.type !== ChannelType.GuildVoice) return;

    const me = guild.members.me;
    if (!me || !me.permissionsIn(ch).has(PermissionFlagsBits.SetVoiceChannelStatus)) {
      return;
    }

    const next = statusText ? statusText.trim().slice(0, 500) : "";
    const now = Date.now();
    if (prev && prev.status === next) return;
    if (statusText !== null && prev && now - prev.updatedAt < 4_000) return;

    this.lastVoiceStatuses.set(vcId, { status: next, updatedAt: now });
    try {
      await this.client.rest.put(Routes.channelVoiceStatus(vcId), {
        body: { status: next || null },
      });
    } catch {
      // Swallow HTTP 403/429 and transient Discord voice-status failures quietly
    }
  }

  private schedulePresenceRefresh(): void {
    const elapsed = Date.now() - this.lastPresenceUpdate;
    if (elapsed >= 15_000) {
      if (this.presenceTimer) {
        clearTimeout(this.presenceTimer);
        this.presenceTimer = null;
      }
      this.refreshBotPresence();
      return;
    }
    if (this.presenceTimer) return;
    this.presenceTimer = setTimeout(() => {
      this.presenceTimer = null;
      this.refreshBotPresence();
    }, 15_000 - elapsed);
  }

  private refreshBotPresence(): void {
    const user = this.client.user;
    if (!user) return;
    let playingCount = 0;
    let soloLabel = "";
    for (const guild of this.client.guilds.cache.values()) {
      const player = this.music.getPlayer(guild.id);
      if (player && player.playing && !player.paused && player.queue.current) {
        playingCount += 1;
        if (playingCount === 1) {
          const dto = trackToDTO(player.queue.current);
          const artist = (dto.author || "").replace(/\s*-\s*topic$/i, "").trim();
          soloLabel = artist ? `🎵 ${dto.title} - ${artist}` : `🎵 ${dto.title}`;
        }
      }
    }

    const nextName =
      playingCount === 1
        ? soloLabel.slice(0, 128)
        : playingCount >= 2
          ? `${playingCount} voice channels | /play`
          : "/play | Cadence Dashboard";
    if (nextName === this.lastPresenceSignature) return;
    this.lastPresenceSignature = nextName;
    this.lastPresenceUpdate = Date.now();
    user.setPresence({
      activities: [{ name: nextName, type: ActivityType.Listening }],
      status: "online",
    });
  }

  private async maybeSpeakIdleAnnouncement(
    guildId: string,
    voiceChannelId: string,
    text: string,
    requester: ReturnType<typeof userToRequester>,
    textChannelId?: string
  ): Promise<void> {
    if (!config.floweryTtsEnabled) return;
    if (!this.db.getGuildSettings(guildId).ttsAnnouncements) return;
    const player = this.music.getPlayer(guildId);
    if (player && (player.playing || player.queue.current)) return;
    await this.music
      .speakTts(guildId, voiceChannelId, text, requester, textChannelId)
      .catch(() => {});
  }

  getUserVoiceChannelId(guildId: string, userId: string): string | null {
    const guild = this.client.guilds.cache.get(guildId);
    const member = guild?.members.cache.get(userId);
    return member?.voice.channelId ?? null;
  }

  getGuildRoles(guildId: string): { id: string; name: string }[] {
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) return [];
    return guild.roles.cache
      .filter((role) => role.id !== guild.id && !role.managed)
      .sort((a, b) => b.position - a.position)
      .map((role) => ({ id: role.id, name: role.name }));
  }

  getGuildTextChannels(guildId: string): { id: string; name: string }[] {
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) return [];
    return guild.channels.cache
      .filter(
        (ch) =>
          ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((ch) => ({ id: ch.id, name: ch.name }));
  }

  getGuildVoiceChannels(guildId: string): { id: string; name: string }[] {
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) return [];
    return guild.channels.cache
      .filter(
        (ch) =>
          ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((ch) => ({ id: ch.id, name: ch.name }));
  }

  private buildBotEmbed(
    description: string,
    opts?: {
      title?: string;
      tone?: "brand" | "success" | "warn" | "error" | "muted";
      guildId?: string;
      footer?: string;
    }
  ): EmbedBuilder {
    const color =
      opts?.tone === "success"
        ? SUCCESS_COLOR
        : opts?.tone === "warn"
          ? WARN_COLOR
          : opts?.tone === "error"
            ? ERROR_COLOR
            : opts?.tone === "muted"
              ? INACTIVE_COLOR
              : BRAND_COLOR;
    const guildName = opts?.guildId
      ? this.client.guilds.cache.get(opts.guildId)?.name
      : undefined;
    const botAvatarUrl = this.client.user?.displayAvatarURL({ size: 128 }) ?? undefined;
    const embed = new EmbedBuilder()
      .setColor(color)
      .setAuthor({
        name: guildName ? `Cadence | ${guildName}` : "Cadence",
        ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {}),
      })
      .setDescription(description.slice(0, 4000));
    if (opts?.title) {
      embed.setTitle(opts.title.slice(0, 256));
    }
    if (opts?.footer) {
      embed.setFooter({ text: opts.footer.slice(0, 2048) });
    }
    return embed;
  }

  onLiveLyricsSettingChanged(guildId: string, enabled: boolean): void {
    if (!enabled) {
      void this.stopLiveLyricsSession(guildId);
      return;
    }
    const state = this.music.serializePlayer(guildId);
    if (state.current && (state.playing || state.paused)) {
      void this.startLiveLyricsSession(guildId);
    }
  }

  private async cleanupLiveLyricsSession(guildId: string): Promise<void> {
    const existing = this.liveLyricsSessions.get(guildId);
    if (!existing) return;
    existing.stopped = true;
    if (existing.timer) {
      clearInterval(existing.timer);
      existing.timer = undefined;
    }
    this.liveLyricsSessions.delete(guildId);
    if (existing.messageId) {
      await this.deleteMessageRef({
        channelId: existing.channelId,
        messageId: existing.messageId,
      });
    }
  }

  private async stopLiveLyricsSession(guildId: string): Promise<void> {
    this.liveLyricsGenerations.set(guildId, (this.liveLyricsGenerations.get(guildId) ?? 0) + 1);
    await this.cleanupLiveLyricsSession(guildId);
  }

  private buildLiveLyricsEmbed(
    title: string,
    author: string,
    sourceName: string,
    lines: SyncedLine[],
    activeIdx: number
  ): EmbedBuilder {
    const prev = activeIdx > 0 ? lines[activeIdx - 1]?.text : null;
    const current = activeIdx >= 0 ? lines[activeIdx]?.text : lines[0]?.text || "♪";
    const next = activeIdx >= 0 && activeIdx + 1 < lines.length ? lines[activeIdx + 1]?.text : null;
    const parts: string[] = [];
    if (prev) parts.push(`*${prev}*`);
    parts.push(`**▸ ${current}**`);
    if (next) parts.push(`*${next}*`);

    return new EmbedBuilder()
      .setColor(getSourceColor(sourceName))
      .setAuthor({
        name: `Live Lyrics | ${title}`.slice(0, 256),
        ...(this.client.user ? { iconURL: this.client.user.displayAvatarURL({ size: 128 }) } : {}),
      })
      .setDescription(parts.join("\n"))
      .setFooter({ text: `${author} · Synced live lyrics (edits in place)` });
  }

  private async startLiveLyricsSession(guildId: string): Promise<void> {
    const gen = (this.liveLyricsGenerations.get(guildId) ?? 0) + 1;
    this.liveLyricsGenerations.set(guildId, gen);
    await this.cleanupLiveLyricsSession(guildId);
    if (this.liveLyricsGenerations.get(guildId) !== gen) return;

    const state = this.music.serializePlayer(guildId);
    const track = state.current;
    if (!track || track.isStream) return;

    const player = this.music.getPlayer(guildId);
    const channelId =
      player?.textChannelId || player?.voiceChannelId || this.controllerMessages.get(guildId)?.channelId;
    if (!channelId) return;

    const lyrics = await fetchLyrics(track.title, track.author, track.duration, player).catch(
      () => null
    );
    if (this.liveLyricsGenerations.get(guildId) !== gen) return;

    const lines = parseSyncedLyrics(lyrics?.syncedLyrics);
    if (lines.length === 0) return;

    // Guard against track changing while lyrics were being fetched
    const freshState = this.music.serializePlayer(guildId);
    if (!freshState.current || freshState.current.identifier !== track.identifier) return;
    if (!this.db.getGuildSettings(guildId).liveLyricsInChat) return;

    const ch =
      this.client.channels.cache.get(channelId) ??
      (await this.client.channels.fetch(channelId).catch(() => null));
    if (this.liveLyricsGenerations.get(guildId) !== gen) return;
    if (!ch || !ch.isTextBased() || !("send" in ch) || !("messages" in ch)) return;

    const findLineIndex = (posMs: number): number => {
      let idx = -1;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].timeMs <= posMs + 350) {
          idx = i;
        } else {
          break;
        }
      }
      return idx;
    };

    const initialIdx = Math.max(0, findLineIndex(freshState.position));
    const initialEmbed = this.buildLiveLyricsEmbed(
      track.title,
      track.author,
      track.sourceName,
      lines,
      initialIdx
    );
    let currentSent = await ch
      .send({
        embeds: [initialEmbed],
        flags: [MessageFlags.SuppressNotifications],
        allowedMentions: { parse: [] },
      })
      .catch(() => null);
    if (!currentSent) return;
    if (this.liveLyricsGenerations.get(guildId) !== gen) {
      await this.deleteMessageRef({ channelId: ch.id, messageId: currentSent.id });
      return;
    }

    const session = {
      channelId: ch.id,
      messageId: currentSent.id,
      trackId: track.identifier,
      title: track.title,
      author: track.author,
      sourceName: track.sourceName,
      lines,
      lastLineIdx: initialIdx,
      timer: undefined as ReturnType<typeof setInterval> | undefined,
      stopped: false,
      editing: false,
    };

    session.timer = setInterval(() => {
      if (session.stopped || session.editing || this.liveLyricsGenerations.get(guildId) !== gen) {
        return;
      }
      const curState = this.music.serializePlayer(guildId);
      const guildSettings = this.db.getGuildSettings(guildId);
      if (
        !curState.current ||
        curState.current.identifier !== session.trackId ||
        !guildSettings.liveLyricsInChat
      ) {
        void this.stopLiveLyricsSession(guildId);
        return;
      }
      if (curState.paused) return;
      const nextIdx = findLineIndex(curState.position);
      if (nextIdx < 0 || nextIdx === session.lastLineIdx) return;

      session.lastLineIdx = nextIdx;
      session.editing = true;
      const updatedEmbed = this.buildLiveLyricsEmbed(
        session.title,
        session.author,
        session.sourceName,
        session.lines,
        nextIdx
      );

      const shouldRepostNewest =
        guildSettings.liveLyricsRepostNewest &&
        Boolean("lastMessageId" in ch && ch.lastMessageId && ch.lastMessageId !== session.messageId);

      void (async () => {
        try {
          if (shouldRepostNewest) {
            const oldId = session.messageId;
            if (oldId) {
              await this.deleteMessageRef({ channelId: session.channelId, messageId: oldId });
            }
            if (session.stopped || this.liveLyricsGenerations.get(guildId) !== gen) {
              return;
            }
            const freshMsg = await ch
              .send({
                embeds: [updatedEmbed],
                flags: [MessageFlags.SuppressNotifications],
                allowedMentions: { parse: [] },
              })
              .catch(() => null);
            if (!freshMsg || session.stopped || this.liveLyricsGenerations.get(guildId) !== gen) {
              if (freshMsg) {
                await this.deleteMessageRef({ channelId: ch.id, messageId: freshMsg.id });
              } else {
                await this.stopLiveLyricsSession(guildId);
              }
              return;
            }
            currentSent = freshMsg;
            session.messageId = freshMsg.id;
          } else if (currentSent) {
            await currentSent.edit({ embeds: [updatedEmbed] });
          }
        } catch {
          await this.stopLiveLyricsSession(guildId);
        } finally {
          session.editing = false;
        }
      })();
    }, 1250);

    this.liveLyricsSessions.set(guildId, session);
  }

  private buildWrappedEmbed(stats: ListeningStatsDTO): EmbedBuilder {
    const topTracksText =
      stats.topTracks.length > 0
        ? stats.topTracks
            .slice(0, 5)
            .map((t, i) => `**${i + 1}.** ${t.title} - *${t.author}* (\`${t.plays}x\`)`)
            .join("\n")
        : "*No tracks recorded for this period yet.*";
    const topArtistsText =
      stats.topArtists.length > 0
        ? stats.topArtists
            .slice(0, 5)
            .map((a, i) => `**${i + 1}.** ${a.name} (\`${a.plays} plays\`)`)
            .join("\n")
        : "*No artists recorded yet.*";

    const embed = new EmbedBuilder()
      .setColor(BRAND_COLOR)
      .setTitle(stats.title)
      .setDescription(
        `**${stats.totalPlays}** plays • **${formatListeningHours(stats.totalDurationMs)}** listened • **${stats.uniqueArtists}** artists • **${stats.activeDays}** active days`
      )
      .addFields(
        { name: "Top Tracks", value: topTracksText, inline: false },
        { name: "Top Artists", value: topArtistsText, inline: false }
      )
      .setImage("attachment://cadence-wrapped.png")
      .setFooter({ text: `${stats.periodLabel} · Timezone: ${stats.timezone}` });

    if (stats.scope === "guild" && stats.topListeners.length > 0) {
      embed.addFields({
        name: "Most Active Listeners",
        value: stats.topListeners
          .slice(0, 5)
          .map((l, i) => `**${i + 1}.** ${l.username} (\`${l.plays} plays\`)`)
          .join("\n"),
        inline: false,
      });
    }
    return embed;
  }

  async sendWrappedDm(userId: string, stats: ListeningStatsDTO): Promise<void> {
    const user =
      this.client.users.cache.get(userId) ??
      (await this.client.users.fetch(userId).catch(() => null));
    if (!user) {
      throw new Error("Could not find your Discord user profile to send a DM.");
    }
    const png = renderWrappedCardPng(stats);
    const file = new AttachmentBuilder(png, { name: "cadence-wrapped.png" });
    const embed = this.buildWrappedEmbed(stats);
    await user.send({ embeds: [embed], files: [file] });
  }

  private async runMonthlyWrappedCheck(): Promise<void> {
    if (!this.isReady()) return;
    const now = new Date();
    const guilds = this.db.getMonthlyWrappedGuilds();

    for (const g of guilds) {
      const zoned = getZonedDateTime(now, g.timezone);
      if (zoned.day !== 1 || zoned.hour < 9) continue;
      if (g.lastWrappedMonth === zoned.prevMonthKey) continue;

      const guild = this.client.guilds.cache.get(g.guildId);
      if (!guild) continue;
      const stats = this.db.getListeningStats({
        scope: "guild",
        period: "month",
        guildId: g.guildId,
        title: `${guild.name} Monthly Wrapped`,
        timezone: g.timezone,
        targetMonthKey: zoned.prevMonthKey,
      });
      if (stats.totalPlays === 0) {
        this.db.markGuildWrappedSent(g.guildId, zoned.prevMonthKey);
        continue;
      }

      if (g.channelId) {
        const ch =
          guild.channels.cache.get(g.channelId) ??
          (await guild.channels.fetch(g.channelId).catch(() => null));
        if (ch && ch.isTextBased() && "send" in ch) {
          const png = renderWrappedCardPng(stats);
          const file = new AttachmentBuilder(png, { name: "cadence-wrapped.png" });
          const embed = this.buildWrappedEmbed(stats);
          await ch.send({ embeds: [embed], files: [file] }).catch(() => {});
        }
      }

      this.db.markGuildWrappedSent(g.guildId, zoned.prevMonthKey);
    }

    // Send personal Monthly Wrapped DMs at most once per opted-in user per month
    const sysTz = this.db.getSystemTimezone();
    const sysZoned = getZonedDateTime(now, sysTz);
    if (sysZoned.day === 1 && sysZoned.hour >= 9) {
      const pendingDmUsers = this.db.getPendingMonthlyWrappedDmUsers(sysZoned.prevMonthKey);
      for (const uid of pendingDmUsers) {
        const cachedUser = this.client.users.cache.get(uid);
        const userStats = this.db.getListeningStats({
          scope: "user",
          period: "month",
          userId: uid,
          title: `${cachedUser?.globalName || cachedUser?.username || "Your"} Monthly Wrapped`,
          timezone: sysTz,
          targetMonthKey: sysZoned.prevMonthKey,
        });
        if (userStats.totalPlays > 0) {
          await this.sendWrappedDm(uid, userStats).catch(() => {});
        }
        this.db.markUserWrappedDmSent(uid, sysZoned.prevMonthKey);
      }
    }
  }

  async resolveUserGuildContext(
    userId: string,
    oauthGuilds: DiscordOAuthGuild[]
  ): Promise<GuildSummaryDTO[]> {
    const lookups: Promise<unknown>[] = [];
    if (oauthGuilds.length > 0) {
      for (const og of oauthGuilds) {
        const botGuild = this.client.guilds.cache.get(og.id);
        if (!botGuild || botGuild.ownerId === userId || botGuild.members.cache.has(userId)) {
          continue;
        }
        lookups.push(
          Promise.race([
            botGuild.members.fetch(userId).catch(() => null),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
          ])
        );
        if (lookups.length >= 25) break;
      }
    } else if (this.client.guilds.cache.size > 0) {
      // When OAuth /users/@me/guilds fails (e.g. expired access token after restart or Discord 429),
      // verify membership directly against the bot's active guilds so mutual servers never disappear.
      for (const guild of this.client.guilds.cache.values()) {
        if (guild.ownerId === userId || guild.members.cache.has(userId)) continue;
        lookups.push(
          Promise.race([
            guild.members.fetch(userId).catch(() => null),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
          ])
        );
        if (lookups.length >= 25) break;
      }
    }
    if (lookups.length > 0) {
      await Promise.allSettled(lookups);
    }
    return this.getUserGuildContext(userId, oauthGuilds);
  }

  getUserGuildContext(userId: string, oauthGuilds: DiscordOAuthGuild[]): GuildSummaryDTO[] {
    const summaries: GuildSummaryDTO[] = [];
    const seenGuildIds = new Set<string>();

    for (const og of oauthGuilds) {
      seenGuildIds.add(og.id);
      const botGuild = this.client.guilds.cache.get(og.id);
      const perms = BigInt(og.permissions || "0");
      const canManage =
        Boolean(og.owner) ||
        (perms & PermissionsBitField.Flags.Administrator) !== 0n ||
        (perms & PermissionsBitField.Flags.ManageGuild) !== 0n;

      const member = botGuild?.members.cache.get(userId);
      const inVoice = Boolean(
        botGuild?.voiceStates.cache.get(userId)?.channelId ?? member?.voice.channelId
      );
      const player = botGuild ? this.music.getPlayer(og.id) : undefined;
      const hasActivePlayer = Boolean(player && (player.playing || player.paused || player.queue.current));
      const isOwner = Boolean(og.owner) || botGuild?.ownerId === userId;
      const effectiveCanManage = botGuild
        ? member
          ? this.isGuildAdmin(og.id, userId)
          : canManage || this.isBotOwner(userId) || isOwner
        : canManage || this.isBotOwner(userId);
      const allowedRoles = botGuild ? this.db.getGuildSettings(og.id).accessRoleIds ?? [] : [];
      const hasAccess = botGuild
        ? member || this.isBotOwner(userId) || isOwner
          ? this.hasGuildAccess(og.id, userId)
          : canManage || allowedRoles.length === 0
        : true;
      const accessTier = botGuild
        ? member || this.isBotOwner(userId) || isOwner
          ? this.getUserAccessTier(og.id, userId)
          : canManage
            ? "admin"
            : allowedRoles.length === 0
              ? "user"
              : "none"
        : this.isBotOwner(userId)
          ? "bot_owner"
          : isOwner
            ? "server_owner"
            : canManage
              ? "admin"
              : "user";

      summaries.push({
        id: og.id,
        name: botGuild?.name || og.name,
        iconUrl: og.icon
          ? `https://cdn.discordapp.com/icons/${og.id}/${og.icon}.webp?size=128`
          : botGuild?.iconURL({ size: 128 }) ?? null,
        botPresent: Boolean(botGuild),
        canManage: effectiveCanManage,
        isOwner,
        hasAccess,
        accessTier,
        inVoice,
        hasActivePlayer,
        memberCount: botGuild?.memberCount,
      });
    }

    // Fallback: include any mutual guild from the bot's live cache missing from OAuth results
    for (const botGuild of this.client.guilds.cache.values()) {
      if (seenGuildIds.has(botGuild.id)) continue;
      const member = botGuild.members.cache.get(userId);
      const isOwner = botGuild.ownerId === userId;
      if (!member && !isOwner) continue;

      const inVoice = Boolean(member?.voice.channelId);
      const player = this.music.getPlayer(botGuild.id);
      const hasActivePlayer = Boolean(
        player && (player.playing || player.paused || player.queue.current)
      );
      summaries.push({
        id: botGuild.id,
        name: botGuild.name,
        iconUrl: botGuild.iconURL({ size: 128 }) ?? null,
        botPresent: true,
        canManage: this.isGuildAdmin(botGuild.id, userId),
        isOwner,
        hasAccess: this.hasGuildAccess(botGuild.id, userId),
        accessTier: this.getUserAccessTier(botGuild.id, userId),
        inVoice,
        hasActivePlayer,
        memberCount: botGuild.memberCount,
      });
    }

    // Sort: user currently in VC first -> active player -> bot present -> alphabetical
    summaries.sort((a, b) => {
      if (a.inVoice !== b.inVoice) return a.inVoice ? -1 : 1;
      if (a.hasActivePlayer !== b.hasActivePlayer) return a.hasActivePlayer ? -1 : 1;
      if (a.botPresent !== b.botPresent) return a.botPresent ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return summaries;
  }

  async start(): Promise<void> {
    if (!config.hasBotToken) {
      console.warn(
        "[Bot] DISCORD_TOKEN is not configured yet. Complete setup in the web onboarding wizard."
      );
      return;
    }
    await this.client.login(config.discordToken);
  }

  private syncDefaultSearchPlatform(): void {
    if (this.music.manager.options.playerOptions) {
      this.music.manager.options.playerOptions.defaultSearchPlatform =
        config.defaultSearchSource as SearchPlatform;
    }
  }

  async startAndWaitReady(timeoutMs = 15_000): Promise<void> {
    if (!config.hasBotToken) {
      throw new Error("Discord Bot Token is required.");
    }

    if (this.isReady()) {
      this.syncDefaultSearchPlatform();
      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const readyPromise = new Promise<void>((resolve, reject) => {
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onError = (err: Error) => {
        cleanup();
        reject(err);
      };
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        this.client.off(Events.ClientReady, onReady);
        this.client.off(Events.Error, onError);
      };

      timer = setTimeout(() => {
        cleanup();
        reject(new Error("Timed out waiting for Discord Gateway connection."));
      }, timeoutMs);

      this.client.once(Events.ClientReady, onReady);
      this.client.once(Events.Error, onError);
    });

    try {
      this.syncDefaultSearchPlatform();
      await Promise.all([this.client.login(config.discordToken), readyPromise]);
    } catch (error) {
      await this.resetClient();
      const rawMsg = error instanceof Error ? error.message : String(error);
      const lower = rawMsg.toLowerCase();
      if (lower.includes("disallowed intents")) {
        throw new Error(
          "Discord rejected login because Privileged Gateway Intents are disabled. In Discord Developer Portal -> Bot, enable both Server Members Intent and Message Content Intent, then try again."
        );
      }
      if (lower.includes("invalid token")) {
        throw new Error(
          "Invalid Discord Bot Token. Double-check the token copied from Discord Developer Portal -> Bot."
        );
      }
      throw new Error(rawMsg || "Failed to connect Discord bot.");
    }
  }

  async stop(): Promise<void> {
    for (const guildId of [...this.controllerMessages.keys()]) {
      await this.deleteControllerMessage(guildId).catch(() => {});
    }
    for (const guildId of [...this.statusMessages.keys()]) {
      await this.clearStatusMessage(guildId).catch(() => {});
    }
    for (const guildId of [...this.recentBotReplies.keys()]) {
      await this.clearBotReplies(guildId).catch(() => {});
    }
    this.clearControllerState();
    await this.music.destroy();
    this.ready = false;
    this.client.destroy();
  }

  private async hydrateBotOwnerIds(): Promise<void> {
    try {
      const app = await this.client.application?.fetch();
      const owner = app?.owner;
      if (owner) {
        if ("members" in owner && owner.members) {
          for (const memberId of owner.members.keys()) {
            this.botOwnerIds.add(memberId);
          }
        } else if ("id" in owner && owner.id) {
          this.botOwnerIds.add(owner.id);
        }
      }
    } catch {
      // Non-fatal: falls back to config.ownerUserId
    }
  }

  private registerDiscordListeners(): void {
    this.client.on("raw", (data) => {
      this.music.manager.sendRawData(data).catch(() => {});
    });

    this.client.once(Events.ClientReady, async (readyClient) => {
      this.ready = true;
      console.log(`[Bot] Logged in as ${readyClient.user.tag} (${readyClient.user.id})`);

      await this.hydrateBotOwnerIds();

      this.refreshBotPresence();

      // Run slash command sync immediately (primary instance only) and independently of Lavalink initialization
      const initTasks: Promise<unknown>[] = [
        this.music.init(readyClient.user.id, readyClient.user.username).catch((error) => {
          console.error("[Lavalink] Failed to initialize manager:", error);
        }),
      ];
      if (!this.isWorkerInstance) {
        initTasks.push(
          this.registerSlashCommands().catch((error) => {
            console.error("[Bot] Failed to register slash commands:", error);
          })
        );
      }
      await Promise.all(initTasks);

      if (!this.isWorkerInstance && !this.wrappedSchedulerTimer) {
        this.wrappedSchedulerTimer = setInterval(() => {
          void this.runMonthlyWrappedCheck().catch(() => {});
        }, 15 * 60_000);
        void this.runMonthlyWrappedCheck().catch(() => {});
      }
    });

    this.client.on(Events.GuildCreate, async (guild) => {
      if (!this.db.getOwnerOnlyInvites()) return;
      if (this.getBotOwnerIds().length === 0) {
        await this.hydrateBotOwnerIds();
      }
      const botOwnerIds = this.getBotOwnerIds();
      if (botOwnerIds.length === 0) return;

      let auditLogAvailable = false;
      let auditLogExecutorId: string | null = null;
      try {
        const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 5 });
        auditLogAvailable = true;
        const botUserId = this.client.user?.id;
        const now = Date.now();
        for (const entry of logs.entries.values()) {
          if (botUserId && entry.targetId === botUserId && now - entry.createdTimestamp < 120_000) {
            auditLogExecutorId = entry.executorId ?? null;
            break;
          }
        }
      } catch {
        // Bot may not have ViewAuditLog permission in the new server
      }

      let ownerCanManageInGuild = false;
      if (!auditLogAvailable || !auditLogExecutorId) {
        for (const ownerId of botOwnerIds) {
          const member = await guild.members.fetch(ownerId).catch(() => null);
          if (
            member &&
            (member.permissions.has(PermissionsBitField.Flags.Administrator) ||
              member.permissions.has(PermissionsBitField.Flags.ManageGuild))
          ) {
            ownerCanManageInGuild = true;
            break;
          }
        }
      }

      const authorized = isGuildInviteAuthorized({
        ownerOnlyInvites: true,
        botOwnerIds,
        guildOwnerId: guild.ownerId,
        auditLogAvailable,
        auditLogExecutorId,
        ownerCanManageInGuild,
      });

      if (!authorized) {
        console.warn(
          `[Security] Leaving unauthorized server "${guild.name}" (${guild.id}) - Owner-Only Invites is enabled.`
        );
        await guild.leave().catch((err) => {
          console.error(`[Security] Failed to leave unauthorized server ${guild.id}:`, err);
        });
        const primaryOwnerId = botOwnerIds[0];
        if (primaryOwnerId) {
          const ownerUser = await this.client.users.fetch(primaryOwnerId).catch(() => null);
          if (ownerUser) {
            const notice = this.buildBotEmbed(
              `Declined an unauthorized server invite to **${guild.name}** (\`${guild.id}\`) because **Owner-Only Invites** is enabled in System Settings.`,
              { title: "Unauthorized Server Invite Blocked", tone: "warn" }
            );
            await ownerUser.send({ embeds: [notice] }).catch(() => {});
          }
        }
      }
    });

    this.client.on(Events.VoiceStateUpdate, (oldState, newState) => {
      const guildId = newState.guild.id;
      const player = this.music.getPlayer(guildId);

      // Bot itself was disconnected externally
      if (newState.id === this.client.user?.id && oldState.channelId && !newState.channelId) {
        if (player) {
          player.destroy("Disconnected from voice channel").catch(() => {});
        }
        this.onGuildStateChange(guildId);
        return;
      }

      if (player) {
        const botVcId =
          (newState.id === this.client.user?.id ? newState.channelId : null) ??
          newState.guild.members.me?.voice.channelId ??
          player.voiceChannelId ??
          null;
        if (
          botVcId &&
          (oldState.channelId === botVcId ||
            newState.channelId === botVcId ||
            newState.id === this.client.user?.id)
        ) {
          const breakdown = this.music.getVoiceListenerBreakdown(guildId, botVcId);
          const channelChanged = oldState.channelId !== newState.channelId;
          const deafChanged =
            Boolean(oldState.deaf || oldState.selfDeaf || oldState.serverDeaf) !==
            Boolean(newState.deaf || newState.selfDeaf || newState.serverDeaf);
          if (channelChanged || deafChanged) {
            console.log(
              `[Voice] Guild ${guildId} vc=${botVcId}: eligible=${breakdown.eligibleHumans} (humans=${breakdown.humans}, deafened=${breakdown.deafenedHumans}, bots=${breakdown.bots}) -> ${breakdown.eligibleHumans === 0 ? "empty" : "occupied"}`
            );
          }
          if (breakdown.eligibleHumans === 0) {
            this.music.handleVoiceChannelEmpty(guildId, botVcId);
          } else {
            this.music.handleVoiceChannelOccupied(guildId);
          }
        }
      }

      this.onGuildStateChange(guildId);

      // Automatically switch the user's active web server when they join a voice channel
      if (
        newState.id !== this.client.user?.id &&
        !newState.member?.user.bot &&
        newState.channelId &&
        newState.channelId !== oldState.channelId &&
        this.hasGuildAccess(guildId, newState.id)
      ) {
        this.onUserVoiceGuildChange(newState.id, guildId);
      }
    });

    this.client.on(Events.InteractionCreate, async (interaction) => {
      try {
        await this.handleInteraction(interaction);
      } catch (error) {
        console.error("[Bot] Interaction error:", error);
      }
    });

    this.client.on(Events.MessageCreate, async (message) => {
      try {
        await this.handlePrefixMessage(message);
      } catch (error) {
        console.error("[Bot] Prefix command error:", error);
      }
    });
  }

  static buildSlashCommandDefinitions() {
    const builders = [
      new SlashCommandBuilder()
        .setName("play")
        .setDescription("Play a song or playlist from YouTube, Spotify, Deezer, SoundCloud, or URL")
        .addStringOption((opt) =>
          opt
            .setName("query")
            .setDescription("Song name or URL")
            .setRequired(true)
            .setAutocomplete(true)
        )
        .addStringOption((opt) =>
          opt
            .setName("source")
            .setDescription("Search platform")
            .addChoices(...SEARCH_SOURCES)
        ),
      new SlashCommandBuilder()
        .setName("playnow")
        .setDescription("Insert a song at the front of the queue and play it immediately")
        .addStringOption((opt) =>
          opt
            .setName("query")
            .setDescription("Song name or URL")
            .setRequired(true)
            .setAutocomplete(true)
        )
        .addStringOption((opt) =>
          opt
            .setName("source")
            .setDescription("Search platform")
            .addChoices(...SEARCH_SOURCES)
        ),
      new SlashCommandBuilder()
        .setName("playnext")
        .setDescription("Queue a song or playlist to play right after the current track")
        .addStringOption((opt) =>
          opt
            .setName("query")
            .setDescription("Song name or URL")
            .setRequired(true)
            .setAutocomplete(true)
        )
        .addStringOption((opt) =>
          opt
            .setName("source")
            .setDescription("Search platform")
            .addChoices(...SEARCH_SOURCES)
        ),
      new SlashCommandBuilder()
        .setName("search")
        .setDescription("Search for tracks and pick one to play")
        .addStringOption((opt) =>
          opt
            .setName("query")
            .setDescription("Search keywords")
            .setRequired(true)
            .setAutocomplete(true)
        )
        .addStringOption((opt) =>
          opt
            .setName("source")
            .setDescription("Search platform")
            .addChoices(...SEARCH_SOURCES.filter((s) => s.value !== "auto"))
        ),
      new SlashCommandBuilder().setName("pause").setDescription("Pause playback"),
      new SlashCommandBuilder().setName("resume").setDescription("Resume playback"),
      new SlashCommandBuilder()
        .setName("skip")
        .setDescription("Skip the current track or jump ahead")
        .addIntegerOption((opt) =>
          opt.setName("amount").setDescription("Number of tracks to skip").setMinValue(1).setMaxValue(50)
        ),
      new SlashCommandBuilder().setName("back").setDescription("Play the previous track"),
      new SlashCommandBuilder()
        .setName("seek")
        .setDescription("Seek to a timestamp in seconds")
        .addIntegerOption((opt) =>
          opt.setName("seconds").setDescription("Position in seconds").setRequired(true).setMinValue(0)
        ),
      new SlashCommandBuilder().setName("stop").setDescription("Stop playback and leave voice channel"),
      new SlashCommandBuilder().setName("queue").setDescription("Show the current music queue"),
      new SlashCommandBuilder()
        .setName("related")
        .setDescription("Show songs related to the current track and queue them as Play Next or Add to Queue"),
      new SlashCommandBuilder().setName("nowplaying").setDescription("Show the currently playing track"),
      new SlashCommandBuilder()
        .setName("volume")
        .setDescription("Set player volume (0 - 100%)")
        .addIntegerOption((opt) =>
          opt.setName("percent").setDescription("Volume percentage").setRequired(true).setMinValue(0).setMaxValue(100)
        ),
      new SlashCommandBuilder()
        .setName("loop")
        .setDescription("Set repeat mode")
        .addStringOption((opt) =>
          opt
            .setName("mode")
            .setDescription("Repeat mode")
            .setRequired(true)
            .addChoices(
              { name: "Off", value: "off" },
              { name: "Track", value: "track" },
              { name: "Queue", value: "queue" }
            )
        ),
      new SlashCommandBuilder().setName("connect").setDescription("Connect Cadence to your voice channel"),
      new SlashCommandBuilder().setName("replay").setDescription("Restart the current track from the beginning"),
      new SlashCommandBuilder()
        .setName("skipto")
        .setDescription("Jump directly to a track position in the queue")
        .addIntegerOption((opt) =>
          opt.setName("position").setDescription("1-based queue position").setRequired(true).setMinValue(1)
        ),
      new SlashCommandBuilder()
        .setName("forward")
        .setDescription("Fast-forward the current track")
        .addIntegerOption((opt) =>
          opt.setName("seconds").setDescription("Seconds to jump forward (default 10)").setMinValue(1).setMaxValue(600)
        ),
      new SlashCommandBuilder()
        .setName("rewind")
        .setDescription("Rewind the current track")
        .addIntegerOption((opt) =>
          opt.setName("seconds").setDescription("Seconds to jump backward (default 10)").setMinValue(1).setMaxValue(600)
        ),
      new SlashCommandBuilder()
        .setName("move")
        .setDescription("Move a queued track to another position")
        .addIntegerOption((opt) =>
          opt.setName("from").setDescription("Current 1-based queue position").setRequired(true).setMinValue(1)
        )
        .addIntegerOption((opt) =>
          opt.setName("to").setDescription("Target 1-based queue position").setRequired(true).setMinValue(1)
        ),
      new SlashCommandBuilder()
        .setName("swap")
        .setDescription("Swap two tracks in the upcoming queue")
        .addIntegerOption((opt) =>
          opt.setName("first").setDescription("First 1-based queue position").setRequired(true).setMinValue(1)
        )
        .addIntegerOption((opt) =>
          opt.setName("second").setDescription("Second 1-based queue position").setRequired(true).setMinValue(1)
        ),
      new SlashCommandBuilder().setName("history").setDescription("Show recently played tracks in this session"),
      new SlashCommandBuilder().setName("grab").setDescription("Send the currently playing track to your DMs"),
      new SlashCommandBuilder().setName("shuffle").setDescription("Shuffle the upcoming queue"),
      new SlashCommandBuilder()
        .setName("remove")
        .setDescription("Remove a track from the queue by position")
        .addIntegerOption((opt) =>
          opt.setName("position").setDescription("1-based queue position").setRequired(true).setMinValue(1)
        ),
      new SlashCommandBuilder().setName("clear").setDescription("Clear all upcoming tracks from the queue"),
      new SlashCommandBuilder().setName("autoplay").setDescription("Toggle automatic recommended playback"),
      new SlashCommandBuilder()
        .setName("filter")
        .setDescription("Apply an audio filter preset")
        .addStringOption((opt) =>
          opt
            .setName("preset")
            .setDescription("Filter preset")
            .setRequired(true)
            .addChoices(...FILTER_CHOICES)
        )
        .addBooleanOption((opt) =>
          opt
            .setName("stack")
            .setDescription("Stack with active filters instead of replacing")
        ),
      new SlashCommandBuilder()
        .setName("speed")
        .setDescription("Adjust playback speed (0.5x - 2.0x)")
        .addNumberOption((opt) =>
          opt.setName("value").setDescription("Speed multiplier (1.0 = normal)").setRequired(true).setMinValue(0.5).setMaxValue(2.0)
        ),
      new SlashCommandBuilder()
        .setName("pitch")
        .setDescription("Adjust playback pitch (0.5x - 2.0x)")
        .addNumberOption((opt) =>
          opt.setName("value").setDescription("Pitch multiplier (1.0 = normal)").setRequired(true).setMinValue(0.5).setMaxValue(2.0)
        ),
      new SlashCommandBuilder().setName("cleareffect").setDescription("Reset all audio filters, speed, and pitch effects"),
      new SlashCommandBuilder()
        .setName("sleeptimer")
        .setDescription("Set or cancel a sleep timer to pause playback or disconnect")
        .addIntegerOption((opt) =>
          opt
            .setName("minutes")
            .setDescription("Minutes until sleep timer triggers (1 - 480)")
            .setMinValue(1)
            .setMaxValue(480)
        )
        .addStringOption((opt) =>
          opt
            .setName("mode")
            .setDescription("End of current song or turn off timer")
            .addChoices(
              { name: "End of Current Song", value: "end_of_track" },
              { name: "Turn Off", value: "off" }
            )
        )
        .addStringOption((opt) =>
          opt
            .setName("action")
            .setDescription("What happens when the sleep timer finishes")
            .addChoices(
              { name: "Pause Playback", value: "pause" },
              { name: "Disconnect Bot", value: "disconnect" }
            )
        ),
      new SlashCommandBuilder().setName("lyrics").setDescription("Fetch lyrics for the current track"),
      new SlashCommandBuilder()
        .setName("playlist")
        .setDescription("Manage your personal playlists")
        .addSubcommand((sub) => sub.setName("list").setDescription("List your saved playlists"))
        .addSubcommand((sub) =>
          sub
            .setName("view")
            .setDescription("View tracks inside a saved playlist")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Playlist name").setRequired(true).setAutocomplete(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("create")
            .setDescription("Create a new playlist")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Playlist name").setRequired(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("add")
            .setDescription("Save the currently playing track to a playlist")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Playlist name").setRequired(true).setAutocomplete(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("savequeue")
            .setDescription("Save the current track and queue to a playlist")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Playlist name").setRequired(true).setAutocomplete(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("remove")
            .setDescription("Remove a track from a playlist by 1-based position")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Playlist name").setRequired(true).setAutocomplete(true)
            )
            .addIntegerOption((opt) =>
              opt.setName("position").setDescription("1-based track position").setRequired(true).setMinValue(1)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("rename")
            .setDescription("Rename one of your playlists")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Current playlist name").setRequired(true).setAutocomplete(true)
            )
            .addStringOption((opt) =>
              opt.setName("new_name").setDescription("New playlist name").setRequired(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("play")
            .setDescription("Queue all tracks from a saved playlist")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Playlist name").setRequired(true).setAutocomplete(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("import")
            .setDescription("Import a playlist from a supported URL")
            .addStringOption((opt) =>
              opt.setName("url").setDescription("Playlist URL").setRequired(true)
            )
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Optional custom playlist name").setMaxLength(60)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("sync")
            .setDescription("Re-sync an imported playlist from its source URL")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Playlist name").setRequired(true).setAutocomplete(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("delete")
            .setDescription("Delete one of your playlists")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Playlist name").setRequired(true).setAutocomplete(true)
            )
        ),
      new SlashCommandBuilder()
        .setName("community")
        .setDescription("Manage and play shared server Community Playlists")
        .addSubcommand((sub) =>
          sub.setName("list").setDescription("List all Community Playlists in this server")
        )
        .addSubcommand((sub) =>
          sub
            .setName("view")
            .setDescription("View tracks and contributors in a Community Playlist")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Community playlist name").setRequired(true).setAutocomplete(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("create")
            .setDescription("Create a new shared Community Playlist for this server")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Playlist name").setRequired(true).setMaxLength(64)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("add")
            .setDescription("Add the current song or a search query to a Community Playlist")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Community playlist name").setRequired(true).setAutocomplete(true)
            )
            .addStringOption((opt) =>
              opt.setName("query").setDescription("Song name or URL (leave empty for current song)")
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("savequeue")
            .setDescription("Save the current queue into a server Community Playlist")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Community playlist name").setRequired(true).setMaxLength(64).setAutocomplete(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("play")
            .setDescription("Play a server Community Playlist in your voice channel")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Community playlist name").setRequired(true).setAutocomplete(true)
            )
            .addBooleanOption((opt) =>
              opt.setName("shuffle").setDescription("Shuffle tracks before playing")
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("remove")
            .setDescription("Remove a track from a Community Playlist by position")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Community playlist name").setRequired(true).setAutocomplete(true)
            )
            .addIntegerOption((opt) =>
              opt.setName("position").setDescription("1-based track position").setRequired(true).setMinValue(1)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("rename")
            .setDescription("Rename a Community Playlist")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Current Community playlist name").setRequired(true).setAutocomplete(true)
            )
            .addStringOption((opt) =>
              opt.setName("newname").setDescription("New playlist name").setRequired(true).setMaxLength(64)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("delete")
            .setDescription("Delete a Community Playlist")
            .addStringOption((opt) =>
              opt.setName("name").setDescription("Community playlist name").setRequired(true).setAutocomplete(true)
            )
        ),
      new SlashCommandBuilder()
        .setName("wrapped")
        .setDescription("View your personal or server listening stats and Wrapped PNG card")
        .addStringOption((opt) =>
          opt
            .setName("scope")
            .setDescription("Personal or Server stats")
            .addChoices(
              { name: "Personal", value: "user" },
              { name: "Server", value: "guild" }
            )
        )
        .addStringOption((opt) =>
          opt
            .setName("period")
            .setDescription("Time period to summarize")
            .addChoices(
              { name: "This Month", value: "month" },
              { name: "This Year", value: "year" },
              { name: "All Time", value: "all" }
            )
        )
        .addBooleanOption((opt) =>
          opt.setName("dm").setDescription("Send the Wrapped card image to your DMs")
        ),
      new SlashCommandBuilder()
        .setName("restore")
        .setDescription("Restore the last saved queue session for this server"),
      new SlashCommandBuilder()
        .setName("settings")
        .setDescription("Configure server settings (Manage Server required)")
        .addSubcommand((sub) => sub.setName("view").setDescription("View current server settings"))
        .addSubcommand((sub) =>
          sub
            .setName("volume")
            .setDescription("Set default volume")
            .addIntegerOption((opt) =>
              opt.setName("percent").setDescription("0 - 100").setRequired(true).setMinValue(0).setMaxValue(100)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("247")
            .setDescription("Toggle 24/7 stay-in-channel mode")
            .addBooleanOption((opt) =>
              opt.setName("enabled").setDescription("Keep bot connected when idle").setRequired(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("autoplay")
            .setDescription("Toggle default Autoplay for this server")
            .addBooleanOption((opt) =>
              opt.setName("enabled").setDescription("Enable Autoplay by default").setRequired(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("dj")
            .setDescription("Set or clear the DJ role")
            .addRoleOption((opt) => opt.setName("role").setDescription("Leave empty to clear DJ role"))
        )
        .addSubcommand((sub) =>
          sub
            .setName("duplicates")
            .setDescription("Allow or block duplicate tracks in queue")
            .addBooleanOption((opt) =>
              opt.setName("allow").setDescription("Allow duplicates").setRequired(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("prefix")
            .setDescription("Change text command prefix")
            .addStringOption((opt) =>
              opt.setName("value").setDescription("New prefix (1-5 chars)").setRequired(true).setMaxLength(5)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("emptyvc")
            .setDescription("Configure auto-pause when voice channel is empty")
            .addBooleanOption((opt) =>
              opt
                .setName("enabled")
                .setDescription("Pause playback when voice channel is empty and resume on join")
                .setRequired(true)
            )
            .addIntegerOption((opt) =>
              opt
                .setName("seconds")
                .setDescription("How long song continues to play when VC is empty (0 - 300s)")
                .setMinValue(0)
                .setMaxValue(300)
            )
            .addIntegerOption((opt) =>
              opt
                .setName("disconnect_minutes")
                .setDescription("Auto-disconnect minutes after extended auto-pause (0 = Never, max 120)")
                .setMinValue(0)
                .setMaxValue(120)
            )
            .addBooleanOption((opt) =>
              opt
                .setName("ignore_deafened")
                .setDescription("Ignore self-deafened / server-deafened members when checking if VC is empty")
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("playnext")
            .setDescription("Toggle queueing tracks to play next by default on /play")
            .addBooleanOption((opt) =>
              opt
                .setName("enabled")
                .setDescription("Make /play queue tracks at the front (Play Next) by default")
                .setRequired(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("related")
            .setDescription("Set default action for Discord /related (Play Next or Add to Queue)")
            .addStringOption((opt) =>
              opt
                .setName("mode")
                .setDescription("Default /related enqueue action")
                .setRequired(true)
                .addChoices(
                  { name: "Add to Queue", value: "end" },
                  { name: "Play Next", value: "next" }
                )
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("maxhistory")
            .setDescription("Set max play history entries kept per listener (0 = Unlimited)")
            .addIntegerOption((opt) =>
              opt
                .setName("count")
                .setDescription("0 for Unlimited, or 1 - 10000")
                .setRequired(true)
                .setMinValue(0)
                .setMaxValue(10000)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("lyrics")
            .setDescription("Toggle live synced lyrics in Discord chat")
            .addBooleanOption((opt) =>
              opt
                .setName("enabled")
                .setDescription("Display live line-by-line synced lyrics during playback")
                .setRequired(true)
            )
            .addBooleanOption((opt) =>
              opt
                .setName("keep_newest")
                .setDescription("Delete and repost lyrics as newest message when other chat messages arrive")
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("ytmvideos")
            .setDescription("Hide Official Video / Music Video tracks when searching YouTube Music")
            .addBooleanOption((opt) =>
              opt
                .setName("hide_videos")
                .setDescription("Filter out Official Video / Music Video titles on YouTube Music")
                .setRequired(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("guard")
            .setDescription("Configure Max Track Duration and Song/Artist Blacklist")
            .addIntegerOption((opt) =>
              opt
                .setName("max_duration_minutes")
                .setDescription("Max track length in minutes (0 = Unlimited, max 360)")
                .setMinValue(0)
                .setMaxValue(360)
            )
            .addStringOption((opt) =>
              opt
                .setName("blacklist_add")
                .setDescription("Add a track ID, artist, or keyword to the server blacklist")
                .setMaxLength(80)
            )
            .addStringOption((opt) =>
              opt
                .setName("blacklist_remove")
                .setDescription("Remove a term from the server blacklist")
                .setMaxLength(80)
            )
            .addBooleanOption((opt) =>
              opt.setName("blacklist_clear").setDescription("Clear all blacklisted terms")
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("requestchannel")
            .setDescription("Set or clear a dedicated music request channel (queue by typing song names)")
            .addChannelOption((opt) =>
              opt
                .setName("channel")
                .setDescription("Dedicated text channel (leave empty to disable)")
                .addChannelTypes(ChannelType.GuildText)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("voteskip")
            .setDescription("Configure listener Vote-Skip threshold for non-DJ members")
            .addBooleanOption((opt) =>
              opt.setName("enabled").setDescription("Enable Vote-Skip").setRequired(true)
            )
            .addIntegerOption((opt) =>
              opt
                .setName("percent")
                .setDescription("Percent of VC listeners needed to skip (10 - 100)")
                .setMinValue(10)
                .setMaxValue(100)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("queue")
            .setDescription("Configure per-user queue limit and Fair Queue round-robin mode")
            .addBooleanOption((opt) =>
              opt.setName("fair_queue").setDescription("Interleave queued tracks round-robin by user")
            )
            .addIntegerOption((opt) =>
              opt
                .setName("max_tracks_per_user")
                .setDescription("Max queued tracks per non-DJ listener (0 = Unlimited, max 100)")
                .setMinValue(0)
                .setMaxValue(100)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("timezone")
            .setDescription("Set the server timezone (IANA name, e.g. Asia/Tokyo or America/New_York)")
            .addStringOption((opt) =>
              opt
                .setName("zone")
                .setDescription("IANA timezone (e.g. UTC, Asia/Jakarta, America/New_York, Europe/London)")
                .setRequired(true)
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("wrapped")
            .setDescription("Configure scheduled monthly Server Wrapped PNG cards")
            .addBooleanOption((opt) =>
              opt.setName("enabled").setDescription("Post monthly Server Wrapped card").setRequired(true)
            )
            .addChannelOption((opt) =>
              opt
                .setName("channel")
                .setDescription("Text channel to post monthly Server Wrapped cards")
                .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            )
        )
        .addSubcommand((sub) =>
          sub.setName("reset").setDescription("Reset all server settings back to factory defaults")
        )
        .addSubcommand((sub) =>
          sub.setName("panel").setDescription("Open the interactive Components v2 server settings panel")
        )
        .addSubcommand((sub) =>
          sub
            .setName("roles")
            .setDescription("Configure DJ, Access, and Admin roles")
            .addStringOption((opt) =>
              opt
                .setName("target")
                .setDescription("Which role tier to configure")
                .setRequired(true)
                .addChoices(
                  { name: "DJ Role", value: "dj" },
                  { name: "Access Roles", value: "access" },
                  { name: "Admin Roles", value: "admin" }
                )
            )
            .addStringOption((opt) =>
              opt
                .setName("action")
                .setDescription("Action to perform")
                .setRequired(true)
                .addChoices(
                  { name: "Add", value: "add" },
                  { name: "Remove", value: "remove" },
                  { name: "Set", value: "set" },
                  { name: "Clear", value: "clear" }
                )
            )
            .addRoleOption((opt) =>
              opt.setName("role").setDescription("Target Discord role (omit when clearing)")
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("channels")
            .setDescription("Configure allowed text and voice channels")
            .addStringOption((opt) =>
              opt
                .setName("target")
                .setDescription("Which restriction list to update")
                .setRequired(true)
                .addChoices(
                  { name: "Allowed Text Channels", value: "allowedtext" },
                  { name: "Allowed Voice Channels", value: "allowedvoice" }
                )
            )
            .addStringOption((opt) =>
              opt
                .setName("action")
                .setDescription("Action to perform")
                .setRequired(true)
                .addChoices(
                  { name: "Add", value: "add" },
                  { name: "Remove", value: "remove" },
                  { name: "Clear", value: "clear" }
                )
            )
            .addChannelOption((opt) =>
              opt
                .setName("channel")
                .setDescription("Target text or voice channel (omit when clearing)")
                .addChannelTypes(
                  ChannelType.GuildText,
                  ChannelType.GuildAnnouncement,
                  ChannelType.GuildVoice,
                  ChannelType.GuildStageVoice
                )
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("vcstatus")
            .setDescription("Configure voice channel status and Now Playing announcements")
            .addBooleanOption((opt) =>
              opt.setName("enabled").setDescription("Update voice channel status with current song")
            )
            .addStringOption((opt) =>
              opt
                .setName("template")
                .setDescription("Status template ({title}, {artist}, {duration})")
                .setMaxLength(200)
            )
            .addBooleanOption((opt) =>
              opt.setName("announce").setDescription("Auto-post Now Playing controller on track start")
            )
        )
        .addSubcommand((sub) =>
          sub
            .setName("sponsorblock")
            .setDescription("Configure SponsorBlock auto-skip and TTS announcements")
            .addBooleanOption((opt) =>
              opt.setName("enabled").setDescription("Auto-skip sponsor and non-music segments")
            )
            .addStringOption((opt) =>
              opt
                .setName("segments")
                .setDescription("Comma-separated segment types (e.g. sponsor,selfpromo,intro)")
                .setMaxLength(200)
            )
            .addBooleanOption((opt) =>
              opt.setName("tts").setDescription("Enable TTS announcements when idle")
            )
        ),
      new SlashCommandBuilder()
        .setName("removedupes")
        .setDescription("Remove duplicate tracks from the upcoming queue"),
      new SlashCommandBuilder()
        .setName("leavecleanup")
        .setDescription("Remove queued tracks from members who left the voice channel"),
      new SlashCommandBuilder()
        .setName("removerange")
        .setDescription("Remove a range of tracks from the upcoming queue")
        .addIntegerOption((opt) =>
          opt.setName("start").setDescription("Start 1-based queue position").setRequired(true).setMinValue(1)
        )
        .addIntegerOption((opt) =>
          opt.setName("end").setDescription("End 1-based queue position").setRequired(true).setMinValue(1)
        ),
      new SlashCommandBuilder()
        .setName("reverse")
        .setDescription("Reverse the order of upcoming tracks in the queue"),
      new SlashCommandBuilder()
        .setName("bump")
        .setDescription("Move a queued track to play next")
        .addIntegerOption((opt) =>
          opt.setName("position").setDescription("1-based queue position").setRequired(true).setMinValue(1)
        ),
      new SlashCommandBuilder()
        .setName("eq")
        .setDescription("Adjust the 15-band equalizer preset, band gain, or audio output")
        .addStringOption((opt) =>
          opt
            .setName("preset")
            .setDescription("Equalizer preset")
            .addChoices(...EQ_PRESET_CHOICES)
        )
        .addIntegerOption((opt) =>
          opt.setName("band").setDescription("Band index (0 - 14)").setMinValue(0).setMaxValue(14)
        )
        .addNumberOption((opt) =>
          opt
            .setName("gain")
            .setDescription("Band gain (-0.25 to 1.0)")
            .setMinValue(-0.25)
            .setMaxValue(1.0)
        )
        .addStringOption((opt) =>
          opt
            .setName("output")
            .setDescription("Audio output channel mode")
            .addChoices(
              { name: "Stereo", value: "stereo" },
              { name: "Mono", value: "mono" },
              { name: "Left", value: "left" },
              { name: "Right", value: "right" }
            )
        ),
      new SlashCommandBuilder()
        .setName("radio")
        .setDescription("Play a live radio station or stream URL")
        .addStringOption((opt) =>
          opt
            .setName("station")
            .setDescription("Built-in station name or direct stream URL")
            .setRequired(true)
            .setAutocomplete(true)
        ),
      new SlashCommandBuilder()
        .setName("quiz")
        .setDescription("Start a music guessing quiz game in your voice channel")
        .addSubcommand((sub) =>
          sub
            .setName("start")
            .setDescription("Start a new music quiz session")
            .addIntegerOption((opt) =>
              opt.setName("rounds").setDescription("Number of rounds (3 - 15)").setMinValue(3).setMaxValue(15)
            )
            .addStringOption((opt) =>
              opt
                .setName("source")
                .setDescription("Track source for the quiz")
                .addChoices(...QUIZ_SOURCE_CHOICES)
            )
            .addStringOption((opt) =>
              opt
                .setName("playlist")
                .setDescription("Personal playlist name when source is Personal Playlist")
            )
        )
        .addSubcommand((sub) =>
          sub.setName("stop").setDescription("Stop the active music quiz")
        )
        .addSubcommand((sub) =>
          sub.setName("status").setDescription("Show current quiz round and scoreboard")
        ),
      new SlashCommandBuilder()
        .setName("whoknows")
        .setDescription("See who listens to an artist the most in this server")
        .addStringOption((opt) =>
          opt.setName("artist").setDescription("Artist name (defaults to current track artist)")
        ),
      new SlashCommandBuilder()
        .setName("leaderboard")
        .setDescription("Show the server listening leaderboard")
        .addStringOption((opt) =>
          opt
            .setName("period")
            .setDescription("Time period to rank")
            .addChoices(
              { name: "This Month", value: "month" },
              { name: "This Year", value: "year" },
              { name: "All Time", value: "all" }
            )
        ),
      new SlashCommandBuilder()
        .setName("tts")
        .setDescription("Speak a short message aloud in your voice channel")
        .addStringOption((opt) =>
          opt
            .setName("text")
            .setDescription("Message to speak (max 300 chars)")
            .setRequired(true)
            .setMaxLength(300)
        )
        .addStringOption((opt) =>
          opt.setName("voice").setDescription("Optional Flowery TTS voice name").setMaxLength(64)
        ),
      new SlashCommandBuilder().setName("dashboard").setDescription("Get the link to the Cadence web dashboard"),
      new SlashCommandBuilder().setName("help").setDescription("Show all Cadence music commands and controls"),
      new SlashCommandBuilder().setName("ping").setDescription("Check bot and Lavalink latency"),
    ];

    return builders.map((builder) => {
      builder
        .setContexts(InteractionContextType.Guild)
        .setIntegrationTypes(ApplicationIntegrationType.GuildInstall);
      const loc = DISCORD_COMMAND_LOCALIZATIONS[builder.name];
      if (loc?.name) {
        builder.setNameLocalizations(loc.name as LocalizationMap);
      }
      if (loc?.description) {
        builder.setDescriptionLocalizations(loc.description as LocalizationMap);
      }
      return builder;
    });
  }

  async registerSlashCommands(maxAttempts = 3, retryDelayMs = 1500): Promise<string[]> {
    if (!this.client.application) {
      return [];
    }

    const builders = CadenceBot.buildSlashCommandDefinitions();
    const payload = builders.map((b) => b.toJSON());
    const expectedNames = payload.map((cmd) => cmd.name);

    let lastError: unknown;
    for (let attempt = 1; attempt <= Math.max(1, maxAttempts); attempt++) {
      try {
        // Avoid redundant global overwrites on restart when Discord's live commands already match
        const existingCmds =
          typeof this.client.application.commands.fetch === "function"
            ? await this.client.application.commands.fetch().catch(() => null)
            : null;
        if (existingCmds && existingCmds.size === payload.length) {
          const existingByName = new Map([...existingCmds.values()].map((c) => [c.name, c]));
          const liveNames = [...existingByName.keys()].toSorted().join(",");
          const targetNames = expectedNames.toSorted().join(",");
          const sameDescriptionsAndOptions =
            liveNames === targetNames &&
            payload.every((target) => {
              const live = existingByName.get(target.name);
              if (!live) return false;
              const liveOpts = Array.isArray(live.options) ? live.options.length : 0;
              const targetOpts = Array.isArray(target.options) ? target.options.length : 0;
              return live.description === target.description && liveOpts === targetOpts;
            });
          if (sameDescriptionsAndOptions) {
            console.log(
              `[Bot] Global slash commands already up to date (${payload.length} commands).`
            );
            await this.clearStaleGuildSlashCommands();
            return [...existingByName.keys()];
          }
        }

        const registered = await this.client.application.commands.set(payload);
        const registeredNames = registered
          ? [...registered.values()].map((cmd) => cmd.name)
          : expectedNames;
        const missing = expectedNames.filter((name) => !registeredNames.includes(name));
        if (missing.length > 0) {
          throw new Error(
            `Discord command sync response missing commands: ${missing.map((n) => `/${n}`).join(", ")}`
          );
        }

        console.log(
          `[Bot] Synced ${payload.length} global slash commands: ${expectedNames.map((n) => `/${n}`).join(", ")}`
        );

        // Clear any legacy guild-scoped commands so stale guild copies never shadow global commands
        await this.clearStaleGuildSlashCommands();
        return registeredNames;
      } catch (error) {
        lastError = error;
        console.error(
          `[Bot] Failed to sync global slash commands (attempt ${attempt}/${maxAttempts}):`,
          error
        );
        if (attempt < maxAttempts && retryDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error("Failed to sync global slash commands.");
  }

  private async clearStaleGuildSlashCommands(): Promise<void> {
    for (const guild of this.client.guilds.cache.values()) {
      try {
        const existing = await guild.commands.fetch();
        if (existing.size > 0) {
          await guild.commands.set([]);
          console.log(
            `[Bot] Cleared ${existing.size} stale guild-scoped command(s) in ${guild.name} (${guild.id}).`
          );
        }
      } catch {
        // Non-fatal: ignore guilds where command fetch/clear is unavailable
      }
    }
  }

  private scheduleControllerUpdate(guildId: string): void {
    if (!this.controllerMessages.has(guildId)) return;
    const existingTimer = this.controllerTimers.get(guildId);
    if (existingTimer) clearTimeout(existingTimer);
    const timer = setTimeout(() => {
      this.controllerTimers.delete(guildId);
      void this.invokeController(guildId, { repostIfStale: false });
    }, 350);
    this.controllerTimers.set(guildId, timer);
  }

  private enqueueControllerTask(guildId: string, fn: () => Promise<void>): Promise<void> {
    const prev = this.controllerQueues.get(guildId) ?? Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(fn)
      .finally(() => {
        if (this.controllerQueues.get(guildId) === next) {
          this.controllerQueues.delete(guildId);
        }
      });
    this.controllerQueues.set(guildId, next);
    return next;
  }

  private async deleteMessageRef(ref: { channelId: string; messageId: string }): Promise<void> {
    try {
      const ch =
        this.client.channels.cache.get(ref.channelId) ??
        (await this.client.channels.fetch(ref.channelId).catch(() => null));
      if (ch && ch.isTextBased() && "messages" in ch) {
        const msg = await ch.messages.fetch(ref.messageId).catch(() => null);
        if (msg) await msg.delete().catch(() => {});
      }
    } catch {
      // Ignore missing permissions or already-deleted messages
    }
  }

  private async clearStatusMessage(guildId: string): Promise<void> {
    const existingTimer = this.statusMessageTimers.get(guildId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.statusMessageTimers.delete(guildId);
    }
    const ref = this.statusMessages.get(guildId);
    this.statusMessages.delete(guildId);
    if (ref) {
      await this.deleteMessageRef(ref);
    }
  }

  private async clearBotReplies(guildId: string): Promise<void> {
    const list = this.recentBotReplies.get(guildId);
    this.recentBotReplies.delete(guildId);
    if (!list) return;
    for (const item of list) {
      if (item.timer) clearTimeout(item.timer);
      await this.deleteMessageRef(item);
    }
  }

  private trackBotReply(
    guildId: string,
    channelId: string,
    messageId: string,
    ttlMs = 20_000
  ): void {
    const list = this.recentBotReplies.get(guildId) ?? [];
    // Delete previous non-controller bot messages in this guild so chat stays tidy
    while (list.length > 0) {
      const prev = list.shift()!;
      if (prev.timer) clearTimeout(prev.timer);
      if (prev.messageId !== messageId) {
        void this.deleteMessageRef(prev);
      }
    }
    const entry: { channelId: string; messageId: string; timer?: ReturnType<typeof setTimeout> } = {
      channelId,
      messageId,
    };
    entry.timer = setTimeout(() => {
      const current = this.recentBotReplies.get(guildId);
      if (current) {
        const idx = current.indexOf(entry);
        if (idx >= 0) current.splice(idx, 1);
      }
      void this.deleteMessageRef(entry);
    }, ttlMs);
    list.push(entry);
    this.recentBotReplies.set(guildId, list);
  }

  private async editAndTrackReply(
    guildId: string,
    interaction: ChatInputCommandInteraction,
    payload: Parameters<ChatInputCommandInteraction["editReply"]>[0],
    track = true,
    ttlMs = 20_000
  ): Promise<void> {
    const normalized =
      typeof payload === "string"
        ? { content: "", embeds: [this.buildBotEmbed(payload, { guildId })] }
        : payload;
    await interaction.editReply(normalized);
    if (!track) return;
    const reply = await interaction.fetchReply().catch(() => null);
    if (reply) {
      this.trackBotReply(guildId, reply.channelId, reply.id, ttlMs);
    }
  }

  private async postVoiceStatusMessage(guildId: string, text: string): Promise<void> {
    await this.enqueueControllerTask(guildId, async () => {
      const player = this.music.getPlayer(guildId);
      const existingCtrl = this.controllerMessages.get(guildId);
      const targetChannelId =
        player?.textChannelId || player?.voiceChannelId || existingCtrl?.channelId;

      await this.clearStatusMessage(guildId);
      if (!targetChannelId) return;

      const ch =
        this.client.channels.cache.get(targetChannelId) ??
        (await this.client.channels.fetch(targetChannelId).catch(() => null));
      if (!ch || !ch.isTextBased() || !("send" in ch)) return;

      const guildName = this.client.guilds.cache.get(guildId)?.name ?? "Discord Server";
      const botAvatarUrl = this.client.user?.displayAvatarURL({ size: 128 }) ?? undefined;
      const isResume = /resumed playback/i.test(text);
      const isDisconnect = /disconnected from voice channel/i.test(text);
      const isPaused = /paused playback/i.test(text);

      const title = isResume
        ? "Playback Resumed"
        : isDisconnect
          ? "Disconnected from Voice"
          : isPaused
            ? "Playback Paused"
            : "Voice Channel Empty";

      const embed = new EmbedBuilder()
        .setColor(isResume ? BRAND_COLOR : INACTIVE_COLOR)
        .setAuthor({
          name: `Music Controller | ${guildName}`,
          ...(botAvatarUrl ? { iconURL: botAvatarUrl } : {}),
        })
        .setTitle(title)
        .setDescription(text);

      const sent = await ch.send({ embeds: [embed] }).catch(() => null);
      if (sent) {
        this.statusMessages.set(guildId, { channelId: ch.id, messageId: sent.id });
        // Auto-clean transient resume/disconnect notices after 20s; keep pause notice until resolved
        if (/resumed playback|disconnected from voice channel/i.test(text)) {
          const timer = setTimeout(() => {
            this.statusMessageTimers.delete(guildId);
            const cur = this.statusMessages.get(guildId);
            if (cur && cur.messageId === sent.id) {
              this.statusMessages.delete(guildId);
              void this.deleteMessageRef(cur);
            }
          }, 20_000);
          this.statusMessageTimers.set(guildId, timer);
        }
      }
    });
  }

  private async deleteControllerMessage(guildId: string): Promise<void> {
    const pendingTimer = this.controllerTimers.get(guildId);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.controllerTimers.delete(guildId);
    }
    await this.enqueueControllerTask(guildId, async () => {
      const ref = this.controllerMessages.get(guildId);
      this.controllerMessages.delete(guildId);
      if (!ref) return;
      await this.deleteMessageRef(ref);
    });
  }

  private async invokeController(
    guildId: string,
    opts: { repostIfStale?: boolean; forceChannelId?: string; forcePost?: boolean } = {}
  ): Promise<void> {
    await this.enqueueControllerTask(guildId, async () => {
      const player = this.music.getPlayer(guildId);
      const existing = this.controllerMessages.get(guildId);
      const targetChannelId =
        opts.forceChannelId || player?.textChannelId || player?.voiceChannelId || existing?.channelId;
      if (!targetChannelId) return;

      const ch =
        this.client.channels.cache.get(targetChannelId) ??
        (await this.client.channels.fetch(targetChannelId).catch(() => null));
      if (!ch || !ch.isTextBased() || !("send" in ch) || !("messages" in ch)) return;

      const state = this.music.serializePlayer(guildId);
      if (!state.current && !existing && !opts.forcePost) {
        return;
      }

      const payload = this.buildNowPlayingPayload(guildId);

      // Move to new channel cleanly if commanded from another channel
      if (existing && existing.channelId !== targetChannelId) {
        try {
          const oldCh =
            this.client.channels.cache.get(existing.channelId) ??
            (await this.client.channels.fetch(existing.channelId).catch(() => null));
          if (oldCh && oldCh.isTextBased() && "messages" in oldCh) {
            const oldMsg = await oldCh.messages.fetch(existing.messageId).catch(() => null);
            if (oldMsg) await oldMsg.delete().catch(() => {});
          }
        } catch {
          // Ignore cleanup errors
        }
        this.controllerMessages.delete(guildId);
      }

      const currentRef = this.controllerMessages.get(guildId);
      if (currentRef) {
        let shouldRepost = Boolean(opts.forcePost);
        if (!shouldRepost && opts.repostIfStale) {
          try {
            const recent = await ch.messages.fetch({ limit: 5 });
            shouldRepost = !recent.has(currentRef.messageId);
          } catch {
            shouldRepost = false;
          }
        }

        if (shouldRepost) {
          const oldMsg = await ch.messages.fetch(currentRef.messageId).catch(() => null);
          if (oldMsg) await oldMsg.delete().catch(() => {});
          this.controllerMessages.delete(guildId);
          const sent = await ch.send(payload).catch(() => null);
          if (sent) {
            this.controllerMessages.set(guildId, { channelId: ch.id, messageId: sent.id });
          }
          return;
        }

        const existingMsg = await ch.messages.fetch(currentRef.messageId).catch(() => null);
        if (existingMsg) {
          await existingMsg.edit(payload).catch(() => {});
          return;
        }
        this.controllerMessages.delete(guildId);
      }

      if (state.current || opts.forcePost) {
        const sent = await ch.send(payload).catch(() => null);
        if (sent) {
          this.controllerMessages.set(guildId, { channelId: ch.id, messageId: sent.id });
        }
      }
    });
  }

  private buildNowPlayingPayload(guildId: string): {
    embeds: EmbedBuilder[];
    components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
  } {
    const state = this.music.serializePlayer(guildId);
    const track = state.current;
    const settings = this.db.getGuildSettings(guildId);
    const botAvatarUrl = this.client.user?.displayAvatarURL({ size: 128 }) ?? undefined;

    if (!track) {
      const inactiveEmbed = new EmbedBuilder()
        .setColor(INACTIVE_COLOR)
        .setTitle("There are no songs playing right now")
        .setDescription(
          `Use \`/play\` or open the [Cadence Dashboard](${config.dashboardUrl}) to queue music.`
        );
      if (botAvatarUrl) {
        inactiveEmbed.setAuthor({
          name: `Music Controller | ${state.guildName}`,
          iconURL: botAvatarUrl,
        });
      }

      const linkRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new ButtonBuilder()
          .setLabel("Open Dashboard")
          .setStyle(ButtonStyle.Link)
          .setURL(config.dashboardUrl)
      );
      return { embeds: [inactiveEmbed], components: [linkRow] };
    }

    const djLabel = settings.djRoleId
      ? `<@&${settings.djRoleId}>`
      : track.requester
        ? `<@${track.requester.id}>`
        : "Auto";
    const requesterMention = track.requester ? `<@${track.requester.id}>` : "Autoplay";
    const durationLabel = track.isStream ? "LIVE" : formatDuration(track.duration);
    const loopLabel =
      state.repeatMode === "track" ? "Track" : state.repeatMode === "queue" ? "Queue" : "Off";

    const footerParts = [
      `Queue Length: ${state.queue.length}`,
      `Duration: ${durationLabel}`,
      `Volume: ${state.volume}%`,
    ];
    if (state.paused) {
      footerParts.push(state.autoPausedEmptyVc ? "Paused (Empty VC)" : "Paused");
    }
    if (loopLabel !== "Off") footerParts.push(`Loop: ${loopLabel}`);
    if (state.sleepTimer) {
      if (state.sleepTimer.mode === "end_of_track") {
        footerParts.push("Sleep: End of track");
      } else if (state.sleepTimer.endsAt) {
        const remMins = Math.max(1, Math.ceil((state.sleepTimer.endsAt - Date.now()) / 60_000));
        footerParts.push(`Sleep: ${remMins}m`);
      }
    }
    if (state.voteSkip?.active) {
      footerParts.push(`Vote-Skip: ${state.voteSkip.voters.length}/${state.voteSkip.required}`);
    }

    const safeTitle = track.title.replace(/```/g, "'''").slice(0, 180);
    const embed = new EmbedBuilder()
      .setColor(getSourceColor(track.sourceName))
      .setAuthor({
        name: `Music Controller | ${state.voiceChannelName || state.guildName}`,
        iconURL: botAvatarUrl,
      })
      .setDescription(
        `**Now Playing:**\n\`\`\`[${safeTitle}]\`\`\`\n**Link:** [Click Me](${track.uri || config.dashboardUrl}) | **Requester:** ${requesterMention} | **DJ:** ${djLabel}`
      )
      .setFooter({ text: footerParts.join(" | ") });

    if (track.artworkUrl) {
      embed.setImage(track.artworkUrl);
    }

    const row1 = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("cadence:back")
        .setEmoji("⏮️")
        .setLabel("Back")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(state.previous.length === 0 && track.isStream),
      new ButtonBuilder()
        .setCustomId("cadence:pause")
        .setEmoji(state.paused ? "▶️" : "⏸️")
        .setLabel(state.paused ? "Resume" : "Pause")
        .setStyle(state.paused ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("cadence:skip")
        .setEmoji("⏭️")
        .setLabel("Skip")
        .setStyle(ButtonStyle.Secondary)
    );

    const row2 = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("cadence:stop")
        .setEmoji("⏹️")
        .setLabel("Leave")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId("cadence:fav")
        .setEmoji("❤️")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(track.isStream),
      new ButtonBuilder()
        .setCustomId("cadence:queue")
        .setEmoji("📋")
        .setLabel("Queue")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("cadence:add")
        .setLabel("+ Add")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setEmoji("🌐")
        .setLabel("Web")
        .setStyle(ButtonStyle.Link)
        .setURL(config.dashboardUrl)
    );

    return { embeds: [embed], components: [row1, row2] };
  }

  private async replyError(interaction: ChatInputCommandInteraction, message: string): Promise<void> {
    const embed = this.buildBotEmbed(message, {
      tone: "error",
      guildId: interaction.guildId ?? undefined,
    });
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply({ content: "", embeds: [embed], components: [] }).catch(() => {});
      if (interaction.guildId) {
        const reply = await interaction.fetchReply().catch(() => null);
        if (reply && !reply.flags.has(MessageFlags.Ephemeral)) {
          this.trackBotReply(interaction.guildId, reply.channelId, reply.id, 15_000);
        }
      }
    } else {
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }

  private requireSameVoice(guildId: string, member: GuildMember): string {
    if (!this.hasGuildAccess(guildId, member.id)) {
      throw new Error("You don't have a Discord role with access to Cadence in this server.");
    }
    const memberVc = member.voice.channel;
    if (!memberVc) {
      throw new Error("Join a voice channel first.");
    }
    if (
      memberVc.type !== ChannelType.GuildVoice &&
      memberVc.type !== ChannelType.GuildStageVoice
    ) {
      throw new Error("Unsupported voice channel type.");
    }
    const player = this.music.getPlayer(guildId);
    if (player?.voiceChannelId && player.voiceChannelId !== memberVc.id) {
      throw new Error(`I am already playing in <#${player.voiceChannelId}>.`);
    }
    const allowedVoice = this.db.getGuildSettings(guildId).allowedVoiceChannelIds ?? [];
    if (allowedVoice.length > 0 && !allowedVoice.includes(memberVc.id)) {
      throw new Error(
        `Music playback is restricted to: ${allowedVoice.map((id) => `<#${id}>`).join(", ")}.`
      );
    }
    return memberVc.id;
  }

  private checkAllowedTextChannel(
    guildId: string,
    member: GuildMember,
    channelId: string,
    locale: SupportedLocale = "en"
  ): void {
    if (this.isGuildAdmin(guildId, member.id)) return;
    const allowedText = this.db.getGuildSettings(guildId).allowedTextChannelIds ?? [];
    if (allowedText.length > 0 && !allowedText.includes(channelId)) {
      throw new Error(
        `${dt(locale, "channel_restricted")} Allowed: ${allowedText.map((id) => `<#${id}>`).join(", ")}.`
      );
    }
  }

  private requirePrivileged(guildId: string, userId: string): void {
    if (!this.music.isPrivileged(guildId, userId)) {
      throw new Error("You need Manage Server, the DJ role, or to be alone in voice to do that.");
    }
  }

  private async handleAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
    const focused = interaction.options.getFocused(true);
    const rawQuery = String(focused.value || "").trim();
    const qLowerFilter = rawQuery.toLowerCase();

    if (interaction.commandName === "radio" && focused.name === "station") {
      const matches = RADIO_STATIONS.filter(
        (s) =>
          !qLowerFilter ||
          s.id.toLowerCase().includes(qLowerFilter) ||
          s.name.toLowerCase().includes(qLowerFilter) ||
          s.genre.toLowerCase().includes(qLowerFilter)
      )
        .slice(0, 25)
        .map((s) => ({
          name: `${s.name} - ${s.genre}`.slice(0, 100),
          value: s.id,
        }));
      await interaction.respond(matches).catch(() => {});
      return;
    }

    if (interaction.commandName === "playlist" && focused.name === "name") {
      const playlists = this.db.getUserPlaylists(interaction.user.id);
      const matches = playlists
        .filter((p) => !qLowerFilter || p.name.toLowerCase().includes(qLowerFilter))
        .slice(0, 25)
        .map((p) => ({
          name: `${p.name} (${p.tracks.length} tracks)`.slice(0, 100),
          value: p.name.slice(0, 100),
        }));
      await interaction.respond(matches).catch(() => {});
      return;
    }

    if (interaction.commandName === "community" && focused.name === "name" && interaction.guildId) {
      const playlists = this.db.getGuildPlaylists(interaction.guildId);
      const matches = playlists
        .filter((p) => !qLowerFilter || p.name.toLowerCase().includes(qLowerFilter))
        .slice(0, 25)
        .map((p) => ({
          name: `${p.name} (${p.tracks.length} tracks)`.slice(0, 100),
          value: p.name.slice(0, 100),
        }));
      await interaction.respond(matches).catch(() => {});
      return;
    }

    if (
      interaction.commandName !== "play" &&
      interaction.commandName !== "playnow" &&
      interaction.commandName !== "playnext" &&
      interaction.commandName !== "search"
    ) {
      return;
    }
    if (focused.name !== "query") return;

    const raw = String(focused.value || "").trim();
    const userPrefs = this.db.getUserPreferences(interaction.user.id);
    const explicitSource = interaction.options.getString("source") as SearchSource | null;
    const resolvedSource: SearchSource =
      explicitSource && explicitSource !== "auto" ? explicitSource : userPrefs.defaultSearchSource;

    const choiceValue = (t: TrackDTO): string => {
      if (t.uri && t.uri.length > 0 && t.uri.length <= 100) {
        return t.uri;
      }
      return `${t.author} - ${t.title}`.trim().slice(0, 100);
    };

    const formatTrackChoice = (prefix: string, t: TrackDTO) => {
      const dur = t.isStream ? "LIVE" : formatDuration(t.duration);
      const label = `${prefix} [${dur}] ${t.author} - ${t.title}`.trim().slice(0, 100);
      const val = choiceValue(t);
      return { name: label, value: val };
    };

    const recentTracks: TrackDTO[] = [];
    const seenRecentIds = new Set<string>();
    for (const entry of this.db.getPlayHistory(interaction.user.id, 30)) {
      if (entry.track.identifier && !seenRecentIds.has(entry.track.identifier)) {
        seenRecentIds.add(entry.track.identifier);
        recentTracks.push(entry.track);
      }
    }
    for (const pinned of this.db.getPinnedTracks(interaction.user.id, 10)) {
      if (pinned.track.identifier && !seenRecentIds.has(pinned.track.identifier)) {
        seenRecentIds.add(pinned.track.identifier);
        recentTracks.push(pinned.track);
      }
    }

    if (raw.length < 2) {
      const choices: { name: string; value: string }[] = [];
      const seenValues = new Set<string>();
      for (const track of recentTracks) {
        const choice = formatTrackChoice("🕒", track);
        if (!choice.value || seenValues.has(choice.value.toLowerCase())) continue;
        seenValues.add(choice.value.toLowerCase());
        choices.push(choice);
        if (choices.length >= 25) break;
      }
      await interaction.respond(choices).catch(() => {});
      return;
    }

    if (/^https?:\/\//i.test(raw)) {
      await interaction
        .respond([
          {
            name: `🔗 Play link: ${raw}`.slice(0, 100),
            value: raw.slice(0, 100),
          },
        ])
        .catch(() => {});
      return;
    }

    const qLower = raw.toLowerCase();
    const matchingRecent = recentTracks
      .filter(
        (t) =>
          t.title.toLowerCase().includes(qLower) || t.author.toLowerCase().includes(qLower)
      )
      .slice(0, 4);

    const guildHideMv = interaction.guildId
      ? this.db.getGuildSettings(interaction.guildId).ytmHideMusicVideos
      : false;
    const cacheKey = `${resolvedSource}:${guildHideMv ? "nomv" : "all"}:${qLower}`;
    const { tracks: searchTracks, suggestions: ytSuggestions } = await this.autocompleteCache
      .getOrCompute(
        cacheKey,
        async () => {
          const [searchRes, ytSuggestRes] = await Promise.allSettled([
            Promise.race([
              this.music.search(raw, resolvedSource, undefined, interaction.guildId ?? undefined).catch(() => ({
                tracks: [] as TrackDTO[],
                playlistName: null,
              })),
              new Promise<{ tracks: TrackDTO[]; playlistName: null }>((resolve) =>
                setTimeout(() => resolve({ tracks: [], playlistName: null }), 1050)
              ),
            ]),
            (async () => {
              const res = await fetch(
                `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(raw)}`,
                {
                  signal: AbortSignal.timeout(850),
                  headers: { "User-Agent": "Mozilla/5.0" },
                }
              );
              if (!res.ok) return [] as string[];
              const data = (await res.json()) as unknown;
              if (!Array.isArray(data) || !Array.isArray(data[1])) return [] as string[];
              return data[1]
                .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
                .slice(0, 6);
            })(),
          ]);

          return {
            tracks: searchRes.status === "fulfilled" ? searchRes.value.tracks.slice(0, 8) : [],
            suggestions: ytSuggestRes.status === "fulfilled" ? ytSuggestRes.value : [],
          };
        },
        {
          shouldCache: (v) => v.tracks.length > 0 || v.suggestions.length > 0,
        }
      )
      .catch(() => ({ tracks: [] as TrackDTO[], suggestions: [] as string[] }));

    const choices: { name: string; value: string }[] = [];
    const seenValues = new Set<string>();
    const pushChoice = (choice: { name: string; value: string }) => {
      const cleanName = choice.name.trim().slice(0, 100);
      const cleanValue = choice.value.trim().slice(0, 100);
      if (!cleanName || !cleanValue) return;
      const key = cleanValue.toLowerCase();
      if (seenValues.has(key)) return;
      seenValues.add(key);
      choices.push({ name: cleanName, value: cleanValue });
    };

    for (const track of matchingRecent) {
      pushChoice(formatTrackChoice("🕒", track));
    }

    for (const track of searchTracks) {
      pushChoice(formatTrackChoice("🎵", track));
    }

    for (const s of ytSuggestions) {
      pushChoice({ name: `🔍 ${s}`, value: s });
    }

    if (choices.length === 0) {
      pushChoice({ name: `🔍 Search "${raw}"`, value: raw });
    }

    await interaction.respond(choices.slice(0, 25)).catch(() => {});
  }

  private async handleInteraction(interaction: Interaction): Promise<void> {
    if (interaction.isAutocomplete()) {
      await this.handleAutocomplete(interaction);
      return;
    }
    if (interaction.isButton()) {
      await this.handleButton(interaction);
      return;
    }
    if (interaction.isStringSelectMenu()) {
      await this.handleSelectMenu(interaction);
      return;
    }
    if (interaction.isRoleSelectMenu()) {
      await this.handleRoleSelectMenu(interaction);
      return;
    }
    if (interaction.isChannelSelectMenu()) {
      await this.handleChannelSelectMenu(interaction);
      return;
    }
    if (interaction.isModalSubmit()) {
      await this.handleModalSubmit(interaction);
      return;
    }
    if (!interaction.isChatInputCommand()) return;
    if (!interaction.guild || !interaction.member) {
      await interaction.reply({
        embeds: [this.buildBotEmbed("Commands can only be used inside a server.", { tone: "error" })],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const guildId = interaction.guild.id;
    const member = interaction.member as GuildMember;
    const locale: SupportedLocale = resolveDiscordLocale(
      interaction.locale,
      interaction.guild.preferredLocale
    );

    try {
      const publicAccessCommands = new Set(["help", "ping", "dashboard", "settings"]);
      if (interaction.commandName !== "settings") {
        this.checkAllowedTextChannel(guildId, member, interaction.channelId, locale);
      }
      if (
        !publicAccessCommands.has(interaction.commandName) &&
        !this.hasGuildAccess(guildId, member.id)
      ) {
        throw new Error(dt(locale, "no_permission"));
      }

      const isSettingsPanel =
        interaction.commandName === "settings" &&
        interaction.options.getSubcommand() === "panel";

      if (!isSettingsPanel) {
        const ephemeralCommands = new Set([
          "search",
          "nowplaying",
          "dashboard",
          "help",
          "ping",
          "history",
          "grab",
        ]);
        let isEphemeral = ephemeralCommands.has(interaction.commandName);
        if (interaction.commandName === "playlist") {
          isEphemeral = interaction.options.getSubcommand() !== "play";
        } else if (interaction.commandName === "community") {
          const csub = interaction.options.getSubcommand();
          isEphemeral = csub === "list" || csub === "view";
        } else if (interaction.commandName === "wrapped") {
          const scope = (interaction.options.getString("scope") || "user") as WrappedScope;
          const dmOpt = interaction.options.getBoolean("dm");
          const shouldDm = dmOpt ?? scope === "user";
          isEphemeral = shouldDm;
        } else if (interaction.commandName === "settings") {
          isEphemeral = interaction.options.getSubcommand() === "view";
        }
        await interaction.deferReply(isEphemeral ? { flags: MessageFlags.Ephemeral } : undefined);
      }

      switch (interaction.commandName) {
        case "play":
        case "playnow":
        case "playnext": {
          const playNow = interaction.commandName === "playnow";
          const playNext =
            interaction.commandName === "playnext" ||
            (interaction.commandName === "play" &&
              this.db.getGuildSettings(guildId).defaultPlayNext);
          const mode = playNow ? "now" : playNext ? "next" : "end";
          const vcId = this.requireSameVoice(guildId, member);
          const query = interaction.options.getString("query", true);
          const rawSource = (interaction.options.getString("source") || "auto") as SearchSource;
          const source =
            rawSource === "auto"
              ? this.db.getUserPreferences(member.id).defaultSearchSource
              : rawSource;
          const requester = userToRequester(member);
          const { tracks, playlistName } = await this.music.search(query, source, requester, guildId);
          if (tracks.length === 0) {
            await this.editAndTrackReply(guildId, interaction, "No matching tracks were found.");
            return;
          }
          const toQueue = playlistName ? tracks : [tracks[0]];
          const result = await this.music.enqueue(
            guildId,
            vcId,
            toQueue,
            mode,
            requester,
            interaction.channelId,
            playlistName ? { queueName: playlistName } : undefined
          );

          if (playlistName) {
            await this.editAndTrackReply(
              guildId,
              interaction,
              playNow
                ? `Playing **${playlistName}** now (**${result.added}** tracks).`
                : playNext
                  ? `Queued **${result.added}** tracks from **${playlistName}** to play next.`
                  : `Queued **${result.added}** tracks from **${playlistName}**.`
            );
          } else {
            const first = toQueue[0];
            await this.editAndTrackReply(
              guildId,
              interaction,
              playNow
                ? `Playing **${first.title}** by *${first.author}* (\`${formatDuration(first.duration)}\`) now.`
                : playNext
                  ? `Queued **${first.title}** by *${first.author}* (\`${formatDuration(first.duration)}\`) to play next.`
                  : `Queued **${first.title}** by *${first.author}* (\`${formatDuration(first.duration)}\`).`
            );
          }
          void this.invokeController(guildId, {
            repostIfStale: true,
            forceChannelId: interaction.channelId,
          });
          return;
        }

        case "search": {
          this.requireSameVoice(guildId, member);
          const query = interaction.options.getString("query", true);
          const rawSource = (interaction.options.getString("source") || "auto") as SearchSource;
          const source =
            rawSource === "auto"
              ? this.db.getUserPreferences(member.id).defaultSearchSource
              : rawSource;
          const requester = userToRequester(member);
          const { tracks } = await this.music.search(query, source, requester, guildId);
          const top = tracks.slice(0, 10);
          if (top.length === 0) {
            await interaction.editReply({
              embeds: [this.buildBotEmbed("No matching tracks found.", { guildId, tone: "muted" })],
            });
            return;
          }

          const cacheKey = `${guildId}:${member.id}`;
          this.pendingSearchCache.set(cacheKey, top);

          const menu = new StringSelectMenuBuilder()
            .setCustomId(`cadence:pick:${cacheKey}`)
            .setPlaceholder("Choose a track to queue")
            .addOptions(
              top.map((t, idx) => ({
                label: `${idx + 1}. ${t.title}`.slice(0, 100),
                description: `${t.author} • ${formatDuration(t.duration)}`.slice(0, 100),
                value: String(idx),
              }))
            );

          await interaction.editReply({
            embeds: [
              this.buildBotEmbed(
                `Found **${top.length}** results for **${query}**. Pick a track below to queue it.`,
                { title: "Search Results", guildId }
              ),
            ],
            components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
          });
          return;
        }

        case "pause": {
          this.requireSameVoice(guildId, member);
          const settings = this.db.getGuildSettings(guildId);
          if (!this.music.isPrivileged(guildId, member.id)) {
            if (settings.voteSkipEnabled) {
              const vote = await this.music.castVoteAction(guildId, member.id, "pause");
              await this.editAndTrackReply(
                guildId,
                interaction,
                vote.passed
                  ? `Vote-pause passed (**${vote.voters}/${vote.required}**) - toggled playback pause.`
                  : `${member.displayName} voted to pause (**${vote.voters}/${vote.required}** needed).`
              );
              return;
            }
            this.requirePrivileged(guildId, member.id);
          }
          await this.music.setPause(guildId, true);
          await this.editAndTrackReply(guildId, interaction, dt(locale, "paused"));
          return;
        }

        case "resume": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          await this.music.setPause(guildId, false);
          await this.editAndTrackReply(guildId, interaction, dt(locale, "resumed"));
          return;
        }

        case "skip": {
          this.requireSameVoice(guildId, member);
          const amount = interaction.options.getInteger("amount") ?? 1;
          const settings = this.db.getGuildSettings(guildId);
          if (amount === 1 && settings.voteSkipEnabled && !this.music.isPrivileged(guildId, member.id)) {
            const vote = await this.music.castVoteSkip(guildId, member.id);
            await this.editAndTrackReply(
              guildId,
              interaction,
              vote.skipped
                ? `Vote-skip passed (**${vote.voters}/${vote.required}**) - skipped the current track.`
                : `${member.displayName} voted to skip (**${vote.voters}/${vote.required}** needed).`
            );
            return;
          }
          if (!this.music.isPrivileged(guildId, member.id)) {
            this.requirePrivileged(guildId, member.id);
          }
          await this.music.skip(guildId, amount);
          await this.editAndTrackReply(
            guildId,
            interaction,
            amount > 1 ? `Skipped **${amount}** tracks.` : "Skipped current track."
          );
          return;
        }

        case "back": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const outcome = await this.music.previous(guildId);
          await this.editAndTrackReply(
            guildId,
            interaction,
            outcome === "restarted" ? "Restarted current track." : "Playing previous track."
          );
          return;
        }

        case "seek": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const seconds = interaction.options.getInteger("seconds", true);
          await this.music.seek(guildId, seconds * 1000);
          await this.editAndTrackReply(
            guildId,
            interaction,
            `Seeked to **${formatDuration(seconds * 1000)}**.`
          );
          return;
        }

        case "stop": {
          this.requireSameVoice(guildId, member);
          const settings = this.db.getGuildSettings(guildId);
          if (!this.music.isPrivileged(guildId, member.id)) {
            if (settings.voteSkipEnabled) {
              const vote = await this.music.castVoteAction(guildId, member.id, "stop");
              await this.editAndTrackReply(
                guildId,
                interaction,
                vote.passed
                  ? `Vote-stop passed (**${vote.voters}/${vote.required}**) - stopped playback.`
                  : `${member.displayName} voted to stop (**${vote.voters}/${vote.required}** needed).`
              );
              return;
            }
            this.requirePrivileged(guildId, member.id);
          }
          await this.music.stop(guildId);
          await this.editAndTrackReply(guildId, interaction, dt(locale, "stopped"));
          return;
        }

        case "queue": {
          const state = this.music.serializePlayer(guildId);
          await this.editAndTrackReply(
            guildId,
            interaction,
            buildPaginatedQueuePayload(state, 0, locale)
          );
          return;
        }

        case "related": {
          const state = this.music.serializePlayer(guildId);
          if (!state.current) {
            await this.editAndTrackReply(
              guildId,
              interaction,
              "Nothing is playing right now. Play a song first to find related tracks."
            );
            return;
          }
          const requester = userToRequester(member);
          const related = await this.music.getRelatedTracks(state.current, requester, 10);
          if (related.length === 0) {
            await this.editAndTrackReply(
              guildId,
              interaction,
              `No related tracks found for **${state.current.title}**.`
            );
            return;
          }
          const cacheKey = this.createRelatedSession(guildId, member.id, state.current, related);
          const session = this.pendingRelatedCache.get(cacheKey)!;
          await this.editAndTrackReply(
            guildId,
            interaction,
            this.buildRelatedMenuPayload(cacheKey, session),
            true,
            120_000
          );
          return;
        }

        case "nowplaying": {
          await this.invokeController(guildId, {
            repostIfStale: true,
            forceChannelId: interaction.channelId,
            forcePost: true,
          });
          await interaction.editReply({
            embeds: [this.buildBotEmbed("Refreshed the music controller below.", { guildId })],
          });
          return;
        }

        case "volume": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const percent = interaction.options.getInteger("percent", true);
          const updated = await this.music.setVolume(guildId, percent);
          await this.editAndTrackReply(guildId, interaction, `Volume set to **${updated}%**.`);
          return;
        }

        case "loop": {
          this.requireSameVoice(guildId, member);
          const settings = this.db.getGuildSettings(guildId);
          if (!this.music.isPrivileged(guildId, member.id)) {
            if (settings.voteSkipEnabled) {
              const vote = await this.music.castVoteAction(guildId, member.id, "loop");
              await this.editAndTrackReply(
                guildId,
                interaction,
                vote.passed
                  ? `Vote-loop passed (**${vote.voters}/${vote.required}**) - cycled loop mode.`
                  : `${member.displayName} voted to change loop mode (**${vote.voters}/${vote.required}** needed).`
              );
              return;
            }
            this.requirePrivileged(guildId, member.id);
          }
          const mode = interaction.options.getString("mode", true) as RepeatModeType;
          await this.music.setRepeatMode(guildId, mode);
          await this.editAndTrackReply(guildId, interaction, `Loop mode set to **${mode}**.`);
          return;
        }

        case "connect": {
          const vcId = this.requireSameVoice(guildId, member);
          await this.music.connectOnly(guildId, vcId, interaction.channelId);
          await this.editAndTrackReply(guildId, interaction, "Connected to your voice channel.");
          void this.maybeSpeakIdleAnnouncement(
            guildId,
            vcId,
            "Cadence connected to voice chat.",
            userToRequester(member),
            interaction.channelId
          );
          return;
        }

        case "replay": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          await this.music.seek(guildId, 0);
          await this.editAndTrackReply(guildId, interaction, "Restarted the current track.");
          return;
        }

        case "skipto": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const pos = interaction.options.getInteger("position", true);
          await this.music.playTrack(guildId, pos - 1);
          await this.editAndTrackReply(
            guildId,
            interaction,
            `Skipped ahead to track **#${pos}**.`
          );
          return;
        }

        case "forward": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const sec = interaction.options.getInteger("seconds") ?? 10;
          const state = this.music.serializePlayer(guildId);
          if (!state.current || state.current.isStream) {
            throw new Error("Cannot seek inside this track.");
          }
          const target = Math.min(state.current.duration || state.position + sec * 1000, state.position + sec * 1000);
          await this.music.seek(guildId, target);
          await this.editAndTrackReply(
            guildId,
            interaction,
            `Fast-forwarded **${sec}s** to **${formatDuration(target)}**.`
          );
          return;
        }

        case "rewind": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const sec = interaction.options.getInteger("seconds") ?? 10;
          const state = this.music.serializePlayer(guildId);
          if (!state.current || state.current.isStream) {
            throw new Error("Cannot seek inside this track.");
          }
          const target = Math.max(0, state.position - sec * 1000);
          await this.music.seek(guildId, target);
          await this.editAndTrackReply(
            guildId,
            interaction,
            `Rewound **${sec}s** to **${formatDuration(target)}**.`
          );
          return;
        }

        case "move": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const from = interaction.options.getInteger("from", true);
          const to = interaction.options.getInteger("to", true);
          await this.music.moveTrack(guildId, from - 1, to - 1);
          await this.editAndTrackReply(
            guildId,
            interaction,
            `Moved track from position **#${from}** to **#${to}**.`
          );
          return;
        }

        case "swap": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const first = interaction.options.getInteger("first", true);
          const second = interaction.options.getInteger("second", true);
          const swapped = await this.music.swapTracks(guildId, first - 1, second - 1);
          await this.editAndTrackReply(
            guildId,
            interaction,
            `Swapped **#${first}** (${swapped.first.title}) with **#${second}** (${swapped.second.title}).`
          );
          return;
        }

        case "history": {
          const state = this.music.serializePlayer(guildId);
          await interaction.editReply(
            buildPaginatedHistoryPayload(state.previous, interaction.guild.name, 0, locale)
          );
          return;
        }

        case "grab": {
          const state = this.music.serializePlayer(guildId);
          if (!state.current) {
            await interaction.editReply({
              embeds: [this.buildBotEmbed("Nothing is playing right now.", { guildId, tone: "muted" })],
            });
            return;
          }
          const track = state.current;
          const grabEmbed = new EmbedBuilder()
            .setColor(getSourceColor(track.sourceName))
            .setTitle(track.title)
            .setDescription(
              `**Artist:** ${track.author}\n**Duration:** \`${track.isStream ? "LIVE" : formatDuration(track.duration)}\`\n**Server:** ${state.guildName}\n**Link:** [Open Track](${track.uri || config.dashboardUrl})`
            );
          if (track.artworkUrl) {
            grabEmbed.setThumbnail(track.artworkUrl);
          }
          try {
            await member.user.send({ embeds: [grabEmbed] });
            await interaction.editReply({
              embeds: [
                this.buildBotEmbed(`Sent **${track.title}** to your DMs.`, {
                  guildId,
                  tone: "success",
                }),
              ],
            });
          } catch {
            await interaction.editReply({
              embeds: [
                grabEmbed.setFooter({
                  text: "Could not send a DM (check your privacy settings) - shown here instead",
                }),
              ],
            });
          }
          return;
        }

        case "shuffle": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const count = await this.music.shuffle(guildId);
          await this.editAndTrackReply(guildId, interaction, `Shuffled **${count}** tracks.`);
          return;
        }

        case "remove": {
          this.requireSameVoice(guildId, member);
          const pos = interaction.options.getInteger("position", true);
          if (!this.music.canRemoveTrack(guildId, member.id, pos - 1)) {
            throw new Error("Requires DJ role, admin permissions, or being the track requester.");
          }
          const removed = await this.music.removeTrack(guildId, pos - 1);
          await this.editAndTrackReply(
            guildId,
            interaction,
            `Removed **${removed?.title || "track"}** from position #${pos}.`
          );
          return;
        }

        case "clear": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          await this.music.clearQueue(guildId);
          await this.editAndTrackReply(guildId, interaction, "Cleared the upcoming queue.");
          return;
        }

        case "autoplay": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const next = !this.music.isAutoplayEnabled(guildId);
          await this.music.toggleAutoplay(guildId, next);
          await this.editAndTrackReply(
            guildId,
            interaction,
            `Autoplay is now **${next ? "enabled" : "disabled"}**.`
          );
          return;
        }

        case "filter": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const preset = interaction.options.getString("preset", true) as FilterPreset;
          const stack = Boolean(interaction.options.getBoolean("stack"));
          await this.music.applyFilter(guildId, preset, stack ? { stack: true } : undefined);
          await this.editAndTrackReply(
            guildId,
            interaction,
            preset === "none"
              ? "Cleared all audio filters."
              : stack
                ? `Stacked **${preset}** filter.`
                : `Applied **${preset}** filter.`
          );
          return;
        }

        case "speed": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const value = interaction.options.getNumber("value", true);
          const next = await this.music.setTimescale(guildId, { speed: value });
          await this.editAndTrackReply(
            guildId,
            interaction,
            `Playback speed set to **${next.speed}x**.`
          );
          return;
        }

        case "pitch": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const value = interaction.options.getNumber("value", true);
          const next = await this.music.setTimescale(guildId, { pitch: value });
          await this.editAndTrackReply(
            guildId,
            interaction,
            `Playback pitch set to **${next.pitch}x**.`
          );
          return;
        }

        case "cleareffect": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          await this.music.clearEffects(guildId);
          await this.editAndTrackReply(guildId, interaction, "Reset all active audio effects.");
          return;
        }

        case "sleeptimer": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const minutes = interaction.options.getInteger("minutes");
          const rawMode = interaction.options.getString("mode");
          const action = (interaction.options.getString("action") || "pause") as SleepTimerAction;

          if (rawMode === "off" || (minutes === null && !rawMode)) {
            this.music.setSleepTimer(guildId, { mode: "off" });
            await this.editAndTrackReply(guildId, interaction, "Sleep timer turned **off**.");
            return;
          }

          if (rawMode === "end_of_track") {
            this.music.setSleepTimer(guildId, {
              mode: "end_of_track",
              action,
              setBy: member.displayName || member.user.username,
            });
            await this.editAndTrackReply(
              guildId,
              interaction,
              `Sleep timer set for **end of current song** (will ${action === "disconnect" ? "disconnect" : "pause playback"}).`
            );
            return;
          }

          const mins = minutes ?? 30;
          this.music.setSleepTimer(guildId, {
            mode: "duration",
            minutes: mins,
            action,
            setBy: member.displayName || member.user.username,
          });
          await this.editAndTrackReply(
            guildId,
            interaction,
            `Sleep timer set for **${mins} minute${mins === 1 ? "" : "s"}** (will ${action === "disconnect" ? "disconnect" : "pause playback"}).`
          );
          return;
        }

        case "lyrics": {
          const state = this.music.serializePlayer(guildId);
          if (!state.current) {
            await this.editAndTrackReply(guildId, interaction, "Nothing is playing right now.");
            return;
          }
          const lyrics = await fetchLyrics(
            state.current.title,
            state.current.author,
            state.current.duration,
            this.music.getPlayer(guildId)
          );
          if (!lyrics || !lyrics.plainLyrics) {
            await this.editAndTrackReply(
              guildId,
              interaction,
              `No lyrics found for **${state.current.title}**.`
            );
            return;
          }
          const body = (stripEnhancedLrcTags(lyrics.plainLyrics) || lyrics.plainLyrics).slice(0, 3900);
          const embed = new EmbedBuilder()
            .setColor(BRAND_COLOR)
            .setTitle(`${lyrics.title} - ${lyrics.artist}`)
            .setDescription(body)
            .setFooter({ text: `Source: ${lyrics.source}` });
          await this.editAndTrackReply(guildId, interaction, { embeds: [embed] });
          return;
        }

        case "playlist": {
          await this.handlePlaylistCommand(interaction, member);
          return;
        }

        case "community": {
          await this.handleCommunityCommand(interaction, member);
          return;
        }

        case "wrapped": {
          const scope = (interaction.options.getString("scope") || "user") as WrappedScope;
          const period = (interaction.options.getString("period") || "month") as WrappedPeriod;
          const dmOpt = interaction.options.getBoolean("dm");
          const shouldDm = dmOpt ?? scope === "user";
          const settings = this.db.getGuildSettings(guildId);
          const stats = this.db.getListeningStats({
            scope,
            period,
            userId: member.id,
            guildId,
            title:
              scope === "guild"
                ? `${interaction.guild.name} Wrapped`
                : `${member.displayName || member.user.username}'s Wrapped`,
            timezone: settings.timezone,
          });
          if (shouldDm) {
            try {
              await this.sendWrappedDm(member.id, stats);
              await interaction.editReply({
                embeds: [
                  this.buildBotEmbed(
                    `Sent your **${stats.title}** (${stats.periodLabel}) card image to your DMs!`,
                    { guildId, tone: "success" }
                  ),
                ],
              });
            } catch {
              const png = renderWrappedCardPng(stats);
              const file = new AttachmentBuilder(png, { name: "cadence-wrapped.png" });
              await interaction.editReply({
                embeds: [
                  this.buildWrappedEmbed(stats).setFooter({
                    text: "Could not DM you (check privacy settings) - shown privately here instead",
                  }),
                ],
                files: [file],
              });
            }
          } else {
            const png = renderWrappedCardPng(stats);
            const file = new AttachmentBuilder(png, { name: "cadence-wrapped.png" });
            await this.editAndTrackReply(
              guildId,
              interaction,
              {
                embeds: [this.buildWrappedEmbed(stats)],
                files: [file],
              },
              true,
              120_000
            );
          }
          return;
        }

        case "restore": {
          const vcId = this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const res = await this.music.restoreSession(
            guildId,
            vcId,
            userToRequester(member),
            interaction.channelId
          );
          await this.editAndTrackReply(
            guildId,
            interaction,
            `Restored **${res.restored}** track${res.restored === 1 ? "" : "s"} from the last saved session${res.currentTitle ? ` (now playing **${res.currentTitle}**)` : ""}.`
          );
          void this.invokeController(guildId, {
            repostIfStale: true,
            forceChannelId: interaction.channelId,
          });
          return;
        }

        case "removedupes": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const removed = await this.music.removeDuplicates(guildId);
          await this.editAndTrackReply(
            guildId,
            interaction,
            dt(locale, "removed_dupes", { count: removed })
          );
          return;
        }

        case "leavecleanup": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const botVcId =
            this.music.getPlayer(guildId)?.voiceChannelId ??
            interaction.guild.members.me?.voice.channelId ??
            null;
          if (!botVcId) {
            throw new Error("I am not connected to a voice channel.");
          }
          const vc = interaction.guild.channels.cache.get(botVcId);
          const present = new Set<string>();
          if (vc?.isVoiceBased()) {
            for (const m of vc.members.values()) {
              present.add(m.id);
            }
          }
          const removed = await this.music.removeByAbsentUsers(guildId, present);
          await this.editAndTrackReply(
            guildId,
            interaction,
            dt(locale, "leave_cleanup", { count: removed })
          );
          return;
        }

        case "removerange": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const start = interaction.options.getInteger("start", true);
          const end = interaction.options.getInteger("end", true);
          const removed = await this.music.removeRange(guildId, start, end);
          await this.editAndTrackReply(
            guildId,
            interaction,
            dt(locale, "removed_range", { count: removed, start, end })
          );
          return;
        }

        case "reverse": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const count = await this.music.reverseQueue(guildId);
          await this.editAndTrackReply(
            guildId,
            interaction,
            dt(locale, "queue_reversed", { count })
          );
          return;
        }

        case "bump": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const pos = interaction.options.getInteger("position", true);
          const bumped = await this.music.bumpTrack(guildId, pos);
          await this.editAndTrackReply(
            guildId,
            interaction,
            dt(locale, "bumped", { title: bumped.title })
          );
          return;
        }

        case "eq": {
          this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const preset = interaction.options.getString("preset") as FilterPreset | null;
          const band = interaction.options.getInteger("band");
          const gain = interaction.options.getNumber("gain");
          const output = interaction.options.getString("output") as AudioOutputMode | null;

          if (!preset && band === null && gain === null && !output) {
            const state = this.music.serializePlayer(guildId);
            const nonZero = (state.eqBands ?? []).filter((b) => Math.abs(b.gain) > 0.001);
            const summary =
              nonZero.length > 0
                ? nonZero.map((b) => `B${b.band}: ${b.gain > 0 ? "+" : ""}${b.gain}`).join(", ")
                : "Flat (all 0.0)";
            await this.editAndTrackReply(
              guildId,
              interaction,
              `Equalizer: **${summary}** | Output: **${state.audioOutput ?? "stereo"}**`
            );
            return;
          }

          const notes: string[] = [];
          if (preset) {
            await this.music.applyFilter(guildId, preset, { stack: preset !== "none" });
            notes.push(
              preset === "none"
                ? dt(locale, "eq_reset")
                : dt(locale, "eq_updated", { preset })
            );
          }
          if (band !== null || gain !== null) {
            if (band === null || gain === null) {
              throw new Error("Provide both `band` (0-14) and `gain` (-0.25 to 1.0).");
            }
            const bands: EqualizerBandDTO[] = [{ band, gain }];
            await this.music.setEqualizerBands(guildId, bands);
            notes.push(`Set band **${band}** to **${gain >= 0 ? "+" : ""}${gain}**.`);
          }
          if (output) {
            const updatedOut = await this.music.setAudioOutput(guildId, output);
            notes.push(`Audio output set to **${updatedOut}**.`);
          }
          await this.editAndTrackReply(guildId, interaction, notes.join(" "));
          return;
        }

        case "radio": {
          const vcId = this.requireSameVoice(guildId, member);
          const input = interaction.options.getString("station", true).trim();
          const station = findRadioStation(input);
          const streamUrl = station ? station.streamUrl : input;
          const title = station ? `${station.name} (SomaFM)` : "Live Radio";
          if (!station && !/^https?:\/\//i.test(streamUrl)) {
            throw new Error(dt(locale, "radio_not_found"));
          }
          const track = await this.music.playRadioStream(
            guildId,
            vcId,
            streamUrl,
            title,
            userToRequester(member),
            interaction.channelId
          );
          await this.editAndTrackReply(
            guildId,
            interaction,
            dt(locale, "radio_started", { name: station?.name || track.title })
          );
          void this.invokeController(guildId, {
            repostIfStale: true,
            forceChannelId: interaction.channelId,
          });
          return;
        }

        case "quiz": {
          const qsub = interaction.options.getSubcommand();
          if (qsub === "stop") {
            this.requirePrivileged(guildId, member.id);
            const ended = this.quiz.stopQuiz(guildId);
            if (!ended) {
              await this.editAndTrackReply(guildId, interaction, "No music quiz is currently running.");
              return;
            }
            await this.editAndTrackReply(guildId, interaction, dt(locale, "quiz_ended"));
            return;
          }
          if (qsub === "status") {
            const status = this.quiz.getStatus(guildId);
            if (!status) {
              await this.editAndTrackReply(guildId, interaction, "No music quiz is currently running.");
              return;
            }
            await this.editAndTrackReply(guildId, interaction, {
              embeds: [
                buildQuizScoreboardEmbed(
                  `Music Quiz - Round ${status.round}/${status.totalRounds}`,
                  status.scores,
                  `Source: **${status.source}**${status.endsAt ? ` | Ends <t:${Math.floor(status.endsAt / 1000)}:R>` : ""}`
                ),
              ],
            });
            return;
          }
          const vcId = this.requireSameVoice(guildId, member);
          this.requirePrivileged(guildId, member.id);
          const rounds = interaction.options.getInteger("rounds") ?? 5;
          const source = (interaction.options.getString("source") || "pop") as QuizSource;
          const playlistName = interaction.options.getString("playlist")?.trim();
          let playlistTracks: TrackDTO[] | undefined;
          let historyTracks: TrackDTO[] | undefined;
          if (source === "playlist") {
            if (!playlistName) {
              throw new Error("Provide a `playlist` name when using the Personal Playlist source.");
            }
            const pl = this.db.findPlaylistByName(member.id, playlistName);
            if (!pl) {
              throw new Error(`Playlist "${playlistName}" was not found.`);
            }
            playlistTracks = pl.tracks;
          } else if (source === "history") {
            historyTracks = this.db.getPlayHistory(member.id, 100).map((h) => h.track);
          }
          const started = await this.quiz.startQuiz({
            guildId,
            voiceChannelId: vcId,
            textChannelId: interaction.channelId,
            hostId: member.id,
            rounds,
            source,
            playlistTracks,
            historyTracks,
          });
          await this.editAndTrackReply(
            guildId,
            interaction,
            `${dt(locale, "quiz_started")} (**${started.totalRounds}** rounds, source: **${started.source}**)`
          );
          return;
        }

        case "whoknows": {
          const explicit = interaction.options.getString("artist")?.trim();
          let artistQuery = explicit || "";
          if (!artistQuery) {
            const current = this.music.serializePlayer(guildId).current;
            if (!current) {
              throw new Error("Provide an `artist` name or start playing a track first.");
            }
            const primary = splitArtists(current.author)[0] || current.author;
            artistQuery = primary.replace(/\s*-\s*topic$/i, "").trim();
          }
          const data = this.db.getWhoKnowsArtist(guildId, artistQuery, 10);
          if (data.entries.length === 0) {
            await this.editAndTrackReply(
              guildId,
              interaction,
              dt(locale, "whoknows_empty", { artist: artistQuery })
            );
            return;
          }
          await this.editAndTrackReply(
            guildId,
            interaction,
            { embeds: [buildWhoKnowsEmbed(data, interaction.guild.name)] },
            true,
            60_000
          );
          return;
        }

        case "leaderboard": {
          const period = (interaction.options.getString("period") || "all") as WrappedPeriod;
          const data = this.db.getServerLeaderboard(guildId, period, 10);
          if (data.totalPlays === 0) {
            await this.editAndTrackReply(guildId, interaction, dt(locale, "leaderboard_empty"));
            return;
          }
          await this.editAndTrackReply(
            guildId,
            interaction,
            { embeds: [buildLeaderboardEmbed(data, interaction.guild.name)] },
            true,
            60_000
          );
          return;
        }

        case "tts": {
          if (!config.floweryTtsEnabled) {
            throw new Error(dt(locale, "tts_disabled"));
          }
          const vcId = this.requireSameVoice(guildId, member);
          const text = interaction.options.getString("text", true).trim();
          if (!text) {
            throw new Error(dt(locale, "tts_empty"));
          }
          const voice = interaction.options.getString("voice")?.trim() || undefined;
          await this.music.speakTts(
            guildId,
            vcId,
            text,
            userToRequester(member),
            interaction.channelId,
            voice
          );
          await this.editAndTrackReply(guildId, interaction, dt(locale, "tts_sent"));
          return;
        }

        case "settings": {
          await this.handleSettingsCommand(interaction, member);
          return;
        }

        case "dashboard": {
          const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
              .setLabel("Open Cadence Dashboard")
              .setStyle(ButtonStyle.Link)
              .setURL(config.dashboardUrl)
          );
          await interaction.editReply({
            embeds: [
              this.buildBotEmbed(
                `Control playback, queue, filters, community playlists, and Wrapped stats live at [Cadence Dashboard](${config.dashboardUrl}).`,
                { title: "Cadence Web Dashboard", guildId }
              ),
            ],
            components: [row],
          });
          return;
        }

        case "help": {
          const prefix = this.db.getGuildSettings(guildId).prefix || config.botPrefix;
          const embed = new EmbedBuilder()
            .setColor(BRAND_COLOR)
            .setTitle(`Cadence Help • v${pkg.version || "0.4.0"}`)
            .setDescription(
              `Control music with slash commands, prefix \`${prefix}\`, or the live [Web Dashboard](${config.dashboardUrl}).`
            )
            .addFields(
              {
                name: "Playback & Audio",
                value: [
                  "`/play <query>`, `/playnext <query>`, `/playnow <query>`, `/search <query>`, `/radio <station>`, `/tts <text>`",
                  "`/connect`, `/pause`, `/resume`, `/skip`, `/skipto`, `/back`, `/replay`, `/seek`, `/forward`, `/rewind`, `/stop`",
                  "`/volume`, `/loop`, `/autoplay`, `/sleeptimer`, `/filter`, `/eq`, `/speed`, `/pitch`, `/cleareffect`",
                ].join("\n"),
              },
              {
                name: "Queue, History, Quiz & Lyrics",
                value: [
                  "`/queue`, `/related`, `/restore`, `/history`, `/nowplaying`, `/grab`, `/lyrics`, `/quiz start|stop|status`",
                  "`/shuffle`, `/move <from> <to>`, `/swap <a> <b>`, `/bump <pos>`, `/remove <pos>`, `/removerange <start> <end>`, `/removedupes`, `/leavecleanup`, `/reverse`, `/clear`",
                ].join("\n"),
              },
              {
                name: "Playlists, Stats & Utility",
                value: [
                  "`/playlist list|view|create|add|savequeue|remove|rename|play|import|sync|delete`",
                  "`/community list|view|create|add|savequeue|play|remove|rename|delete`",
                  "`/wrapped [scope] [period] [dm]`, `/whoknows [artist]`, `/leaderboard [period]`",
                  "`/settings panel|view|roles|channels|vcstatus|sponsorblock|volume|247|autoplay|dj|duplicates|prefix|emptyvc|playnext|related|maxhistory|lyrics|ytmvideos|guard|requestchannel|voteskip|queue|timezone|wrapped|reset`",
                  "`/dashboard`, `/ping`, `/help`",
                ].join("\n"),
              }
            );
          const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
              .setLabel("Open Web Dashboard")
              .setStyle(ButtonStyle.Link)
              .setURL(config.dashboardUrl)
          );
          await interaction.editReply({ embeds: [embed], components: [row] });
          return;
        }

        case "ping": {
          const player = this.music.getPlayer(guildId);
          const lavalinkStatus = this.music.isLavalinkConnected() ? "Connected" : "Disconnected";
          await interaction.editReply({
            embeds: [
              this.buildBotEmbed(
                `Discord WS: **${Math.round(this.client.ws.ping)}ms** • Lavalink: **${lavalinkStatus}**${
                  player ? ` (${player.ping.lavalink}ms)` : ""
                }`,
                { title: "Pong!", guildId }
              ),
            ],
          });
          return;
        }
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Something went wrong.";
      await this.replyError(interaction, msg);
    }
  }

  private async handlePlaylistCommand(
    interaction: ChatInputCommandInteraction,
    member: GuildMember
  ): Promise<void> {
    const sub = interaction.options.getSubcommand();
    const userId = member.id;

    if (sub === "list") {
      const lists = this.db.getUserPlaylists(userId);
      if (lists.length === 0) {
        await interaction.editReply({
          embeds: [
            this.buildBotEmbed(
              "You have no playlists yet. Create one with `/playlist create` or in the web dashboard.",
              { guildId: interaction.guildId!, tone: "muted" }
            ),
          ],
        });
        return;
      }
      const desc = lists.map((p) => `• **${p.name}** (${p.tracks.length} tracks)`).join("\n");
      await interaction.editReply({
        embeds: [new EmbedBuilder().setColor(BRAND_COLOR).setTitle("Your Playlists").setDescription(desc)],
      });
      return;
    }

    if (sub === "import") {
      const url = interaction.options.getString("url", true).trim();
      const customName = interaction.options.getString("name")?.trim();
      if (!/^https?:\/\//i.test(url)) {
        throw new Error("Provide a valid HTTP or HTTPS playlist URL.");
      }
      const { tracks, playlistName } = await this.music.search(
        url,
        "auto",
        userToRequester(member),
        interaction.guildId!
      );
      if (tracks.length === 0) {
        throw new Error("No playable tracks were found at that URL.");
      }
      const imported = this.db.createSyncedPlaylist(
        userId,
        customName || playlistName || "Imported Playlist",
        url,
        tracks,
        Boolean(customName)
      );
      this.onUserPlaylistsChange(userId);
      await interaction.editReply({
        embeds: [
          this.buildBotEmbed(
            `Imported **${imported.tracks.length}** tracks into **${imported.name}**.`,
            { guildId: interaction.guildId!, tone: "success" }
          ),
        ],
      });
      return;
    }

    const name = interaction.options.getString("name", true);
    if (sub === "create") {
      const created = this.db.createPlaylist(userId, name);
      this.onUserPlaylistsChange(userId);
      await interaction.editReply({
        embeds: [
          this.buildBotEmbed(`Created playlist **${created.name}**.`, {
            guildId: interaction.guildId!,
            tone: "success",
          }),
        ],
      });
      return;
    }

    if (sub === "savequeue") {
      const state = this.music.serializePlayer(interaction.guildId!);
      const toSave = collectSaveableQueueTracks({
        previous: state.previous,
        current: state.current,
        queue: state.queue,
      });
      if (toSave.length === 0) {
        throw new Error("There are no tracks playing or queued to save.");
      }
      const existing = this.db.findPlaylistByName(userId, name);
      const target = existing ?? this.db.createPlaylist(userId, name);
      const res = this.db.addTracksToPlaylist(userId, target.id, toSave);
      this.onUserPlaylistsChange(userId);
      await interaction.editReply({
        embeds: [
          this.buildBotEmbed(
            `Saved **${res.added}** track${res.added === 1 ? "" : "s"} into **${target.name}**.`,
            { guildId: interaction.guildId!, tone: "success" }
          ),
        ],
      });
      return;
    }

    const playlist = this.db.findPlaylistByName(userId, name);
    if (!playlist) {
      throw new Error(`Playlist "${name}" was not found.`);
    }

    if (sub === "view") {
      if (playlist.tracks.length === 0) {
        await interaction.editReply({
          embeds: [
            this.buildBotEmbed(`Playlist **${playlist.name}** is currently empty.`, {
              guildId: interaction.guildId!,
              tone: "muted",
            }),
          ],
        });
        return;
      }
      const lines = playlist.tracks
        .slice(0, 15)
        .map(
          (t, i) =>
            `**${i + 1}.** [${t.title}](${t.uri || config.dashboardUrl}) - \`${t.isStream ? "LIVE" : formatDuration(t.duration)}\``
        );
      const embed = new EmbedBuilder()
        .setColor(BRAND_COLOR)
        .setTitle(`Playlist • ${playlist.name}`)
        .setDescription(lines.join("\n"));
      if (playlist.tracks.length > 15) {
        embed.setFooter({ text: `And ${playlist.tracks.length - 15} more in dashboard` });
      }
      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (sub === "add") {
      const player = this.music.getPlayer(interaction.guildId!);
      if (!player?.queue.current) {
        throw new Error("Play a song first to save it to a playlist.");
      }
      const dto = trackToDTO(player.queue.current);
      this.db.addTrackToPlaylist(userId, playlist.id, dto);
      this.onUserPlaylistsChange(userId);
      await interaction.editReply({
        embeds: [
          this.buildBotEmbed(`Added **${dto.title}** to **${playlist.name}**.`, {
            guildId: interaction.guildId!,
            tone: "success",
          }),
        ],
      });
      return;
    }

    if (sub === "remove") {
      const position = interaction.options.getInteger("position", true);
      if (position < 1 || position > playlist.tracks.length) {
        throw new Error(`Track position must be between 1 and ${playlist.tracks.length}.`);
      }
      const removed = playlist.tracks[position - 1];
      this.db.removeTrackFromPlaylist(userId, playlist.id, position - 1);
      this.onUserPlaylistsChange(userId);
      await interaction.editReply({
        embeds: [
          this.buildBotEmbed(
            `Removed **${removed.title}** (#${position}) from **${playlist.name}**.`,
            { guildId: interaction.guildId!, tone: "success" }
          ),
        ],
      });
      return;
    }

    if (sub === "rename") {
      const newName = interaction.options.getString("new_name", true);
      const renamed = this.db.renamePlaylist(userId, playlist.id, newName);
      this.onUserPlaylistsChange(userId);
      await interaction.editReply({
        embeds: [
          this.buildBotEmbed(`Renamed playlist to **${renamed.name}**.`, {
            guildId: interaction.guildId!,
            tone: "success",
          }),
        ],
      });
      return;
    }

    if (sub === "play") {
      const vcId = this.requireSameVoice(interaction.guildId!, member);
      if (playlist.tracks.length === 0) {
        throw new Error(`Playlist "${playlist.name}" is empty.`);
      }
      const mode = this.db.getGuildSettings(interaction.guildId!).defaultPlayNext ? "next" : "end";
      const res = await this.music.enqueue(
        interaction.guildId!,
        vcId,
        playlist.tracks,
        mode,
        userToRequester(member),
        interaction.channelId,
        { queueName: playlist.name }
      );
      await this.editAndTrackReply(
        interaction.guildId!,
        interaction,
        `Queued **${res.added}** tracks from **${playlist.name}**.`
      );
      return;
    }

    if (sub === "sync") {
      if (!playlist.sourceUrl) {
        throw new Error(`Playlist "${playlist.name}" was not imported from a URL and cannot be synced.`);
      }
      const { tracks } = await this.music.search(
        playlist.sourceUrl,
        "auto",
        userToRequester(member),
        interaction.guildId!
      );
      if (tracks.length === 0) {
        throw new Error("Source URL returned no tracks; playlist was left unchanged.");
      }
      const res = this.db.syncPlaylistTracks(userId, playlist.id, tracks, playlist.sourceUrl);
      this.onUserPlaylistsChange(userId);
      await interaction.editReply({
        embeds: [
          this.buildBotEmbed(
            `Synced **${res.playlist.name}** (**${res.total}** tracks; +${res.added} added, -${res.removed} removed).`,
            { guildId: interaction.guildId!, tone: "success" }
          ),
        ],
      });
      return;
    }

    if (sub === "delete") {
      this.db.deletePlaylist(userId, playlist.id);
      this.onUserPlaylistsChange(userId);
      await interaction.editReply({
        embeds: [
          this.buildBotEmbed(`Deleted playlist **${playlist.name}**.`, {
            guildId: interaction.guildId!,
            tone: "success",
          }),
        ],
      });
    }
  }

  private async handleCommunityCommand(
    interaction: ChatInputCommandInteraction,
    member: GuildMember
  ): Promise<void> {
    const guildId = interaction.guildId!;
    const sub = interaction.options.getSubcommand();
    const contributor = userToRequester(member);

    if (sub === "list") {
      const lists = this.db.getGuildPlaylists(guildId);
      if (lists.length === 0) {
        await interaction.editReply({
          embeds: [
            this.buildBotEmbed(
              "No Community Playlists in this server yet. Create one with `/community create` or in the web dashboard.",
              { guildId, tone: "muted" }
            ),
          ],
        });
        return;
      }
      const desc = lists
        .map(
          (p) =>
            `• **${p.name}** (${p.tracks.length} tracks${p.createdBy ? ` · by ${p.createdBy.username}` : ""})`
        )
        .join("\n");
      const embed = new EmbedBuilder()
        .setColor(BRAND_COLOR)
        .setTitle(`Community Playlists • ${interaction.guild!.name}`)
        .setDescription(desc.slice(0, 3900));
      await interaction.editReply({ embeds: [embed] });
      return;
    }

    const name = interaction.options.getString("name", true);
    const findByName = (target: string) =>
      this.db
        .getGuildPlaylists(guildId)
        .find((p) => p.name.trim().toLowerCase() === target.trim().toLowerCase()) ?? null;

    if (sub === "create") {
      const existing = findByName(name);
      if (existing) {
        throw new Error(`A Community Playlist named "${existing.name}" already exists in this server.`);
      }
      const created = this.db.createGuildPlaylist(guildId, name, contributor);
      this.onGuildCommunityPlaylistsChange(guildId);
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Created Community Playlist **${created.name}** for **${interaction.guild!.name}**.`
      );
      return;
    }

    if (sub === "savequeue") {
      const state = this.music.serializePlayer(guildId);
      const toSave = collectSaveableQueueTracks({
        previous: state.previous,
        current: state.current,
        queue: state.queue,
      });
      if (toSave.length === 0) {
        throw new Error("There are no tracks playing or queued to save.");
      }
      const existing = findByName(name);
      const target = existing ?? this.db.createGuildPlaylist(guildId, name, contributor);
      const res = this.db.addTracksToGuildPlaylist(guildId, target.id, toSave, contributor);
      this.onGuildCommunityPlaylistsChange(guildId);
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Saved **${res?.added ?? 0}** track${(res?.added ?? 0) === 1 ? "" : "s"} into Community Playlist **${target.name}**.`
      );
      return;
    }

    const playlist = findByName(name);
    if (!playlist) {
      throw new Error(`Community Playlist "${name}" was not found in this server.`);
    }

    if (sub === "view") {
      if (playlist.tracks.length === 0) {
        await interaction.editReply({
          embeds: [
            this.buildBotEmbed(`Community Playlist **${playlist.name}** is currently empty.`, {
              guildId,
              tone: "muted",
            }),
          ],
        });
        return;
      }
      const lines = playlist.tracks.slice(0, 15).map((t, i) => {
        const who = t.addedBy ? ` · added by **${t.addedBy.username}**` : "";
        return `**${i + 1}.** [${t.title}](${t.uri || config.dashboardUrl}) - \`${t.isStream ? "LIVE" : formatDuration(t.duration)}\`${who}`;
      });
      const embed = new EmbedBuilder()
        .setColor(BRAND_COLOR)
        .setTitle(`Community Playlist • ${playlist.name}`)
        .setDescription(lines.join("\n").slice(0, 3900));
      if (playlist.tracks.length > 15) {
        embed.setFooter({ text: `And ${playlist.tracks.length - 15} more in dashboard` });
      }
      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (sub === "add") {
      const query = interaction.options.getString("query")?.trim();
      let tracksToAdd: TrackDTO[] = [];
      if (query) {
        const userSource = this.db.getUserPreferences(member.id).defaultSearchSource;
        const { tracks, playlistName } = await this.music.search(query, userSource, contributor, guildId);
        if (tracks.length === 0) {
          throw new Error("No matching tracks were found.");
        }
        tracksToAdd = playlistName ? tracks : [tracks[0]];
      } else {
        const player = this.music.getPlayer(guildId);
        if (!player?.queue.current) {
          throw new Error("Play a song first or provide a `query` to add to a Community Playlist.");
        }
        tracksToAdd = [trackToDTO(player.queue.current)];
      }
      const res = this.db.addTracksToGuildPlaylist(guildId, playlist.id, tracksToAdd, contributor);
      this.onGuildCommunityPlaylistsChange(guildId);
      const added = res?.added ?? 0;
      await this.editAndTrackReply(
        guildId,
        interaction,
        added === 0
          ? `That track is already in Community Playlist **${playlist.name}**.`
          : added === 1
            ? `Added **${tracksToAdd[0].title}** to Community Playlist **${playlist.name}**.`
            : `Added **${added}** tracks to Community Playlist **${playlist.name}**.`
      );
      return;
    }

    if (sub === "play") {
      const vcId = this.requireSameVoice(guildId, member);
      if (playlist.tracks.length === 0) {
        throw new Error(`Community Playlist "${playlist.name}" is empty.`);
      }
      const shuffle = Boolean(interaction.options.getBoolean("shuffle"));
      const tracks = [...playlist.tracks];
      if (shuffle && tracks.length > 1) {
        for (let i = tracks.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
        }
      }
      this.db.markGuildPlaylistPlayed(guildId, playlist.id);
      const mode = this.db.getGuildSettings(guildId).defaultPlayNext ? "next" : "end";
      const res = await this.music.enqueue(
        guildId,
        vcId,
        tracks,
        mode,
        contributor,
        interaction.channelId,
        { queueName: playlist.name }
      );
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Queued **${res.added}** tracks from Community Playlist **${playlist.name}**${shuffle ? " (shuffled)" : ""}.`
      );
      void this.invokeController(guildId, {
        repostIfStale: true,
        forceChannelId: interaction.channelId,
      });
      return;
    }

    if (sub === "remove") {
      const position = interaction.options.getInteger("position", true);
      if (position < 1 || position > playlist.tracks.length) {
        throw new Error(`Track position must be between 1 and ${playlist.tracks.length}.`);
      }
      const target = playlist.tracks[position - 1];
      const canRemove =
        this.isGuildAdmin(guildId, member.id) ||
        playlist.createdBy?.id === member.id ||
        target.addedBy?.id === member.id;
      if (!canRemove) {
        throw new Error("Only admins, the playlist creator, or the member who added that track can remove it.");
      }
      const res = this.db.removeTrackFromGuildPlaylist(guildId, playlist.id, position - 1);
      if (!res) {
        throw new Error("Failed to remove track from Community Playlist.");
      }
      this.onGuildCommunityPlaylistsChange(guildId);
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Removed **${res.removed.title}** (#${position}) from Community Playlist **${playlist.name}**.`
      );
      return;
    }

    if (sub === "rename") {
      if (!this.isGuildAdmin(guildId, member.id) && playlist.createdBy?.id !== member.id) {
        throw new Error("Only server admins or the playlist creator can rename a Community Playlist.");
      }
      const newName = interaction.options.getString("newname", true).trim();
      const renamed = this.db.renameGuildPlaylist(guildId, playlist.id, newName);
      if (!renamed) {
        throw new Error("Failed to rename Community Playlist.");
      }
      this.onGuildCommunityPlaylistsChange(guildId);
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Renamed Community Playlist to **${renamed.name}**.`
      );
      return;
    }

    if (sub === "delete") {
      if (!this.isGuildAdmin(guildId, member.id) && playlist.createdBy?.id !== member.id) {
        throw new Error("Only server admins or the playlist creator can delete a Community Playlist.");
      }
      this.db.deleteGuildPlaylist(guildId, playlist.id);
      this.onGuildCommunityPlaylistsChange(guildId);
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Deleted Community Playlist **${playlist.name}**.`
      );
    }
  }

  private async handleSettingsCommand(
    interaction: ChatInputCommandInteraction,
    member: GuildMember
  ): Promise<void> {
    const guildId = interaction.guildId!;
    const sub = interaction.options.getSubcommand();

    if (!this.isGuildAdmin(guildId, member.id)) {
      throw new Error("Server settings require an Admin role, Manage Server permission, or Owner access.");
    }

    if (sub === "view") {
      const s = this.db.getGuildSettings(guildId);
      const zonedNow = getZonedDateTime(new Date(), s.timezone);
      const accessLabel =
        s.accessRoleIds && s.accessRoleIds.length > 0
          ? s.accessRoleIds.map((id) => `<@&${id}>`).join(", ")
          : "Everyone";
      const embed = new EmbedBuilder()
        .setColor(BRAND_COLOR)
        .setTitle(`Settings • ${interaction.guild!.name}`)
        .setDescription(`Server Time: **${zonedNow.shortDateTime}** (\`${s.timezone}\`)`)
        .addFields(
          { name: "Prefix", value: `\`${s.prefix}\``, inline: true },
          { name: "Default Volume", value: `${s.defaultVolume}%`, inline: true },
          { name: "24/7 Mode", value: s.stay247 ? "Enabled" : "Disabled", inline: true },
          { name: "Default Autoplay", value: s.autoplay ? "Enabled" : "Disabled", inline: true },
          { name: "Allow Duplicates", value: s.allowDuplicates ? "Yes" : "No", inline: true },
          {
            name: "Default Play Next",
            value: s.defaultPlayNext ? "Enabled" : "Disabled",
            inline: true,
          },
          {
            name: "Related Default",
            value: s.relatedPlayNext ? "Play Next" : "Add to Queue",
            inline: true,
          },
          {
            name: "Max History",
            value: s.maxHistory === 0 ? "Unlimited" : `${s.maxHistory} tracks`,
            inline: true,
          },
          {
            name: "Live Synced Lyrics",
            value: s.liveLyricsInChat
              ? s.liveLyricsRepostNewest
                ? "Enabled (Keep Newest)"
                : "Enabled (Edit in Place)"
              : "Disabled",
            inline: true,
          },
          {
            name: "YT Music Videos",
            value: s.ytmHideMusicVideos ? "Hidden (Audio Only)" : "Shown",
            inline: true,
          },
          {
            name: "Max Track Duration",
            value:
              s.maxTrackDurationMinutes > 0 ? `${s.maxTrackDurationMinutes}m` : "Unlimited",
            inline: true,
          },
          {
            name: "Blacklist Terms",
            value:
              s.blacklistedTerms.length > 0 ? `${s.blacklistedTerms.length} rule(s)` : "None",
            inline: true,
          },
          {
            name: "Request Channel",
            value: s.requestChannelId ? `<#${s.requestChannelId}>` : "Disabled",
            inline: true,
          },
          {
            name: "Vote-Skip",
            value: s.voteSkipEnabled ? `Enabled (${s.voteSkipPercent}%)` : "Disabled",
            inline: true,
          },
          {
            name: "Queue Fairness",
            value: s.fairQueue ? "Round-Robin" : "Standard FIFO",
            inline: true,
          },
          {
            name: "Max Tracks / User",
            value: s.maxTracksPerUser === 0 ? "Unlimited" : `${s.maxTracksPerUser}`,
            inline: true,
          },
          {
            name: "Empty VC Pause",
            value: s.pauseOnEmpty
              ? s.pauseOnEmptySeconds > 0
                ? `After ${s.pauseOnEmptySeconds}s`
                : "Immediate (0s)"
              : "Disabled",
            inline: true,
          },
          {
            name: "Empty VC Disconnect",
            value: s.stay247
              ? "Disabled (24/7)"
              : s.emptyVcDisconnectMinutes > 0
                ? `${s.emptyVcDisconnectMinutes}m`
                : "Never",
            inline: true,
          },
          {
            name: "Monthly Wrapped",
            value: s.monthlyWrappedEnabled
              ? s.monthlyWrappedChannelId
                ? `Enabled (<#${s.monthlyWrappedChannelId}>)`
                : "Enabled (DM only)"
              : "Disabled",
            inline: true,
          },
          {
            name: "VC Status / Announce",
            value: `Status: ${s.voiceChannelStatusEnabled ? "ON" : "OFF"} | NP: ${s.announceNowPlaying ? "ON" : "OFF"}`,
            inline: true,
          },
          {
            name: "SponsorBlock / TTS",
            value: `SB: ${s.sponsorBlockEnabled ? `ON (${s.sponsorBlockSegments.length})` : "OFF"} | TTS: ${s.ttsAnnouncements ? "ON" : "OFF"}`,
            inline: true,
          },
          {
            name: "Allowed Channels",
            value: `Text: ${s.allowedTextChannelIds.length > 0 ? s.allowedTextChannelIds.map((id) => `<#${id}>`).join(", ") : "All"} | Voice: ${s.allowedVoiceChannelIds.length > 0 ? s.allowedVoiceChannelIds.map((id) => `<#${id}>`).join(", ") : "All"}`,
            inline: false,
          },
          { name: "DJ Role", value: s.djRoleId ? `<@&${s.djRoleId}>` : "None", inline: true },
          { name: "Access Roles", value: accessLabel, inline: false }
        );
      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (sub === "panel") {
      const settings = this.db.getGuildSettings(guildId);
      const panel = buildSettingsPanelComponentsV2(
        { id: guildId, name: interaction.guild!.name },
        settings
      );
      await interaction.reply({
        components: panel.components,
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "volume") {
      const percent = interaction.options.getInteger("percent", true);
      this.db.updateGuildSettings(guildId, { defaultVolume: percent });
      await this.editAndTrackReply(guildId, interaction, `Default volume updated to **${percent}%**.`);
    } else if (sub === "247") {
      const enabled = interaction.options.getBoolean("enabled", true);
      this.db.updateGuildSettings(guildId, { stay247: enabled });
      this.music.onGuildSettingsUpdated(guildId);
      await this.editAndTrackReply(
        guildId,
        interaction,
        `24/7 mode is now **${enabled ? "enabled" : "disabled"}**.`
      );
    } else if (sub === "dj") {
      const role = interaction.options.getRole("role");
      this.db.updateGuildSettings(guildId, { djRoleId: role ? role.id : null });
      await this.editAndTrackReply(
        guildId,
        interaction,
        role ? `DJ role set to <@&${role.id}>.` : "Cleared DJ role."
      );
    } else if (sub === "duplicates") {
      const allow = interaction.options.getBoolean("allow", true);
      this.db.updateGuildSettings(guildId, { allowDuplicates: allow });
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Duplicate tracks are now **${allow ? "allowed" : "blocked"}**.`
      );
    } else if (sub === "prefix") {
      const value = interaction.options.getString("value", true);
      const updated = this.db.updateGuildSettings(guildId, { prefix: value });
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Text command prefix set to \`${updated.prefix}\`.`
      );
    } else if (sub === "emptyvc") {
      const enabled = interaction.options.getBoolean("enabled", true);
      const seconds = interaction.options.getInteger("seconds");
      const disconnectMinutes = interaction.options.getInteger("disconnect_minutes");
      const ignoreDeafened = interaction.options.getBoolean("ignore_deafened");
      const updated = this.db.updateGuildSettings(guildId, {
        pauseOnEmpty: enabled,
        ...(seconds !== null ? { pauseOnEmptySeconds: seconds } : {}),
        ...(disconnectMinutes !== null
          ? { emptyVcDisconnectMinutes: disconnectMinutes }
          : {}),
        ...(ignoreDeafened !== null ? { ignoreDeafenedListeners: ignoreDeafened } : {}),
      });
      this.music.onGuildSettingsUpdated(guildId);
      const disconnectLabel =
        updated.emptyVcDisconnectMinutes > 0
          ? `auto-disconnect after ${updated.emptyVcDisconnectMinutes}m`
          : "no auto-disconnect";
      await this.editAndTrackReply(
        guildId,
        interaction,
        updated.pauseOnEmpty
          ? `Empty VC auto-pause is **enabled** (${updated.pauseOnEmptySeconds}s delay, ${disconnectLabel}, ${updated.ignoreDeafenedListeners ? "ignoring deafened users" : "counting deafened users"}).`
          : "Empty VC auto-pause is now **disabled**."
      );
    } else if (sub === "autoplay") {
      const enabled = interaction.options.getBoolean("enabled", true);
      this.db.updateGuildSettings(guildId, { autoplay: enabled });
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Default Autoplay is now **${enabled ? "enabled" : "disabled"}**.`
      );
    } else if (sub === "playnext") {
      const enabled = interaction.options.getBoolean("enabled", true);
      this.db.updateGuildSettings(guildId, { defaultPlayNext: enabled });
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Default Play Next is now **${enabled ? "enabled" : "disabled"}**.`
      );
    } else if (sub === "related") {
      const mode = interaction.options.getString("mode", true);
      const relatedPlayNext = mode === "next";
      this.db.updateGuildSettings(guildId, { relatedPlayNext });
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Discord \`/related\` default action set to **${relatedPlayNext ? "Play Next" : "Add to Queue"}**.`
      );
    } else if (sub === "maxhistory") {
      const count = interaction.options.getInteger("count", true);
      const updated = this.db.updateGuildSettings(guildId, { maxHistory: count });
      await this.editAndTrackReply(
        guildId,
        interaction,
        updated.maxHistory === 0
          ? "Max play history per user set to **Unlimited**."
          : `Max play history per user set to **${updated.maxHistory}** tracks.`
      );
    } else if (sub === "lyrics") {
      const enabled = interaction.options.getBoolean("enabled", true);
      const keepNewest = interaction.options.getBoolean("keep_newest");
      const updated = this.db.updateGuildSettings(guildId, {
        liveLyricsInChat: enabled,
        ...(keepNewest !== null ? { liveLyricsRepostNewest: keepNewest } : {}),
      });
      this.onLiveLyricsSettingChanged(guildId, updated.liveLyricsInChat);
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Live synced lyrics in Discord chat are now **${updated.liveLyricsInChat ? "enabled" : "disabled"}** (${updated.liveLyricsRepostNewest ? "reposting as newest when chat moves" : "editing in place"}).`
      );
    } else if (sub === "ytmvideos") {
      const hide = interaction.options.getBoolean("hide_videos", true);
      const updated = this.db.updateGuildSettings(guildId, { ytmHideMusicVideos: hide });
      await this.editAndTrackReply(
        guildId,
        interaction,
        updated.ytmHideMusicVideos
          ? "Official Video / Music Video tracks are now **hidden** on YouTube Music (still shown in Artist Popular songs)."
          : "Official Video / Music Video tracks are now **shown** on YouTube Music."
      );
    } else if (sub === "guard") {
      const maxDur = interaction.options.getInteger("max_duration_minutes");
      const addTerm = interaction.options.getString("blacklist_add")?.trim();
      const removeTerm = interaction.options.getString("blacklist_remove")?.trim();
      const clearAll = interaction.options.getBoolean("blacklist_clear");
      const current = this.db.getGuildSettings(guildId);
      let nextBlacklist = [...(current.blacklistedTerms ?? [])];
      if (clearAll) {
        nextBlacklist = [];
      }
      if (removeTerm) {
        const lower = removeTerm.toLowerCase();
        nextBlacklist = nextBlacklist.filter((t) => t.toLowerCase() !== lower);
      }
      if (addTerm && !nextBlacklist.some((t) => t.toLowerCase() === addTerm.toLowerCase())) {
        nextBlacklist.push(addTerm);
      }
      const updated = this.db.updateGuildSettings(guildId, {
        ...(maxDur !== null ? { maxTrackDurationMinutes: maxDur } : {}),
        ...(clearAll || removeTerm || addTerm ? { blacklistedTerms: nextBlacklist } : {}),
      });
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Queue guard updated: Max duration is **${updated.maxTrackDurationMinutes > 0 ? `${updated.maxTrackDurationMinutes}m` : "Unlimited"}**, Blacklist has **${updated.blacklistedTerms.length}** term${updated.blacklistedTerms.length === 1 ? "" : "s"}.`
      );
    } else if (sub === "requestchannel") {
      const ch = interaction.options.getChannel("channel");
      const updated = this.db.updateGuildSettings(guildId, {
        requestChannelId: ch ? ch.id : null,
      });
      await this.editAndTrackReply(
        guildId,
        interaction,
        updated.requestChannelId
          ? `Dedicated Request Channel set to <#${updated.requestChannelId}> - type any song name or URL there to queue directly.`
          : "Disabled Dedicated Request Channel mode."
      );
    } else if (sub === "voteskip") {
      const enabled = interaction.options.getBoolean("enabled", true);
      const percent = interaction.options.getInteger("percent");
      const updated = this.db.updateGuildSettings(guildId, {
        voteSkipEnabled: enabled,
        ...(percent !== null ? { voteSkipPercent: percent } : {}),
      });
      await this.editAndTrackReply(
        guildId,
        interaction,
        updated.voteSkipEnabled
          ? `Vote-Skip is now **enabled** (**${updated.voteSkipPercent}%** of active VC listeners required).`
          : "Vote-Skip is now **disabled**."
      );
    } else if (sub === "queue") {
      const fairQueue = interaction.options.getBoolean("fair_queue");
      const maxTracks = interaction.options.getInteger("max_tracks_per_user");
      const updated = this.db.updateGuildSettings(guildId, {
        ...(fairQueue !== null ? { fairQueue } : {}),
        ...(maxTracks !== null ? { maxTracksPerUser: maxTracks } : {}),
      });
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Queue settings updated: Fair Queue is **${updated.fairQueue ? "Round-Robin" : "Standard FIFO"}**, Max Tracks/User is **${updated.maxTracksPerUser === 0 ? "Unlimited" : updated.maxTracksPerUser}**.`
      );
    } else if (sub === "timezone") {
      const zone = interaction.options.getString("zone", true).trim();
      if (!isValidTimeZone(zone)) {
        throw new Error(
          `Invalid IANA timezone "${zone}". Examples: \`UTC\`, \`America/New_York\`, \`Europe/London\`, \`Asia/Jakarta\`, \`Asia/Tokyo\`.`
        );
      }
      const updated = this.db.updateGuildSettings(guildId, { timezone: zone });
      const zonedNow = getZonedDateTime(new Date(), updated.timezone);
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Server timezone set to **${updated.timezone}** (Current server time: **${zonedNow.shortDateTime}**).`
      );
    } else if (sub === "wrapped") {
      const enabled = interaction.options.getBoolean("enabled", true);
      const channel = interaction.options.getChannel("channel");
      const updated = this.db.updateGuildSettings(guildId, {
        monthlyWrappedEnabled: enabled,
        ...(channel ? { monthlyWrappedChannelId: channel.id } : {}),
      });
      await this.editAndTrackReply(
        guildId,
        interaction,
        updated.monthlyWrappedEnabled
          ? `Monthly Server Wrapped is now **enabled**${updated.monthlyWrappedChannelId ? ` in <#${updated.monthlyWrappedChannelId}>` : " (set a channel to post server cards)"}.`
          : "Monthly Server Wrapped is now **disabled**."
      );
    } else if (sub === "roles") {
      const target = interaction.options.getString("target", true) as "dj" | "access" | "admin";
      const action = interaction.options.getString("action", true) as "add" | "remove" | "set" | "clear";
      const role = interaction.options.getRole("role");
      const current = this.db.getGuildSettings(guildId);
      if (action !== "clear" && !role) {
        throw new Error("Specify a `role` unless using action `clear`.");
      }
      if (target === "dj") {
        const djRoleId = action === "clear" || action === "remove" ? null : role!.id;
        this.db.updateGuildSettings(guildId, { djRoleId });
        await this.editAndTrackReply(
          guildId,
          interaction,
          djRoleId ? `DJ role set to <@&${djRoleId}>.` : "Cleared DJ role."
        );
      } else {
        const field = target === "access" ? "accessRoleIds" : "adminRoleIds";
        const existing = [...(current[field] ?? [])];
        let next = existing;
        if (action === "clear") {
          next = [];
        } else if (action === "set") {
          next = [role!.id];
        } else if (action === "add") {
          if (!next.includes(role!.id)) next.push(role!.id);
        } else if (action === "remove") {
          next = next.filter((id) => id !== role!.id);
        }
        const updated = this.db.updateGuildSettings(guildId, { [field]: next });
        const list = updated[field] ?? [];
        const label = target === "access" ? "Access roles" : "Admin roles";
        await this.editAndTrackReply(
          guildId,
          interaction,
          list.length > 0
            ? `${label}: ${list.map((id) => `<@&${id}>`).join(", ")}.`
            : `${label} cleared (${target === "access" ? "everyone allowed" : "Manage Server / Owner only"}).`
        );
      }
    } else if (sub === "channels") {
      const target = interaction.options.getString("target", true) as "allowedtext" | "allowedvoice";
      const action = interaction.options.getString("action", true) as "add" | "remove" | "clear";
      const ch = interaction.options.getChannel("channel");
      const current = this.db.getGuildSettings(guildId);
      if (action !== "clear" && !ch) {
        throw new Error("Specify a `channel` unless using action `clear`.");
      }
      if (target === "allowedtext" && ch) {
        if (ch.type !== ChannelType.GuildText && ch.type !== ChannelType.GuildAnnouncement) {
          throw new Error("Choose a text or announcement channel for Allowed Text Channels.");
        }
      }
      if (target === "allowedvoice" && ch) {
        if (ch.type !== ChannelType.GuildVoice && ch.type !== ChannelType.GuildStageVoice) {
          throw new Error("Choose a voice or stage channel for Allowed Voice Channels.");
        }
      }
      const field = target === "allowedtext" ? "allowedTextChannelIds" : "allowedVoiceChannelIds";
      let next = [...(current[field] ?? [])];
      if (action === "clear") {
        next = [];
      } else if (action === "add" && ch) {
        if (!next.includes(ch.id)) next.push(ch.id);
      } else if (action === "remove" && ch) {
        next = next.filter((id) => id !== ch.id);
      }
      const updated = this.db.updateGuildSettings(guildId, { [field]: next });
      const list = updated[field] ?? [];
      const label = target === "allowedtext" ? "Allowed text channels" : "Allowed voice channels";
      await this.editAndTrackReply(
        guildId,
        interaction,
        list.length > 0
          ? `${label}: ${list.map((id) => `<#${id}>`).join(", ")}.`
          : `${label} cleared (all channels permitted).`
      );
    } else if (sub === "vcstatus") {
      const enabled = interaction.options.getBoolean("enabled");
      const template = interaction.options.getString("template");
      const announce = interaction.options.getBoolean("announce");
      const updated = this.db.updateGuildSettings(guildId, {
        ...(enabled !== null ? { voiceChannelStatusEnabled: enabled } : {}),
        ...(template !== null ? { voiceChannelStatusTemplate: template } : {}),
        ...(announce !== null ? { announceNowPlaying: announce } : {}),
      });
      if (enabled === false) {
        void this.updateVoiceChannelStatus(guildId, null);
      } else if (enabled === true || template !== null) {
        void this.updateVoiceChannelStatusForCurrentTrack(guildId);
      }
      await this.editAndTrackReply(
        guildId,
        interaction,
        `Voice status: **${updated.voiceChannelStatusEnabled ? "ON" : "OFF"}** (\`${updated.voiceChannelStatusTemplate}\`) | Announce Now Playing: **${updated.announceNowPlaying ? "ON" : "OFF"}**.`
      );
    } else if (sub === "sponsorblock") {
      const enabled = interaction.options.getBoolean("enabled");
      const rawSegments = interaction.options.getString("segments");
      const tts = interaction.options.getBoolean("tts");
      let parsedSegments: SponsorBlockSegment[] | undefined;
      if (rawSegments !== null) {
        parsedSegments = rawSegments
          .split(",")
          .map((s) => s.trim().toLowerCase() as SponsorBlockSegment)
          .filter((s) => SPONSORBLOCK_VALID_SEGMENTS.has(s));
        if (parsedSegments.length === 0) {
          throw new Error(
            `No valid SponsorBlock segments provided. Valid: ${[...SPONSORBLOCK_VALID_SEGMENTS].join(", ")}.`
          );
        }
      }
      const updated = this.db.updateGuildSettings(guildId, {
        ...(enabled !== null ? { sponsorBlockEnabled: enabled } : {}),
        ...(parsedSegments !== undefined ? { sponsorBlockSegments: parsedSegments } : {}),
        ...(tts !== null ? { ttsAnnouncements: tts } : {}),
      });
      this.music.onGuildSettingsUpdated(guildId);
      await this.editAndTrackReply(
        guildId,
        interaction,
        `SponsorBlock: **${updated.sponsorBlockEnabled ? "ON" : "OFF"}** (\`${updated.sponsorBlockSegments.join(", ")}\`) | TTS Announcements: **${updated.ttsAnnouncements ? "ON" : "OFF"}**.`
      );
    } else if (sub === "reset") {
      this.db.resetGuildSettings(guildId);
      this.music.onGuildSettingsUpdated(guildId);
      this.onLiveLyricsSettingChanged(guildId, false);
      void this.updateVoiceChannelStatus(guildId, null);
      await this.editAndTrackReply(
        guildId,
        interaction,
        "Reset all server settings back to factory defaults."
      );
    }

    this.onGuildStateChange(guildId);
  }

  private async handleSelectMenu(interaction: StringSelectMenuInteraction): Promise<void> {
    if (!interaction.guild || !interaction.member) return;

    if (interaction.customId.startsWith("cadence:pick:")) {
      await this.handleSearchSelect(interaction);
      return;
    }

    if (interaction.customId.startsWith("cadence:relpick:")) {
      await this.handleRelatedSelect(interaction);
    }
  }

  private async handleRoleSelectMenu(interaction: RoleSelectMenuInteraction): Promise<void> {
    if (!interaction.guild || !interaction.member) return;
    if (!interaction.customId.startsWith("cadence:setpanel:role:")) return;
    const guildId = interaction.guild.id;
    const member = interaction.member as GuildMember;
    if (!this.isGuildAdmin(guildId, member.id)) {
      await interaction
        .reply({
          embeds: [
            this.buildBotEmbed(
              "Server settings require an Admin role, Manage Server permission, or Owner access.",
              { guildId, tone: "error" }
            ),
          ],
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
      return;
    }

    const target = interaction.customId.slice("cadence:setpanel:role:".length);
    const values = [...interaction.values];
    let updated;
    if (target === "dj") {
      updated = this.db.updateGuildSettings(guildId, { djRoleId: values[0] ?? null });
    } else if (target === "access") {
      updated = this.db.updateGuildSettings(guildId, { accessRoleIds: values });
    } else if (target === "admin") {
      updated = this.db.updateGuildSettings(guildId, { adminRoleIds: values });
    } else {
      return;
    }

    this.onGuildStateChange(guildId);
    const panel = buildSettingsPanelComponentsV2(
      { id: guildId, name: interaction.guild.name },
      updated
    );
    await interaction.update({ components: panel.components }).catch(() => {});
  }

  private async handleChannelSelectMenu(interaction: ChannelSelectMenuInteraction): Promise<void> {
    if (!interaction.guild || !interaction.member) return;
    if (!interaction.customId.startsWith("cadence:setpanel:chan:")) return;
    const guildId = interaction.guild.id;
    const member = interaction.member as GuildMember;
    if (!this.isGuildAdmin(guildId, member.id)) {
      await interaction
        .reply({
          embeds: [
            this.buildBotEmbed(
              "Server settings require an Admin role, Manage Server permission, or Owner access.",
              { guildId, tone: "error" }
            ),
          ],
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
      return;
    }

    const target = interaction.customId.slice("cadence:setpanel:chan:".length);
    const values = [...interaction.values];
    let updated;
    if (target === "request") {
      updated = this.db.updateGuildSettings(guildId, { requestChannelId: values[0] ?? null });
    } else if (target === "allowedtext") {
      updated = this.db.updateGuildSettings(guildId, { allowedTextChannelIds: values });
    } else if (target === "allowedvoice") {
      updated = this.db.updateGuildSettings(guildId, { allowedVoiceChannelIds: values });
    } else {
      return;
    }

    this.onGuildStateChange(guildId);
    const panel = buildSettingsPanelComponentsV2(
      { id: guildId, name: interaction.guild.name },
      updated
    );
    await interaction.update({ components: panel.components }).catch(() => {});
  }

  private async handleModalSubmit(interaction: ModalSubmitInteraction): Promise<void> {
    if (!interaction.guild || !interaction.member) return;
    const guildId = interaction.guild.id;
    const member = interaction.member as GuildMember;
    const locale: SupportedLocale = resolveDiscordLocale(
      interaction.locale,
      interaction.guild.preferredLocale
    );

    try {
      if (interaction.customId === "cadence:modal:add") {
        this.checkAllowedTextChannel(guildId, member, interaction.channelId ?? "", locale);
        const vcId = this.requireSameVoice(guildId, member);
        const query = interaction.fields.getTextInputValue("query").trim();
        if (!query) {
          throw new Error("Enter a song title or URL.");
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const requester = userToRequester(member);
        const source = this.db.getUserPreferences(member.id).defaultSearchSource;
        const { tracks, playlistName } = await this.music.search(query, source, requester, guildId);
        if (tracks.length === 0) {
          throw new Error("No matching tracks were found.");
        }
        const toQueue = playlistName ? tracks : [tracks[0]];
        const mode = this.db.getGuildSettings(guildId).defaultPlayNext ? "next" : "end";
        const res = await this.music.enqueue(
          guildId,
          vcId,
          toQueue,
          mode,
          requester,
          interaction.channelId ?? undefined,
          playlistName ? { queueName: playlistName } : undefined
        );
        await interaction.editReply({
          embeds: [
            this.buildBotEmbed(
              playlistName
                ? dt(locale, "queued_playlist", { count: res.added, name: playlistName })
                : mode === "next"
                  ? dt(locale, "queued_next", { title: toQueue[0].title })
                  : dt(locale, "queued", { title: toQueue[0].title }),
              { guildId, tone: "success" }
            ),
          ],
        });
        void this.invokeController(guildId, {
          repostIfStale: true,
          forceChannelId: interaction.channelId ?? undefined,
        });
        return;
      }

      if (interaction.customId === "cadence:modal:seek") {
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        const raw = interaction.fields.getTextInputValue("seconds").trim();
        const seconds = Number.parseInt(raw, 10);
        if (!Number.isFinite(seconds) || seconds < 0) {
          throw new Error("Enter a valid non-negative number of seconds.");
        }
        await this.music.seek(guildId, seconds * 1000);
        await interaction.reply({
          embeds: [
            this.buildBotEmbed(`Seeked to **${formatDuration(seconds * 1000)}**.`, {
              guildId,
              tone: "success",
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (interaction.customId === "cadence:modal:volume") {
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        const raw = interaction.fields.getTextInputValue("percent").trim();
        const percent = Number.parseInt(raw, 10);
        if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
          throw new Error("Volume must be a number between 0 and 100.");
        }
        const updated = await this.music.setVolume(guildId, percent);
        await interaction.reply({
          embeds: [
            this.buildBotEmbed(`Volume set to **${updated}%**.`, {
              guildId,
              tone: "success",
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }
    } catch (error) {
      const embed = this.buildBotEmbed(
        error instanceof Error ? error.message : "Action failed.",
        { guildId, tone: "error" }
      );
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({ embeds: [embed] }).catch(() => {});
      } else {
        await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }

  private async handleSearchSelect(interaction: StringSelectMenuInteraction): Promise<void> {
    if (!interaction.customId.startsWith("cadence:pick:") || !interaction.guild || !interaction.member) {
      return;
    }
    const cacheKey = interaction.customId.replace("cadence:pick:", "");
    const tracks = this.pendingSearchCache.get(cacheKey);
    const index = Number.parseInt(interaction.values[0] || "", 10);
    if (!tracks || Number.isNaN(index) || !tracks[index]) {
      await interaction.reply({
        embeds: [
          this.buildBotEmbed("Search session expired. Run `/search` again.", {
            guildId: interaction.guild.id,
            tone: "muted",
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    try {
      const member = interaction.member as GuildMember;
      const vcId = this.requireSameVoice(interaction.guild.id, member);
      const picked = tracks[index];
      const mode = this.db.getGuildSettings(interaction.guild.id).defaultPlayNext ? "next" : "end";
      await this.music.enqueue(
        interaction.guild.id,
        vcId,
        [picked],
        mode,
        userToRequester(member),
        interaction.channelId
      );
      this.pendingSearchCache.delete(cacheKey);
      await interaction.update({
        content: "",
        embeds: [
          this.buildBotEmbed(`Queued **${picked.title}** by *${picked.author}*.`, {
            guildId: interaction.guild.id,
            tone: "success",
          }),
        ],
        components: [],
      });
      void this.invokeController(interaction.guild.id, {
        repostIfStale: true,
        forceChannelId: interaction.channelId,
      });
    } catch (error) {
      await interaction.reply({
        embeds: [
          this.buildBotEmbed(error instanceof Error ? error.message : "Failed to queue track.", {
            guildId: interaction.guild.id,
            tone: "error",
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }
  }

  private createRelatedSession(
    guildId: string,
    userId: string,
    seedTrack: TrackDTO,
    tracks: TrackDTO[]
  ): string {
    const now = Date.now();
    for (const [key, existing] of this.pendingRelatedCache.entries()) {
      if (now - existing.createdAt > 15 * 60_000) {
        this.pendingRelatedCache.delete(key);
      }
    }
    const defaultMode: "next" | "end" = this.db.getGuildSettings(guildId).relatedPlayNext
      ? "next"
      : "end";
    const cacheKey = `${guildId}:${userId}:${now.toString(36)}`;
    this.pendingRelatedCache.set(cacheKey, {
      guildId,
      userId,
      seedTitle: seedTrack.title,
      seedAuthor: seedTrack.author,
      seedArtworkUrl: seedTrack.artworkUrl,
      seedSourceName: seedTrack.sourceName,
      tracks,
      mode: defaultMode,
      createdAt: now,
    });
    return cacheKey;
  }

  private buildRelatedMenuPayload(cacheKey: string, session: PendingRelatedSession) {
    const lines = session.tracks.map(
      (t, idx) =>
        `**${idx + 1}.** [${t.title}](${t.uri || config.dashboardUrl}) - *${t.author}* (\`${t.isStream ? "LIVE" : formatDuration(t.duration)}\`)`
    );
    const actionLabel = session.mode === "next" ? "Play Next" : "Add to Queue";

    const embed = new EmbedBuilder()
      .setColor(getSourceColor(session.seedSourceName))
      .setTitle(`Related to ${session.seedTitle}`.slice(0, 256))
      .setDescription(
        `Based on **${session.seedTitle}** by *${session.seedAuthor}*\n` +
          `Selected action: **${actionLabel}** (click a button below to switch)\n\n` +
          lines.join("\n")
      );

    if (session.seedArtworkUrl) {
      embed.setThumbnail(session.seedArtworkUrl);
    }

    const menu = new StringSelectMenuBuilder()
      .setCustomId(`cadence:relpick:${cacheKey}`)
      .setPlaceholder(
        session.mode === "next"
          ? "Choose a related track to Play Next"
          : "Choose a related track to Add to Queue"
      )
      .addOptions(
        session.tracks.map((t, idx) => ({
          label: `${idx + 1}. ${t.title}`.slice(0, 100),
          description: `${t.author} • ${t.isStream ? "LIVE" : formatDuration(t.duration)}`.slice(0, 100),
          value: String(idx),
        }))
      );

    const modeButtons = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`cadence:relmode:${cacheKey}:next`)
        .setLabel("Play Next")
        .setStyle(session.mode === "next" ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`cadence:relmode:${cacheKey}:end`)
        .setLabel("Add to Queue")
        .setStyle(session.mode === "end" ? ButtonStyle.Primary : ButtonStyle.Secondary)
    );

    return {
      embeds: [embed],
      components: [
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
        modeButtons,
      ],
    };
  }

  private async handleRelatedSelect(interaction: StringSelectMenuInteraction): Promise<void> {
    if (!interaction.customId.startsWith("cadence:relpick:") || !interaction.guild || !interaction.member) {
      return;
    }
    const guildId = interaction.guild.id;
    const member = interaction.member as GuildMember;
    if (!this.hasGuildAccess(guildId, member.id)) {
      await interaction.reply({
        embeds: [
          this.buildBotEmbed("You do not have permission to control Cadence in this server.", {
            guildId,
            tone: "error",
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const cacheKey = interaction.customId.replace("cadence:relpick:", "");
    const session = this.pendingRelatedCache.get(cacheKey);
    const index = Number.parseInt(interaction.values[0] || "", 10);
    if (!session || Number.isNaN(index) || !session.tracks[index]) {
      await interaction.reply({
        embeds: [
          this.buildBotEmbed("Related tracks session expired. Run `/related` again.", {
            guildId,
            tone: "muted",
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    try {
      const vcId = this.requireSameVoice(guildId, member);
      const picked = session.tracks[index];
      const mode = session.mode;
      await this.music.enqueue(
        guildId,
        vcId,
        [picked],
        mode,
        userToRequester(member),
        interaction.channelId
      );
      this.pendingRelatedCache.delete(cacheKey);
      await interaction.update({
        content: "",
        embeds: [
          this.buildBotEmbed(
            mode === "next"
              ? `Queued **${picked.title}** by *${picked.author}* to play next.`
              : `Added **${picked.title}** by *${picked.author}* to the queue.`,
            { guildId, tone: "success" }
          ),
        ],
        components: [],
      });
      if (interaction.message?.id) {
        this.trackBotReply(guildId, interaction.channelId, interaction.message.id, 15_000);
      }
      void this.invokeController(guildId, {
        repostIfStale: true,
        forceChannelId: interaction.channelId,
      });
    } catch (error) {
      await interaction.reply({
        embeds: [
          this.buildBotEmbed(
            error instanceof Error ? error.message : "Failed to queue related track.",
            { guildId, tone: "error" }
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }
  }

  private async handleButton(interaction: ButtonInteraction): Promise<void> {
    if (!interaction.customId.startsWith("cadence:") || !interaction.guild || !interaction.member) {
      return;
    }

    const guildId = interaction.guild.id;
    const member = interaction.member as GuildMember;

    // Handle /related mode switch buttons before touching controllerMessages tracking
    if (interaction.customId.startsWith("cadence:relmode:")) {
      if (!this.hasGuildAccess(guildId, member.id)) {
        await interaction
          .reply({
            embeds: [
              this.buildBotEmbed("You do not have permission to control Cadence in this server.", {
                guildId,
                tone: "error",
              }),
            ],
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
        return;
      }
      const payload = interaction.customId.slice("cadence:relmode:".length);
      const lastColon = payload.lastIndexOf(":");
      const cacheKey = lastColon > 0 ? payload.slice(0, lastColon) : "";
      const nextMode = lastColon > 0 ? payload.slice(lastColon + 1) : "";
      const session = cacheKey ? this.pendingRelatedCache.get(cacheKey) : undefined;
      if (!session || (nextMode !== "next" && nextMode !== "end")) {
        await interaction
          .reply({
            embeds: [
              this.buildBotEmbed("Related tracks session expired. Run `/related` again.", {
                guildId,
                tone: "muted",
              }),
            ],
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
        return;
      }
      session.mode = nextMode;
      await interaction.update(this.buildRelatedMenuPayload(cacheKey, session)).catch(() => {});
      return;
    }

    if (interaction.customId.startsWith("cadence:qpage:")) {
      if (!this.hasGuildAccess(guildId, member.id)) {
        await interaction
          .reply({
            embeds: [this.buildBotEmbed("You do not have permission to view the queue.", { guildId, tone: "error" })],
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
        return;
      }
      const page = Number.parseInt(interaction.customId.slice("cadence:qpage:".length), 10) || 0;
      const locale: SupportedLocale = resolveDiscordLocale(
        interaction.locale,
        interaction.guild.preferredLocale
      );
      const state = this.music.serializePlayer(guildId);
      await interaction.update(buildPaginatedQueuePayload(state, page, locale)).catch(() => {});
      return;
    }

    if (interaction.customId.startsWith("cadence:hpage:")) {
      if (!this.hasGuildAccess(guildId, member.id)) {
        await interaction
          .reply({
            embeds: [this.buildBotEmbed("You do not have permission to view history.", { guildId, tone: "error" })],
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
        return;
      }
      const page = Number.parseInt(interaction.customId.slice("cadence:hpage:".length), 10) || 0;
      const locale: SupportedLocale = resolveDiscordLocale(
        interaction.locale,
        interaction.guild.preferredLocale
      );
      const state = this.music.serializePlayer(guildId);
      await interaction
        .update(buildPaginatedHistoryPayload(state.previous, interaction.guild.name, page, locale))
        .catch(() => {});
      return;
    }

    if (interaction.customId.startsWith("cadence:setpanel:toggle:")) {
      if (!this.isGuildAdmin(guildId, member.id)) {
        await interaction
          .reply({
            embeds: [
              this.buildBotEmbed(
                "Server settings require an Admin role, Manage Server permission, or Owner access.",
                { guildId, tone: "error" }
              ),
            ],
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
        return;
      }
      const rawKey = interaction.customId.slice("cadence:setpanel:toggle:".length);
      if (!PANEL_TOGGLE_KEY_SET.has(rawKey)) return;
      const key = rawKey as PanelToggleKey;
      const current = this.db.getGuildSettings(guildId);
      const nextVal = !Boolean(current[key]);
      const updated = this.db.updateGuildSettings(guildId, { [key]: nextVal });
      if (key === "liveLyricsInChat") {
        this.onLiveLyricsSettingChanged(guildId, updated.liveLyricsInChat);
      } else if (key === "voiceChannelStatusEnabled") {
        if (!updated.voiceChannelStatusEnabled) {
          void this.updateVoiceChannelStatus(guildId, null);
        } else {
          void this.updateVoiceChannelStatusForCurrentTrack(guildId);
        }
      } else if (
        key === "stay247" ||
        key === "pauseOnEmpty" ||
        key === "sponsorBlockEnabled"
      ) {
        this.music.onGuildSettingsUpdated(guildId);
      }
      this.onGuildStateChange(guildId);
      const panel = buildSettingsPanelComponentsV2(
        { id: guildId, name: interaction.guild.name },
        updated
      );
      await interaction.update({ components: panel.components }).catch(() => {});
      return;
    }

    if (interaction.customId.startsWith("cadence:quiz:")) {
      if (!this.hasGuildAccess(guildId, member.id)) {
        await interaction
          .reply({
            embeds: [this.buildBotEmbed("You do not have permission to play the music quiz.", { guildId, tone: "error" })],
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
        return;
      }
      const parts = interaction.customId.split(":");
      const targetGuildId = parts[2] || "";
      const round = Number.parseInt(parts[3] || "", 10);
      const choiceIdx = Number.parseInt(parts[4] || "", 10);
      if (targetGuildId !== guildId || Number.isNaN(round) || Number.isNaN(choiceIdx)) return;
      const res = this.quiz.submitButtonGuess(
        targetGuildId,
        member.id,
        member.displayName || member.user.username,
        round,
        choiceIdx
      );
      await interaction
        .reply({
          embeds: [
            this.buildBotEmbed(res.message, {
              guildId,
              tone: res.correct ? "success" : res.accepted ? "warn" : "muted",
            }),
          ],
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
      return;
    }

    if (interaction.customId === "cadence:add") {
      if (!this.hasGuildAccess(guildId, member.id)) {
        await interaction
          .reply({
            embeds: [
              this.buildBotEmbed("You don't have a Discord role with access to Cadence in this server.", {
                guildId,
                tone: "error",
              }),
            ],
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
        return;
      }
      await interaction.showModal(buildQuickAddModal()).catch(() => {});
      return;
    }

    const cooldownKey = `${guildId}:${member.id}`;
    const now = Date.now();
    const lastPressed = this.buttonCooldowns.get(cooldownKey) ?? 0;
    if (now - lastPressed < 1000) {
      await interaction
        .reply({
          embeds: [
            this.buildBotEmbed("Slow down a bit - try again in a second.", {
              guildId,
              tone: "warn",
            }),
          ],
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
      return;
    }
    this.buttonCooldowns.set(cooldownKey, now);

    try {
      if (interaction.customId === "cadence:fav") {
        if (!this.hasGuildAccess(guildId, member.id)) {
          throw new Error("You don't have a Discord role with access to Cadence in this server.");
        }
        const state = this.music.serializePlayer(guildId);
        if (!state.current) {
          throw new Error("Nothing is playing right now.");
        }
        const res = this.db.toggleLikedTrack(member.id, state.current);
        this.onUserPlaylistsChange(member.id);
        await interaction.reply({
          embeds: [
            this.buildBotEmbed(
              res.liked
                ? `❤️ Added **${state.current.title}** to your **Liked Music** playlist.`
                : `💔 Removed **${state.current.title}** from your **Liked Music** playlist.`,
              { guildId, tone: res.liked ? "success" : "muted" }
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (interaction.customId === "cadence:queue") {
        if (!this.hasGuildAccess(guildId, member.id)) {
          throw new Error("You don't have a Discord role with access to Cadence in this server.");
        }
        const locale: SupportedLocale = resolveDiscordLocale(
          interaction.locale,
          interaction.guild.preferredLocale
        );
        const state = this.music.serializePlayer(guildId);
        await interaction.reply({
          ...buildPaginatedQueuePayload(state, 0, locale),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      this.requireSameVoice(guildId, member);

      switch (interaction.customId) {
        case "cadence:back":
          this.requirePrivileged(guildId, member.id);
          await this.music.previous(guildId);
          break;
        case "cadence:pause": {
          const settings = this.db.getGuildSettings(guildId);
          if (!this.music.isPrivileged(guildId, member.id)) {
            if (settings.voteSkipEnabled) {
              const vote = await this.music.castVoteAction(guildId, member.id, "pause");
              await interaction.update(this.buildNowPlayingPayload(guildId)).catch(() => {});
              await interaction
                .followUp({
                  embeds: [
                    this.buildBotEmbed(
                      vote.passed
                        ? `Vote-pause passed (**${vote.voters}/${vote.required}**) - toggled pause.`
                        : `You voted to pause (**${vote.voters}/${vote.required}** needed).`,
                      { guildId, tone: vote.passed ? "success" : "brand" }
                    ),
                  ],
                  flags: MessageFlags.Ephemeral,
                })
                .catch(() => {});
              return;
            }
            this.requirePrivileged(guildId, member.id);
          }
          await this.music.togglePause(guildId);
          break;
        }
        case "cadence:skip": {
          const settings = this.db.getGuildSettings(guildId);
          if (settings.voteSkipEnabled && !this.music.isPrivileged(guildId, member.id)) {
            const vote = await this.music.castVoteSkip(guildId, member.id);
            await interaction.update(this.buildNowPlayingPayload(guildId)).catch(() => {});
            await interaction
              .followUp({
                embeds: [
                  this.buildBotEmbed(
                    vote.skipped
                      ? `Vote-skip passed (**${vote.voters}/${vote.required}**) - skipped track.`
                      : `You voted to skip (**${vote.voters}/${vote.required}** needed).`,
                    { guildId, tone: vote.skipped ? "success" : "brand" }
                  ),
                ],
                flags: MessageFlags.Ephemeral,
              })
              .catch(() => {});
            return;
          }
          if (!this.music.isPrivileged(guildId, member.id)) {
            this.requirePrivileged(guildId, member.id);
          }
          await this.music.skip(guildId, 1);
          break;
        }
        case "cadence:stop": {
          const settings = this.db.getGuildSettings(guildId);
          if (!this.music.isPrivileged(guildId, member.id)) {
            if (settings.voteSkipEnabled) {
              const vote = await this.music.castVoteAction(guildId, member.id, "stop");
              if (!vote.passed) {
                await interaction.update(this.buildNowPlayingPayload(guildId)).catch(() => {});
              } else {
                await interaction
                  .update({
                    content: "",
                    embeds: [
                      this.buildBotEmbed(
                        `Vote-stop passed (**${vote.voters}/${vote.required}**) - stopped playback.`,
                        { guildId, tone: "muted" }
                      ),
                    ],
                    components: [],
                  })
                  .catch(() => {});
                this.controllerMessages.delete(guildId);
                if (interaction.message?.id) {
                  this.trackBotReply(guildId, interaction.channelId, interaction.message.id, 15_000);
                }
              }
              await interaction
                .followUp({
                  embeds: [
                    this.buildBotEmbed(
                      vote.passed
                        ? `Vote-stop passed (**${vote.voters}/${vote.required}**).`
                        : `You voted to stop (**${vote.voters}/${vote.required}** needed).`,
                      { guildId, tone: vote.passed ? "success" : "brand" }
                    ),
                  ],
                  flags: MessageFlags.Ephemeral,
                })
                .catch(() => {});
              return;
            }
            this.requirePrivileged(guildId, member.id);
          }
          await interaction
            .update({
              content: "",
              embeds: [
                this.buildBotEmbed("Stopped playback and disconnected.", {
                  guildId,
                  tone: "muted",
                }),
              ],
              components: [],
            })
            .catch(() => {});
          this.controllerMessages.delete(guildId);
          await this.music.stop(guildId);
          if (interaction.message?.id) {
            this.trackBotReply(guildId, interaction.channelId, interaction.message.id, 15_000);
          }
          return;
        }
      }

      if (interaction.message?.id && !this.controllerMessages.has(guildId)) {
        this.controllerMessages.set(guildId, {
          channelId: interaction.channelId,
          messageId: interaction.message.id,
        });
      }

      await interaction.update(this.buildNowPlayingPayload(guildId)).catch(() => {});
    } catch (error) {
      const errEmbed = this.buildBotEmbed(
        error instanceof Error ? error.message : "Action failed.",
        { guildId, tone: "error" }
      );
      if (interaction.deferred) {
        await interaction.editReply({ content: "", embeds: [errEmbed] }).catch(() => {});
      } else if (!interaction.replied) {
        await interaction
          .reply({
            embeds: [errEmbed],
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
      }
    }
  }

  private async handlePrefixMessage(message: Message): Promise<void> {
    if (message.author.bot || !message.guild || !message.member) return;

    const settings = this.db.getGuildSettings(message.guild.id);
    const prefix = settings.prefix || config.botPrefix;
    const isRequestChannel = Boolean(
      settings.requestChannelId && message.channelId === settings.requestChannelId
    );
    if (this.quiz?.hasActiveQuiz(message.guild.id)) {
      const guessText = message.content.trim();
      if (guessText && !guessText.startsWith(prefix) && !isRequestChannel) {
        const status = this.quiz.getStatus(message.guild.id);
        if (status && status.textChannelId === message.channelId) {
          this.quiz.handleChatGuess(
            message.guild.id,
            message.member.id,
            message.member.displayName || message.author.username,
            guessText
          );
        }
      }
    }
    if (!isRequestChannel && !message.content.startsWith(prefix)) return;

    const guildId = message.guild.id;
    const member = message.member;

    const replyTracked = async (content: string, tone: "brand" | "error" = "brand") => {
      const ch = message.channel;
      if (isRequestChannel && ch.isTextBased() && "send" in ch) {
        const sent = await ch
          .send({ embeds: [this.buildBotEmbed(content, { guildId, tone })] })
          .catch(() => null);
        if (sent) {
          this.trackBotReply(guildId, sent.channelId, sent.id, 12_000);
        }
        return;
      }
      const sent = await message
        .reply({ embeds: [this.buildBotEmbed(content, { guildId, tone })] })
        .catch(() => null);
      if (sent) {
        this.trackBotReply(guildId, sent.channelId, sent.id);
      }
    };

    // Dedicated Request Channel mode: typing any song title or URL directly queues it, cleans up user msg, and keeps Music Controller pinned
    if (isRequestChannel && !message.content.startsWith(prefix)) {
      const query = message.content.trim();
      void message.delete().catch(() => {});
      if (!query) return;
      try {
        if (!this.hasGuildAccess(guildId, member.id)) {
          await replyTracked(
            "You don't have a Discord role with access to Cadence in this server.",
            "error"
          );
          return;
        }
        const vcId = this.requireSameVoice(guildId, member);
        const requester = userToRequester(member);
        const userSource = this.db.getUserPreferences(member.id).defaultSearchSource;
        const { tracks, playlistName } = await this.music.search(
          query,
          userSource,
          requester,
          guildId
        );
        if (tracks.length === 0) {
          await replyTracked(`No matching tracks found for **${query.slice(0, 80)}**.`, "error");
          return;
        }
        const toQueue = playlistName ? tracks : [tracks[0]];
        const mode = settings.defaultPlayNext ? "next" : "end";
        const res = await this.music.enqueue(
          guildId,
          vcId,
          toQueue,
          mode,
          requester,
          message.channelId,
          playlistName ? { queueName: playlistName } : undefined
        );
        await replyTracked(
          playlistName
            ? `Queued **${res.added}** tracks from **${playlistName}**.`
            : `Queued **${toQueue[0].title}** by *${toQueue[0].author}*.`
        );
        void this.invokeController(guildId, {
          forceChannelId: message.channelId,
          forcePost: true,
        });
      } catch (error) {
        await replyTracked(error instanceof Error ? error.message : "Request failed.", "error");
      }
      return;
    }

    if (isRequestChannel) {
      void message.delete().catch(() => {});
    }

    const raw = message.content.slice(prefix.length).trim();
    if (!raw) return;

    const [cmdRaw, ...rest] = raw.split(/\s+/);
    const cmd = cmdRaw.toLowerCase();
    const arg = rest.join(" ").trim();

    try {
      if (!isRequestChannel) {
        this.checkAllowedTextChannel(guildId, member, message.channelId);
      }
      if (!this.hasGuildAccess(guildId, member.id)) {
        await replyTracked("You don't have a Discord role with access to Cadence in this server.");
        return;
      }
      if (cmd === "play" || cmd === "p" || cmd === "playnext" || cmd === "pn") {
        const isPlayNext = cmd === "playnext" || cmd === "pn" || settings.defaultPlayNext;
        if (!arg) {
          await replyTracked(`Usage: \`${prefix}${cmd} <song name or URL>\``);
          return;
        }
        const vcId = this.requireSameVoice(guildId, member);
        const requester = userToRequester(member);
        const userSource = this.db.getUserPreferences(member.id).defaultSearchSource;
        const { tracks, playlistName } = await this.music.search(arg, userSource, requester, guildId);
        if (tracks.length === 0) {
          await replyTracked("No matching tracks found.");
          return;
        }
        const toQueue = playlistName ? tracks : [tracks[0]];
        const res = await this.music.enqueue(
          guildId,
          vcId,
          toQueue,
          isPlayNext ? "next" : "end",
          requester,
          message.channelId,
          playlistName ? { queueName: playlistName } : undefined
        );
        await replyTracked(
          playlistName
            ? isPlayNext
              ? `Queued **${res.added}** tracks from **${playlistName}** to play next.`
              : `Queued **${res.added}** tracks from **${playlistName}**.`
            : isPlayNext
              ? `Queued **${toQueue[0].title}** by *${toQueue[0].author}* to play next.`
              : `Queued **${toQueue[0].title}** by *${toQueue[0].author}*.`
        );
        void this.invokeController(guildId, {
          repostIfStale: true,
          forceChannelId: message.channelId,
        });
      } else if (cmd === "connect" || cmd === "join") {
        const vcId = this.requireSameVoice(guildId, member);
        await this.music.connectOnly(guildId, vcId, message.channelId);
        await replyTracked("Connected to your voice channel.");
      } else if (cmd === "skip" || cmd === "s") {
        this.requireSameVoice(guildId, member);
        if (settings.voteSkipEnabled && !this.music.isPrivileged(guildId, member.id)) {
          const vote = await this.music.castVoteSkip(guildId, member.id);
          await replyTracked(
            vote.skipped
              ? `Vote-skip passed (**${vote.voters}/${vote.required}**) - skipped current track.`
              : `${member.displayName} voted to skip (**${vote.voters}/${vote.required}** needed).`
          );
        } else {
          if (!this.music.isPrivileged(guildId, member.id)) {
            this.requirePrivileged(guildId, member.id);
          }
          await this.music.skip(guildId, 1);
          await replyTracked("Skipped current track.");
        }
      } else if (cmd === "skipto") {
        const pos = Number.parseInt(rest[0] || "", 10);
        if (!Number.isFinite(pos) || pos < 1) {
          await replyTracked(`Usage: \`${prefix}skipto <position>\``);
          return;
        }
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        await this.music.playTrack(guildId, pos - 1);
        await replyTracked(`Skipped ahead to track **#${pos}**.`);
      } else if (cmd === "back" || cmd === "prev") {
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        const outcome = await this.music.previous(guildId);
        await replyTracked(outcome === "restarted" ? "Restarted current track." : "Playing previous track.");
      } else if (cmd === "replay") {
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        await this.music.seek(guildId, 0);
        await replyTracked("Restarted the current track.");
      } else if (cmd === "forward" || cmd === "ff") {
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        const sec = rest[0] ? Math.max(1, Math.min(600, Number.parseInt(rest[0], 10) || 10)) : 10;
        const state = this.music.serializePlayer(guildId);
        if (!state.current || state.current.isStream) {
          await replyTracked("Cannot seek inside this track.");
          return;
        }
        const target = Math.min(state.current.duration || state.position + sec * 1000, state.position + sec * 1000);
        await this.music.seek(guildId, target);
        await replyTracked(`Fast-forwarded **${sec}s** to **${formatDuration(target)}**.`);
      } else if (cmd === "rewind" || cmd === "rw") {
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        const sec = rest[0] ? Math.max(1, Math.min(600, Number.parseInt(rest[0], 10) || 10)) : 10;
        const state = this.music.serializePlayer(guildId);
        if (!state.current || state.current.isStream) {
          await replyTracked("Cannot seek inside this track.");
          return;
        }
        const target = Math.max(0, state.position - sec * 1000);
        await this.music.seek(guildId, target);
        await replyTracked(`Rewound **${sec}s** to **${formatDuration(target)}**.`);
      } else if (cmd === "move" || cmd === "mv") {
        const from = Number.parseInt(rest[0] || "", 10);
        const to = Number.parseInt(rest[1] || "", 10);
        if (!Number.isFinite(from) || !Number.isFinite(to) || from < 1 || to < 1) {
          await replyTracked(`Usage: \`${prefix}move <from> <to>\``);
          return;
        }
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        await this.music.moveTrack(guildId, from - 1, to - 1);
        await replyTracked(`Moved track from **#${from}** to **#${to}**.`);
      } else if (cmd === "swap") {
        const first = Number.parseInt(rest[0] || "", 10);
        const second = Number.parseInt(rest[1] || "", 10);
        if (!Number.isFinite(first) || !Number.isFinite(second) || first < 1 || second < 1) {
          await replyTracked(`Usage: \`${prefix}swap <first> <second>\``);
          return;
        }
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        const swapped = await this.music.swapTracks(guildId, first - 1, second - 1);
        await replyTracked(`Swapped **#${first}** (${swapped.first.title}) with **#${second}** (${swapped.second.title}).`);
      } else if (cmd === "volume" || cmd === "vol") {
        const vol = Number.parseInt(rest[0] || "", 10);
        if (!Number.isFinite(vol) || vol < 0 || vol > 100) {
          await replyTracked(`Usage: \`${prefix}volume <0-100>\``);
          return;
        }
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        const updated = await this.music.setVolume(guildId, vol);
        await replyTracked(`Volume set to **${updated}%**.`);
      } else if (cmd === "loop") {
        const mode = (rest[0] || "").toLowerCase() as RepeatModeType;
        if (mode !== "off" && mode !== "track" && mode !== "queue") {
          await replyTracked(`Usage: \`${prefix}loop <off|track|queue>\``);
          return;
        }
        this.requireSameVoice(guildId, member);
        if (!this.music.isPrivileged(guildId, member.id)) {
          if (settings.voteSkipEnabled) {
            const vote = await this.music.castVoteAction(guildId, member.id, "loop");
            await replyTracked(
              vote.passed
                ? `Vote-loop passed (**${vote.voters}/${vote.required}**) - cycled loop mode.`
                : `${member.displayName} voted to change loop mode (**${vote.voters}/${vote.required}** needed).`
            );
            return;
          }
          this.requirePrivileged(guildId, member.id);
        }
        await this.music.setRepeatMode(guildId, mode);
        await replyTracked(`Loop mode set to **${mode}**.`);
      } else if (cmd === "shuffle") {
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        const count = await this.music.shuffle(guildId);
        await replyTracked(`Shuffled **${count}** tracks.`);
      } else if (cmd === "clear") {
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        await this.music.clearQueue(guildId);
        await replyTracked("Cleared the upcoming queue.");
      } else if (cmd === "autoplay") {
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        const next = !this.music.isAutoplayEnabled(guildId);
        await this.music.toggleAutoplay(guildId, next);
        await replyTracked(`Autoplay is now **${next ? "enabled" : "disabled"}**.`);
      } else if (cmd === "cleareffect" || cmd === "resetfilter") {
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        await this.music.clearEffects(guildId);
        await replyTracked("Reset all active audio effects.");
      } else if (cmd === "sleeptimer" || cmd === "sleep") {
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        const arg0 = (rest[0] || "").toLowerCase();
        if (!arg0 || arg0 === "off" || arg0 === "cancel") {
          this.music.setSleepTimer(guildId, { mode: "off" });
          await replyTracked("Sleep timer turned **off**.");
        } else if (arg0 === "end" || arg0 === "track") {
          this.music.setSleepTimer(guildId, {
            mode: "end_of_track",
            action: rest[1]?.toLowerCase() === "disconnect" ? "disconnect" : "pause",
            setBy: member.displayName || member.user.username,
          });
          await replyTracked("Sleep timer set for **end of current song**.");
        } else {
          const mins = Number.parseInt(arg0, 10);
          if (!Number.isFinite(mins) || mins < 1 || mins > 480) {
            await replyTracked(`Usage: \`${prefix}sleeptimer <1-480|end|off> [pause|disconnect]\``);
            return;
          }
          const action: SleepTimerAction =
            rest[1]?.toLowerCase() === "disconnect" ? "disconnect" : "pause";
          this.music.setSleepTimer(guildId, {
            mode: "duration",
            minutes: mins,
            action,
            setBy: member.displayName || member.user.username,
          });
          await replyTracked(`Sleep timer set for **${mins} minute${mins === 1 ? "" : "s"}**.`);
        }
      } else if (cmd === "pause") {
        this.requireSameVoice(guildId, member);
        if (!this.music.isPrivileged(guildId, member.id)) {
          if (settings.voteSkipEnabled) {
            const vote = await this.music.castVoteAction(guildId, member.id, "pause");
            await replyTracked(
              vote.passed
                ? `Vote-pause passed (**${vote.voters}/${vote.required}**) - toggled pause.`
                : `${member.displayName} voted to pause (**${vote.voters}/${vote.required}** needed).`
            );
            return;
          }
          this.requirePrivileged(guildId, member.id);
        }
        await this.music.setPause(guildId, true);
        await replyTracked("Paused playback.");
      } else if (cmd === "resume") {
        this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        await this.music.setPause(guildId, false);
        await replyTracked("Resumed playback.");
      } else if (cmd === "stop" || cmd === "leave") {
        this.requireSameVoice(guildId, member);
        if (!this.music.isPrivileged(guildId, member.id)) {
          if (settings.voteSkipEnabled) {
            const vote = await this.music.castVoteAction(guildId, member.id, "stop");
            await replyTracked(
              vote.passed
                ? `Vote-stop passed (**${vote.voters}/${vote.required}**) - stopped playback.`
                : `${member.displayName} voted to stop (**${vote.voters}/${vote.required}** needed).`
            );
            return;
          }
          this.requirePrivileged(guildId, member.id);
        }
        await this.music.stop(guildId);
        await replyTracked("Stopped playback and disconnected.");
      } else if (cmd === "history") {
        const state = this.music.serializePlayer(guildId);
        if (state.previous.length === 0) {
          await replyTracked("No tracks have finished playing in this session yet.");
          return;
        }
        const recent = state.previous
          .slice(0, 8)
          .map((t, i) => `${i + 1}. ${t.title} (${t.isStream ? "LIVE" : formatDuration(t.duration)})`)
          .join("\n");
        await replyTracked(`**Recently Played:**\n${recent}`);
      } else if (cmd === "grab") {
        const state = this.music.serializePlayer(guildId);
        if (!state.current) {
          await replyTracked("Nothing is playing right now.");
          return;
        }
        const t = state.current;
        const grabEmbed = new EmbedBuilder()
          .setColor(getSourceColor(t.sourceName))
          .setTitle(t.title)
          .setDescription(
            `**Artist:** ${t.author}\n**Duration:** \`${t.isStream ? "LIVE" : formatDuration(t.duration)}\`\n**Server:** ${state.guildName}\n**Link:** [Open Track](${t.uri || config.dashboardUrl})`
          );
        if (t.artworkUrl) {
          grabEmbed.setThumbnail(t.artworkUrl);
        }
        try {
          await member.user.send({ embeds: [grabEmbed] });
          await replyTracked(`Sent **${t.title}** to your DMs.`);
        } catch {
          await replyTracked("Could not send you a DM. Please check your privacy settings.");
        }
      } else if (cmd === "queue" || cmd === "q") {
        const state = this.music.serializePlayer(guildId);
        if (!state.current && state.queue.length === 0) {
          await replyTracked("The queue is empty.");
          return;
        }
        const upcoming = state.queue
          .slice(0, 8)
          .map((t, i) => `${i + 1}. ${t.title} (${formatDuration(t.duration)})`)
          .join("\n");
        await replyTracked(
          `**Now Playing:** ${state.current?.title || "Nothing"}\n${upcoming || "*No upcoming tracks*"}`
        );
      } else if (cmd === "related" || cmd === "rel") {
        const state = this.music.serializePlayer(guildId);
        if (!state.current) {
          await replyTracked("Nothing is playing right now. Play a song first to find related tracks.");
          return;
        }
        const related = await this.music.getRelatedTracks(
          state.current,
          userToRequester(member),
          10
        );
        if (related.length === 0) {
          await replyTracked(`No related tracks found for **${state.current.title}**.`);
          return;
        }
        const cacheKey = this.createRelatedSession(guildId, member.id, state.current, related);
        const session = this.pendingRelatedCache.get(cacheKey)!;
        const payload = this.buildRelatedMenuPayload(cacheKey, session);
        const ch = message.channel;
        const sentRelated =
          isRequestChannel && ch.isTextBased() && "send" in ch
            ? await ch.send(payload).catch(() => null)
            : await message.reply(payload).catch(() => null);
        if (sentRelated) {
          this.trackBotReply(guildId, sentRelated.channelId, sentRelated.id, 120_000);
        }
      } else if (cmd === "restore") {
        const vcId = this.requireSameVoice(guildId, member);
        this.requirePrivileged(guildId, member.id);
        const res = await this.music.restoreSession(
          guildId,
          vcId,
          userToRequester(member),
          message.channelId
        );
        await replyTracked(
          `Restored **${res.restored}** track${res.restored === 1 ? "" : "s"} from the last saved session.`
        );
        void this.invokeController(guildId, {
          repostIfStale: true,
          forceChannelId: message.channelId,
        });
      } else if (cmd === "np" || cmd === "nowplaying") {
        await this.invokeController(guildId, {
          repostIfStale: true,
          forceChannelId: message.channelId,
          forcePost: true,
        });
      }
    } catch (error) {
      await replyTracked(error instanceof Error ? error.message : "Command failed.", "error");
    }
  }
}
