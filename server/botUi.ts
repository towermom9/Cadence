import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ContainerBuilder,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  RoleSelectMenuBuilder,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  type MessageActionRowComponentBuilder,
} from "discord.js";
import { dt } from "@shared/i18n/discord";
import type {
  GuildSettingsDTO,
  PlayerStateDTO,
  ServerLeaderboardDTO,
  SupportedLocale,
  TrackDTO,
  WhoKnowsDTO,
} from "@shared/types";
import { config } from "./config";
import type { QuizRoundView, QuizScoreEntry } from "./quiz";

export const BRAND_COLOR = 0xff0033;
export const SUCCESS_COLOR = 0x22c55e;
export const WARN_COLOR = 0xf59e0b;
export const ERROR_COLOR = 0xef4444;
export const INACTIVE_COLOR = 0xb3b3b3;

const ITEMS_PER_PAGE = 10;

export const PANEL_TOGGLE_KEYS = [
  "stay247",
  "autoplay",
  "voteSkipEnabled",
  "fairQueue",
  "voiceChannelStatusEnabled",
  "announceNowPlaying",
  "sponsorBlockEnabled",
  "ttsAnnouncements",
  "pauseOnEmpty",
  "liveLyricsInChat",
] as const;

export type PanelToggleKey = (typeof PANEL_TOGGLE_KEYS)[number];

const PANEL_TOGGLE_LABELS: Record<PanelToggleKey, string> = {
  stay247: "24/7",
  autoplay: "Autoplay",
  voteSkipEnabled: "Vote Controls",
  fairQueue: "Fair Queue",
  voiceChannelStatusEnabled: "VC Status",
  announceNowPlaying: "Announce NP",
  sponsorBlockEnabled: "SponsorBlock",
  ttsAnnouncements: "TTS",
  pauseOnEmpty: "Empty VC Pause",
  liveLyricsInChat: "Live Lyrics",
};

function formatUiDuration(ms: number): string {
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

function formatTotalListeningTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0m";
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${Math.max(1, minutes)}m`;
}

function isSnowflake(id: string | null | undefined): id is string {
  return typeof id === "string" && /^\d{15,22}$/.test(id);
}

function safeSnowflakes(ids: string[] | undefined, max: number): string[] {
  if (!Array.isArray(ids)) return [];
  return ids.filter(isSnowflake).slice(0, max);
}

function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 3)).trimEnd()}...`;
}

export function buildPaginatedQueuePayload(
  state: PlayerStateDTO,
  page = 0,
  locale: SupportedLocale = "en"
): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
} {
  const manual = state.queue.filter((t) => !t.isAutoplay);
  const autoplayCount = state.queue.length - manual.length;

  if (!state.current && state.queue.length === 0) {
    const emptyEmbed = new EmbedBuilder()
      .setColor(INACTIVE_COLOR)
      .setTitle(`Queue - ${state.guildName}`.slice(0, 256))
      .setDescription(dt(locale, "queue_empty"));
    return { embeds: [emptyEmbed], components: [] };
  }

  const totalPages = Math.max(1, Math.ceil(manual.length / ITEMS_PER_PAGE));
  const safePage = Math.max(0, Math.min(totalPages - 1, Math.floor(page) || 0));
  const startIdx = safePage * ITEMS_PER_PAGE;
  const pageTracks = manual.slice(startIdx, startIdx + ITEMS_PER_PAGE);

  const nowLabel = state.current
    ? `**Now Playing:** [${clipText(state.current.title, 70)}](${state.current.uri || config.dashboardUrl}) - \`${state.current.isStream ? "LIVE" : formatUiDuration(state.current.duration)}\`${state.paused ? " *(paused)*" : ""}`
    : "**Now Playing:** Nothing";

  const lines = pageTracks.map((t, i) => {
    const pos = startIdx + i + 1;
    const dur = t.isStream ? "LIVE" : formatUiDuration(t.duration);
    const req = t.requester?.id ? ` - <@${t.requester.id}>` : "";
    return `**${pos}.** [${clipText(t.title, 65)}](${t.uri || config.dashboardUrl}) - \`${dur}\`${req}`;
  });

  const extraNotes: string[] = [];
  if (state.current?.isStream && state.queueName) {
    extraNotes.push(`Live stream: **${state.queueName}**`);
  }
  if (autoplayCount > 0) {
    extraNotes.push(`+${autoplayCount} Autoplay track${autoplayCount === 1 ? "" : "s"} queued`);
  }

  const descriptionParts = [nowLabel];
  if (lines.length > 0) {
    descriptionParts.push(lines.join("\n"));
  } else {
    descriptionParts.push("*No upcoming manual tracks*");
  }
  if (extraNotes.length > 0) {
    descriptionParts.push(extraNotes.join(" | "));
  }

  const footerParts = [
    `Page ${safePage + 1}/${totalPages}`,
    `${manual.length} queued`,
  ];
  if (autoplayCount > 0) {
    footerParts.push(`${autoplayCount} autoplay`);
  }
  if (state.repeatMode !== "off") {
    footerParts.push(`Loop: ${state.repeatMode}`);
  }

  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(`Queue - ${state.guildName}`.slice(0, 256))
    .setDescription(descriptionParts.join("\n\n").slice(0, 4000))
    .setFooter({ text: footerParts.join(" | ") });

  if (totalPages <= 1) {
    return { embeds: [embed], components: [] };
  }

  const prevTarget = Math.max(0, safePage - 1);
  const nextTarget = Math.min(totalPages - 1, safePage + 1);
  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`cadence:qpage:${prevTarget}`)
      .setLabel("Prev")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage === 0),
    new ButtonBuilder()
      .setCustomId(`cadence:qpage:${nextTarget === prevTarget ? nextTarget + 1 : nextTarget}`)
      .setLabel("Next")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage >= totalPages - 1)
  );

  return { embeds: [embed], components: [row] };
}

export function buildPaginatedHistoryPayload(
  entries: TrackDTO[],
  guildName: string,
  page = 0,
  _locale: SupportedLocale = "en"
): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
} {
  if (entries.length === 0) {
    const emptyEmbed = new EmbedBuilder()
      .setColor(INACTIVE_COLOR)
      .setTitle(`Session History - ${guildName}`.slice(0, 256))
      .setDescription("No tracks have finished playing in this session yet.");
    return { embeds: [emptyEmbed], components: [] };
  }

  const totalPages = Math.max(1, Math.ceil(entries.length / ITEMS_PER_PAGE));
  const safePage = Math.max(0, Math.min(totalPages - 1, Math.floor(page) || 0));
  const startIdx = safePage * ITEMS_PER_PAGE;
  const pageEntries = entries.slice(startIdx, startIdx + ITEMS_PER_PAGE);

  const lines = pageEntries.map((t, i) => {
    const pos = startIdx + i + 1;
    const dur = t.isStream ? "LIVE" : formatUiDuration(t.duration);
    return `**${pos}.** [${clipText(t.title, 65)}](${t.uri || config.dashboardUrl}) - \`${dur}\``;
  });

  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(`Session History - ${guildName}`.slice(0, 256))
    .setDescription(lines.join("\n").slice(0, 4000))
    .setFooter({ text: `Page ${safePage + 1}/${totalPages} | ${entries.length} played` });

  if (totalPages <= 1) {
    return { embeds: [embed], components: [] };
  }

  const prevTarget = Math.max(0, safePage - 1);
  const nextTarget = Math.min(totalPages - 1, safePage + 1);
  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`cadence:hpage:${prevTarget}`)
      .setLabel("Prev")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage === 0),
    new ButtonBuilder()
      .setCustomId(`cadence:hpage:${nextTarget === prevTarget ? nextTarget + 1 : nextTarget}`)
      .setLabel("Next")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage >= totalPages - 1)
  );

  return { embeds: [embed], components: [row] };
}

export function buildSettingsPanelComponentsV2(
  guild: { id: string; name: string },
  settings: GuildSettingsDTO
): {
  components: ContainerBuilder[];
  flags: MessageFlags.IsComponentsV2;
} {
  const djSelect = new RoleSelectMenuBuilder()
    .setCustomId("cadence:setpanel:role:dj")
    .setPlaceholder("DJ role (leave empty to clear)")
    .setMinValues(0)
    .setMaxValues(1);
  if (isSnowflake(settings.djRoleId)) {
    djSelect.setDefaultRoles(settings.djRoleId);
  }

  const accessSelect = new RoleSelectMenuBuilder()
    .setCustomId("cadence:setpanel:role:access")
    .setPlaceholder("Allowed Access roles (empty = everyone)")
    .setMinValues(0)
    .setMaxValues(10);
  const accessDefaults = safeSnowflakes(settings.accessRoleIds, 10);
  if (accessDefaults.length > 0) {
    accessSelect.setDefaultRoles(...accessDefaults);
  }

  const adminSelect = new RoleSelectMenuBuilder()
    .setCustomId("cadence:setpanel:role:admin")
    .setPlaceholder("Admin roles (in addition to Manage Server)")
    .setMinValues(0)
    .setMaxValues(10);
  const adminDefaults = safeSnowflakes(settings.adminRoleIds, 10);
  if (adminDefaults.length > 0) {
    adminSelect.setDefaultRoles(...adminDefaults);
  }

  const requestSelect = new ChannelSelectMenuBuilder()
    .setCustomId("cadence:setpanel:chan:request")
    .setPlaceholder("Dedicated Request Channel (empty = disabled)")
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    .setMinValues(0)
    .setMaxValues(1);
  if (isSnowflake(settings.requestChannelId)) {
    requestSelect.setDefaultChannels(settings.requestChannelId);
  }

  const allowedTextSelect = new ChannelSelectMenuBuilder()
    .setCustomId("cadence:setpanel:chan:allowedtext")
    .setPlaceholder("Allowed Text Channels (empty = all)")
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    .setMinValues(0)
    .setMaxValues(10);
  const textDefaults = safeSnowflakes(settings.allowedTextChannelIds, 10);
  if (textDefaults.length > 0) {
    allowedTextSelect.setDefaultChannels(...textDefaults);
  }

  const allowedVoiceSelect = new ChannelSelectMenuBuilder()
    .setCustomId("cadence:setpanel:chan:allowedvoice")
    .setPlaceholder("Allowed Voice Channels (empty = all)")
    .setChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
    .setMinValues(0)
    .setMaxValues(10);
  const voiceDefaults = safeSnowflakes(settings.allowedVoiceChannelIds, 10);
  if (voiceDefaults.length > 0) {
    allowedVoiceSelect.setDefaultChannels(...voiceDefaults);
  }

  const buildToggleRow = (keys: readonly PanelToggleKey[]) =>
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      ...keys.map((key) => {
        const enabled = Boolean(settings[key]);
        return new ButtonBuilder()
          .setCustomId(`cadence:setpanel:toggle:${key}`)
          .setLabel(`${PANEL_TOGGLE_LABELS[key]}: ${enabled ? "ON" : "OFF"}`)
          .setStyle(enabled ? ButtonStyle.Success : ButtonStyle.Secondary);
      })
    );

  const summary =
    `## Cadence Server Settings - ${guild.name}\n` +
    `Prefix: \`${settings.prefix}\` | Default Vol: **${settings.defaultVolume}%** | Timezone: \`${settings.timezone}\` | Vote: **${settings.voteSkipPercent}%**`;

  const headerSection = new SectionBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(summary))
    .setButtonAccessory(
      new ButtonBuilder()
        .setLabel("Dashboard")
        .setStyle(ButtonStyle.Link)
        .setURL(config.dashboardUrl)
    );

  const rolesText =
    `**Roles**\n` +
    `DJ: ${settings.djRoleId ? `<@&${settings.djRoleId}>` : "None"} | ` +
    `Access: ${settings.accessRoleIds?.length ? settings.accessRoleIds.map((id) => `<@&${id}>`).join(", ") : "Everyone"} | ` +
    `Admin: ${settings.adminRoleIds?.length ? settings.adminRoleIds.map((id) => `<@&${id}>`).join(", ") : "Manage Server"}`;

  const channelsText =
    `**Channels**\n` +
    `Request: ${settings.requestChannelId ? `<#${settings.requestChannelId}>` : "Off"} | ` +
    `Text: ${settings.allowedTextChannelIds?.length ? settings.allowedTextChannelIds.map((id) => `<#${id}>`).join(", ") : "All"} | ` +
    `Voice: ${settings.allowedVoiceChannelIds?.length ? settings.allowedVoiceChannelIds.map((id) => `<#${id}>`).join(", ") : "All"}`;

  const togglesText =
    `**Toggles** | VC Status Template: \`${clipText(settings.voiceChannelStatusTemplate || "{title} - {artist}", 60)}\` | ` +
    `SponsorBlock: \`${settings.sponsorBlockSegments?.length ? settings.sponsorBlockSegments.join(", ") : "none"}\``;

  const container = new ContainerBuilder()
    .setAccentColor(BRAND_COLOR)
    .addSectionComponents(headerSection)
    .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(rolesText))
    .addActionRowComponents(new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(djSelect))
    .addActionRowComponents(new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(accessSelect))
    .addActionRowComponents(new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(adminSelect))
    .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(channelsText))
    .addActionRowComponents(new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(requestSelect))
    .addActionRowComponents(new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(allowedTextSelect))
    .addActionRowComponents(new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(allowedVoiceSelect))
    .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(togglesText))
    .addActionRowComponents(buildToggleRow(PANEL_TOGGLE_KEYS.slice(0, 5)))
    .addActionRowComponents(buildToggleRow(PANEL_TOGGLE_KEYS.slice(5, 10)));

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
  };
}

export function buildQuickAddModal(): ModalBuilder {
  const queryInput = new TextInputBuilder()
    .setCustomId("query")
    .setLabel("Song title, artist, or URL")
    .setPlaceholder("e.g. Daft Punk - Get Lucky or Spotify/YouTube link")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(200);

  return new ModalBuilder()
    .setCustomId("cadence:modal:add")
    .setTitle("Quick Add Track")
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(queryInput));
}

export function buildSeekModal(currentPosSec: number, durationSec: number): ModalBuilder {
  const safeDur = Math.max(0, Math.round(durationSec));
  const safePos = Math.max(0, Math.min(safeDur || Number.MAX_SAFE_INTEGER, Math.round(currentPosSec)));
  const label = safeDur > 0 ? `Position in seconds (0 - ${safeDur})` : "Position in seconds";

  const secondsInput = new TextInputBuilder()
    .setCustomId("seconds")
    .setLabel(label.slice(0, 45))
    .setValue(String(safePos))
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(8);

  return new ModalBuilder()
    .setCustomId("cadence:modal:seek")
    .setTitle("Seek Track")
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(secondsInput));
}

export function buildVolumeModal(currentVol: number): ModalBuilder {
  const safeVol = Math.max(0, Math.min(100, Math.round(currentVol)));

  const percentInput = new TextInputBuilder()
    .setCustomId("percent")
    .setLabel("Volume percentage (0 - 100)")
    .setValue(String(safeVol))
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(3);

  return new ModalBuilder()
    .setCustomId("cadence:modal:volume")
    .setTitle("Set Volume")
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(percentInput));
}

export function buildQuizRoundPayload(
  roundView: QuizRoundView,
  guildId: string
): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
} {
  const letters = ["A", "B", "C", "D"];
  const endsUnix = Math.floor(roundView.endsAt / 1000);
  const choiceLines = roundView.choices.map(
    (c, idx) => `**${letters[idx] ?? idx + 1}.** ${c.label}`
  );

  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(`Music Quiz - Round ${roundView.round}/${roundView.totalRounds}`)
    .setDescription(
      `Listen to the track and pick the right answer!\n` +
        `Ends <t:${endsUnix}:R> | Buttons: **+1 pt** | Chat title: **+2 pts** | Chat artist: **+1 pt**\n\n` +
        choiceLines.join("\n")
    )
    .setFooter({ text: "Guess by clicking a button below or typing in chat." });

  const buttons = roundView.choices.slice(0, 4).map((c, idx) =>
    new ButtonBuilder()
      .setCustomId(`cadence:quiz:${guildId}:${roundView.round}:${c.index}`)
      .setLabel(clipText(`${letters[idx] ?? idx + 1}. ${c.title}`, 80))
      .setStyle(ButtonStyle.Secondary)
  );

  const rows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];
  if (buttons.length > 0) {
    rows.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        ...buttons.slice(0, 2)
      )
    );
  }
  if (buttons.length > 2) {
    rows.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        ...buttons.slice(2, 4)
      )
    );
  }

  return { embeds: [embed], components: rows };
}

export function buildQuizScoreboardEmbed(
  title: string,
  scores: QuizScoreEntry[],
  detail?: string
): EmbedBuilder {
  const medals = ["1.", "2.", "3."];
  const scoreLines =
    scores.length > 0
      ? scores.slice(0, 10).map((entry, idx) => {
          const prefix = medals[idx] ?? `${idx + 1}.`;
          const crown = idx === 0 ? " 👑" : "";
          return `**${prefix}** ${entry.username}${crown} - **${entry.score}** pt${entry.score === 1 ? "" : "s"}`;
        })
      : ["*No points scored yet.*"];

  const descriptionParts: string[] = [];
  if (detail) {
    descriptionParts.push(detail);
  }
  descriptionParts.push(scoreLines.join("\n"));

  return new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(title.slice(0, 256))
    .setDescription(descriptionParts.join("\n\n").slice(0, 4000));
}

export function buildWhoKnowsEmbed(data: WhoKnowsDTO, guildName: string): EmbedBuilder {
  const lines = data.entries.map((entry, idx) => {
    const isCrown = data.crownUserId === entry.userId;
    const badge = isCrown ? "👑 " : `**${idx + 1}.** `;
    return `${badge}**${entry.username}** - \`${entry.plays} play${entry.plays === 1 ? "" : "s"}\` (${formatTotalListeningTime(entry.durationMs)})`;
  });

  const summaryParts = [`**${data.totalPlays}** total server play${data.totalPlays === 1 ? "" : "s"}`];
  if (data.topTrackTitle) {
    summaryParts.push(`Top track: *${clipText(data.topTrackTitle, 60)}*`);
  }

  return new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(`Who Knows ${clipText(data.artist, 180)}?`.slice(0, 256))
    .setDescription(
      `${summaryParts.join(" | ")}\n\n${lines.length > 0 ? lines.join("\n") : "*No listeners yet.*"}`.slice(
        0,
        4000
      )
    )
    .setFooter({ text: guildName.slice(0, 2048) });
}

export function buildLeaderboardEmbed(
  data: ServerLeaderboardDTO,
  guildName: string
): EmbedBuilder {
  const periodLabel =
    data.period === "month" ? "This Month" : data.period === "year" ? "This Year" : "All Time";

  const listenerLines =
    data.topListeners.length > 0
      ? data.topListeners
          .slice(0, 10)
          .map(
            (l, i) =>
              `**${i + 1}.** ${l.username} - \`${l.plays} play${l.plays === 1 ? "" : "s"}\` (${formatTotalListeningTime(l.durationMs)})`
          )
          .join("\n")
      : "*No listening history yet.*";

  const artistLines =
    data.topArtists.length > 0
      ? data.topArtists
          .slice(0, 5)
          .map((a, i) => `**${i + 1}.** ${a.name} (\`${a.plays}x\`)`)
          .join("\n")
      : "*None yet*";

  const trackLines =
    data.topTracks.length > 0
      ? data.topTracks
          .slice(0, 5)
          .map((t, i) => `**${i + 1}.** ${clipText(t.title, 48)} - *${clipText(t.author, 32)}* (\`${t.plays}x\`)`)
          .join("\n")
      : "*None yet*";

  return new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(`Leaderboard - ${guildName} (${periodLabel})`.slice(0, 256))
    .setDescription(
      `**${data.totalPlays}** plays | **${formatTotalListeningTime(data.totalDurationMs)}** listened`
    )
    .addFields(
      { name: "Top Listeners", value: listenerLines.slice(0, 1024), inline: false },
      { name: "Top Artists", value: artistLines.slice(0, 1024), inline: true },
      { name: "Top Tracks", value: trackLines.slice(0, 1024), inline: true }
    );
}
