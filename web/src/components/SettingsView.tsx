import { useCallback, useEffect, useRef, useState } from "react";
import {
  Ban,
  BarChart3,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  Film,
  Globe,
  Hash,
  Languages,
  Loader2,
  MessageSquare,
  Mic2,
  Palette,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Scissors,
  Server,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Terminal,
  Users,
  Volume2,
  X,
} from "lucide-react";
import { SUPPORTED_LOCALES } from "@shared/i18n";
import { COMMON_TIMEZONES, getZonedDateTime, normalizeTimeZone } from "@shared/timezone";
import type {
  AccessTier,
  AutoplayClickBehavior,
  DebugLogEntryDTO,
  GuildSettingsDTO,
  SearchSource,
  SponsorBlockSegment,
  SystemInfoDTO,
  UserPreferencesDTO,
} from "@shared/types";
import { useI18n } from "../i18n";
import { getActivityHeaders, resolveApiUrl } from "../utils/discordActivity";
import {
  BACKGROUND_MODES,
  THEME_ACCENTS,
  getContrastRatio,
  normalizeHexColor,
  previewCustomColors,
} from "../utils/theme";
import { CadenceBanner, CadenceIcon } from "./CadenceBrand";
import { NumericSlider } from "./NumericSlider";
import { UniversalAccessIcon } from "./UniversalAccessIcon";

interface Props {
  guildId: string | null;
  guildName: string;
  username: string;
  canManage: boolean;
  isBotOwner: boolean;
  isGuildOwner: boolean;
  canAccessSystem: boolean;
  accessTier?: AccessTier;
  settings: GuildSettingsDTO | null;
  preferences: UserPreferencesDTO;
  onUpdatePreferences: (patch: Partial<UserPreferencesDTO>) => void;
  onLoadSettings: (guildId: string) => void;
  onSaveSettings: (
    patch: Partial<Omit<GuildSettingsDTO, "guildId" | "roles">>,
    silent?: boolean,
    guildIdOverride?: string
  ) => void;
}

const ACCESS_TIER_LABELS: Record<AccessTier, string> = {
  bot_owner: "Bot Owner",
  server_owner: "Server Owner",
  admin: "Admin",
  dj: "DJ",
  user: "User",
  none: "Restricted",
};

const SPONSORBLOCK_SEGMENTS: { id: SponsorBlockSegment; label: string }[] = [
  { id: "sponsor", label: "Sponsor" },
  { id: "selfpromo", label: "Self-Promo" },
  { id: "interaction", label: "Interaction" },
  { id: "intro", label: "Intro" },
  { id: "outro", label: "Outro" },
  { id: "preview", label: "Preview" },
  { id: "music_offtopic", label: "Off-Topic Music" },
  { id: "filler", label: "Filler" },
];

const DEFAULT_VOICE_STATUS_TEMPLATE = "🎵 {title} - {artist}";

type SettingsTab = "appearance" | "playback" | "accessibility" | "server" | "system";

const SEARCH_PROVIDER_OPTIONS: {
  id: SearchSource;
  title: string;
  description: string;
}[] = [
  {
    id: "ytmsearch",
    title: "YouTube Music",
    description: "Official tracks, albums, and clean audio matches.",
  },
  {
    id: "ytsearch",
    title: "YouTube",
    description: "Broadest video catalog including covers and live clips.",
  },
  {
    id: "spsearch",
    title: "Spotify",
    description: "Spotify metadata resolved through Lavalink audio sources.",
  },
  {
    id: "scsearch",
    title: "SoundCloud",
    description: "Indie uploads, remixes, and DJ sets.",
  },
  {
    id: "dzsearch",
    title: "Deezer",
    description: "Deezer catalog lookup (when enabled on Lavalink).",
  },
  {
    id: "auto",
    title: "Server Default (Auto)",
    description: "Use the server's configured default search provider.",
  },
];

const AUTOPLAY_CLICK_OPTIONS: {
  id: AutoplayClickBehavior;
  title: string;
  description: string;
}[] = [
  {
    id: "play_now_here",
    title: "Play now - right after current",
    description:
      "Immediately plays the clicked Autoplay song while keeping your queued songs intact.",
  },
  {
    id: "play_now_end",
    title: "Play now - move past queued tracks",
    description:
      "Skips ahead and starts playback at that Autoplay song, moving earlier queued items to history.",
  },
  {
    id: "queue_next",
    title: "Queue as Play Next",
    description:
      "Moves the clicked Autoplay song to the top of your manual queue to play right after the current song.",
  },
  {
    id: "queue_end",
    title: "Add to end of queue",
    description:
      "Moves the clicked Autoplay song to the end of your manual queue without interrupting playback.",
  },
];

function formatEmptyVcDelay(seconds: number): string {
  const clamped = Math.max(0, Math.min(300, Math.round(seconds)));
  if (clamped === 0) return "Immediate (0s)";
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  if (mins > 0 && secs > 0) return `${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m (${clamped}s)`;
  return `${secs}s`;
}

function formatEmptyVcDisconnect(minutes: number): string {
  const clamped = Math.max(0, Math.min(120, Math.round(minutes)));
  if (clamped === 0) return "Never (Off)";
  if (clamped >= 60) {
    const hrs = Math.floor(clamped / 60);
    const rem = clamped % 60;
    return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h (${clamped}m)`;
  }
  return `${clamped}m`;
}

function ThemeSwitch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (disabled) return;
        onChange(!checked);
      }}
      style={checked ? { backgroundColor: "var(--cadence-accent)" } : undefined}
      className={`relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? "" : "bg-zinc-700"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-5" : "translate-x-1"
        }`}
      />
    </button>
  );
}

export function SettingsView({
  guildId,
  guildName,
  username,
  canManage,
  isBotOwner,
  isGuildOwner,
  canAccessSystem,
  accessTier,
  settings,
  preferences,
  onUpdatePreferences,
  onLoadSettings,
  onSaveSettings,
}: Props) {
  const { t } = useI18n();
  const canAccessServerSettings = isBotOwner || isGuildOwner || canManage;
  const canAccessSystemSettings = isBotOwner || isGuildOwner || canAccessSystem;
  const resolvedTier: AccessTier =
    accessTier ??
    (isBotOwner ? "bot_owner" : isGuildOwner ? "server_owner" : canManage ? "admin" : "user");
  const [tab, setTab] = useState<SettingsTab>("appearance");
  const [advancedColorsOpen, setAdvancedColorsOpen] = useState(() =>
    Boolean(preferences.customAccentHex || preferences.customBgHex || preferences.customSurfaceHex)
  );
  const [draftAccentHex, setDraftAccentHex] = useState<string | null>(() =>
    normalizeHexColor(preferences.customAccentHex)
  );
  const [draftBgHex, setDraftBgHex] = useState<string | null>(() =>
    normalizeHexColor(preferences.customBgHex)
  );
  const [draftSurfaceHex, setDraftSurfaceHex] = useState<string | null>(() =>
    normalizeHexColor(preferences.customSurfaceHex)
  );
  const colorCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const colorRafRef = useRef<number | null>(null);
  const colorDraftsRef = useRef<{
    customAccentHex: string | null;
    customBgHex: string | null;
    customSurfaceHex: string | null;
  }>({
    customAccentHex: normalizeHexColor(preferences.customAccentHex),
    customBgHex: normalizeHexColor(preferences.customBgHex),
    customSurfaceHex: normalizeHexColor(preferences.customSurfaceHex),
  });
  const isPickingColorRef = useRef(false);

  useEffect(() => {
    if (isPickingColorRef.current) return;
    const nextAccent = normalizeHexColor(preferences.customAccentHex);
    const nextBg = normalizeHexColor(preferences.customBgHex);
    const nextSurface = normalizeHexColor(preferences.customSurfaceHex);
    setDraftAccentHex(nextAccent);
    setDraftBgHex(nextBg);
    setDraftSurfaceHex(nextSurface);
    colorDraftsRef.current = {
      customAccentHex: nextAccent,
      customBgHex: nextBg,
      customSurfaceHex: nextSurface,
    };
  }, [preferences.customAccentHex, preferences.customBgHex, preferences.customSurfaceHex]);

  useEffect(() => {
    return () => {
      if (colorCommitTimerRef.current) clearTimeout(colorCommitTimerRef.current);
      if (colorRafRef.current !== null) cancelAnimationFrame(colorRafRef.current);
    };
  }, []);

  const scheduleColorChange = useCallback(
    (
      key: "customAccentHex" | "customBgHex" | "customSurfaceHex",
      rawHex: string
    ) => {
      const normalized = normalizeHexColor(rawHex);
      if (!normalized) return;
      isPickingColorRef.current = true;
      colorDraftsRef.current = { ...colorDraftsRef.current, [key]: normalized };
      if (key === "customAccentHex") setDraftAccentHex(normalized);
      else if (key === "customBgHex") setDraftBgHex(normalized);
      else setDraftSurfaceHex(normalized);

      if (colorRafRef.current !== null) {
        cancelAnimationFrame(colorRafRef.current);
      }
      const snapshot = { ...colorDraftsRef.current };
      colorRafRef.current = requestAnimationFrame(() => {
        colorRafRef.current = null;
        previewCustomColors({
          themeAccent: preferences.themeAccent,
          backgroundMode: preferences.backgroundMode,
          customAccentHex: snapshot.customAccentHex,
          customBgHex: snapshot.customBgHex,
          customSurfaceHex: snapshot.customSurfaceHex,
        });
      });

      if (colorCommitTimerRef.current) {
        clearTimeout(colorCommitTimerRef.current);
      }
      colorCommitTimerRef.current = setTimeout(() => {
        colorCommitTimerRef.current = null;
        isPickingColorRef.current = false;
        onUpdatePreferences({ [key]: colorDraftsRef.current[key] });
      }, 250);
    },
    [onUpdatePreferences, preferences.backgroundMode, preferences.themeAccent]
  );

  const flushColorCommit = useCallback(
    (key: "customAccentHex" | "customBgHex" | "customSurfaceHex") => {
      isPickingColorRef.current = false;
      if (colorCommitTimerRef.current) {
        clearTimeout(colorCommitTimerRef.current);
        colorCommitTimerRef.current = null;
      }
      const val = colorDraftsRef.current[key];
      if (val && val !== preferences[key]) {
        onUpdatePreferences({ [key]: val });
      }
    },
    [onUpdatePreferences, preferences]
  );
  const [prefix, setPrefix] = useState("?");
  const [defaultVolume, setDefaultVolume] = useState(100);
  const [djRoleId, setDjRoleId] = useState<string>("");
  const [accessRoleIds, setAccessRoleIds] = useState<string[]>([]);
  const [adminRoleIds, setAdminRoleIds] = useState<string[]>([]);
  const [stay247, setStay247] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const [allowDuplicates, setAllowDuplicates] = useState(true);
  const [pauseOnEmpty, setPauseOnEmpty] = useState(true);
  const [pauseOnEmptySeconds, setPauseOnEmptySeconds] = useState(0);
  const [emptyVcDisconnectMinutes, setEmptyVcDisconnectMinutes] = useState(30);
  const [ignoreDeafenedListeners, setIgnoreDeafenedListeners] = useState(false);
  const [defaultPlayNext, setDefaultPlayNext] = useState(false);
  const [relatedPlayNext, setRelatedPlayNext] = useState(false);
  const [maxHistory, setMaxHistory] = useState(500);
  const [liveLyricsInChat, setLiveLyricsInChat] = useState(false);
  const [liveLyricsRepostNewest, setLiveLyricsRepostNewest] = useState(true);
  const [ytmHideMusicVideos, setYtmHideMusicVideos] = useState(false);
  const [maxTrackDurationMinutes, setMaxTrackDurationMinutes] = useState(0);
  const [blacklistedTerms, setBlacklistedTerms] = useState<string[]>([]);
  const [blacklistInput, setBlacklistInput] = useState("");
  const [requestChannelId, setRequestChannelId] = useState<string>("");
  const [voteSkipEnabled, setVoteSkipEnabled] = useState(false);
  const [voteSkipPercent, setVoteSkipPercent] = useState(50);
  const [maxTracksPerUser, setMaxTracksPerUser] = useState(0);
  const [fairQueue, setFairQueue] = useState(false);
  const [systemTimezone, setSystemTimezone] = useState("UTC");
  const [timezoneSaving, setTimezoneSaving] = useState(false);
  const [timezoneStatus, setTimezoneStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [ownerOnlyInvites, setOwnerOnlyInvites] = useState(false);
  const [invitesSaving, setInvitesSaving] = useState(false);
  const [invitesStatus, setInvitesStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [monthlyWrappedEnabled, setMonthlyWrappedEnabled] = useState(false);
  const [monthlyWrappedChannelId, setMonthlyWrappedChannelId] = useState<string>("");
  const [voiceChannelStatusEnabled, setVoiceChannelStatusEnabled] = useState(false);
  const [voiceChannelStatusTemplate, setVoiceChannelStatusTemplate] = useState(
    DEFAULT_VOICE_STATUS_TEMPLATE
  );
  const [announceNowPlaying, setAnnounceNowPlaying] = useState(true);
  const [allowedTextChannelIds, setAllowedTextChannelIds] = useState<string[]>([]);
  const [allowedVoiceChannelIds, setAllowedVoiceChannelIds] = useState<string[]>([]);
  const [sponsorBlockEnabled, setSponsorBlockEnabled] = useState(false);
  const [sponsorBlockSegments, setSponsorBlockSegments] = useState<SponsorBlockSegment[]>([]);
  const [ttsAnnouncements, setTtsAnnouncements] = useState(false);
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [stuckTimeoutSec, setStuckTimeoutSec] = useState(20);
  const [timeoutSaving, setTimeoutSaving] = useState(false);
  const [timeoutStatus, setTimeoutStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [sysInfo, setSysInfo] = useState<SystemInfoDTO | null>(null);
  const [sysLogs, setSysLogs] = useState<DebugLogEntryDTO[]>([]);
  const [sysText, setSysText] = useState("");
  const [sysLoading, setSysLoading] = useState(false);
  const [sysError, setSysError] = useState<string | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [domainInput, setDomainInput] = useState("");
  const [domainSaving, setDomainSaving] = useState(false);
  const [domainStatus, setDomainStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPatchRef = useRef<{
    guildId: string;
    patch: Partial<Omit<GuildSettingsDTO, "guildId" | "roles">>;
  } | null>(null);
  const onSaveSettingsRef = useRef(onSaveSettings);
  onSaveSettingsRef.current = onSaveSettings;

  // Reset tab if permissions change (e.g. switched to a server where user is not admin/owner)
  useEffect(() => {
    if (tab === "server" && !canAccessServerSettings) {
      setTab("appearance");
    } else if (tab === "system" && !canAccessSystemSettings) {
      setTab("appearance");
    }
  }, [canAccessServerSettings, canAccessSystemSettings, tab]);

  const loadSystemLogs = useCallback(async () => {
    setSysLoading(true);
    setSysError(null);
    try {
      const res = await fetch(resolveApiUrl("/api/system/logs"), {
        headers: getActivityHeaders(),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        info?: SystemInfoDTO;
        logs?: DebugLogEntryDTO[];
        text?: string;
      };
      if (data.info) {
        setSysInfo(data.info);
        if (data.info.domain?.dashboardUrl) {
          setDomainInput(data.info.domain.dashboardUrl);
        }
        if (typeof data.info.trackStuckTimeoutMs === "number") {
          setStuckTimeoutSec(Math.max(5, Math.min(60, Math.round(data.info.trackStuckTimeoutMs / 1000))));
        }
        if (data.info.timezone) {
          setSystemTimezone(normalizeTimeZone(data.info.timezone, "UTC"));
        }
        if (typeof data.info.ownerOnlyInvites === "boolean") {
          setOwnerOnlyInvites(data.info.ownerOnlyInvites);
        }
      }
      setSysLogs(data.logs ?? []);
      setSysText(data.text ?? "");
    } catch (error) {
      setSysError(error instanceof Error ? error.message : "Failed to load system diagnostics.");
    } finally {
      setSysLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "system" && canAccessSystemSettings) {
      void loadSystemLogs();
    }
  }, [canAccessSystemSettings, loadSystemLogs, tab]);

  const handleSaveDomain = useCallback(async () => {
    const clean = domainInput.trim().replace(/\/+$/, "");
    if (!clean) {
      setDomainStatus({
        type: "error",
        message: "Enter a valid URL starting with http:// or https://.",
      });
      return;
    }
    setDomainSaving(true);
    setDomainStatus(null);
    try {
      const res = await fetch(resolveApiUrl("/api/system/domain"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getActivityHeaders() },
        body: JSON.stringify({ dashboardUrl: clean }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        info?: SystemInfoDTO;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      if (data.info) {
        setSysInfo(data.info);
        setDomainInput(data.info.domain.dashboardUrl);
      }
      setDomainStatus({
        type: "success",
        message:
          "Domain saved. Make sure the OAuth2 Redirect URI below is registered in Discord Developer Portal.",
      });
    } catch (error) {
      setDomainStatus({
        type: "error",
        message: error instanceof Error ? error.message : "Failed to update domain.",
      });
    } finally {
      setDomainSaving(false);
    }
  }, [domainInput]);

  const handleSaveTimeout = useCallback(async () => {
    const ms = Math.max(5, Math.min(60, Math.round(stuckTimeoutSec))) * 1000;
    setTimeoutSaving(true);
    setTimeoutStatus(null);
    try {
      const res = await fetch(resolveApiUrl("/api/system/timeout"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getActivityHeaders() },
        body: JSON.stringify({ trackStuckTimeoutMs: ms }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        info?: SystemInfoDTO;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      if (data.info) {
        setSysInfo(data.info);
        setStuckTimeoutSec(Math.round(data.info.trackStuckTimeoutMs / 1000));
      }
      setTimeoutStatus({
        type: "success",
        message: `Stuck-track recovery threshold saved (${Math.round(ms / 1000)}s). Also update TRACK_STUCK_THRESHOLD_MS in Lavalink if running separately.`,
      });
    } catch (error) {
      setTimeoutStatus({
        type: "error",
        message: error instanceof Error ? error.message : "Failed to save stuck-track timeout.",
      });
    } finally {
      setTimeoutSaving(false);
    }
  }, [stuckTimeoutSec]);

  const handleSaveTimezone = useCallback(async (overrideTz?: string) => {
    const tz = normalizeTimeZone(overrideTz ?? systemTimezone, "UTC");
    setTimezoneSaving(true);
    setTimezoneStatus(null);
    try {
      const res = await fetch(resolveApiUrl("/api/system/timezone"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getActivityHeaders() },
        body: JSON.stringify({ timezone: tz }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        info?: SystemInfoDTO;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      if (data.info) {
        setSysInfo(data.info);
        setSystemTimezone(normalizeTimeZone(data.info.timezone, "UTC"));
      }
      setTimezoneStatus({
        type: "success",
        message: `System timezone saved (${tz}).`,
      });
    } catch (error) {
      setTimezoneStatus({
        type: "error",
        message: error instanceof Error ? error.message : "Failed to save system timezone.",
      });
    } finally {
      setTimezoneSaving(false);
    }
  }, [systemTimezone]);

  const handleToggleOwnerOnlyInvites = useCallback(async (next: boolean) => {
    setOwnerOnlyInvites(next);
    setInvitesSaving(true);
    setInvitesStatus(null);
    try {
      const res = await fetch(resolveApiUrl("/api/system/invites"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getActivityHeaders() },
        body: JSON.stringify({ ownerOnlyInvites: next }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        info?: SystemInfoDTO;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      if (data.info) {
        setSysInfo(data.info);
        setOwnerOnlyInvites(Boolean(data.info.ownerOnlyInvites));
      }
      setInvitesStatus({
        type: "success",
        message: next
          ? "Owner-Only Invites enabled. Invite links are hidden for non-owners and unauthorized server joins are automatically declined."
          : "Owner-Only Invites disabled. Server admins can invite Cadence normally.",
      });
    } catch (error) {
      setOwnerOnlyInvites(!next);
      setInvitesStatus({
        type: "error",
        message: error instanceof Error ? error.message : "Failed to update invite restriction.",
      });
    } finally {
      setInvitesSaving(false);
    }
  }, []);

  const handleCheckUpdates = useCallback(async () => {
    setUpdateChecking(true);
    try {
      const res = await fetch(resolveApiUrl("/api/system/check-updates"), {
        method: "POST",
        headers: getActivityHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as {
        info?: SystemInfoDTO;
      };
      if (data.info) {
        setSysInfo(data.info);
      }
    } finally {
      setUpdateChecking(false);
    }
  }, []);

  useEffect(() => {
    if (guildId && canAccessServerSettings) {
      onLoadSettings(guildId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, guildId, canAccessServerSettings]);

  useEffect(() => {
    if (!settings) return;
    setPrefix(settings.prefix);
    setDefaultVolume(Math.min(100, Math.max(0, settings.defaultVolume)));
    setDjRoleId(settings.djRoleId ?? "");
    setAccessRoleIds(settings.accessRoleIds ?? []);
    setAdminRoleIds(settings.adminRoleIds ?? []);
    setStay247(settings.stay247);
    setAutoplay(settings.autoplay);
    setAllowDuplicates(settings.allowDuplicates);
    setPauseOnEmpty(settings.pauseOnEmpty ?? true);
    setPauseOnEmptySeconds(
      Math.min(300, Math.max(0, Math.round(settings.pauseOnEmptySeconds ?? 0)))
    );
    setEmptyVcDisconnectMinutes(
      Math.min(120, Math.max(0, Math.round(settings.emptyVcDisconnectMinutes ?? 30)))
    );
    setIgnoreDeafenedListeners(Boolean(settings.ignoreDeafenedListeners));
    setDefaultPlayNext(Boolean(settings.defaultPlayNext));
    setRelatedPlayNext(Boolean(settings.relatedPlayNext));
    setMaxHistory(Math.max(0, Math.min(10000, Math.round(settings.maxHistory ?? 500))));
    setLiveLyricsInChat(Boolean(settings.liveLyricsInChat));
    setLiveLyricsRepostNewest(settings.liveLyricsRepostNewest !== false);
    setYtmHideMusicVideos(Boolean(settings.ytmHideMusicVideos));
    setMaxTrackDurationMinutes(
      Math.max(0, Math.min(360, Math.round(settings.maxTrackDurationMinutes ?? 0)))
    );
    setBlacklistedTerms(Array.isArray(settings.blacklistedTerms) ? settings.blacklistedTerms : []);
    setRequestChannelId(settings.requestChannelId ?? "");
    setVoteSkipEnabled(Boolean(settings.voteSkipEnabled));
    setVoteSkipPercent(Math.max(10, Math.min(100, Math.round(settings.voteSkipPercent ?? 50))));
    setMaxTracksPerUser(Math.max(0, Math.min(100, Math.round(settings.maxTracksPerUser ?? 0))));
    setFairQueue(Boolean(settings.fairQueue));
    setMonthlyWrappedEnabled(Boolean(settings.monthlyWrappedEnabled));
    setMonthlyWrappedChannelId(settings.monthlyWrappedChannelId ?? "");
    setVoiceChannelStatusEnabled(Boolean(settings.voiceChannelStatusEnabled));
    setVoiceChannelStatusTemplate(
      settings.voiceChannelStatusTemplate || DEFAULT_VOICE_STATUS_TEMPLATE
    );
    setAnnounceNowPlaying(settings.announceNowPlaying !== false);
    setAllowedTextChannelIds(
      Array.isArray(settings.allowedTextChannelIds) ? settings.allowedTextChannelIds : []
    );
    setAllowedVoiceChannelIds(
      Array.isArray(settings.allowedVoiceChannelIds) ? settings.allowedVoiceChannelIds : []
    );
    setSponsorBlockEnabled(Boolean(settings.sponsorBlockEnabled));
    setSponsorBlockSegments(
      Array.isArray(settings.sponsorBlockSegments) ? settings.sponsorBlockSegments : []
    );
    setTtsAnnouncements(Boolean(settings.ttsAnnouncements));
  }, [settings]);

  useEffect(() => {
    if (tab !== "system") return;
    setClockTick(Date.now());
    const id = setInterval(() => setClockTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [tab]);

  const clearAutoSaveTimers = useCallback(() => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (savedStatusTimerRef.current) {
      clearTimeout(savedStatusTimerRef.current);
      savedStatusTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearAutoSaveTimers();
    pendingPatchRef.current = null;
    setSaveStatus("idle");
    return () => {
      clearAutoSaveTimers();
      const pending = pendingPatchRef.current;
      pendingPatchRef.current = null;
      if (pending) {
        onSaveSettingsRef.current(pending.patch, true, pending.guildId);
      }
    };
  }, [guildId, clearAutoSaveTimers]);

  const markSaved = useCallback(() => {
    setSaveStatus("saved");
    if (savedStatusTimerRef.current) {
      clearTimeout(savedStatusTimerRef.current);
    }
    savedStatusTimerRef.current = setTimeout(() => {
      savedStatusTimerRef.current = null;
      setSaveStatus("idle");
    }, 1800);
  }, []);

  const commitServerPatch = useCallback(
    (
      patch: Partial<Omit<GuildSettingsDTO, "guildId" | "roles">>,
      options?: { debounce?: boolean }
    ) => {
      if (!guildId) return;
      const existing =
        pendingPatchRef.current?.guildId === guildId ? pendingPatchRef.current.patch : {};
      if (options?.debounce) {
        pendingPatchRef.current = { guildId, patch: { ...existing, ...patch } };
        setSaveStatus("saving");
        if (autoSaveTimerRef.current) {
          clearTimeout(autoSaveTimerRef.current);
        }
        autoSaveTimerRef.current = setTimeout(() => {
          autoSaveTimerRef.current = null;
          const pending = pendingPatchRef.current;
          pendingPatchRef.current = null;
          if (pending) {
            onSaveSettingsRef.current(pending.patch, true, pending.guildId);
            markSaved();
          }
        }, 350);
        return;
      }

      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      const merged = { ...existing, ...patch };
      pendingPatchRef.current = null;
      onSaveSettingsRef.current(merged, true, guildId);
      markSaved();
    },
    [guildId, markSaved]
  );

  const toggleAccessRole = (roleId: string) => {
    const next = accessRoleIds.includes(roleId)
      ? accessRoleIds.filter((id) => id !== roleId)
      : [...accessRoleIds, roleId];
    setAccessRoleIds(next);
    commitServerPatch({ accessRoleIds: next });
  };

  const toggleAdminRole = (roleId: string) => {
    const next = adminRoleIds.includes(roleId)
      ? adminRoleIds.filter((id) => id !== roleId)
      : [...adminRoleIds, roleId];
    setAdminRoleIds(next);
    commitServerPatch({ adminRoleIds: next });
  };

  const toggleSponsorBlockSegment = (segment: SponsorBlockSegment) => {
    const next = sponsorBlockSegments.includes(segment)
      ? sponsorBlockSegments.filter((s) => s !== segment)
      : [...sponsorBlockSegments, segment];
    setSponsorBlockSegments(next);
    commitServerPatch({ sponsorBlockSegments: next });
  };

  const toggleAllowedTextChannel = (channelId: string) => {
    const next = allowedTextChannelIds.includes(channelId)
      ? allowedTextChannelIds.filter((id) => id !== channelId)
      : [...allowedTextChannelIds, channelId];
    setAllowedTextChannelIds(next);
    commitServerPatch({ allowedTextChannelIds: next });
  };

  const toggleAllowedVoiceChannel = (channelId: string) => {
    const next = allowedVoiceChannelIds.includes(channelId)
      ? allowedVoiceChannelIds.filter((id) => id !== channelId)
      : [...allowedVoiceChannelIds, channelId];
    setAllowedVoiceChannelIds(next);
    commitServerPatch({ allowedVoiceChannelIds: next });
  };

  const availableTextChannels = settings?.textChannels ?? [];
  const availableVoiceChannels =
    (settings as (GuildSettingsDTO & { voiceChannels?: { id: string; name: string }[] }) | null)
      ?.voiceChannels ?? [];
  const extraTextChannelIds = allowedTextChannelIds.filter(
    (id) => !availableTextChannels.some((ch) => ch.id === id)
  );
  const extraVoiceChannelIds = allowedVoiceChannelIds.filter(
    (id) => !availableVoiceChannels.some((ch) => ch.id === id)
  );

  const visibleTabs = [
    { id: "appearance" as const, label: t("settings.tab.appearance"), icon: Palette },
    { id: "playback" as const, label: t("settings.tab.playback"), icon: Play },
    { id: "accessibility" as const, label: t("settings.tab.accessibility"), icon: UniversalAccessIcon },
    ...(canAccessServerSettings
      ? [{ id: "server" as const, label: t("settings.tab.server"), icon: Server }]
      : []),
    ...(canAccessSystemSettings
      ? [{ id: "system" as const, label: t("settings.tab.system"), icon: Terminal }]
      : []),
  ];

  const activeAccentHex =
    draftAccentHex ||
    normalizeHexColor(preferences.customAccentHex) ||
    THEME_ACCENTS.find((a) => a.id === preferences.themeAccent)?.hex ||
    "#ff0033";
  const activeBgHex =
    draftBgHex ||
    normalizeHexColor(preferences.customBgHex) ||
    BACKGROUND_MODES.find((b) => b.id === preferences.backgroundMode)?.swatch ||
    "#030303";
  const activeSurfaceHex =
    draftSurfaceHex || normalizeHexColor(preferences.customSurfaceHex) || "#121212";
  const accentBgContrast = getContrastRatio(activeAccentHex, activeBgHex);

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-white">{t("settings.title")}</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300">
              <ShieldCheck className="h-3 w-3 text-emerald-400" />
              @{username} · {ACCESS_TIER_LABELS[resolvedTier]}
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-400">{t("settings.subtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {visibleTabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition ${
                  active
                    ? "bg-white text-black"
                    : "bg-white/[0.06] text-zinc-300 hover:bg-white/12 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* APPEARANCE TAB */}
      {tab === "appearance" && (
        <div className="space-y-6">
          {/* Ambience Mode */}
          <section className="rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 rounded-lg bg-white/[0.08] p-2 text-zinc-200">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-white">Ambience Mode</h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Subtle theme and album-art radial glow behind the top header and Now Playing deck.
                  </p>
                </div>
              </div>
              <ThemeSwitch
                checked={preferences.ambienceMode}
                onChange={(val) => onUpdatePreferences({ ambienceMode: val })}
                label="Toggle Ambience Mode"
              />
            </div>
          </section>

          {/* Live Brand & Theme Accent Picker */}
          <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/8 pb-4">
              <div>
                <h2 className="text-base font-semibold text-white">Theme Color &amp; Brand</h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Updates the Cadence logo, tab icon, ambience glow, progress bar &amp; switches.
                </p>
              </div>
              <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#0b0b0b] px-3.5 py-2">
                <CadenceIcon className="h-7 w-7" />
                <div className="h-5 w-px bg-white/15" />
                <CadenceBanner className="h-6" />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
              {THEME_ACCENTS.map((accent) => {
                const selected = preferences.themeAccent === accent.id;
                return (
                  <button
                    key={accent.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ themeAccent: accent.id })}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                      selected
                        ? "border-white bg-white/10 text-white"
                        : "border-white/10 bg-[#0b0b0b] text-zinc-300 hover:border-white/25 hover:bg-white/[0.06]"
                    }`}
                  >
                    <span
                      style={{ backgroundColor: accent.hex }}
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-1 ring-white/20"
                    >
                      {selected && (
                        <Check
                          className="h-3 w-3"
                          style={{ color: accent.fg }}
                        />
                      )}
                    </span>
                    <span className="truncate text-xs font-medium">{accent.name}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Background Style + Advanced Custom Colors */}
          <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div>
              <h2 className="text-base font-semibold text-white">Background Surface</h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Choose between pure AMOLED #000000 black across all menus or YouTube dark surfaces.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {BACKGROUND_MODES.map((mode) => {
                const selected = preferences.backgroundMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ backgroundMode: mode.id })}
                    className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition ${
                      selected
                        ? "border-white bg-white/10"
                        : "border-white/10 bg-[#0b0b0b] hover:border-white/25 hover:bg-white/[0.05]"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span
                        style={{ backgroundColor: mode.swatch }}
                        className="h-6 w-10 rounded-md border border-white/20 shadow-inner"
                      />
                      {selected && (
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white text-black">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">{mode.name}</p>
                      <p className="mt-0.5 text-xs text-zinc-400">{mode.description}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Advanced · Custom Colors */}
          <section className="rounded-2xl border border-white/10 bg-[#121212] p-5">
            <button
              type="button"
              onClick={() => setAdvancedColorsOpen((o) => !o)}
              aria-expanded={advancedColorsOpen}
              className="flex w-full items-center justify-between gap-4 text-left"
            >
              <div>
                <h2 className="text-base font-semibold text-white">
                  {t("appearance.customColors.title")}
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">{t("appearance.customColors.desc")}</p>
              </div>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${
                  advancedColorsOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {advancedColorsOpen && (
              <div className="mt-4 space-y-4 border-t border-white/10 pt-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  {(
                    [
                      {
                        key: "customAccentHex" as const,
                        label: "Accent Hex",
                        value: activeAccentHex,
                        customValue: draftAccentHex ?? preferences.customAccentHex ?? "",
                      },
                      {
                        key: "customBgHex" as const,
                        label: "Canvas Background",
                        value: activeBgHex,
                        customValue: draftBgHex ?? preferences.customBgHex ?? "",
                      },
                      {
                        key: "customSurfaceHex" as const,
                        label: "Card Surface",
                        value: activeSurfaceHex,
                        customValue: draftSurfaceHex ?? preferences.customSurfaceHex ?? "",
                      },
                    ] as const
                  ).map((field) => (
                    <div
                      key={field.key}
                      className="space-y-2 rounded-xl border border-white/10 bg-[#0b0b0b] p-3.5"
                    >
                      <label className="block text-xs font-medium text-zinc-200">
                        {field.label}
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={field.value}
                          aria-label={`${field.label} picker`}
                          onChange={(e) => scheduleColorChange(field.key, e.target.value)}
                          onBlur={() => flushColorCommit(field.key)}
                          className="h-9 w-11 shrink-0 cursor-pointer rounded border border-white/15 bg-transparent p-0.5"
                        />
                        <input
                          type="text"
                          value={field.customValue || field.value}
                          maxLength={7}
                          placeholder={field.value}
                          aria-label={`${field.label} hex value`}
                          onChange={(e) => scheduleColorChange(field.key, e.target.value)}
                          onBlur={() => flushColorCommit(field.key)}
                          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#161616] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-white/40"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-zinc-400">WCAG Accent vs Canvas Contrast:</span>
                    <span className="font-mono font-semibold text-white">
                      {accentBgContrast.toFixed(2)}:1
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        accentBgContrast >= 4.5
                          ? "bg-emerald-500/15 text-emerald-300"
                          : accentBgContrast >= 3
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {accentBgContrast >= 4.5
                        ? "WCAG AA Pass"
                        : accentBgContrast >= 3
                          ? "Large Text AA"
                          : "Low Contrast"}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      isPickingColorRef.current = false;
                      if (colorCommitTimerRef.current) {
                        clearTimeout(colorCommitTimerRef.current);
                        colorCommitTimerRef.current = null;
                      }
                      setDraftAccentHex(null);
                      setDraftBgHex(null);
                      setDraftSurfaceHex(null);
                      colorDraftsRef.current = {
                        customAccentHex: null,
                        customBgHex: null,
                        customSurfaceHex: null,
                      };
                      previewCustomColors({
                        themeAccent: preferences.themeAccent,
                        backgroundMode: preferences.backgroundMode,
                        customAccentHex: null,
                        customBgHex: null,
                        customSurfaceHex: null,
                      });
                      onUpdatePreferences({
                        customAccentHex: null,
                        customBgHex: null,
                        customSurfaceHex: null,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t("appearance.customColors.reset")}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Language */}
          <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 rounded-lg bg-white/[0.08] p-2 text-zinc-200">
                  <Languages className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-white">
                    {t("appearance.language.title")}
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">{t("appearance.language.desc")}</p>
                </div>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {SUPPORTED_LOCALES.map((loc) => {
                const selected = (preferences.locale || "auto") === loc.id;
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ locale: loc.id })}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
                      selected
                        ? "border-white bg-white/10 text-white"
                        : "border-white/10 bg-[#0b0b0b] text-zinc-300 hover:border-white/25 hover:bg-white/[0.05]"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{loc.nativeLabel}</p>
                      <p className="truncate text-[11px] text-zinc-400">{loc.label}</p>
                    </div>
                    {selected && <Check className="h-4 w-4 shrink-0 text-white" />}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* PLAYBACK TAB */}
      {tab === "playback" && (
        <div className="space-y-6">
          <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div>
              <h2 className="text-base font-semibold text-white">Autoplay Song Click Behavior</h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Choose what happens when you click a suggested song inside the Autoplay queue list.
              </p>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {AUTOPLAY_CLICK_OPTIONS.map((opt) => {
                const selected = preferences.autoplayClickBehavior === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ autoplayClickBehavior: opt.id })}
                    className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                      selected
                        ? "border-white bg-white/10"
                        : "border-white/10 bg-[#0b0b0b] hover:border-white/25 hover:bg-white/[0.05]"
                    }`}
                  >
                    <span
                      style={
                        selected
                          ? {
                              borderColor: "var(--cadence-accent)",
                              backgroundColor: "var(--cadence-accent)",
                            }
                          : undefined
                      }
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                        selected ? "" : "border-zinc-500"
                      }`}
                    >
                      {selected && (
                        <span
                          style={{ backgroundColor: "var(--cadence-accent-fg)" }}
                          className="h-1.5 w-1.5 rounded-full"
                        />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white">{opt.title}</p>
                      <p className="mt-0.5 text-xs text-zinc-400">{opt.description}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Now Playing Thumbnail ±{preferences.artworkSeekSeconds}s Seek Overlay
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Show rewind {preferences.artworkSeekSeconds}s and forward{" "}
                  {preferences.artworkSeekSeconds}s buttons beside play/pause when hovering the Now Playing cover.
                </p>
              </div>
              <ThemeSwitch
                checked={preferences.artworkSeekButtons}
                onChange={(val) => onUpdatePreferences({ artworkSeekButtons: val })}
                label="Toggle Artwork Seek Buttons"
              />
            </div>

            <div
              className={`space-y-2 rounded-xl border border-white/8 bg-[#0b0b0b] p-4 transition-opacity ${
                preferences.artworkSeekButtons ? "opacity-100" : "opacity-45"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-white">Seek Jump Interval</span>
                <span className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-white">
                  {preferences.artworkSeekSeconds}s
                </span>
              </div>
              <NumericSlider
                value={preferences.artworkSeekSeconds}
                min={5}
                max={30}
                step={5}
                suffix="s"
                disabled={!preferences.artworkSeekButtons}
                ariaLabel="Seek jump interval seconds"
                onChange={(next) => onUpdatePreferences({ artworkSeekSeconds: next })}
              />
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div>
              <h2 className="text-base font-semibold text-white">Default Search Provider (Personal)</h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Applies per user across both the web dashboard search bar and Discord /play queries when Auto is active.
              </p>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {SEARCH_PROVIDER_OPTIONS.map((opt) => {
                const selected = preferences.defaultSearchSource === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ defaultSearchSource: opt.id })}
                    className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                      selected
                        ? "border-white bg-white/10"
                        : "border-white/10 bg-[#0b0b0b] hover:border-white/25 hover:bg-white/[0.05]"
                    }`}
                  >
                    <span
                      style={
                        selected
                          ? {
                              borderColor: "var(--cadence-accent)",
                              backgroundColor: "var(--cadence-accent)",
                            }
                          : undefined
                      }
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                        selected ? "" : "border-zinc-500"
                      }`}
                    >
                      {selected && (
                        <span
                          style={{ backgroundColor: "var(--cadence-accent-fg)" }}
                          className="h-1.5 w-1.5 rounded-full"
                        />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white">{opt.title}</p>
                      <p className="mt-0.5 text-xs text-zinc-400">{opt.description}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-white">Lyrics Auto-Scroll</h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Smoothly keep synced lyrics centered during playback (pauses temporarily while you scroll manually).
                </p>
              </div>
              <ThemeSwitch
                checked={preferences.lyricsAutoScroll}
                onChange={(val) => onUpdatePreferences({ lyricsAutoScroll: val })}
                label="Toggle Lyrics Auto-Scroll"
              />
            </div>
          </section>
        </div>
      )}

      {/* SERVER TAB */}
      {tab === "accessibility" && (
        <div className="space-y-6">
          <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/8 pb-4">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 rounded-lg bg-white/[0.08] p-2 text-zinc-200">
                  <UniversalAccessIcon className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-white">{t("a11y.banner.title")}</h2>
                  <p className="mt-0.5 text-xs text-zinc-400">{t("a11y.banner.desc")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdatePreferences({
                    highContrast: false,
                    reducedMotion: false,
                    textScale: 100,
                    enhancedFocusRings: false,
                    largerTouchTargets: false,
                    longPressMs: 450,
                    screenReaderAnnouncements: true,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Defaults
              </button>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4 rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-white">{t("a11y.highContrast.title")}</p>
                  <p className="text-xs text-zinc-400">{t("a11y.highContrast.desc")}</p>
                </div>
                <ThemeSwitch
                  checked={Boolean(preferences.highContrast)}
                  onChange={(val) => onUpdatePreferences({ highContrast: val })}
                  label={t("a11y.highContrast.title")}
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-white">{t("a11y.reducedMotion.title")}</p>
                  <p className="text-xs text-zinc-400">{t("a11y.reducedMotion.desc")}</p>
                </div>
                <ThemeSwitch
                  checked={Boolean(preferences.reducedMotion)}
                  onChange={(val) => onUpdatePreferences({ reducedMotion: val })}
                  label={t("a11y.reducedMotion.title")}
                />
              </div>

              <div className="space-y-2 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-white">{t("a11y.textScale.title")}</p>
                    <p className="text-xs text-zinc-400">{t("a11y.textScale.desc")}</p>
                  </div>
                  <span className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-white">
                    {preferences.textScale ?? 100}%
                  </span>
                </div>
                <NumericSlider
                  value={preferences.textScale ?? 100}
                  min={90}
                  max={130}
                  step={5}
                  suffix="%"
                  ariaLabel={t("a11y.textScale.title")}
                  onChange={(next) => onUpdatePreferences({ textScale: next })}
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-white">{t("a11y.focusRings.title")}</p>
                  <p className="text-xs text-zinc-400">{t("a11y.focusRings.desc")}</p>
                </div>
                <ThemeSwitch
                  checked={Boolean(preferences.enhancedFocusRings)}
                  onChange={(val) => onUpdatePreferences({ enhancedFocusRings: val })}
                  label={t("a11y.focusRings.title")}
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-white">{t("a11y.touchTargets.title")}</p>
                  <p className="text-xs text-zinc-400">{t("a11y.touchTargets.desc")}</p>
                </div>
                <ThemeSwitch
                  checked={Boolean(preferences.largerTouchTargets)}
                  onChange={(val) => onUpdatePreferences({ largerTouchTargets: val })}
                  label={t("a11y.touchTargets.title")}
                />
              </div>

              <div className="space-y-2 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-white">{t("a11y.longPress.title")}</p>
                    <p className="text-xs text-zinc-400">{t("a11y.longPress.desc")}</p>
                  </div>
                  <span className="shrink-0 rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-white">
                    {preferences.longPressMs ?? 450}ms
                  </span>
                </div>
                <NumericSlider
                  value={preferences.longPressMs ?? 450}
                  min={200}
                  max={1200}
                  step={50}
                  suffix="ms"
                  ariaLabel={t("a11y.longPress.title")}
                  onChange={(next) => onUpdatePreferences({ longPressMs: next })}
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-white">{t("a11y.srAnnounce.title")}</p>
                  <p className="text-xs text-zinc-400">{t("a11y.srAnnounce.desc")}</p>
                </div>
                <ThemeSwitch
                  checked={preferences.screenReaderAnnouncements !== false}
                  onChange={(val) => onUpdatePreferences({ screenReaderAnnouncements: val })}
                  label={t("a11y.srAnnounce.title")}
                />
              </div>
            </div>
          </section>
        </div>
      )}

      {/* SERVER TAB */}
      {tab === "server" && canAccessServerSettings && (
        <>
          {!guildId ? (
            <div className="rounded-2xl border border-white/10 bg-[#121212] p-8 text-center text-sm text-zinc-400">
              Select a Discord server from the top right first.
            </div>
          ) : (
            <div className="space-y-6 rounded-2xl border border-white/10 bg-[#121212] p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-4">
                <div>
                  <h2 className="text-base font-semibold text-white">{guildName}</h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Applied immediately across Discord slash/text commands and all web listeners.
                  </p>
                </div>
                <span
                  aria-live="polite"
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
                    saveStatus === "saving"
                      ? "border-white/15 bg-white/[0.06] text-zinc-300"
                      : saveStatus === "saved"
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : "border-white/10 bg-white/[0.04] text-zinc-400"
                  }`}
                >
                  {saveStatus === "saving" ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Saving...
                    </>
                  ) : saveStatus === "saved" ? (
                    <>
                      <Check className="h-3 w-3" />
                      Auto-saved
                    </>
                  ) : (
                    <>
                      <Check className="h-3 w-3 opacity-60" />
                      Changes auto-save
                    </>
                  )}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
                <div className="min-w-0">
                  <label
                    htmlFor="server-command-prefix"
                    className="block text-sm font-medium text-white"
                  >
                    Text Command Prefix
                  </label>
                  <p className="text-xs text-zinc-400">
                    Used for message commands like{" "}
                    <code className="font-mono text-zinc-200">{prefix.trim() || "?"}play</code> and{" "}
                    <code className="font-mono text-zinc-200">{prefix.trim() || "?"}playnext</code>.
                  </p>
                </div>
                <input
                  id="server-command-prefix"
                  type="text"
                  maxLength={5}
                  value={prefix}
                  onChange={(e) => {
                    const next = e.target.value;
                    setPrefix(next);
                    const normalized = next.trim();
                    if (normalized) {
                      commitServerPatch({ prefix: normalized }, { debounce: true });
                    }
                  }}
                  onBlur={() => {
                    const normalized = prefix.trim() || "?";
                    if (normalized !== prefix) {
                      setPrefix(normalized);
                    }
                    commitServerPatch({ prefix: normalized });
                  }}
                  aria-label="Text Command Prefix"
                  className="w-24 shrink-0 rounded-lg border border-white/15 bg-[#161616] px-3 py-1.5 text-center font-mono text-sm font-semibold text-white outline-none transition focus:border-white/40"
                />
              </div>

              <div className="space-y-2 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-white">Default Starting Volume</span>
                  <span className="text-sm font-semibold tabular-nums text-white">
                    {defaultVolume}%
                  </span>
                </div>
                <NumericSlider
                  value={defaultVolume}
                  min={0}
                  max={100}
                  step={1}
                  suffix="%"
                  ariaLabel="Default Starting Volume"
                  onChange={(next, source) => {
                    setDefaultVolume(next);
                    commitServerPatch({ defaultVolume: next }, { debounce: source === "slider" });
                  }}
                />
              </div>

              <div className="space-y-2 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-white">{t("server.maxHistory.title")}</p>
                    <p className="text-xs text-zinc-400">{t("server.maxHistory.desc")}</p>
                  </div>
                  <span className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-white">
                    {maxHistory === 0 ? "Unlimited" : maxHistory}
                  </span>
                </div>
                <NumericSlider
                  value={maxHistory}
                  min={0}
                  max={5000}
                  step={50}
                  zeroLabel="Unlimited (No Pruning)"
                  ariaLabel={t("server.maxHistory.title")}
                  onChange={(next, source) => {
                    setMaxHistory(next);
                    commitServerPatch({ maxHistory: next }, { debounce: source === "slider" });
                  }}
                />
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-white">24/7 Mode</p>
                    <p className="text-xs text-zinc-400">
                      Keep Cadence in voice channel without auto-disconnecting when idle.
                    </p>
                  </div>
                  <ThemeSwitch
                    checked={stay247}
                    onChange={(next) => {
                      setStay247(next);
                      commitServerPatch({ stay247: next });
                    }}
                    label="Toggle 24/7 Mode"
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-white">Default Autoplay</p>
                    <p className="text-xs text-zinc-400">
                      Automatically queue similar tracks when the queue finishes.
                    </p>
                  </div>
                  <ThemeSwitch
                    checked={autoplay}
                    onChange={(next) => {
                      setAutoplay(next);
                      commitServerPatch({ autoplay: next });
                    }}
                    label="Toggle Default Autoplay"
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-white">Allow Duplicate Tracks</p>
                    <p className="text-xs text-zinc-400">
                      Allow adding a song that is already playing or queued.
                    </p>
                  </div>
                  <ThemeSwitch
                    checked={allowDuplicates}
                    onChange={(next) => {
                      setAllowDuplicates(next);
                      commitServerPatch({ allowDuplicates: next });
                    }}
                    label="Toggle Allow Duplicate Tracks"
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-white">Default to Play Next</p>
                    <p className="text-xs text-zinc-400">
                      Queue new Discord `/play` tracks right after the current song instead of at the end.
                    </p>
                  </div>
                  <ThemeSwitch
                    checked={defaultPlayNext}
                    onChange={(next) => {
                      setDefaultPlayNext(next);
                      commitServerPatch({ defaultPlayNext: next });
                    }}
                    label="Toggle Default to Play Next"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white">Discord /related Default Action</p>
                    <p className="text-xs text-zinc-400">
                      Choose whether tracks picked in Discord `/related` default to Play Next or Add to Queue.
                    </p>
                  </div>
                  <div
                    role="group"
                    aria-label="Discord /related default enqueue mode"
                    className="inline-flex shrink-0 items-center rounded-full border border-white/15 bg-[#121212] p-0.5"
                  >
                    <button
                      type="button"
                      aria-pressed={!relatedPlayNext}
                      onClick={() => {
                        setRelatedPlayNext(false);
                        commitServerPatch({ relatedPlayNext: false });
                      }}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        !relatedPlayNext
                          ? "bg-white text-black"
                          : "text-zinc-300 hover:text-white"
                      }`}
                    >
                      Add to Queue
                    </button>
                    <button
                      type="button"
                      aria-pressed={relatedPlayNext}
                      onClick={() => {
                        setRelatedPlayNext(true);
                        commitServerPatch({ relatedPlayNext: true });
                      }}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        relatedPlayNext
                          ? "bg-white text-black"
                          : "text-zinc-300 hover:text-white"
                      }`}
                    >
                      Play Next
                    </button>
                  </div>
                </div>

                <div className="space-y-4 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-white">
                        Pause When Voice Channel is Empty
                      </p>
                      <p className="text-xs text-zinc-400">
                        Pause playback when the voice channel is empty and automatically resume when someone joins.
                      </p>
                    </div>
                    <ThemeSwitch
                      checked={pauseOnEmpty}
                      onChange={(next) => {
                        setPauseOnEmpty(next);
                        commitServerPatch({ pauseOnEmpty: next });
                      }}
                      label="Toggle Server Pause When Voice Channel is Empty"
                    />
                  </div>

                  <div
                    className={`space-y-2 border-t border-white/8 pt-3 transition-opacity ${
                      pauseOnEmpty ? "opacity-100" : "opacity-45"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-zinc-200">
                        Continue Playing When Voice Channel is Empty
                      </span>
                      <span className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-white">
                        {formatEmptyVcDelay(pauseOnEmptySeconds)}
                      </span>
                    </div>
                    <NumericSlider
                      value={pauseOnEmptySeconds}
                      min={0}
                      max={300}
                      step={5}
                      suffix="s"
                      zeroLabel="Immediate (0s)"
                      disabled={!pauseOnEmpty}
                      formatValue={(v) => formatEmptyVcDelay(v)}
                      ariaLabel="Server empty voice channel play duration"
                      onChange={(next, source) => {
                        setPauseOnEmptySeconds(next);
                        commitServerPatch(
                          { pauseOnEmptySeconds: next },
                          { debounce: source === "slider" }
                        );
                      }}
                    />
                  </div>

                  <div
                    className={`space-y-2 border-t border-white/8 pt-3 transition-opacity ${
                      pauseOnEmpty && !stay247 ? "opacity-100" : "opacity-45"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-medium text-zinc-200">
                          Auto-Disconnect After Extended Auto-Pause
                        </span>
                        <p className="text-[11px] text-zinc-500">
                          {stay247
                            ? "Disabled while 24/7 Mode is enabled."
                            : "Leave voice channel if nobody joins after playback auto-pauses."}
                        </p>
                      </div>
                      <span className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-white">
                        {stay247 ? "Off (24/7)" : formatEmptyVcDisconnect(emptyVcDisconnectMinutes)}
                      </span>
                    </div>
                    <NumericSlider
                      value={emptyVcDisconnectMinutes}
                      min={0}
                      max={120}
                      step={5}
                      suffix="m"
                      zeroLabel="Never (Off)"
                      disabled={!pauseOnEmpty || stay247}
                      formatValue={(v) => formatEmptyVcDisconnect(v)}
                      ariaLabel="Auto-disconnect after extended auto-pause"
                      onChange={(next, source) => {
                        setEmptyVcDisconnectMinutes(next);
                        commitServerPatch(
                          { emptyVcDisconnectMinutes: next },
                          { debounce: source === "slider" }
                        );
                      }}
                    />
                  </div>

                  <div
                    className={`flex items-center justify-between border-t border-white/8 pt-3 transition-opacity ${
                      pauseOnEmpty ? "opacity-100" : "opacity-45"
                    }`}
                  >
                    <div>
                      <p className="text-xs font-medium text-zinc-200">
                        Ignore Deafened Listeners
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        Treat self-deafened or server-deafened members as not listening when checking if voice chat is empty.
                      </p>
                    </div>
                    <ThemeSwitch
                      checked={ignoreDeafenedListeners}
                      onChange={(next) => {
                        setIgnoreDeafenedListeners(next);
                        commitServerPatch({ ignoreDeafenedListeners: next });
                      }}
                      label="Toggle Ignore Deafened Listeners"
                    />
                  </div>
                </div>
              </div>

              {/* Live Synced Lyrics, YouTube Music Filter, Vote-Skip, Queue Fairness & Request Limits */}
              <div className="space-y-3 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-2.5">
                      <Mic2 className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-white">
                          Live Synced Lyrics in Discord Chat
                        </p>
                        <p className="text-xs text-zinc-400">
                          Automatically display synced line-by-line lyrics in Discord chat and clean them up when the track finishes.
                        </p>
                      </div>
                    </div>
                    <ThemeSwitch
                      checked={liveLyricsInChat}
                      onChange={(next) => {
                        setLiveLyricsInChat(next);
                        commitServerPatch({ liveLyricsInChat: next });
                      }}
                      label="Toggle Live Synced Lyrics in Discord Chat"
                    />
                  </div>
                  <div
                    className={`flex items-center justify-between gap-4 pl-6 transition-opacity ${
                      liveLyricsInChat ? "opacity-100" : "opacity-45"
                    }`}
                  >
                    <div>
                      <p className="text-xs font-medium text-zinc-200">
                        Keep Lyrics as Newest Message
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        When someone chats after the lyrics embed, delete the older lyrics message and post a fresh one at the bottom on the next line update.
                      </p>
                    </div>
                    <ThemeSwitch
                      checked={liveLyricsRepostNewest}
                      onChange={(next) => {
                        setLiveLyricsRepostNewest(next);
                        commitServerPatch({ liveLyricsRepostNewest: next });
                      }}
                      label="Keep Live Synced Lyrics as Newest Message"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-3">
                  <div className="flex items-start gap-2.5">
                    <Film className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                    <div>
                      <p className="text-sm font-medium text-white">
                        Hide Official / Music Videos on YouTube Music
                      </p>
                      <p className="text-xs text-zinc-400">
                        Filter out Official Video, Music Video, and MV uploads when searching or autoplaying from YouTube Music. Artist Popular songs still display them.
                      </p>
                    </div>
                  </div>
                  <ThemeSwitch
                    checked={ytmHideMusicVideos}
                    onChange={(next) => {
                      setYtmHideMusicVideos(next);
                      commitServerPatch({ ytmHideMusicVideos: next });
                    }}
                    label="Hide Official Video and Music Video on YouTube Music"
                  />
                </div>

                <div className="space-y-3 border-t border-white/8 pt-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-2.5">
                      <SkipForward className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-white">Listener Vote-Skip</p>
                        <p className="text-xs text-zinc-400">
                          Allow non-DJ voice channel listeners to vote to skip the current track once the threshold is reached.
                        </p>
                      </div>
                    </div>
                    <ThemeSwitch
                      checked={voteSkipEnabled}
                      onChange={(next) => {
                        setVoteSkipEnabled(next);
                        commitServerPatch({ voteSkipEnabled: next });
                      }}
                      label="Toggle Listener Vote-Skip"
                    />
                  </div>
                  <div className={`space-y-1.5 pl-6 transition-opacity ${voteSkipEnabled ? "opacity-100" : "opacity-45"}`}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-300">Vote-Skip Threshold</span>
                      <span className="rounded-md bg-white/10 px-2 py-0.5 font-semibold tabular-nums text-white">
                        {voteSkipPercent}%
                      </span>
                    </div>
                    <NumericSlider
                      value={voteSkipPercent}
                      min={10}
                      max={100}
                      step={5}
                      suffix="%"
                      disabled={!voteSkipEnabled}
                      ariaLabel="Vote-Skip Threshold Percentage"
                      onChange={(next, source) => {
                        setVoteSkipPercent(next);
                        commitServerPatch(
                          { voteSkipPercent: next },
                          { debounce: source === "slider" }
                        );
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-3 border-t border-white/8 pt-3">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-white">
                        Queue Fairness (Round-Robin Mode)
                      </p>
                      <p className="text-xs text-zinc-400">
                        Automatically interleave queued tracks by requester so one person queuing many songs does not block others.
                      </p>
                    </div>
                    <ThemeSwitch
                      checked={fairQueue}
                      onChange={(next) => {
                        setFairQueue(next);
                        commitServerPatch({ fairQueue: next });
                      }}
                      label="Toggle Queue Fairness Round-Robin Mode"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <div>
                        <span className="font-medium text-zinc-200">
                          Max Queued Tracks per User
                        </span>
                        <p className="text-[11px] text-zinc-500">
                          Caps simultaneous queued tracks for non-DJ listeners (0 = Unlimited).
                        </p>
                      </div>
                      <span className="rounded-md bg-white/10 px-2 py-0.5 font-semibold tabular-nums text-white">
                        {maxTracksPerUser === 0 ? "Unlimited" : maxTracksPerUser}
                      </span>
                    </div>
                    <NumericSlider
                      value={maxTracksPerUser}
                      min={0}
                      max={100}
                      step={1}
                      zeroLabel="Unlimited"
                      ariaLabel="Max Queued Tracks per User"
                      onChange={(next, source) => {
                        setMaxTracksPerUser(next);
                        commitServerPatch(
                          { maxTracksPerUser: next },
                          { debounce: source === "slider" }
                        );
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-3 border-t border-white/8 pt-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-2.5">
                      <BarChart3 className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-white">
                          Scheduled Monthly Server Wrapped
                        </p>
                        <p className="text-xs text-zinc-400">
                          Automatically generate and post a Server Wrapped PNG card on the 1st of each month (09:00 server timezone) and DM opted-in listeners.
                        </p>
                      </div>
                    </div>
                    <ThemeSwitch
                      checked={monthlyWrappedEnabled}
                      onChange={(next) => {
                        setMonthlyWrappedEnabled(next);
                        commitServerPatch({ monthlyWrappedEnabled: next });
                      }}
                      label="Toggle Scheduled Monthly Server Wrapped"
                    />
                  </div>
                  <div className={`pl-6 transition-opacity ${monthlyWrappedEnabled ? "opacity-100" : "opacity-45"}`}>
                    <label className="mb-1 block text-xs text-zinc-300">
                      Wrapped Announcement Channel
                    </label>
                    <select
                      aria-label="Monthly Wrapped channel"
                      disabled={!monthlyWrappedEnabled}
                      value={monthlyWrappedChannelId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMonthlyWrappedChannelId(val);
                        commitServerPatch({ monthlyWrappedChannelId: val || null });
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white outline-none focus:border-white/40 disabled:opacity-50"
                    >
                      <option value="" className="bg-[#181818] text-zinc-300">
                        None (DM opted-in users only)
                      </option>
                      {(settings?.textChannels ?? []).map((ch) => (
                        <option key={ch.id} value={ch.id} className="bg-[#181818] text-white">
                          #{ch.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Dedicated Music Request Channel */}
              <div className="space-y-3 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                <div className="flex items-start gap-2.5">
                  <Hash className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                  <div>
                    <p className="text-sm font-medium text-white">
                      Dedicated Music Request Channel
                    </p>
                    <p className="text-xs text-zinc-400">
                      Designate a channel where typing any song title or URL queues it directly without a slash command or prefix. User messages are auto-cleaned and the Music Controller stays pinned at the bottom.
                    </p>
                  </div>
                </div>
                <select
                  aria-label="Dedicated music request channel"
                  value={requestChannelId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRequestChannelId(val);
                    commitServerPatch({ requestChannelId: val || null });
                  }}
                  className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white outline-none focus:border-white/40"
                >
                  <option value="" className="bg-[#181818] text-zinc-300">
                    Disabled (use slash or prefix commands)
                  </option>
                  {(settings?.textChannels ?? []).map((ch) => (
                    <option key={ch.id} value={ch.id} className="bg-[#181818] text-white">
                      #{ch.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Voice Channel Status, Announcements & TTS */}
              <div className="space-y-3 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-2.5">
                      <Radio className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-white">
                          {t("server.vcStatus.title")}
                        </p>
                        <p className="text-xs text-zinc-400">
                          {t("server.vcStatus.desc")}
                        </p>
                      </div>
                    </div>
                    <ThemeSwitch
                      checked={voiceChannelStatusEnabled}
                      onChange={(next) => {
                        setVoiceChannelStatusEnabled(next);
                        commitServerPatch({ voiceChannelStatusEnabled: next });
                      }}
                      label={t("server.vcStatus.title")}
                    />
                  </div>
                  <div
                    className={`space-y-1.5 pl-6 transition-opacity ${
                      voiceChannelStatusEnabled ? "opacity-100" : "opacity-45"
                    }`}
                  >
                    <label
                      htmlFor="server-vc-status-template"
                      className="block text-xs font-medium text-zinc-200"
                    >
                      {t("server.vcStatusTemplate.title")}
                    </label>
                    <p className="text-[11px] text-zinc-400">
                      {t("server.vcStatusTemplate.desc")}
                    </p>
                    <input
                      id="server-vc-status-template"
                      type="text"
                      maxLength={200}
                      disabled={!voiceChannelStatusEnabled}
                      value={voiceChannelStatusTemplate}
                      onChange={(e) => {
                        const next = e.target.value.slice(0, 200);
                        setVoiceChannelStatusTemplate(next);
                        commitServerPatch(
                          { voiceChannelStatusTemplate: next },
                          { debounce: true }
                        );
                      }}
                      onBlur={() => {
                        const normalized =
                          voiceChannelStatusTemplate.trim().slice(0, 200) ||
                          DEFAULT_VOICE_STATUS_TEMPLATE;
                        if (normalized !== voiceChannelStatusTemplate) {
                          setVoiceChannelStatusTemplate(normalized);
                        }
                        commitServerPatch({ voiceChannelStatusTemplate: normalized });
                      }}
                      placeholder={DEFAULT_VOICE_STATUS_TEMPLATE}
                      className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/40 disabled:opacity-50"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-3">
                  <div className="flex items-start gap-2.5">
                    <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                    <div>
                      <p className="text-sm font-medium text-white">
                        {t("server.announceNp.title")}
                      </p>
                      <p className="text-xs text-zinc-400">
                        {t("server.announceNp.desc")}
                      </p>
                    </div>
                  </div>
                  <ThemeSwitch
                    checked={announceNowPlaying}
                    onChange={(next) => {
                      setAnnounceNowPlaying(next);
                      commitServerPatch({ announceNowPlaying: next });
                    }}
                    label={t("server.announceNp.title")}
                  />
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-3">
                  <div className="flex items-start gap-2.5">
                    <Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                    <div>
                      <p className="text-sm font-medium text-white">
                        {t("server.tts.title")}
                      </p>
                      <p className="text-xs text-zinc-400">
                        {t("server.tts.desc")}
                      </p>
                    </div>
                  </div>
                  <ThemeSwitch
                    checked={ttsAnnouncements}
                    onChange={(next) => {
                      setTtsAnnouncements(next);
                      commitServerPatch({ ttsAnnouncements: next });
                    }}
                    label={t("server.tts.title")}
                  />
                </div>
              </div>

              {/* SponsorBlock Auto-Skip */}
              <div className="space-y-3 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <Scissors className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                    <div>
                      <p className="text-sm font-medium text-white">
                        {t("server.sponsorBlock.title")}
                      </p>
                      <p className="text-xs text-zinc-400">
                        {t("server.sponsorBlock.desc")}
                      </p>
                    </div>
                  </div>
                  <ThemeSwitch
                    checked={sponsorBlockEnabled}
                    onChange={(next) => {
                      setSponsorBlockEnabled(next);
                      commitServerPatch({ sponsorBlockEnabled: next });
                    }}
                    label={t("server.sponsorBlock.title")}
                  />
                </div>

                <div
                  className={`space-y-2 border-t border-white/8 pt-3 transition-opacity ${
                    sponsorBlockEnabled ? "opacity-100" : "opacity-45"
                  }`}
                >
                  <div>
                    <p className="text-xs font-medium text-zinc-200">
                      {t("server.sponsorBlockSegments.title")}
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      {t("server.sponsorBlockSegments.desc")}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {SPONSORBLOCK_SEGMENTS.map((seg) => {
                      const selected = sponsorBlockSegments.includes(seg.id);
                      return (
                        <button
                          key={seg.id}
                          type="button"
                          disabled={!sponsorBlockEnabled}
                          aria-pressed={selected}
                          onClick={() => toggleSponsorBlockSegment(seg.id)}
                          style={
                            selected
                              ? {
                                  backgroundColor: "var(--cadence-accent)",
                                  color: "var(--cadence-accent-fg)",
                                  borderColor: "transparent",
                                }
                              : undefined
                          }
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition disabled:cursor-not-allowed ${
                            selected
                              ? ""
                              : "border-white/12 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white"
                          }`}
                        >
                          {selected && <Check className="h-3 w-3" />}
                          {seg.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Allowed Text & Voice Channels */}
              <div className="space-y-4 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                <div className="flex items-start gap-2.5 border-b border-white/8 pb-3">
                  <Hash className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                  <div>
                    <p className="text-sm font-medium text-white">
                      {t("server.channelRestrict.title")}
                    </p>
                    <p className="text-xs text-zinc-400">
                      {t("server.channelRestrict.desc")}
                    </p>
                  </div>
                </div>

                {/* Allowed Text Channels */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                        {t("server.allowedText.title")}
                      </p>
                      <p className="text-xs text-zinc-400">
                        {allowedTextChannelIds.length === 0
                          ? t("server.allowedText.desc")
                          : `${allowedTextChannelIds.length} text channel${allowedTextChannelIds.length === 1 ? "" : "s"} selected.`}
                      </p>
                    </div>
                    {allowedTextChannelIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAllowedTextChannelIds([]);
                          commitServerPatch({ allowedTextChannelIds: [] });
                        }}
                        className="rounded-full border border-white/12 px-3 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
                      >
                        Allow All
                      </button>
                    )}
                  </div>

                  {availableTextChannels.length > 0 || extraTextChannelIds.length > 0 ? (
                    <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pt-1">
                      {availableTextChannels.map((ch) => {
                        const selected = allowedTextChannelIds.includes(ch.id);
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleAllowedTextChannel(ch.id)}
                            style={
                              selected
                                ? {
                                    backgroundColor: "var(--cadence-accent)",
                                    color: "var(--cadence-accent-fg)",
                                    borderColor: "transparent",
                                  }
                                : undefined
                            }
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                              selected
                                ? ""
                                : "border-white/12 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white"
                            }`}
                          >
                            {selected && <Check className="h-3 w-3" />}
                            #{ch.name}
                          </button>
                        );
                      })}
                      {extraTextChannelIds.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => toggleAllowedTextChannel(id)}
                          style={{
                            backgroundColor: "var(--cadence-accent)",
                            color: "var(--cadence-accent-fg)",
                            borderColor: "transparent",
                          }}
                          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition"
                        >
                          <Check className="h-3 w-3" />
                          <span>#{id}</span>
                          <X className="h-3 w-3 opacity-80" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">
                      No selectable text channels found for this server.
                    </p>
                  )}
                </div>

                {/* Allowed Voice Channels */}
                <div className="space-y-2 border-t border-white/8 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                        {t("server.allowedVoice.title")}
                      </p>
                      <p className="text-xs text-zinc-400">
                        {allowedVoiceChannelIds.length === 0
                          ? t("server.allowedVoice.desc")
                          : `${allowedVoiceChannelIds.length} voice channel${allowedVoiceChannelIds.length === 1 ? "" : "s"} selected.`}
                      </p>
                    </div>
                    {allowedVoiceChannelIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAllowedVoiceChannelIds([]);
                          commitServerPatch({ allowedVoiceChannelIds: [] });
                        }}
                        className="rounded-full border border-white/12 px-3 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
                      >
                        Allow All
                      </button>
                    )}
                  </div>

                  {availableVoiceChannels.length > 0 || extraVoiceChannelIds.length > 0 ? (
                    <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pt-1">
                      {availableVoiceChannels.map((ch) => {
                        const selected = allowedVoiceChannelIds.includes(ch.id);
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleAllowedVoiceChannel(ch.id)}
                            style={
                              selected
                                ? {
                                    backgroundColor: "var(--cadence-accent)",
                                    color: "var(--cadence-accent-fg)",
                                    borderColor: "transparent",
                                  }
                                : undefined
                            }
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                              selected
                                ? ""
                                : "border-white/12 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white"
                            }`}
                          >
                            {selected && <Check className="h-3 w-3" />}
                            {ch.name}
                          </button>
                        );
                      })}
                      {extraVoiceChannelIds.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => toggleAllowedVoiceChannel(id)}
                          style={{
                            backgroundColor: "var(--cadence-accent)",
                            color: "var(--cadence-accent-fg)",
                            borderColor: "transparent",
                          }}
                          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition"
                        >
                          <Check className="h-3 w-3" />
                          <span>{id}</span>
                          <X className="h-3 w-3 opacity-80" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">
                      No selectable voice channels found for this server.
                    </p>
                  )}
                </div>
              </div>

              {/* Queue Guardrails: Max Track Duration & Song Blacklist */}
              <div className="space-y-4 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                <div className="flex items-start gap-2.5">
                  <Ban className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                  <div>
                    <p className="text-sm font-medium text-white">
                      Queue Guardrails (Max Duration &amp; Song Blacklist)
                    </p>
                    <p className="text-xs text-zinc-400">
                      Prevent overly long tracks (like 10-hour loops) or blocked track IDs, channels, and keywords from entering the queue or Autoplay.
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div>
                      <span className="font-medium text-zinc-200">Max Single-Track Duration</span>
                      <p className="text-[11px] text-zinc-500">
                        Reject tracks longer than this limit (0 = Unlimited, up to 360 minutes).
                      </p>
                    </div>
                    <span className="rounded-md bg-white/10 px-2 py-0.5 font-semibold tabular-nums text-white">
                      {maxTrackDurationMinutes === 0
                        ? "Unlimited"
                        : `${maxTrackDurationMinutes}m`}
                    </span>
                  </div>
                  <NumericSlider
                    value={maxTrackDurationMinutes}
                    min={0}
                    max={360}
                    step={5}
                    suffix="m"
                    zeroLabel="Unlimited"
                    ariaLabel="Max Single-Track Duration in Minutes"
                    onChange={(next, source) => {
                      setMaxTrackDurationMinutes(next);
                      commitServerPatch(
                        { maxTrackDurationMinutes: next },
                        { debounce: source === "slider" }
                      );
                    }}
                  />
                </div>

                <div className="space-y-2.5 border-t border-white/8 pt-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-200">
                      Blacklisted Tracks, Channels &amp; Keywords
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      {blacklistedTerms.length} / 50
                    </span>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = blacklistInput.trim().slice(0, 100);
                      if (!clean || blacklistedTerms.length >= 50) return;
                      if (blacklistedTerms.some((t) => t.toLowerCase() === clean.toLowerCase())) {
                        setBlacklistInput("");
                        return;
                      }
                      const next = [...blacklistedTerms, clean];
                      setBlacklistedTerms(next);
                      setBlacklistInput("");
                      commitServerPatch({ blacklistedTerms: next });
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={blacklistInput}
                      onChange={(e) => setBlacklistInput(e.target.value)}
                      placeholder="Track ID, artist/channel name, or keyword..."
                      maxLength={100}
                      className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/40"
                    />
                    <button
                      type="submit"
                      disabled={!blacklistInput.trim() || blacklistedTerms.length >= 50}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-white/[0.08] px-3 py-2 text-xs font-medium text-white transition hover:bg-white/15 disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </form>

                  {blacklistedTerms.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {blacklistedTerms.map((term) => (
                        <span
                          key={term}
                          className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-100"
                        >
                          <span className="max-w-[200px] truncate">{term}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${term} from blacklist`}
                            onClick={() => {
                              const next = blacklistedTerms.filter((t) => t !== term);
                              setBlacklistedTerms(next);
                              commitServerPatch({ blacklistedTerms: next });
                            }}
                            className="rounded-full p-0.5 text-rose-200/80 transition hover:bg-rose-500/25 hover:text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-zinc-500">
                      No blacklisted terms configured.
                    </p>
                  )}
                </div>
              </div>

              {/* Discord Role-Based Access Tiers */}
              <div className="space-y-4 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                <div className="flex items-center gap-2 border-b border-white/8 pb-3">
                  <Users className="h-4 w-4 text-zinc-400" />
                  <div>
                    <p className="text-sm font-medium text-white">Discord Role-Based Access Tiers</p>
                    <p className="text-xs text-zinc-400">
                      Permissions cascade upward: User → DJ → Admin → Server / Bot Owner.
                    </p>
                  </div>
                </div>

                {/* Tier 1: Basic User Access */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                        Tier 1 · User (Basic Access)
                      </p>
                      <p className="text-xs text-zinc-400">
                        {accessRoleIds.length === 0
                          ? "Everyone in this server can search, play, and manage personal playlists."
                          : `Restricted to ${accessRoleIds.length} selected role${accessRoleIds.length === 1 ? "" : "s"} (plus DJ, Admin, and Owner tiers).`}
                      </p>
                    </div>
                    {accessRoleIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAccessRoleIds([]);
                          commitServerPatch({ accessRoleIds: [] });
                        }}
                        className="rounded-full border border-white/12 px-3 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
                      >
                        Allow Everyone
                      </button>
                    )}
                  </div>

                  {settings?.roles && settings.roles.length > 0 ? (
                    <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pt-1">
                      {settings.roles.map((role) => {
                        const selected = accessRoleIds.includes(role.id);
                        return (
                          <button
                            key={role.id}
                            type="button"
                            onClick={() => toggleAccessRole(role.id)}
                            style={
                              selected
                                ? {
                                    backgroundColor: "var(--cadence-accent)",
                                    color: "var(--cadence-accent-fg)",
                                    borderColor: "transparent",
                                  }
                                : undefined
                            }
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                              selected
                                ? ""
                                : "border-white/12 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white"
                            }`}
                          >
                            {selected && <Check className="h-3 w-3" />}
                            @{role.name}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">
                      No assignable Discord roles found for this server.
                    </p>
                  )}
                </div>

                {/* Tier 2: DJ Role */}
                <div className="space-y-2 border-t border-white/8 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                        Tier 2 · DJ (Playback &amp; Queue Controls)
                      </p>
                      <p className="text-xs text-zinc-400">
                        {djRoleId
                          ? "Members with this role can manage volume, loop, shuffle, filters, and queue order."
                          : "None selected - Admins or listeners alone in voice channel have DJ permissions."}
                      </p>
                    </div>
                    {djRoleId && (
                      <button
                        type="button"
                        onClick={() => {
                          setDjRoleId("");
                          commitServerPatch({ djRoleId: null });
                        }}
                        className="rounded-full border border-white/12 px-3 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
                      >
                        Clear DJ Role
                      </button>
                    )}
                  </div>

                  {settings?.roles && settings.roles.length > 0 ? (
                    <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pt-1">
                      {settings.roles.map((role) => {
                        const selected = djRoleId === role.id;
                        return (
                          <button
                            key={role.id}
                            type="button"
                            onClick={() => {
                              const next = selected ? "" : role.id;
                              setDjRoleId(next);
                              commitServerPatch({ djRoleId: next || null });
                            }}
                            style={
                              selected
                                ? {
                                    backgroundColor: "var(--cadence-accent)",
                                    color: "var(--cadence-accent-fg)",
                                    borderColor: "transparent",
                                  }
                                : undefined
                            }
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                              selected
                                ? ""
                                : "border-white/12 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white"
                            }`}
                          >
                            {selected && <Check className="h-3 w-3" />}
                            @{role.name}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">
                      No assignable Discord roles found for this server.
                    </p>
                  )}
                </div>

                {/* Tier 3: Admin Roles */}
                <div className="space-y-2 border-t border-white/8 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                        Tier 3 · Admin (Server Settings Access)
                      </p>
                      <p className="text-xs text-zinc-400">
                        {adminRoleIds.length === 0
                          ? "Discord Administrators & Manage Server roles automatically have Server Settings access."
                          : `${adminRoleIds.length} custom Admin role${adminRoleIds.length === 1 ? "" : "s"} selected (in addition to Manage Server / Administrator).`}
                      </p>
                    </div>
                    {adminRoleIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAdminRoleIds([]);
                          commitServerPatch({ adminRoleIds: [] });
                        }}
                        className="rounded-full border border-white/12 px-3 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
                      >
                        Clear Custom Admins
                      </button>
                    )}
                  </div>

                  {settings?.roles && settings.roles.length > 0 && (
                    <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pt-1">
                      {settings.roles.map((role) => {
                        const selected = adminRoleIds.includes(role.id);
                        return (
                          <button
                            key={role.id}
                            type="button"
                            onClick={() => toggleAdminRole(role.id)}
                            style={
                              selected
                                ? {
                                    backgroundColor: "var(--cadence-accent)",
                                    color: "var(--cadence-accent-fg)",
                                    borderColor: "transparent",
                                  }
                                : undefined
                            }
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                              selected
                                ? ""
                                : "border-white/12 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white"
                            }`}
                          >
                            {selected && <Check className="h-3 w-3" />}
                            @{role.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Tier 4: Owners */}
                <div className="border-t border-white/8 pt-3 text-xs text-zinc-400">
                  <span className="font-semibold uppercase tracking-wider text-zinc-300">
                    Tier 4 · Server Owner &amp; Bot Owner
                  </span>{" "}
                  - Full access to all playback controls, Server Settings, and System diagnostics &amp; debug logs.
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* SYSTEM & DEBUG TAB */}
      {tab === "system" && canAccessSystemSettings && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div>
              <h2 className="text-base font-semibold text-white">System &amp; Dependencies</h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Inspect runtime versions, Lavalink plugins, package dependencies, and server debug logs.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={sysLoading}
                onClick={() => void loadSystemLogs()}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-45"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${sysLoading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                disabled={!sysInfo && !sysText}
                onClick={async () => {
                  const bundle = [
                    `# Cadence Debug Report`,
                    sysInfo ? JSON.stringify(sysInfo, null, 2) : "",
                    "",
                    sysText || "(no logs captured yet)",
                  ]
                    .filter(Boolean)
                    .join("\n");
                  try {
                    await navigator.clipboard.writeText(bundle);
                    setCopiedLogs(true);
                    setTimeout(() => setCopiedLogs(false), 2000);
                  } catch {
                    // Ignore clipboard permission denials
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-45"
              >
                {copiedLogs ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Debug Report
                  </>
                )}
              </button>
              <a
                href={resolveApiUrl("/api/system/logs?download=1")}
                download
                style={{
                  backgroundColor: "var(--cadence-accent)",
                  color: "var(--cadence-accent-fg)",
                }}
                className="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold shadow-sm transition hover:brightness-110"
              >
                <Download className="h-3.5 w-3.5" />
                Download .txt
              </a>
            </div>
          </div>

          {sysError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              {sysError}
            </div>
          )}

          {sysLoading && !sysInfo ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#121212] p-10 text-sm text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-white" />
              Loading system diagnostics...
            </div>
          ) : (
            sysInfo && (
              <>
                <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Globe className="h-4 w-4 text-zinc-400" />
                      <div>
                        <h3 className="text-sm font-semibold text-white">
                          Public Domain &amp; Dashboard URL
                        </h3>
                        <p className="text-xs text-zinc-400">
                          Used for Discord OAuth2 callbacks, secure cookies, and embed links.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDomainInput(window.location.origin);
                        setDomainStatus(null);
                      }}
                      className="rounded-full border border-white/12 bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
                    >
                      Use Current URL
                    </button>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="url"
                      value={domainInput}
                      onChange={(e) => {
                        setDomainInput(e.target.value);
                        if (domainStatus) setDomainStatus(null);
                      }}
                      placeholder="https://music.example.com"
                      aria-label="Public Domain or Dashboard URL"
                      className="min-w-0 flex-1 rounded-xl border border-white/12 bg-[#0b0b0b] px-3.5 py-2 font-mono text-xs text-white outline-none transition focus:border-white/40"
                    />
                    <button
                      type="button"
                      disabled={domainSaving}
                      onClick={() => void handleSaveDomain()}
                      style={{
                        backgroundColor: "var(--cadence-accent)",
                        color: "var(--cadence-accent-fg)",
                      }}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm transition hover:brightness-110 disabled:opacity-50"
                    >
                      {domainSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {domainSaving ? "Saving..." : "Save Domain"}
                    </button>
                  </div>

                  {domainStatus && (
                    <div
                      className={`rounded-xl border px-3.5 py-2 text-xs ${
                        domainStatus.type === "success"
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                      }`}
                    >
                      {domainStatus.message}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0b0b0b] px-3.5 py-2.5 text-xs">
                    <div className="min-w-0">
                      <span className="text-zinc-400">Discord OAuth2 Redirect URI: </span>
                      <code className="break-all font-mono text-zinc-200">
                        {(domainInput.trim().replace(/\/+$/, "") ||
                          sysInfo.domain?.dashboardUrl ||
                          window.location.origin) + "/api/auth/callback"}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const uri =
                          (domainInput.trim().replace(/\/+$/, "") ||
                            sysInfo.domain?.dashboardUrl ||
                            window.location.origin) + "/api/auth/callback";
                        try {
                          await navigator.clipboard.writeText(uri);
                          setCopiedRedirect(true);
                          setTimeout(() => setCopiedRedirect(false), 1800);
                        } catch {
                          // Ignore clipboard denial
                        }
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
                    >
                      {copiedRedirect ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy URI
                        </>
                      )}
                    </button>
                  </div>
                </section>

                {/* Stuck-Track Recovery Timeout */}
                <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        {t("system.timeout.title")}
                      </h3>
                      <p className="text-xs text-zinc-400">{t("system.timeout.desc")}</p>
                    </div>
                    <span className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-white">
                      {stuckTimeoutSec}s ({stuckTimeoutSec * 1000}ms)
                    </span>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <NumericSlider
                        value={stuckTimeoutSec}
                        min={5}
                        max={60}
                        step={5}
                        suffix="s"
                        ariaLabel={t("system.timeout.title")}
                        onChange={(next) => {
                          setStuckTimeoutSec(next);
                          if (timeoutStatus) setTimeoutStatus(null);
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={timeoutSaving}
                      onClick={() => void handleSaveTimeout()}
                      style={{
                        backgroundColor: "var(--cadence-accent)",
                        color: "var(--cadence-accent-fg)",
                      }}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm transition hover:brightness-110 disabled:opacity-50"
                    >
                      {timeoutSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {timeoutSaving ? "Saving..." : "Save Timeout"}
                    </button>
                  </div>

                  {timeoutStatus && (
                    <div
                      className={`rounded-xl border px-3.5 py-2 text-xs ${
                        timeoutStatus.type === "success"
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                      }`}
                    >
                      {timeoutStatus.message}
                    </div>
                  )}
                </section>

                {/* System Timezone & Live Clock */}
                {(() => {
                  const zonedNow = getZonedDateTime(new Date(clockTick), systemTimezone);
                  const browserTz =
                    typeof Intl !== "undefined"
                      ? normalizeTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone, "UTC")
                      : "UTC";
                  const tzOptions = COMMON_TIMEZONES.some((z) => z.id === systemTimezone)
                    ? COMMON_TIMEZONES
                    : [{ id: systemTimezone, label: systemTimezone }, ...COMMON_TIMEZONES];
                  return (
                    <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                          <div>
                            <h3 className="text-sm font-semibold text-white">
                              System Timezone &amp; Live Clock
                            </h3>
                            <p className="text-xs text-zinc-400">
                              Default timezone for Cadence date/time displays, Wrapped periods, and scheduled monthly summaries.
                            </p>
                          </div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] px-3 py-1.5 text-right">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                            System Date &amp; Time
                          </p>
                          <p className="text-xs font-semibold tabular-nums text-white">
                            {zonedNow.dateStr} • {zonedNow.timeStr}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="System timezone"
                          value={systemTimezone}
                          onChange={(e) => {
                            const nextTz = normalizeTimeZone(e.target.value, "UTC");
                            setSystemTimezone(nextTz);
                            if (timezoneStatus) setTimezoneStatus(null);
                          }}
                          className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0b0b0b] px-3 py-2 text-xs text-white outline-none focus:border-white/40"
                        >
                          {tzOptions.map((tz) => (
                            <option key={tz.id} value={tz.id} className="bg-[#181818] text-white">
                              {tz.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={timezoneSaving}
                          onClick={() => {
                            setSystemTimezone(browserTz);
                            void handleSaveTimezone(browserTz);
                          }}
                          className="shrink-0 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/12 hover:text-white disabled:opacity-50"
                        >
                          Use My Timezone ({browserTz})
                        </button>
                        <button
                          type="button"
                          disabled={timezoneSaving}
                          onClick={() => void handleSaveTimezone()}
                          style={{
                            backgroundColor: "var(--cadence-accent)",
                            color: "var(--cadence-accent-fg)",
                          }}
                          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm transition hover:brightness-110 disabled:opacity-50"
                        >
                          {timezoneSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          {timezoneSaving ? "Saving..." : "Save Timezone"}
                        </button>
                      </div>

                      {timezoneStatus && (
                        <div
                          className={`rounded-xl border px-3.5 py-2 text-xs ${
                            timezoneStatus.type === "success"
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                          }`}
                        >
                          {timezoneStatus.message}
                        </div>
                      )}
                    </section>
                  );
                })()}

                {/* Server Invite Restriction (Bot Owner Only) */}
                <section className="space-y-3 rounded-2xl border border-white/10 bg-[#121212] p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-white">
                            Bot Owner-Only Server Invites
                          </h3>
                          {!isBotOwner && (
                            <span className="rounded-full border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                              Bot Owner Only
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-zinc-400">
                          Restrict inviting Cadence to other Discord servers so only the Bot Owner can add it. Hides dashboard invite links for everyone else and automatically leaves unauthorized servers on join.
                        </p>
                      </div>
                    </div>
                    <ThemeSwitch
                      checked={ownerOnlyInvites}
                      disabled={!isBotOwner || invitesSaving}
                      onChange={(next) => {
                        if (!isBotOwner || invitesSaving) return;
                        void handleToggleOwnerOnlyInvites(next);
                      }}
                      label="Restrict inviting Cadence to other Discord servers to Bot Owner only"
                    />
                  </div>

                  <p className="text-[11px] text-zinc-500">
                    Tip: For an additional hard block on Discord&apos;s own authorization screen, you can also toggle off <strong>Public Bot</strong> in the Discord Developer Portal under <strong>Bot</strong>.
                  </p>

                  {invitesStatus && (
                    <div
                      className={`rounded-xl border px-3.5 py-2 text-xs ${
                        invitesStatus.type === "success"
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                      }`}
                    >
                      {invitesStatus.message}
                    </div>
                  )}
                </section>

                <div className="grid gap-4 sm:grid-cols-2">
                  <section className="space-y-3 rounded-2xl border border-white/10 bg-[#121212] p-5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-white">Runtime</h3>
                      <button
                        type="button"
                        onClick={handleCheckUpdates}
                        disabled={updateChecking}
                        className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-50"
                      >
                        {updateChecking ? "Checking..." : "Check for updates"}
                      </button>
                    </div>
                    <dl className="grid grid-cols-2 gap-y-2 text-xs">
                      <dt className="text-zinc-400">Cadence</dt>
                      <dd className="text-right font-mono text-white">v{sysInfo.appVersion}</dd>
                      <dt className="text-zinc-400">Updates</dt>
                      <dd className="text-right font-mono">
                        {updateChecking || sysInfo.update?.status === "checking" ? (
                          <span className="text-zinc-400">Checking...</span>
                        ) : sysInfo.update?.updateAvailable && sysInfo.update.latestVersion ? (
                          sysInfo.update.releaseUrl ? (
                            <a
                              href={sysInfo.update.releaseUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/25"
                            >
                              Update v{sysInfo.update.latestVersion}
                            </a>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                              Update v{sysInfo.update.latestVersion}
                            </span>
                          )
                        ) : sysInfo.update?.status === "up_to_date" ? (
                          <span className="text-emerald-300">Up to date</span>
                        ) : sysInfo.update?.status === "error" ? (
                          <span className="text-rose-300" title={sysInfo.update.error || undefined}>
                            Check failed
                          </span>
                        ) : (
                          <span className="text-zinc-400">Idle</span>
                        )}
                      </dd>
                      <dt className="text-zinc-400">Runtime</dt>
                      <dd className="text-right font-mono text-white">
                        {sysInfo.runtime.name} v{sysInfo.runtime.version}
                      </dd>
                      <dt className="text-zinc-400">Platform</dt>
                      <dd className="text-right font-mono text-zinc-200">
                        {sysInfo.runtime.platform}/{sysInfo.runtime.arch}
                      </dd>
                      <dt className="text-zinc-400">Uptime</dt>
                      <dd className="text-right font-mono text-zinc-200">
                        {Math.floor(sysInfo.runtime.uptimeSeconds / 3600)}h{" "}
                        {Math.floor((sysInfo.runtime.uptimeSeconds % 3600) / 60)}m{" "}
                        {sysInfo.runtime.uptimeSeconds % 60}s
                      </dd>
                      <dt className="text-zinc-400">Memory RSS</dt>
                      <dd className="text-right font-mono text-zinc-200">
                        {sysInfo.runtime.memoryRssMb} MB
                      </dd>
                    </dl>
                  </section>

                  <section className="space-y-3 rounded-2xl border border-white/10 bg-[#121212] p-5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-white">Audio Engine (Lavalink)</h3>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          sysInfo.lavalink.connected
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            sysInfo.lavalink.connected ? "bg-emerald-400" : "bg-rose-400"
                          }`}
                        />
                        {sysInfo.lavalink.connected ? "Online" : "Offline"}
                      </span>
                    </div>
                    <dl className="grid grid-cols-2 gap-y-2 text-xs">
                      <dt className="text-zinc-400">Lavalink</dt>
                      <dd className="text-right font-mono text-white">
                        {sysInfo.lavalink.version || "-"}
                      </dd>
                      <dt className="text-zinc-400">Lavaplayer</dt>
                      <dd className="text-right font-mono text-zinc-200">
                        {sysInfo.lavalink.lavaplayer || "-"}
                      </dd>
                      <dt className="text-zinc-400">JVM</dt>
                      <dd className="text-right font-mono text-zinc-200">
                        {sysInfo.lavalink.jvm || "-"}
                      </dd>
                    </dl>
                    {sysInfo.lavalink.plugins.length > 0 && (
                      <div className="border-t border-white/8 pt-2.5">
                        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                          Lavalink Plugins
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {sysInfo.lavalink.plugins.map((p) => (
                            <span
                              key={p.name}
                              className="rounded-md border border-white/10 bg-[#0b0b0b] px-2 py-0.5 font-mono text-[11px] text-zinc-200"
                            >
                              {p.name} {p.version}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </section>
                </div>

                <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
                  <h3 className="text-sm font-semibold text-white">Package Dependencies</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Dependencies
                      </p>
                      <div className="divide-y divide-white/[0.06] rounded-xl border border-white/8 bg-[#0b0b0b] px-3">
                        {Object.entries(sysInfo.dependencies).map(([name, ver]) => (
                          <div
                            key={name}
                            className="flex items-center justify-between py-2 text-xs"
                          >
                            <span className="font-mono text-zinc-200">{name}</span>
                            <span className="font-mono text-zinc-400">{ver}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Dev &amp; Build Toolchain
                      </p>
                      <div className="divide-y divide-white/[0.06] rounded-xl border border-white/8 bg-[#0b0b0b] px-3">
                        {Object.entries(sysInfo.devDependencies).map(([name, ver]) => (
                          <div
                            key={name}
                            className="flex items-center justify-between py-2 text-xs"
                          >
                            <span className="font-mono text-zinc-200">{name}</span>
                            <span className="font-mono text-zinc-400">{ver}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>

                <section className="space-y-3 rounded-2xl border border-white/10 bg-[#121212] p-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-white">
                      Recent Server Logs ({sysLogs.length} / {sysInfo.logCount} buffered)
                    </h3>
                    <span className="text-[11px] text-zinc-500">Secrets redacted automatically</span>
                  </div>
                  <div className="max-h-80 overflow-y-auto rounded-xl border border-white/10 bg-[#080808] p-3 font-mono text-[11px] leading-relaxed">
                    {sysLogs.length === 0 ? (
                      <p className="text-zinc-500">No log lines captured yet.</p>
                    ) : (
                      sysLogs.map((entry, idx) => (
                        <div key={`${entry.ts}-${idx}`} className="flex gap-2 border-b border-white/[0.03] py-0.5 last:border-b-0">
                          <span className="shrink-0 text-zinc-600">
                            {new Date(entry.ts).toISOString().slice(11, 19)}
                          </span>
                          <span
                            className={`w-12 shrink-0 uppercase ${
                              entry.level === "error"
                                ? "text-rose-400"
                                : entry.level === "warn"
                                  ? "text-amber-300"
                                  : "text-zinc-400"
                            }`}
                          >
                            [{entry.level}]
                          </span>
                          <span className="min-w-0 whitespace-pre-wrap break-words text-zinc-200">
                            {entry.message}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </>
            )
          )}
        </div>
      )}
    </div>
  );
}
