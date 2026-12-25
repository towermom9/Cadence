import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  Activity,
  AlertTriangle,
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
  ListOrdered,
  Loader2,
  Mail,
  MessageSquare,
  Mic2,
  Palette,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  Server,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  Users,
  Volume2,
  X,
} from "lucide-react";
import {
  buildPersonalSettingsExport,
  buildServerSettingsExport,
  summarizeBackupBundle,
  validateBackupBundle,
  validateSettingsExport,
} from "@shared/backup";
import { SUPPORTED_LOCALES } from "@shared/i18n";
import { COMMON_TIMEZONES, getZonedDateTime, normalizeTimeZone } from "@shared/timezone";
import type {
  AccessTier,
  AutoplayClickBehavior,
  BackupImportResultDTO,
  BackupImportSummaryDTO,
  CadenceBackupBundleDTO,
  DebugLogEntryDTO,
  GuildSettingsDTO,
  PlaylistSortMode,
  SearchSource,
  SponsorBlockSegment,
  SystemInfoDTO,
  UserPreferencesDTO,
} from "@shared/types";
import { useI18n } from "../i18n";
import { getActivityHeaders, resolveApiUrl } from "../utils/discordActivity";
import {
  BACKGROUND_MODES,
  DEFAULT_PREFERENCES,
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
  onResetSettings: (guildId?: string) => void;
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

const PLAYLIST_SORT_OPTIONS: PlaylistSortMode[] = [
  "recent_activity",
  "recently_saved",
  "recently_played",
  "recent_sync",
  "manual",
  "alphabetical",
];

function getTimezoneOptions(currentTz: string) {
  return COMMON_TIMEZONES.some((z) => z.id === currentTz)
    ? COMMON_TIMEZONES
    : [{ id: currentTz, label: currentTz }, ...COMMON_TIMEZONES];
}

function downloadJsonFile(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getDateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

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
  onResetSettings,
}: Props) {
  const { t } = useI18n();
  const canAccessServerSettings = isBotOwner || isGuildOwner || canManage;
  const canAccessSystemSettings = isBotOwner || isGuildOwner || canAccessSystem;
  const resolvedTier: AccessTier =
    accessTier ??
    (isBotOwner ? "bot_owner" : isGuildOwner ? "server_owner" : canManage ? "admin" : "user");
  const [tab, setTab] = useState<SettingsTab>("appearance");
  const hasInitialCustomColors = Boolean(
    preferences.customAccentHex || preferences.customBgHex || preferences.customSurfaceHex
  );
  const [personalBackupStatus, setPersonalBackupStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [confirmingPersonalReset, setConfirmingPersonalReset] = useState(false);
  const [serverBackupIncludeIds, setServerBackupIncludeIds] = useState(false);
  const [serverBackupStatus, setServerBackupStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [confirmingServerReset, setConfirmingServerReset] = useState(false);
  const [sysExportIncludeHistory, setSysExportIncludeHistory] = useState(true);
  const [sysExportIncludeCredentials, setSysExportIncludeCredentials] = useState(false);
  const [sysExporting, setSysExporting] = useState(false);
  const [sysExportError, setSysExportError] = useState<string | null>(null);
  const [sysImportBundle, setSysImportBundle] = useState<CadenceBackupBundleDTO | null>(null);
  const [sysImportSummary, setSysImportSummary] = useState<BackupImportSummaryDTO | null>(null);
  const [sysImportFileName, setSysImportFileName] = useState("");
  const [sysImportMode, setSysImportMode] = useState<"merge" | "replace">("merge");
  const [sysImportIncludeHistory, setSysImportIncludeHistory] = useState(true);
  const [sysImportIncludeCredentials, setSysImportIncludeCredentials] = useState(false);
  const [sysImporting, setSysImporting] = useState(false);
  const [sysImportError, setSysImportError] = useState<string | null>(null);
  const [sysImportResult, setSysImportResult] = useState<BackupImportResultDTO | null>(null);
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
  const [serverTimezone, setServerTimezone] = useState("UTC");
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
  const [logLevelFilter, setLogLevelFilter] = useState<"all" | "error" | "warn" | "info">("all");
  const [logCategoryFilter, setLogCategoryFilter] = useState<
    "all" | "Music" | "Voice" | "Lavalink" | "Bot" | "WS"
  >("all");
  const [logSearch, setLogSearch] = useState("");
  const [logLivePolling, setLogLivePolling] = useState(false);
  const [logNewestFirst, setLogNewestFirst] = useState(true);
  const [logWrapLines, setLogWrapLines] = useState(true);
  const [copiedFilteredLogs, setCopiedFilteredLogs] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);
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

  const loadSystemLogs = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = Boolean(opts?.silent);
    if (!silent) {
      setSysLoading(true);
      setSysError(null);
    }
    try {
      const res = await fetch(resolveApiUrl("/api/system/logs?limit=500"), {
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
        if (!silent) {
          if (data.info.domain?.dashboardUrl) {
            setDomainInput(data.info.domain.dashboardUrl);
          }
          if (typeof data.info.trackStuckTimeoutMs === "number") {
            setStuckTimeoutSec(
              Math.max(5, Math.min(60, Math.round(data.info.trackStuckTimeoutMs / 1000)))
            );
          }
          if (data.info.timezone) {
            setSystemTimezone(normalizeTimeZone(data.info.timezone, "UTC"));
          }
          if (typeof data.info.ownerOnlyInvites === "boolean") {
            setOwnerOnlyInvites(data.info.ownerOnlyInvites);
          }
        }
      }
      setSysLogs(data.logs ?? []);
      setSysText(data.text ?? "");
    } catch (error) {
      if (!silent) {
        setSysError(error instanceof Error ? error.message : "Failed to load system diagnostics.");
      }
    } finally {
      if (!silent) {
        setSysLoading(false);
      }
    }
  }, []);

  const handleClearSystemLogs = useCallback(async () => {
    setClearingLogs(true);
    setSysError(null);
    try {
      const res = await fetch(resolveApiUrl("/api/system/logs/clear"), {
        method: "POST",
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
      if (data.info) setSysInfo(data.info);
      setSysLogs(data.logs ?? []);
      setSysText(data.text ?? "");
    } catch (error) {
      setSysError(error instanceof Error ? error.message : "Failed to clear logs.");
    } finally {
      setClearingLogs(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "system" && canAccessSystemSettings) {
      void loadSystemLogs();
    }
  }, [canAccessSystemSettings, loadSystemLogs, tab]);

  useEffect(() => {
    if (tab !== "system" || !canAccessSystemSettings || !logLivePolling) return;
    const id = window.setInterval(() => {
      void loadSystemLogs({ silent: true });
    }, 3000);
    return () => window.clearInterval(id);
  }, [canAccessSystemSettings, loadSystemLogs, logLivePolling, tab]);

  const logCounts = useMemo(() => {
    let error = 0;
    let warn = 0;
    let info = 0;
    for (const entry of sysLogs) {
      if (entry.level === "error") error += 1;
      else if (entry.level === "warn") warn += 1;
      else info += 1;
    }
    return { total: sysLogs.length, error, warn, info };
  }, [sysLogs]);

  const filteredSysLogs = useMemo(() => {
    const query = logSearch.trim().toLowerCase();
    const matched = sysLogs.filter((entry) => {
      if (logLevelFilter === "error" && entry.level !== "error") return false;
      if (logLevelFilter === "warn" && entry.level !== "warn") return false;
      if (logLevelFilter === "info" && entry.level !== "info" && entry.level !== "log") {
        return false;
      }
      if (logCategoryFilter !== "all") {
        const tagMatch = entry.message.match(/^\[([A-Za-z0-9_-]+)\]/);
        const tag = tagMatch ? tagMatch[1] : "";
        if (tag.toLowerCase() !== logCategoryFilter.toLowerCase()) return false;
      }
      if (query && !entry.message.toLowerCase().includes(query)) return false;
      return true;
    });
    return logNewestFirst ? matched.toReversed() : matched;
  }, [logCategoryFilter, logLevelFilter, logNewestFirst, logSearch, sysLogs]);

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
    setServerTimezone(normalizeTimeZone(settings.timezone, "UTC"));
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

  const scrollToSection = useCallback(
    (id: string) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.scrollIntoView({
        behavior: preferences.reducedMotion ? "auto" : "smooth",
        block: "start",
      });
    },
    [preferences.reducedMotion]
  );

  const handleExportPersonalSettings = useCallback(() => {
    const payload = buildPersonalSettingsExport(preferences, __CADENCE_VERSION__);
    downloadJsonFile(`cadence-personal-settings-${getDateStamp()}.json`, payload);
    setPersonalBackupStatus({
      type: "success",
      message: "Personal settings exported as JSON.",
    });
  }, [preferences]);

  const handleImportPersonalSettings = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      setPersonalBackupStatus(null);
      try {
        const text = await file.text();
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          setPersonalBackupStatus({ type: "error", message: "Selected file is not valid JSON." });
          return;
        }
        const validated = validateSettingsExport(parsed, "personal");
        if (!validated.ok) {
          setPersonalBackupStatus({ type: "error", message: validated.error });
          return;
        }
        const prefsPatch = validated.data.preferences ?? {};
        const keyCount = Object.keys(prefsPatch).length;
        onUpdatePreferences(prefsPatch);
        setPersonalBackupStatus({
          type: "success",
          message: `Imported ${keyCount} personal setting${keyCount === 1 ? "" : "s"}.`,
        });
      } catch {
        setPersonalBackupStatus({ type: "error", message: "Failed to read settings file." });
      }
    },
    [onUpdatePreferences]
  );

  const handleResetPersonalSettings = useCallback(() => {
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
      themeAccent: DEFAULT_PREFERENCES.themeAccent,
      backgroundMode: DEFAULT_PREFERENCES.backgroundMode,
      customAccentHex: null,
      customBgHex: null,
      customSurfaceHex: null,
    });
    onUpdatePreferences({ ...DEFAULT_PREFERENCES, monthlyWrappedDm: false });
    setConfirmingPersonalReset(false);
    setPersonalBackupStatus({
      type: "success",
      message: "Personal settings reset to defaults.",
    });
  }, [onUpdatePreferences]);

  const handleExportServerSettings = useCallback(() => {
    if (!settings) return;
    const payload = buildServerSettingsExport(
      settings,
      guildName,
      serverBackupIncludeIds,
      __CADENCE_VERSION__
    );
    const safeGuild = guildName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 32);
    const suffix = safeGuild ? `-${safeGuild}` : "";
    downloadJsonFile(`cadence-server-settings${suffix}-${getDateStamp()}.json`, payload);
    setServerBackupStatus({
      type: "success",
      message: serverBackupIncludeIds
        ? "Server settings exported (including role and channel IDs)."
        : "Portable server settings exported (role and channel IDs stripped).",
    });
  }, [guildName, serverBackupIncludeIds, settings]);

  const handleImportServerSettings = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file || !guildId) return;
      setServerBackupStatus(null);
      try {
        const text = await file.text();
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          setServerBackupStatus({ type: "error", message: "Selected file is not valid JSON." });
          return;
        }
        const validated = validateSettingsExport(parsed, "server");
        if (!validated.ok) {
          setServerBackupStatus({ type: "error", message: validated.error });
          return;
        }
        const patch = (validated.data.guildSettings ?? {}) as Partial<
          Omit<GuildSettingsDTO, "guildId" | "roles">
        >;
        const keyCount = Object.keys(patch).length;
        commitServerPatch(patch);
        setServerBackupStatus({
          type: "success",
          message: `Imported ${keyCount} server setting${keyCount === 1 ? "" : "s"}.`,
        });
      } catch {
        setServerBackupStatus({ type: "error", message: "Failed to read settings file." });
      }
    },
    [commitServerPatch, guildId]
  );

  const handleResetServerSettingsConfirmed = useCallback(() => {
    if (!guildId) return;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    pendingPatchRef.current = null;
    onResetSettings(guildId);
    setConfirmingServerReset(false);
    setServerBackupStatus({
      type: "success",
      message: "Server settings reset to factory defaults.",
    });
  }, [guildId, onResetSettings]);

  const handleExportFullBackup = useCallback(async () => {
    setSysExportError(null);
    setSysExporting(true);
    try {
      const includeCreds = isBotOwner && sysExportIncludeCredentials;
      const url = resolveApiUrl(
        `/api/system/export?includeHistory=${sysExportIncludeHistory ? "1" : "0"}&includeCredentials=${includeCreds ? "1" : "0"}&download=1`
      );
      const res = await fetch(url, { headers: getActivityHeaders() });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `cadence-backup-${getDateStamp()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch (error) {
      setSysExportError(error instanceof Error ? error.message : "Failed to export backup.");
    } finally {
      setSysExporting(false);
    }
  }, [isBotOwner, sysExportIncludeCredentials, sysExportIncludeHistory]);

  const handleSelectSystemBackupFile = useCallback(async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setSysImportError(null);
    setSysImportResult(null);
    setSysImportBundle(null);
    setSysImportSummary(null);
    setSysImportFileName(file.name);
    setSysImportIncludeCredentials(false);
    setSysImportIncludeHistory(true);
    setSysImportMode("merge");
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setSysImportError("Selected file is not valid JSON.");
        return;
      }
      const validated = validateBackupBundle(parsed);
      if (!validated.ok) {
        setSysImportError(validated.error);
        return;
      }
      const summary = summarizeBackupBundle(validated.bundle);
      setSysImportBundle(validated.bundle);
      setSysImportSummary(summary);
      setSysImportIncludeHistory(summary.playHistory > 0);
      setSysImportIncludeCredentials(false);
    } catch {
      setSysImportError("Failed to read backup file.");
    }
  }, []);

  const handleImportFullBackup = useCallback(async () => {
    if (!sysImportBundle || !sysImportSummary) return;
    setSysImportError(null);
    setSysImportResult(null);
    setSysImporting(true);
    const shouldIncludeHistory = sysImportIncludeHistory && sysImportSummary.playHistory > 0;
    const shouldIncludeCreds =
      isBotOwner && sysImportIncludeCredentials && sysImportSummary.hasCredentials;
    try {
      const res = await fetch(resolveApiUrl("/api/system/import"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getActivityHeaders() },
        body: JSON.stringify({
          bundle: sysImportBundle,
          mode: sysImportMode,
          includeHistory: shouldIncludeHistory,
          includeCredentials: shouldIncludeCreds,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as BackupImportResultDTO & {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setSysImportResult({
        mode: data.mode,
        imported: data.imported,
        prefill: data.prefill,
      });
      if (guildId) {
        onLoadSettings(guildId);
      }
      void loadSystemLogs();
    } catch (error) {
      setSysImportError(error instanceof Error ? error.message : "Failed to import backup.");
    } finally {
      setSysImporting(false);
    }
  }, [
    guildId,
    isBotOwner,
    loadSystemLogs,
    onLoadSettings,
    sysImportBundle,
    sysImportIncludeCredentials,
    sysImportIncludeHistory,
    sysImportMode,
    sysImportSummary,
  ]);

  const availableTextChannels = settings?.textChannels ?? [];
  const availableVoiceChannels = settings?.voiceChannels ?? [];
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
          {/* 1. Live Brand & Theme Accent Picker */}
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

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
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

          {/* 2. Background Surface */}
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

          {/* 3. Ambience Mode */}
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

          {/* 4. Advanced - Custom Colors (collapsible) */}
          <section className="rounded-2xl border border-white/10 bg-[#121212]">
            <details open={hasInitialCustomColors || undefined} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl p-5 text-left marker:content-none hover:bg-white/[0.02]">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    {t("appearance.customColors.title")}
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">{t("appearance.customColors.desc")}</p>
                </div>
                <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400 transition-transform group-open:rotate-180" />
              </summary>

              <div className="space-y-4 border-t border-white/10 px-5 pb-5 pt-4">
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
            </details>
          </section>

          {/* 5. Language */}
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

          {/* 6. Personal Settings Export, Import & Reset */}
          <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div>
              <h2 className="text-base font-semibold text-white">{t("playback.backup.title")}</h2>
              <p className="mt-0.5 text-xs text-zinc-400">{t("playback.backup.desc")}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleExportPersonalSettings}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/12"
              >
                <Download className="h-3.5 w-3.5" />
                {t("playback.export.button")}
              </button>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/12">
                <Upload className="h-3.5 w-3.5" />
                <span>{t("playback.import.button")}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void handleImportPersonalSettings(e)}
                  className="sr-only"
                />
              </label>

              {!confirmingPersonalReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmingPersonalReset(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t("playback.reset.button")}
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
                  <span>{t("playback.reset.confirm")}</span>
                  <button
                    type="button"
                    onClick={handleResetPersonalSettings}
                    className="rounded-lg bg-rose-500 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-rose-600"
                  >
                    {t("playback.reset.button")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingPersonalReset(false)}
                    className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:bg-white/12"
                  >
                    {t("common.cancel")}
                  </button>
                </div>
              )}
            </div>

            {personalBackupStatus && (
              <div
                role="status"
                className={`rounded-xl border px-3.5 py-2 text-xs ${
                  personalBackupStatus.type === "success"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                }`}
              >
                {personalBackupStatus.message}
              </div>
            )}
          </section>
        </div>
      )}

      {/* PLAYBACK TAB */}
      {tab === "playback" && (
        <div className="space-y-6">
          {/* 1. Default Search Provider */}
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

          {/* 2. Autoplay Song Click Behavior */}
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

          {/* 3. Thumbnail Seek Overlay */}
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

          {/* 4. Lyrics Auto-Scroll */}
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

          {/* 5. Default Playlist Sort Order */}
          <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg bg-white/[0.08] p-2 text-zinc-200">
                <ListOrdered className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">
                  {t("playback.playlistSort.title")}
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">{t("playback.playlistSort.desc")}</p>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {PLAYLIST_SORT_OPTIONS.map((mode) => {
                const selected = preferences.playlistSort === mode;
                const label = t(`playback.playlistSort.${mode}` as const);
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onUpdatePreferences({ playlistSort: mode })}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition ${
                      selected
                        ? "border-white bg-white/10 font-medium text-white"
                        : "border-white/10 bg-[#0b0b0b] text-zinc-300 hover:border-white/25 hover:bg-white/[0.05]"
                    }`}
                  >
                    <span className="truncate">{label}</span>
                    {selected && <Check className="h-4 w-4 shrink-0 text-white" />}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 6. Monthly Personal Wrapped DM */}
          <section className="rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 rounded-lg bg-white/[0.08] p-2 text-zinc-200">
                  <Mail className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-white">
                    {t("playback.monthlyWrappedDm.title")}
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    {t("playback.monthlyWrappedDm.desc")}
                  </p>
                </div>
              </div>
              <ThemeSwitch
                checked={Boolean(preferences.monthlyWrappedDm)}
                onChange={(val) => onUpdatePreferences({ monthlyWrappedDm: val })}
                label={t("playback.monthlyWrappedDm.title")}
              />
            </div>
          </section>
        </div>
      )}

      {/* ACCESSIBILITY TAB */}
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
            <div className="space-y-6">
              {/* Server Header & Auto-Save Status */}
              <div className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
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

                {/* Quick-jump section anchor pills */}
                <nav
                  aria-label="Server settings sections"
                  className="flex flex-wrap gap-1.5 border-t border-white/8 pt-3"
                >
                  {(
                    [
                      { id: "settings-server-general", label: t("server.nav.general") },
                      { id: "settings-server-queue", label: t("server.nav.queue") },
                      { id: "settings-server-voice", label: t("server.nav.voice") },
                      { id: "settings-server-audio", label: t("server.nav.audio") },
                      { id: "settings-server-channels", label: t("server.nav.channels") },
                      { id: "settings-server-access", label: t("server.nav.access") },
                      { id: "settings-server-backup", label: t("server.nav.backup") },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => scrollToSection(item.id)}
                      className="rounded-full border border-white/12 bg-white/[0.04] px-3 py-1 text-xs font-medium text-zinc-300 transition hover:border-white/25 hover:bg-white/10 hover:text-white"
                    >
                      {item.label}
                    </button>
                  ))}
                </nav>
              </div>

              {/* 1. General & Defaults */}
              <section
                id="settings-server-general"
                className="scroll-mt-4 space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5"
              >
                <div className="flex items-center gap-2 border-b border-white/8 pb-3">
                  <Server className="h-4 w-4 text-zinc-400" />
                  <h3 className="text-sm font-semibold text-white">
                    {t("server.section.general")}
                  </h3>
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

                {/* Server Timezone */}
                {(() => {
                  const browserTz =
                    typeof Intl !== "undefined"
                      ? normalizeTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone, "UTC")
                      : "UTC";
                  const tzOptions = getTimezoneOptions(serverTimezone);
                  return (
                    <div className="space-y-2.5 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                      <div className="flex items-start gap-2.5">
                        <Clock className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                        <div>
                          <label
                            htmlFor="server-timezone-select"
                            className="block text-sm font-medium text-white"
                          >
                            {t("server.timezone.title")}
                          </label>
                          <p className="text-xs text-zinc-400">{t("server.timezone.desc")}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          id="server-timezone-select"
                          aria-label={t("server.timezone.title")}
                          value={serverTimezone}
                          onChange={(e) => {
                            const nextTz = normalizeTimeZone(e.target.value, "UTC");
                            setServerTimezone(nextTz);
                            commitServerPatch({ timezone: nextTz });
                          }}
                          className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white outline-none focus:border-white/40"
                        >
                          {tzOptions.map((tz) => (
                            <option key={tz.id} value={tz.id} className="bg-[#181818] text-white">
                              {tz.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            setServerTimezone(browserTz);
                            commitServerPatch({ timezone: browserTz });
                          }}
                          className="shrink-0 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/12 hover:text-white"
                        >
                          Use My Timezone ({browserTz})
                        </button>
                      </div>
                    </div>
                  );
                })()}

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
              </section>

              {/* 2. Queue & Playback */}
              <section
                id="settings-server-queue"
                className="scroll-mt-4 space-y-3 rounded-2xl border border-white/10 bg-[#121212] p-5"
              >
                <div className="flex items-center gap-2 border-b border-white/8 pb-3">
                  <Play className="h-4 w-4 text-zinc-400" />
                  <h3 className="text-sm font-semibold text-white">
                    {t("server.section.queue")}
                  </h3>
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

                <div className="space-y-3 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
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

                  <div className="space-y-1.5 border-t border-white/8 pt-3">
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

                {/* Vote Controls */}
                <div className="space-y-3 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-2.5">
                      <SkipForward className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-white">
                          {t("server.voteControls.title")}
                        </p>
                        <p className="text-xs text-zinc-400">
                          {t("server.voteControls.desc")}
                        </p>
                      </div>
                    </div>
                    <ThemeSwitch
                      checked={voteSkipEnabled}
                      onChange={(next) => {
                        setVoteSkipEnabled(next);
                        commitServerPatch({ voteSkipEnabled: next });
                      }}
                      label={t("server.voteControls.title")}
                    />
                  </div>
                  <div
                    className={`space-y-1.5 pl-6 transition-opacity ${
                      voteSkipEnabled ? "opacity-100" : "opacity-45"
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-300">Vote Threshold</span>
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
                      ariaLabel="Vote Threshold Percentage"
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

                {/* Queue Guardrails */}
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
              </section>

              {/* 3. Voice & Presence */}
              <section
                id="settings-server-voice"
                className="scroll-mt-4 space-y-3 rounded-2xl border border-white/10 bg-[#121212] p-5"
              >
                <div className="flex items-center gap-2 border-b border-white/8 pb-3">
                  <Radio className="h-4 w-4 text-zinc-400" />
                  <h3 className="text-sm font-semibold text-white">
                    {t("server.section.voice")}
                  </h3>
                </div>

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
                      disabled={!pauseOnEmpty}
                      onChange={(next) => {
                        setIgnoreDeafenedListeners(next);
                        commitServerPatch({ ignoreDeafenedListeners: next });
                      }}
                      label="Toggle Ignore Deafened Listeners"
                    />
                  </div>
                </div>

                {/* Voice Channel Status */}
                <div className="space-y-2.5 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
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
              </section>

              {/* 4. Audio & Announcements */}
              <section
                id="settings-server-audio"
                className="scroll-mt-4 space-y-3 rounded-2xl border border-white/10 bg-[#121212] p-5"
              >
                <div className="flex items-center gap-2 border-b border-white/8 pb-3">
                  <Volume2 className="h-4 w-4 text-zinc-400" />
                  <h3 className="text-sm font-semibold text-white">
                    {t("server.section.audio")}
                  </h3>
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

                <div className="flex items-center justify-between gap-4 rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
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

                <div className="flex items-center justify-between gap-4 rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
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

                <div className="flex items-center justify-between gap-4 rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3">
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
              </section>

              {/* 5. Channels & Wrapped */}
              <section
                id="settings-server-channels"
                className="scroll-mt-4 space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5"
              >
                <div className="flex items-center gap-2 border-b border-white/8 pb-3">
                  <Hash className="h-4 w-4 text-zinc-400" />
                  <h3 className="text-sm font-semibold text-white">
                    {t("server.section.channels")}
                  </h3>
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
                    {availableTextChannels.map((ch) => (
                      <option key={ch.id} value={ch.id} className="bg-[#181818] text-white">
                        #{ch.name}
                      </option>
                    ))}
                  </select>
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
                              <Volume2 className="h-3 w-3 opacity-75" />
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

                {/* Live Synced Chat Lyrics */}
                <div className="space-y-2.5 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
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

                {/* Scheduled Monthly Server Wrapped */}
                <div className="space-y-3 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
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
                  <div
                    className={`pl-6 transition-opacity ${
                      monthlyWrappedEnabled ? "opacity-100" : "opacity-45"
                    }`}
                  >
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
                      {availableTextChannels.map((ch) => (
                        <option key={ch.id} value={ch.id} className="bg-[#181818] text-white">
                          #{ch.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </section>

              {/* 6. Access & Roles */}
              <section
                id="settings-server-access"
                className="scroll-mt-4 space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5"
              >
                <div className="flex items-center gap-2 border-b border-white/8 pb-3">
                  <Users className="h-4 w-4 text-zinc-400" />
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      {t("server.section.access")}
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Permissions cascade upward: User → DJ → Admin → Server / Bot Owner.
                    </p>
                  </div>
                </div>

                {/* Tier 1: Basic User Access */}
                <div className="space-y-2 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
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
                <div className="space-y-2 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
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
                <div className="space-y-2 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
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
                <div className="rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3 text-xs text-zinc-400">
                  <span className="font-semibold uppercase tracking-wider text-zinc-300">
                    Tier 4 · Server Owner &amp; Bot Owner
                  </span>{" "}
                  - Full access to all playback controls, Server Settings, and System diagnostics &amp; debug logs.
                </div>
              </section>

              {/* 7. Backup & Reset */}
              <section
                id="settings-server-backup"
                className="scroll-mt-4 space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5"
              >
                <div className="flex items-center gap-2 border-b border-white/8 pb-3">
                  <Download className="h-4 w-4 text-zinc-400" />
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      {t("server.section.backup")}
                    </h3>
                    <p className="text-xs text-zinc-400">{t("server.backup.desc")}</p>
                  </div>
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/8 bg-[#0b0b0b] px-4 py-3 text-xs">
                  <input
                    type="checkbox"
                    checked={serverBackupIncludeIds}
                    onChange={(e) => setServerBackupIncludeIds(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-white/20 bg-[#121212] accent-[var(--cadence-accent)]"
                  />
                  <span>
                    <span className="block font-medium text-white">
                      {t("server.backup.includeIds")}
                    </span>
                    <span className="text-zinc-400">{t("server.backup.includeIdsDesc")}</span>
                  </span>
                </label>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!settings}
                    onClick={handleExportServerSettings}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/12 disabled:opacity-45"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t("server.export.button")}
                  </button>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/12">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{t("server.import.button")}</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={(e) => void handleImportServerSettings(e)}
                      className="sr-only"
                    />
                  </label>

                  {!confirmingServerReset ? (
                    <button
                      type="button"
                      onClick={() => setConfirmingServerReset(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {t("server.reset.button")}
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
                      <span>{t("server.reset.confirm")}</span>
                      <button
                        type="button"
                        onClick={handleResetServerSettingsConfirmed}
                        className="rounded-lg bg-rose-500 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-rose-600"
                      >
                        {t("server.reset.button")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingServerReset(false)}
                        className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:bg-white/12"
                      >
                        {t("common.cancel")}
                      </button>
                    </div>
                  )}
                </div>

                {serverBackupStatus && (
                  <div
                    role="status"
                    className={`rounded-xl border px-3.5 py-2 text-xs ${
                      serverBackupStatus.type === "success"
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                        : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                    }`}
                  >
                    {serverBackupStatus.message}
                  </div>
                )}
              </section>
            </div>
          )}
        </>
      )}

      {/* SYSTEM & DEBUG TAB */}
      {tab === "system" && canAccessSystemSettings && (
        <div className="space-y-6">
          <div className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">System &amp; Dependencies</h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Inspect runtime versions, Lavalink plugins, backups, package dependencies, and server debug logs.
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
                    const summary = sysInfo?.logSummary;
                    const summaryLine = summary
                      ? `(${summary.total} buffered: ${summary.error} error, ${summary.warn} warn, ${summary.info} info, ${summary.log} log)`
                      : `(${sysLogs.length} captured)`;
                    const bundle = [
                      `# Cadence Debug Report`,
                      `# Generated: ${new Date().toISOString()}`,
                      ``,
                      `## System Info`,
                      sysInfo ? JSON.stringify(sysInfo, null, 2) : "",
                      ``,
                      `## Active Players (${sysInfo?.activePlayers?.length ?? 0})`,
                      sysInfo?.activePlayers && sysInfo.activePlayers.length > 0
                        ? JSON.stringify(sysInfo.activePlayers, null, 2)
                        : "[] (no active voice players)",
                      ``,
                      `## Recent Server Logs ${summaryLine}`,
                      sysText || "(no logs captured yet)",
                    ]
                      .filter((line) => line !== undefined)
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

            {sysInfo && (
              <nav
                aria-label="System settings sections"
                className="flex flex-wrap gap-1.5 border-t border-white/8 pt-3"
              >
                {(
                  [
                    { id: "settings-system-status", label: t("system.nav.status") },
                    { id: "settings-system-domain", label: t("system.nav.domain") },
                    { id: "settings-system-audio", label: t("system.nav.audio") },
                    { id: "settings-system-backup", label: t("system.nav.backup") },
                    { id: "settings-system-logs", label: t("system.nav.logs") },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => scrollToSection(item.id)}
                    className="rounded-full border border-white/12 bg-white/[0.04] px-3 py-1 text-xs font-medium text-zinc-300 transition hover:border-white/25 hover:bg-white/10 hover:text-white"
                  >
                    {item.label}
                  </button>
                ))}
              </nav>
            )}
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
                {/* 1. Status & Runtime */}
                <section id="settings-system-status" className="scroll-mt-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">
                      {t("system.section.status")}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                          sysInfo.discordActivityEnabled
                            ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                            : "border-white/10 bg-white/[0.04] text-zinc-400"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            sysInfo.discordActivityEnabled ? "bg-emerald-400" : "bg-zinc-500"
                          }`}
                        />
                        {t("system.badge.discordActivity")}:{" "}
                        {sysInfo.discordActivityEnabled ? "Enabled" : "Disabled"}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-zinc-200">
                        {t("system.badge.multiBotWorkers")}:{" "}
                        <strong className="font-mono text-white">
                          {sysInfo.multiBotCount ?? 0}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <section className="space-y-3 rounded-2xl border border-white/10 bg-[#121212] p-5">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-white">Runtime</h4>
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
                        <h4 className="text-sm font-semibold text-white">Audio Engine (Lavalink)</h4>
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
                </section>

                {/* 2. Domain & Security */}
                <section id="settings-system-domain" className="scroll-mt-4 space-y-4">
                  <h3 className="text-sm font-semibold text-white">
                    {t("system.section.domain")}
                  </h3>

                  <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Globe className="h-4 w-4 text-zinc-400" />
                        <div>
                          <h4 className="text-sm font-semibold text-white">
                            Public Domain &amp; Dashboard URL
                          </h4>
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

                  {/* Server Invite Restriction (Bot Owner Only) */}
                  <section className="space-y-3 rounded-2xl border border-white/10 bg-[#121212] p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-2.5">
                        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-semibold text-white">
                              Bot Owner-Only Server Invites
                            </h4>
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
                </section>

                {/* 3. Audio & Runtime Tuning */}
                <section id="settings-system-audio" className="scroll-mt-4 space-y-4">
                  <h3 className="text-sm font-semibold text-white">
                    {t("system.section.audio")}
                  </h3>

                  {/* Stuck-Track Recovery Timeout */}
                  <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-semibold text-white">
                          {t("system.timeout.title")}
                        </h4>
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
                    const tzOptions = getTimezoneOptions(systemTimezone);
                    return (
                      <section className="space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-start gap-2.5">
                            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                            <div>
                              <h4 className="text-sm font-semibold text-white">
                                System Timezone &amp; Live Clock
                              </h4>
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
                </section>

                {/* 4. Full Install Backup & Migration */}
                <section
                  id="settings-system-backup"
                  className="scroll-mt-4 space-y-4 rounded-2xl border border-white/10 bg-[#121212] p-5"
                >
                  <div className="border-b border-white/8 pb-3">
                    <h3 className="text-sm font-semibold text-white">
                      {t("system.section.backup")}
                    </h3>
                    <p className="mt-0.5 text-xs text-zinc-400">{t("system.backup.desc")}</p>
                  </div>

                  {/* Export sub-card */}
                  <div className="space-y-3 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                      {t("system.backup.exportButton")}
                    </h4>

                    <div className="space-y-2 text-xs">
                      <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
                        <input
                          type="checkbox"
                          checked={sysExportIncludeHistory}
                          onChange={(e) => setSysExportIncludeHistory(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-white/20 bg-[#121212] accent-[var(--cadence-accent)]"
                        />
                        <span>{t("system.backup.includeHistory")}</span>
                      </label>

                      {isBotOwner && (
                        <label className="flex cursor-pointer items-center gap-2 text-amber-200">
                          <input
                            type="checkbox"
                            checked={sysExportIncludeCredentials}
                            onChange={(e) => setSysExportIncludeCredentials(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-white/20 bg-[#121212] accent-[var(--cadence-accent)]"
                          />
                          <span>{t("system.backup.includeCredentials")}</span>
                        </label>
                      )}
                    </div>

                    {isBotOwner && sysExportIncludeCredentials && (
                      <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span>{t("system.backup.includeCredentialsWarn")}</span>
                      </div>
                    )}

                    {sysExportError && (
                      <div
                        role="alert"
                        className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
                      >
                        {sysExportError}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={sysExporting}
                      onClick={() => void handleExportFullBackup()}
                      style={{
                        backgroundColor: "var(--cadence-accent)",
                        color: "var(--cadence-accent-fg)",
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm transition hover:brightness-110 disabled:opacity-50"
                    >
                      {sysExporting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {t("system.backup.exportButton")}
                    </button>
                  </div>

                  {/* Import sub-card */}
                  <div className="space-y-3 rounded-xl border border-white/8 bg-[#0b0b0b] p-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                      {t("system.backup.importButton")}
                    </h4>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/12">
                        <Upload className="h-3.5 w-3.5" />
                        <span>Choose Backup JSON</span>
                        <input
                          type="file"
                          accept=".json,application/json"
                          onChange={(e) => void handleSelectSystemBackupFile(e)}
                          className="sr-only"
                        />
                      </label>
                      {sysImportFileName && (
                        <span className="truncate font-mono text-[11px] text-zinc-300">
                          {sysImportFileName}
                        </span>
                      )}
                    </div>

                    {sysImportError && (
                      <div
                        role="alert"
                        className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
                      >
                        {sysImportError}
                      </div>
                    )}

                    {sysImportSummary && (
                      <div className="space-y-3 rounded-lg border border-white/10 bg-[#121212] p-3.5 text-xs">
                        <p className="text-zinc-200">
                          {t("system.backup.summary", {
                            guilds: sysImportSummary.guildSettings,
                            playlists: sysImportSummary.playlists,
                            community: sysImportSummary.guildPlaylists,
                            pins: sysImportSummary.pinnedTracks,
                            prefs: sysImportSummary.userPreferences,
                            history: sysImportSummary.playHistory,
                          })}
                        </p>

                        <div className="flex flex-wrap gap-2 text-[11px]">
                          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-zinc-300">
                            App Config: {sysImportSummary.hasAppConfig ? "Yes" : "No"}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 ${
                              sysImportSummary.hasCredentials
                                ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                                : "border-white/10 bg-white/[0.04] text-zinc-400"
                            }`}
                          >
                            Credentials: {sysImportSummary.hasCredentials ? "Included" : "No"}
                          </span>
                        </div>

                        <div className="space-y-2 border-t border-white/8 pt-2.5">
                          <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
                            <input
                              type="radio"
                              name="system-backup-import-mode"
                              checked={sysImportMode === "merge"}
                              onChange={() => setSysImportMode("merge")}
                              className="h-3.5 w-3.5 accent-[var(--cadence-accent)]"
                            />
                            <span>{t("system.backup.modeMerge")}</span>
                          </label>
                          <label className="flex cursor-pointer items-center gap-2 text-rose-200">
                            <input
                              type="radio"
                              name="system-backup-import-mode"
                              checked={sysImportMode === "replace"}
                              onChange={() => setSysImportMode("replace")}
                              className="h-3.5 w-3.5 accent-[var(--cadence-accent)]"
                            />
                            <span>{t("system.backup.modeReplace")}</span>
                          </label>
                        </div>

                        <div className="space-y-2 border-t border-white/8 pt-2.5">
                          {sysImportSummary.playHistory > 0 && (
                            <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
                              <input
                                type="checkbox"
                                checked={sysImportIncludeHistory}
                                onChange={(e) => setSysImportIncludeHistory(e.target.checked)}
                                className="h-3.5 w-3.5 rounded border-white/20 bg-[#0b0b0b] accent-[var(--cadence-accent)]"
                              />
                              <span>{t("system.backup.includeHistory")}</span>
                            </label>
                          )}
                          {isBotOwner && sysImportSummary.hasCredentials && (
                            <label className="flex cursor-pointer items-center gap-2 text-amber-200">
                              <input
                                type="checkbox"
                                checked={sysImportIncludeCredentials}
                                onChange={(e) => setSysImportIncludeCredentials(e.target.checked)}
                                className="h-3.5 w-3.5 rounded border-white/20 bg-[#0b0b0b] accent-[var(--cadence-accent)]"
                              />
                              <span>{t("system.backup.includeCredentials")}</span>
                            </label>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={sysImporting}
                          onClick={() => void handleImportFullBackup()}
                          style={{
                            backgroundColor: "var(--cadence-accent)",
                            color: "var(--cadence-accent-fg)",
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm transition hover:brightness-110 disabled:opacity-50"
                        >
                          {sysImporting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Upload className="h-3.5 w-3.5" />
                          )}
                          {sysImporting ? "Importing..." : t("system.backup.importButton")}
                        </button>
                      </div>
                    )}

                    {sysImportResult && (
                      <div
                        role="status"
                        className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
                      >
                        Imported ({sysImportResult.mode}):{" "}
                        {sysImportResult.imported.guildSettings} servers,{" "}
                        {sysImportResult.imported.playlists} playlists,{" "}
                        {sysImportResult.imported.guildPlaylists} community playlists,{" "}
                        {sysImportResult.imported.pinnedTracks} pinned tracks,{" "}
                        {sysImportResult.imported.userPreferences} profiles,{" "}
                        {sysImportResult.imported.playHistory} history entries.
                      </div>
                    )}
                  </div>
                </section>

                {/* 5. Diagnostics & Logs */}
                <section id="settings-system-logs" className="scroll-mt-4 space-y-4">
                  <h3 className="text-sm font-semibold text-white">
                    {t("system.section.logs")}
                  </h3>

                  <section className="rounded-2xl border border-white/10 bg-[#121212]">
                    <details className="group">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl p-5 text-sm font-semibold text-white marker:content-none hover:bg-white/[0.02]">
                        <span>{t("system.dependencies.toggle")}</span>
                        <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400 transition-transform group-open:rotate-180" />
                      </summary>
                      <div className="grid gap-4 border-t border-white/8 px-5 pb-5 pt-4 sm:grid-cols-2">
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
                    </details>
                  </section>

                  {/* Live Voice & Player Diagnostics */}
                  <section className="space-y-3 rounded-2xl border border-white/10 bg-[#121212] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Activity className="h-4 w-4 text-zinc-400" />
                        <h4 className="text-sm font-semibold text-white">
                          Live Voice &amp; Player Diagnostics ({sysInfo.activePlayers?.length ?? 0} active)
                        </h4>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {sysInfo.bot && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-zinc-300 tabular-nums">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                sysInfo.bot.ready ? "bg-emerald-400" : "bg-rose-400"
                              }`}
                            />
                            Gateway: {sysInfo.bot.ready ? "Ready" : "Offline"}
                            {sysInfo.bot.wsPingMs !== null ? ` (${sysInfo.bot.wsPingMs}ms)` : ""}
                            {" · "}
                            {sysInfo.bot.guildCount} {sysInfo.bot.guildCount === 1 ? "server" : "servers"}
                          </span>
                        )}
                        {sysInfo.lavalink.stats && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-zinc-300 tabular-nums">
                            Lavalink: {sysInfo.lavalink.stats.playingPlayers}/
                            {sysInfo.lavalink.stats.players} playing ·{" "}
                            {Math.round(sysInfo.lavalink.stats.cpuLoad * 100)}% CPU ·{" "}
                            {sysInfo.lavalink.stats.memoryUsedMb}/
                            {sysInfo.lavalink.stats.memoryReservableMb} MB
                            {typeof sysInfo.lavalink.stats.frameDeficit === "number" &&
                            sysInfo.lavalink.stats.frameDeficit > 0
                              ? ` · ${sysInfo.lavalink.stats.frameDeficit} deficit`
                              : ""}
                          </span>
                        )}
                      </div>
                    </div>

                    {!sysInfo.activePlayers || sysInfo.activePlayers.length === 0 ? (
                      <p className="rounded-xl border border-white/8 bg-[#0b0b0b] px-3.5 py-3 text-xs text-zinc-400">
                        No active voice players right now. Start playback in a voice channel to inspect live player state, listener counts, and empty-VC auto-pause status.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {sysInfo.activePlayers.map((p) => {
                          const vcMismatch =
                            p.playerVoiceChannelId &&
                            p.botMemberVoiceChannelId &&
                            p.playerVoiceChannelId !== p.botMemberVoiceChannelId;
                          const formatPos = (ms: number) => {
                            const totalSec = Math.max(0, Math.floor(ms / 1000));
                            const mins = Math.floor(totalSec / 60);
                            const secs = totalSec % 60;
                            return `${mins}:${String(secs).padStart(2, "0")}`;
                          };
                          return (
                            <div
                              key={p.guildId}
                              className="space-y-2 rounded-xl border border-white/10 bg-[#0b0b0b] p-3.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="font-semibold text-white">{p.guildName}</span>
                                  <span className="ml-2 font-mono text-[11px] text-zinc-500">
                                    {p.voiceChannelName ? `#${p.voiceChannelName}` : p.botMemberVoiceChannelId ?? p.playerVoiceChannelId ?? "No VC"}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                  {p.autoPausedEmptyVc ? (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 font-medium text-amber-200">
                                      <Pause className="h-3 w-3" />
                                      Auto-Paused (Empty VC)
                                    </span>
                                  ) : p.paused ? (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-zinc-500/35 bg-white/10 px-2 py-0.5 font-medium text-zinc-200">
                                      <Pause className="h-3 w-3" />
                                      Paused
                                    </span>
                                  ) : p.playing ? (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-200">
                                      <Play className="h-3 w-3" />
                                      Playing
                                    </span>
                                  ) : (
                                    <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-zinc-400">
                                      Idle
                                    </span>
                                  )}
                                  {p.holdingPausedTrack && (
                                    <span className="rounded-full border border-sky-500/35 bg-sky-500/15 px-2 py-0.5 font-medium text-sky-200">
                                      Track Held
                                    </span>
                                  )}
                                  {p.hasEmptyVcTimer && (
                                    <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-amber-300">
                                      Pause Countdown
                                    </span>
                                  )}
                                  {vcMismatch && (
                                    <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 font-medium text-rose-200">
                                      VC ID Mismatch
                                    </span>
                                  )}
                                </div>
                              </div>

                              {p.currentTrack && (
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-300">
                                  <span className="min-w-0 truncate">
                                    <span className="text-zinc-500">Track:</span>{" "}
                                    <strong className="font-medium text-zinc-100">
                                      {p.currentTrack.title}
                                    </strong>{" "}
                                    <span className="text-zinc-400">({p.currentTrack.sourceName})</span>
                                  </span>
                                  <span className="shrink-0 font-mono text-zinc-400 tabular-nums">
                                    {p.currentTrack.isStream
                                      ? "LIVE"
                                      : `${formatPos(p.currentTrack.positionMs)} / ${formatPos(p.currentTrack.durationMs)}`}
                                    {" · "}Q: {p.manualQueueLength}+{p.autoplayQueueLength}auto · Vol:{" "}
                                    {p.volume}%
                                  </span>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/[0.06] pt-2 text-[11px] text-zinc-400 tabular-nums">
                                <span>
                                  Listeners:{" "}
                                  <strong className="text-zinc-200">
                                    {p.listeners.eligibleHumans} eligible
                                  </strong>{" "}
                                  ({p.listeners.humans} humans, {p.listeners.deafenedHumans} deafened,{" "}
                                  {p.listeners.bots} bots)
                                </span>
                                <span>
                                  Empty-VC Pause:{" "}
                                  <strong className="text-zinc-200">
                                    {p.settings.pauseOnEmpty
                                      ? `ON (${p.settings.pauseOnEmptySeconds}s)`
                                      : "OFF"}
                                  </strong>
                                </span>
                                <span>
                                  Ignore Deafened:{" "}
                                  <strong className="text-zinc-200">
                                    {p.settings.ignoreDeafenedListeners ? "ON" : "OFF"}
                                  </strong>
                                </span>
                                <span>
                                  24/7:{" "}
                                  <strong className="text-zinc-200">
                                    {p.settings.stay247 ? "ON" : "OFF"}
                                  </strong>
                                </span>
                                <span>
                                  Autoplay:{" "}
                                  <strong className="text-zinc-200">
                                    {p.autoplay ? "ON" : "OFF"}
                                  </strong>
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  <section className="space-y-3 rounded-2xl border border-white/10 bg-[#121212] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-semibold text-white">
                          Recent Server Logs ({filteredSysLogs.length} shown / {sysInfo.logCount} buffered)
                        </h4>
                        <p className="text-[11px] text-zinc-500">
                          Secrets, tokens, webhooks, emails, and external IPs are redacted automatically.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setLogLivePolling((prev) => !prev)}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                            logLivePolling
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                              : "border-white/15 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              logLivePolling ? "animate-pulse bg-emerald-400" : "bg-zinc-500"
                            }`}
                          />
                          Live (3s)
                        </button>
                        <button
                          type="button"
                          disabled={filteredSysLogs.length === 0}
                          onClick={async () => {
                            const text = filteredSysLogs
                              .map(
                                (entry) =>
                                  `[${new Date(entry.ts).toISOString()}] [${entry.level.toUpperCase()}] ${entry.message}`
                              )
                              .join("\n");
                            try {
                              await navigator.clipboard.writeText(text);
                              setCopiedFilteredLogs(true);
                              setTimeout(() => setCopiedFilteredLogs(false), 2000);
                            } catch {
                              // Ignore clipboard denial
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-white/10 disabled:opacity-45"
                        >
                          {copiedFilteredLogs ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copy shown
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={clearingLogs || sysInfo.logCount === 0}
                          onClick={() => void handleClearSystemLogs()}
                          className="inline-flex items-center gap-1 rounded-full border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-45"
                        >
                          <Trash2 className="h-3 w-3" />
                          {clearingLogs ? "Clearing..." : "Clear"}
                        </button>
                      </div>
                    </div>

                    {/* Filter controls */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5">
                          {(
                            [
                              { id: "all", label: `All (${logCounts.total})` },
                              { id: "error", label: `Errors (${logCounts.error})` },
                              { id: "warn", label: `Warnings (${logCounts.warn})` },
                              { id: "info", label: `Info (${logCounts.info})` },
                            ] as const
                          ).map((item) => {
                            const active = logLevelFilter === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => setLogLevelFilter(item.id)}
                                style={
                                  active
                                    ? {
                                        backgroundColor: "var(--cadence-accent)",
                                        color: "var(--cadence-accent-fg)",
                                      }
                                    : undefined
                                }
                                className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium transition tabular-nums ${
                                  active
                                    ? "shadow-sm"
                                    : "border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
                                }`}
                              >
                                {item.label}
                              </button>
                            );
                          })}
                        </div>

                        <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5">
                          {(["all", "Music", "Voice", "Lavalink", "Bot", "WS"] as const).map(
                            (cat) => {
                              const active = logCategoryFilter === cat;
                              return (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => setLogCategoryFilter(cat)}
                                  className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                                    active
                                      ? "border-white/30 bg-white/15 text-white"
                                      : "border-white/10 bg-[#0b0b0b] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
                                  }`}
                                >
                                  {cat === "all" ? "All sources" : `[${cat}]`}
                                </button>
                              );
                            }
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative flex min-w-0 flex-1 items-center">
                          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-zinc-500" />
                          <input
                            type="text"
                            value={logSearch}
                            onChange={(e) => setLogSearch(e.target.value)}
                            placeholder="Filter logs by keyword, guild ID, or track..."
                            className="w-full min-w-0 rounded-xl border border-white/10 bg-[#0b0b0b] py-1.5 pl-8 pr-8 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-white/25 focus:outline-none"
                          />
                          {logSearch && (
                            <button
                              type="button"
                              onClick={() => setLogSearch("")}
                              aria-label="Clear log filter"
                              className="absolute right-2 rounded-full p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setLogNewestFirst((prev) => !prev)}
                          className="shrink-0 rounded-xl border border-white/10 bg-[#0b0b0b] px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-white/[0.06]"
                        >
                          {logNewestFirst ? "Newest first" : "Oldest first"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setLogWrapLines((prev) => !prev)}
                          className="shrink-0 rounded-xl border border-white/10 bg-[#0b0b0b] px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-white/[0.06]"
                        >
                          {logWrapLines ? "Wrap: On" : "Wrap: Off"}
                        </button>
                      </div>
                    </div>

                    <div className="max-h-[28rem] overflow-auto rounded-xl border border-white/10 bg-[#080808] p-3 font-mono text-[11px] leading-relaxed">
                      {filteredSysLogs.length === 0 ? (
                        <p className="py-4 text-center text-zinc-500">
                          {sysLogs.length === 0
                            ? "No log lines captured yet."
                            : "No logs match the current filters."}
                        </p>
                      ) : (
                        filteredSysLogs.map((entry, idx) => {
                          const dt = new Date(entry.ts);
                          const timeStr = `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}:${String(dt.getSeconds()).padStart(2, "0")}.${String(dt.getMilliseconds()).padStart(3, "0")}`;
                          const tagMatch = entry.message.match(/^(\[[A-Za-z0-9_-]+\])\s*(.*)$/s);
                          const tag = tagMatch ? tagMatch[1] : null;
                          const body = tagMatch ? tagMatch[2] : entry.message;
                          const tagClass =
                            tag === "[Music]"
                              ? "text-sky-300"
                              : tag === "[Voice]"
                                ? "text-emerald-300"
                                : tag === "[Lavalink]"
                                  ? "text-violet-300"
                                  : tag === "[Bot]"
                                    ? "text-indigo-300"
                                    : tag === "[WS]"
                                      ? "text-amber-200"
                                      : "text-zinc-400";
                          return (
                            <div
                              key={`${entry.ts}-${idx}`}
                              className={`flex gap-2 border-b border-white/[0.04] py-1 last:border-b-0 ${
                                entry.level === "error"
                                  ? "bg-rose-500/[0.04]"
                                  : entry.level === "warn"
                                    ? "bg-amber-500/[0.03]"
                                    : ""
                              }`}
                            >
                              <span
                                title={dt.toISOString()}
                                className="shrink-0 text-zinc-600 tabular-nums"
                              >
                                {timeStr}
                              </span>
                              <span
                                className={`w-12 shrink-0 uppercase ${
                                  entry.level === "error"
                                    ? "font-semibold text-rose-400"
                                    : entry.level === "warn"
                                      ? "font-semibold text-amber-300"
                                      : "text-zinc-400"
                                }`}
                              >
                                [{entry.level}]
                              </span>
                              <span
                                className={`min-w-0 text-zinc-200 ${
                                  logWrapLines
                                    ? "whitespace-pre-wrap break-words"
                                    : "whitespace-pre"
                                }`}
                              >
                                {tag && <span className={`mr-1.5 font-semibold ${tagClass}`}>{tag}</span>}
                                {body}
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </section>
                </section>
              </>
            )
          )}
        </div>
      )}
    </div>
  );
}
