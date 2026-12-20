import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  Disc3,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogIn,
  Radio,
  RefreshCw,
  Rocket,
  Server,
  ShieldCheck,
  Sparkles,
  Upload,
} from "lucide-react";
import { summarizeBackupBundle, validateBackupBundle } from "@shared/backup";
import type {
  AppMetaDTO,
  BackupImportResultDTO,
  BackupImportSummaryDTO,
  CadenceBackupBundleDTO,
  SearchSource,
  SetupStatusDTO,
  TokenTestResultDTO,
  UserPreferencesDTO,
} from "@shared/types";
import { useI18n } from "../i18n";
import {
  BACKGROUND_MODES,
  THEME_ACCENTS,
  applyThemePreferences,
  loadCachedPreferences,
  saveCachedPreferences,
} from "../utils/theme";
import { CadenceBanner } from "./CadenceBrand";

interface Props {
  onComplete: () => Promise<void>;
}

type Step = 1 | 2 | 3 | 4;

const STEP_LABELS: { step: Step; title: string }[] = [
  { step: 1, title: "Welcome" },
  { step: 2, title: "Discord App" },
  { step: 3, title: "Preferences" },
  { step: 4, title: "Launch" },
];

const SEARCH_PLATFORM_OPTIONS: {
  id: SearchSource;
  name: string;
  description: string;
}[] = [
  {
    id: "ytmsearch",
    name: "YouTube Music",
    description: "Best default for clean songs & album matches.",
  },
  {
    id: "ytsearch",
    name: "YouTube",
    description: "Broadest coverage for music videos, remixes & mixes.",
  },
  {
    id: "spsearch",
    name: "Spotify",
    description: "Search Spotify catalog directly (auto-resolves audio).",
  },
  {
    id: "dzsearch",
    name: "Deezer",
    description: "Fast metadata search via Deezer + ISRC playback.",
  },
  {
    id: "scsearch",
    name: "SoundCloud",
    description: "Great for indie tracks, DJ sets & remixes.",
  },
];

const SUPPORTED_BADGES = [
  "YouTube & YT Music",
  "Spotify & Deezer",
  "SoundCloud",
  "Audio Pre-Caching",
  "Synced Lyrics",
  "Community & Wrapped",
  "4-Tier RBAC",
  "6 Languages",
  "WCAG 2.2 Accessible",
];

const OPTIONAL_ENV_SNIPPET = `# Optional: add to .env and restart Lavalink for custom API keys
SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
SPOTIFY_PREFER_PARTNER_API=true
SPOTIFY_SP_DC=
SPOTIFY_TOKEN_ENDPOINT=
DEEZER_ENABLED=false
DEEZER_ARL=
DEEZER_MASTER_KEY=
APPLE_MUSIC_ENABLED=false
APPLE_MUSIC_TOKEN=
OWNER_USER_ID=`;

export function OnboardingWizard({ onComplete }: Props) {
  const { t } = useI18n();
  const [step, setStep] = useState<Step>(1);
  const [statusLoading, setStatusLoading] = useState(true);
  const [setupStatus, setSetupStatus] = useState<SetupStatusDTO | null>(null);

  const [setupToken, setSetupToken] = useState("");
  const [discordToken, setDiscordToken] = useState("");
  const [showBotToken, setShowBotToken] = useState(false);
  const [discordClientId, setDiscordClientId] = useState("");
  const [discordClientSecret, setDiscordClientSecret] = useState("");
  const [showClientSecret, setShowClientSecret] = useState(false);
  const [dashboardUrl, setDashboardUrl] = useState(() => window.location.origin);
  const [botPrefix, setBotPrefix] = useState("?");
  const [defaultSearchSource, setDefaultSearchSource] =
    useState<SearchSource>("ytmsearch");

  const [verifyingToken, setVerifyingToken] = useState(false);
  const [tokenResult, setTokenResult] = useState<TokenTestResultDTO | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);

  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [touchedClientId, setTouchedClientId] = useState(false);
  const [touchedDashboardUrl, setTouchedDashboardUrl] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [completedMeta, setCompletedMeta] = useState<AppMetaDTO | null>(null);
  const [migrationBundle, setMigrationBundle] = useState<CadenceBackupBundleDTO | null>(null);
  const [migrationSummary, setMigrationSummary] = useState<BackupImportSummaryDTO | null>(null);
  const [migrationFileName, setMigrationFileName] = useState("");
  const [migrationIncludeHistory, setMigrationIncludeHistory] = useState(true);
  const [migrationIncludeCredentials, setMigrationIncludeCredentials] = useState(false);
  const [migrationError, setMigrationError] = useState<string | null>(null);
  const [migrationImporting, setMigrationImporting] = useState(false);
  const [migrationResult, setMigrationResult] = useState<BackupImportResultDTO | null>(null);
  const [themePrefs, setThemePrefs] = useState<UserPreferencesDTO>(() =>
    loadCachedPreferences()
  );

  const updateThemePrefs = (patch: Partial<UserPreferencesDTO>) => {
    setThemePrefs((prev) => {
      const next = { ...prev, ...patch };
      saveCachedPreferences(next);
      applyThemePreferences(next);
      return next;
    });
  };

  const fetchSetupStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await fetch("/api/setup/status");
      if (res.ok) {
        const data = (await res.json()) as SetupStatusDTO;
        setSetupStatus(data);
        setBotPrefix((prev) => prev || data.defaults.botPrefix);
        setDefaultSearchSource(data.defaults.defaultSearchSource);
        if (!data.needsSetup) {
          await onComplete();
        }
      }
    } catch {
      // Ignore transient probe errors
    } finally {
      setStatusLoading(false);
    }
  }, [onComplete]);

  useEffect(() => {
    void fetchSetupStatus();
  }, [fetchSetupStatus]);

  const trimmedDashboardUrl = dashboardUrl.trim().replace(/\/+$/, "");
  const normalizedDashboardUrl = trimmedDashboardUrl || window.location.origin;
  const redirectUrl = `${normalizedDashboardUrl}/api/auth/callback`;

  const clientIdValid = /^\d{15,22}$/.test(discordClientId.trim());
  const clientIdInvalid = touchedClientId && !clientIdValid;
  const dashboardUrlValid = /^https?:\/\/\S+$/i.test(trimmedDashboardUrl);
  const dashboardUrlInvalid = touchedDashboardUrl && !dashboardUrlValid;

  const handleCopyRedirect = async () => {
    try {
      await navigator.clipboard.writeText(redirectUrl);
      setCopiedRedirect(true);
      setTimeout(() => setCopiedRedirect(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(OPTIONAL_ENV_SNIPPET);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleVerifyToken = async () => {
    setTokenError(null);
    setTokenResult(null);
    setErrorMsg(null);
    if (!discordToken.trim()) {
      setTokenError("Paste your Discord Bot Token first.");
      return;
    }

    setVerifyingToken(true);
    try {
      const res = await fetch("/api/setup/test-token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(setupToken.trim() ? { "x-setup-token": setupToken.trim() } : {}),
        },
        body: JSON.stringify({
          discordToken: discordToken.trim(),
          setupToken: setupToken.trim() || undefined,
        }),
      });
      const data = (await res.json()) as TokenTestResultDTO & { error?: string };
      if (!res.ok) {
        setTokenError(data.error || "Could not verify bot token.");
        return;
      }
      setTokenResult(data);
      setDiscordClientId(data.clientId);
    } catch {
      setTokenError("Network error while verifying token.");
    } finally {
      setVerifyingToken(false);
    }
  };

  const handleCompleteSetup = async () => {
    setErrorMsg(null);
    setSaving(true);
    try {
      const res = await fetch("/api/setup/complete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(setupToken.trim() ? { "x-setup-token": setupToken.trim() } : {}),
        },
        body: JSON.stringify({
          setupToken: setupToken.trim() || undefined,
          discordToken: discordToken.trim(),
          discordClientId: discordClientId.trim(),
          discordClientSecret: discordClientSecret.trim(),
          dashboardUrl: normalizedDashboardUrl,
          botPrefix: botPrefix.trim() || "?",
          defaultSearchSource,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        meta?: AppMetaDTO;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || "Failed to finish setup.");
        return;
      }

      setCompletedMeta(data.meta ?? null);
      setStep(4);
    } catch {
      setErrorMsg("Network error while launching Cadence.");
    } finally {
      setSaving(false);
    }
  };

  const handleMigrationFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setMigrationError(null);
    setMigrationResult(null);
    setMigrationBundle(null);
    setMigrationSummary(null);
    setMigrationFileName(file.name);
    setMigrationIncludeCredentials(false);
    setMigrationIncludeHistory(true);

    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setMigrationError("Selected file is not valid JSON.");
        return;
      }
      const validated = validateBackupBundle(parsed);
      if (!validated.ok) {
        setMigrationError(validated.error);
        return;
      }
      const summary = summarizeBackupBundle(validated.bundle);
      setMigrationBundle(validated.bundle);
      setMigrationSummary(summary);
      setMigrationIncludeHistory(summary.playHistory > 0);
      setMigrationIncludeCredentials(false);
    } catch {
      setMigrationError("Failed to read backup file.");
    }
  };

  const handleImportMigrationBackup = async () => {
    if (!migrationBundle || !migrationSummary) return;
    if (setupStatus?.setupTokenRequired && !setupToken.trim()) {
      setMigrationError("Enter the Setup Passcode below before importing a backup.");
      return;
    }

    setMigrationError(null);
    setMigrationImporting(true);
    const shouldIncludeHistory = migrationIncludeHistory && migrationSummary.playHistory > 0;
    const shouldIncludeCreds = migrationIncludeCredentials && migrationSummary.hasCredentials;

    try {
      const res = await fetch("/api/setup/import", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(setupToken.trim() ? { "x-setup-token": setupToken.trim() } : {}),
        },
        body: JSON.stringify({
          bundle: migrationBundle,
          setupToken: setupToken.trim() || undefined,
          includeCredentials: shouldIncludeCreds,
          includeHistory: shouldIncludeHistory,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as BackupImportResultDTO & {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setMigrationError(data.error || `Failed to import backup (HTTP ${res.status}).`);
        return;
      }
      setMigrationResult({
        mode: data.mode,
        imported: data.imported,
        prefill: data.prefill,
      });

      if (data.prefill) {
        if (typeof data.prefill.dashboardUrl === "string" && data.prefill.dashboardUrl.trim()) {
          setDashboardUrl(data.prefill.dashboardUrl.trim());
        }
        if (typeof data.prefill.botPrefix === "string" && data.prefill.botPrefix.trim()) {
          setBotPrefix(data.prefill.botPrefix.trim());
        }
        if (data.prefill.defaultSearchSource) {
          setDefaultSearchSource(data.prefill.defaultSearchSource);
        }
        if (shouldIncludeCreds) {
          if (typeof data.prefill.clientId === "string" && data.prefill.clientId.trim()) {
            setDiscordClientId(data.prefill.clientId.trim());
          }
          if (
            typeof data.prefill.clientSecret === "string" &&
            data.prefill.clientSecret.trim()
          ) {
            setDiscordClientSecret(data.prefill.clientSecret.trim());
          }
          if (typeof data.prefill.botToken === "string" && data.prefill.botToken.trim()) {
            setDiscordToken(data.prefill.botToken.trim());
            setTokenResult(null);
            setTokenError(null);
          }
        }
      }
    } catch {
      setMigrationError("Network error while importing backup.");
    } finally {
      setMigrationImporting(false);
    }
  };

  const canProceedFromStep1 =
    !setupStatus?.setupTokenRequired || setupToken.trim().length > 0;
  const canProceedFromStep2 =
    discordToken.trim().length > 0 &&
    clientIdValid &&
    discordClientSecret.trim().length > 0 &&
    dashboardUrlValid;

  return (
    <div className="ytm-ambient relative flex min-h-screen items-center justify-center overflow-y-auto px-3 py-6 sm:px-4 sm:py-10">
      <div className="relative w-full max-w-2xl rounded-2xl border border-white/10 bg-[#121212]/95 p-4 shadow-2xl backdrop-blur-xl sm:p-8">
        {/* Header & Step Progress */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/8 pb-5">
          <div>
            <CadenceBanner className="h-7" />
            <p className="mt-1 text-xs text-zinc-400">
              Guided first-time setup - no manual config editing required
            </p>
          </div>

          <nav aria-label="Setup steps" className="flex flex-wrap items-center gap-1.5">
            {STEP_LABELS.map((item) => {
              const active = step === item.step;
              const done = step > item.step;
              return (
                <div
                  key={item.step}
                  aria-current={active ? "step" : undefined}
                  style={
                    active
                      ? {
                          backgroundColor: "rgba(var(--cadence-accent-rgb), 0.18)",
                          borderColor: "var(--cadence-accent)",
                        }
                      : undefined
                  }
                  className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? "text-white"
                      : done
                        ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                        : "border-transparent bg-white/[0.04] text-zinc-500"
                  }`}
                >
                  {done ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <span>{item.step}.</span>
                  )}
                  <span className="hidden sm:inline">{item.title}</span>
                </div>
              );
            })}
          </nav>
        </div>

        {/* Step 1: Welcome & System Check */}
        {step === 1 && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!canProceedFromStep1) return;
              setErrorMsg(null);
              setStep(2);
            }}
            className="mt-6 space-y-5"
          >
            <div>
              <h2 className="text-xl font-semibold text-white">
                Welcome to Cadence
              </h2>
              <p className="mt-1 text-sm text-zinc-400">
                Let&apos;s connect your Discord bot and music deck in just a couple of minutes.
              </p>
            </div>

            <div
              aria-live="polite"
              className="space-y-2.5 rounded-xl border border-white/8 bg-[#0b0b0b]/80 p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  System Check
                </span>
                <button
                  type="button"
                  onClick={() => void fetchSetupStatus()}
                  disabled={statusLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-zinc-300 transition hover:bg-white/10 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${statusLoading ? "animate-spin" : ""}`}
                  />
                  Refresh
                </button>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3">
                <div className="flex items-start gap-2.5 rounded-xl border border-white/8 bg-white/[0.03] px-3.5 py-2.5">
                  <Database className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-white">SQLite Storage</p>
                    <p className="text-[11px] text-emerald-400">Ready (built-in)</p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5 rounded-xl border border-white/8 bg-white/[0.03] px-3.5 py-2.5">
                  <Radio
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      setupStatus?.lavalinkReachable
                        ? "text-emerald-400"
                        : "text-amber-400"
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-white">Lavalink Audio Engine</p>
                    <p
                      className={`break-words text-[11px] ${
                        setupStatus?.lavalinkReachable
                          ? "text-emerald-400"
                          : "text-amber-300"
                      }`}
                    >
                      {statusLoading
                        ? "Checking..."
                        : setupStatus?.lavalinkReachable
                          ? `Connected${setupStatus.lavalinkVersion ? ` (v${setupStatus.lavalinkVersion})` : ""}`
                          : `Offline (${setupStatus?.lavalinkHost ?? "localhost"}:${setupStatus?.lavalinkPort ?? 2333})`}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5 rounded-xl border border-white/8 bg-white/[0.03] px-3.5 py-2.5">
                  <Server className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-white">Cadence Runtime</p>
                    <p className="break-words text-[11px] text-emerald-400">
                      v{__CADENCE_VERSION__} (self-contained)
                    </p>
                  </div>
                </div>
              </div>

              {!statusLoading && setupStatus && !setupStatus.lavalinkReachable && (
                <p className="text-xs text-amber-300/90">
                  Lavalink may still be booting or not started yet. You can finish setup now and Lavalink will connect automatically once online.
                </p>
              )}
            </div>

            <details className="group rounded-xl border border-white/10 bg-[#0b0b0b]/80">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-white marker:content-none hover:bg-white/[0.03]">
                <span className="flex items-center gap-2">
                  <Upload className="h-4 w-4 text-zinc-400" />
                  {t("setup.migration.title")}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400 transition-transform group-open:rotate-180" />
              </summary>
              <div className="space-y-3 border-t border-white/8 px-4 py-3.5 text-xs">
                <p className="text-zinc-400">{t("setup.migration.desc")}</p>

                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/12">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{t("setup.migration.importButton")}</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={(e) => void handleMigrationFileSelect(e)}
                      className="sr-only"
                    />
                  </label>
                  {migrationFileName && (
                    <span className="truncate font-mono text-[11px] text-zinc-300">
                      {migrationFileName}
                    </span>
                  )}
                </div>

                {migrationError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <span>{migrationError}</span>
                  </div>
                )}

                {migrationSummary && !migrationResult && (
                  <div className="space-y-3 rounded-lg border border-white/10 bg-[#121212] p-3">
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] text-zinc-300 sm:grid-cols-3">
                      <span>Servers: <strong className="text-white">{migrationSummary.guildSettings}</strong></span>
                      <span>Playlists: <strong className="text-white">{migrationSummary.playlists}</strong></span>
                      <span>Community: <strong className="text-white">{migrationSummary.guildPlaylists}</strong></span>
                      <span>Pinned Tracks: <strong className="text-white">{migrationSummary.pinnedTracks}</strong></span>
                      <span>Preferences: <strong className="text-white">{migrationSummary.userPreferences}</strong></span>
                      <span>History: <strong className="text-white">{migrationSummary.playHistory}</strong></span>
                      <span>App Config: <strong className="text-white">{migrationSummary.hasAppConfig ? "Yes" : "No"}</strong></span>
                      <span>Credentials: <strong className={migrationSummary.hasCredentials ? "text-amber-300" : "text-zinc-400"}>{migrationSummary.hasCredentials ? "Included" : "No"}</strong></span>
                    </div>

                    <div className="space-y-2 border-t border-white/8 pt-2.5">
                      {migrationSummary.playHistory > 0 && (
                        <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-200">
                          <input
                            type="checkbox"
                            checked={migrationIncludeHistory}
                            onChange={(e) => setMigrationIncludeHistory(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-white/20 bg-[#0b0b0b] accent-[var(--cadence-accent)]"
                          />
                          <span>{t("setup.migration.includeHistory")}</span>
                        </label>
                      )}
                      {migrationSummary.hasCredentials && (
                        <label className="flex cursor-pointer items-center gap-2 text-xs text-amber-200">
                          <input
                            type="checkbox"
                            checked={migrationIncludeCredentials}
                            onChange={(e) => setMigrationIncludeCredentials(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-white/20 bg-[#0b0b0b] accent-[var(--cadence-accent)]"
                          />
                          <span>{t("setup.migration.includeCredentials")}</span>
                        </label>
                      )}
                    </div>

                    {setupStatus?.setupTokenRequired && !setupToken.trim() && (
                      <p className="text-[11px] text-amber-300">
                        Enter the Setup Passcode below before clicking Import Backup.
                      </p>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={
                          migrationImporting ||
                          Boolean(setupStatus?.setupTokenRequired && !setupToken.trim())
                        }
                        onClick={() => void handleImportMigrationBackup()}
                        style={{
                          backgroundColor: "var(--cadence-accent)",
                          color: "var(--cadence-accent-fg)",
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition hover:brightness-110 disabled:opacity-50"
                      >
                        {migrationImporting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        {migrationImporting ? "Importing..." : "Import Backup"}
                      </button>
                    </div>
                  </div>
                )}

                {migrationResult && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <span>
                      {t("setup.migration.success", {
                        guilds: migrationResult.imported.guildSettings,
                        playlists: migrationResult.imported.playlists,
                        history: migrationResult.imported.playHistory,
                      })}
                    </span>
                  </div>
                )}
              </div>
            </details>

            <div>
              <p className="text-xs font-medium text-zinc-400">
                Ready out of the box:
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SUPPORTED_BADGES.map((label) => (
                  <span
                    key={label}
                    className="rounded-lg border border-white/8 bg-white/[0.04] px-2.5 py-1 text-xs text-zinc-200"
                  >
                    {label}
                  </span>
                ))}
              </div>
            </div>

            {setupStatus?.setupTokenRequired && (
              <div className="rounded-xl border border-white/15 bg-white/[0.04] p-4">
                <label className="block space-y-1.5">
                  <span className="flex items-center gap-1.5 text-sm font-medium text-white">
                    <KeyRound className="h-4 w-4 text-zinc-300" />
                    Setup Passcode Required
                  </span>
                  <input
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={setupToken}
                    onChange={(e) => setSetupToken(e.target.value)}
                    placeholder="Enter SETUP_TOKEN from your environment"
                    className="w-full rounded-xl border border-white/15 bg-[#0b0b0b] px-3.5 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40"
                  />
                </label>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={!canProceedFromStep1}
                style={{
                  backgroundColor: "var(--cadence-accent)",
                  color: "var(--cadence-accent-fg)",
                }}
                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold shadow-lg transition hover:brightness-110 disabled:opacity-50"
              >
                Get Started
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </form>
        )}

        {/* Step 2: Connect Discord Bot */}
        {step === 2 && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              setTouchedClientId(true);
              setTouchedDashboardUrl(true);
              if (!canProceedFromStep2) return;
              setErrorMsg(null);
              setStep(3);
            }}
            className="mt-6 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-xl font-semibold text-white">
                  Connect Discord Application
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Create or open an application in the Discord Developer Portal.
                </p>
              </div>
              <a
                href="https://discord.com/developers/applications"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.1]"
              >
                Open Developer Portal
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <ol className="space-y-1.5 rounded-xl border border-white/8 bg-white/[0.02] p-3.5 text-xs text-zinc-300">
              <li>
                <strong>1. Bot Tab:</strong> Copy your <strong>Bot Token</strong> and enable{" "}
                <strong>Server Members Intent</strong> &amp; <strong>Message Content Intent</strong>.
              </li>
              <li>
                <strong>2. OAuth2 Tab:</strong> Copy your <strong>Client ID</strong> &amp;{" "}
                <strong>Client Secret</strong>.
              </li>
              <li>
                <strong>3. OAuth2 Redirects:</strong> Add the Redirect URL shown below and click{" "}
                <strong>Save Changes</strong> in Discord.
              </li>
            </ol>

            {/* Bot Token + Live Verification */}
            <div className="space-y-2">
              <label htmlFor="onboarding-bot-token" className="block text-sm font-medium text-zinc-200">
                Bot Token
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <input
                    id="onboarding-bot-token"
                    type={showBotToken ? "text" : "password"}
                    autoComplete="off"
                    spellCheck={false}
                    value={discordToken}
                    onChange={(e) => {
                      setDiscordToken(e.target.value);
                      setTokenResult(null);
                      setTokenError(null);
                    }}
                    placeholder="Paste your Discord Bot Token"
                    className="w-full rounded-xl border border-white/12 bg-[#0b0b0b] py-2.5 pl-3.5 pr-10 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowBotToken((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-zinc-400 hover:text-white"
                    aria-label={showBotToken ? "Hide bot token" : "Show bot token"}
                  >
                    {showBotToken ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  disabled={verifyingToken || !discordToken.trim()}
                  onClick={() => void handleVerifyToken()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/15 disabled:opacity-50"
                >
                  {verifyingToken ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  Verify Token
                </button>
              </div>

              <div aria-live="polite" className="space-y-2">
                {tokenError && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>{tokenError}</span>
                  </div>
                )}

                {tokenResult && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
                    <div className="flex items-center gap-3">
                      {tokenResult.botAvatarUrl ? (
                        <img
                          src={tokenResult.botAvatarUrl}
                          alt={tokenResult.botUsername}
                          className="h-10 w-10 rounded-xl border border-white/15 object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
                          <Disc3 className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white">
                          {tokenResult.botUsername}
                        </p>
                        <p className="truncate text-xs text-emerald-200/80">
                          App: {tokenResult.appName} - ID auto-filled
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium ${
                          tokenResult.membersIntentEnabled
                            ? "bg-emerald-500/20 text-emerald-200"
                            : "bg-amber-500/20 text-amber-200"
                        }`}
                      >
                        {tokenResult.membersIntentEnabled ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <AlertCircle className="h-3.5 w-3.5" />
                        )}
                        Server Members Intent:{" "}
                        {tokenResult.membersIntentEnabled ? "Enabled" : "Missing"}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium ${
                          tokenResult.messageContentIntentEnabled
                            ? "bg-emerald-500/20 text-emerald-200"
                            : "bg-amber-500/20 text-amber-200"
                        }`}
                      >
                        {tokenResult.messageContentIntentEnabled ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <AlertCircle className="h-3.5 w-3.5" />
                        )}
                        Message Content Intent:{" "}
                        {tokenResult.messageContentIntentEnabled ? "Enabled" : "Missing"}
                      </span>
                      {tokenResult.ownerUserId ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1 font-medium text-emerald-200">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Bot Owner auto-detected
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 font-medium text-zinc-200">
                          <KeyRound className="h-3.5 w-3.5 text-zinc-300" />
                          Optional: set OWNER_USER_ID in .env
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Client ID & Secret */}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5">
                <span className="text-sm font-medium text-zinc-200">Client ID</span>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{15,22}"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  value={discordClientId}
                  onChange={(e) => setDiscordClientId(e.target.value)}
                  onBlur={() => setTouchedClientId(true)}
                  aria-invalid={clientIdInvalid ? true : undefined}
                  aria-describedby={clientIdInvalid ? "onboarding-client-id-error" : undefined}
                  placeholder="Application / Client ID"
                  className="cadence-field-input w-full rounded-xl border border-white/12 bg-[#0b0b0b] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40"
                />
                {clientIdInvalid && (
                  <p id="onboarding-client-id-error" className="text-xs text-rose-300">
                    Enter a valid Discord snowflake ID (15-22 digits).
                  </p>
                )}
              </label>

              <label className="space-y-1.5">
                <span className="text-sm font-medium text-zinc-200">
                  OAuth2 Client Secret
                </span>
                <div className="relative">
                  <input
                    type={showClientSecret ? "text" : "password"}
                    autoComplete="off"
                    spellCheck={false}
                    value={discordClientSecret}
                    onChange={(e) => setDiscordClientSecret(e.target.value)}
                    placeholder="Client Secret from OAuth2 tab"
                    className="w-full rounded-xl border border-white/12 bg-[#0b0b0b] py-2.5 pl-3.5 pr-10 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowClientSecret((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-zinc-400 hover:text-white"
                    aria-label={showClientSecret ? "Hide client secret" : "Show client secret"}
                  >
                    {showClientSecret ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </label>
            </div>

            {/* Dashboard URL + Copyable Redirect URL */}
            <div className="space-y-3 rounded-xl border border-white/8 bg-[#0b0b0b]/80 p-4">
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-zinc-200">
                  Dashboard URL
                </span>
                <input
                  type="url"
                  autoComplete="url"
                  required
                  value={dashboardUrl}
                  onChange={(e) => setDashboardUrl(e.target.value)}
                  onBlur={() => setTouchedDashboardUrl(true)}
                  aria-invalid={dashboardUrlInvalid ? true : undefined}
                  aria-describedby={dashboardUrlInvalid ? "onboarding-dashboard-url-error" : undefined}
                  placeholder="http://localhost:8000"
                  className="cadence-field-input w-full rounded-xl border border-white/12 bg-[#121212] px-3.5 py-2 text-sm text-white outline-none focus:border-white/40"
                />
                {dashboardUrlInvalid && (
                  <p id="onboarding-dashboard-url-error" className="text-xs text-rose-300">
                    Enter a full URL starting with http:// or https://.
                  </p>
                )}
              </label>

              <div>
                <span className="text-xs font-medium text-zinc-400">
                  Copy this exact URL into Discord Developer Portal → OAuth2 → Redirects:
                </span>
                <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2">
                  <code className="flex-1 truncate font-mono text-xs text-zinc-100">
                    {redirectUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyRedirect()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/12 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-white/20"
                  >
                    {copiedRedirect ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-300" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <p aria-live="polite" className="sr-only">
                  {copiedRedirect ? "OAuth2 redirect URL copied to clipboard." : ""}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-zinc-200 transition hover:bg-white/[0.08]"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <button
                type="submit"
                disabled={!canProceedFromStep2}
                style={{
                  backgroundColor: "var(--cadence-accent)",
                  color: "var(--cadence-accent-fg)",
                }}
                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold shadow-lg transition hover:brightness-110 disabled:opacity-50"
              >
                Continue
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </form>
        )}

        {/* Step 3: Preferences & Launch */}
        {step === 3 && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!saving) {
                void handleCompleteSetup();
              }
            }}
            className="mt-6 space-y-5"
          >
            <div>
              <h2 className="text-xl font-semibold text-white">
                Bot &amp; Dashboard Preferences
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Choose your theme, command prefix, and music defaults - saved across sessions automatically.
              </p>
            </div>

            {/* Theme Accent & Surface Quick Picker */}
            <div className="space-y-3 rounded-xl border border-white/8 bg-[#0b0b0b]/80 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-zinc-200">
                  Theme Color &amp; Surface
                </span>
                <span className="text-[11px] text-zinc-400">Synced via browser &amp; account</span>
              </div>

              <div className="flex flex-wrap gap-2">
                {THEME_ACCENTS.map((accent) => {
                  const selected = themePrefs.themeAccent === accent.id;
                  return (
                    <button
                      key={accent.id}
                      type="button"
                      onClick={() => updateThemePrefs({ themeAccent: accent.id })}
                      title={accent.name}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${
                        selected
                          ? "border-white bg-white/12 font-medium text-white"
                          : "border-white/10 bg-[#121212] text-zinc-300 hover:border-white/25"
                      }`}
                    >
                      <span
                        style={{ backgroundColor: accent.hex }}
                        className="h-3 w-3 rounded-full ring-1 ring-white/20"
                      />
                      <span>{accent.name}</span>
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-2 sm:grid-cols-3">
                {BACKGROUND_MODES.map((mode) => {
                  const selected = themePrefs.backgroundMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => updateThemePrefs({ backgroundMode: mode.id })}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                        selected
                          ? "border-white bg-white/10 font-semibold text-white"
                          : "border-white/10 bg-[#121212] text-zinc-300 hover:border-white/25"
                      }`}
                    >
                      <span
                        style={{ backgroundColor: mode.swatch }}
                        className="h-4 w-4 shrink-0 rounded border border-white/20"
                      />
                      <span className="truncate">{mode.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-zinc-200">
                Default Text Command Prefix
              </span>
              <input
                type="text"
                maxLength={5}
                value={botPrefix}
                onChange={(e) => setBotPrefix(e.target.value)}
                placeholder="?"
                className="w-full max-w-44 rounded-xl border border-white/12 bg-[#0b0b0b] px-3.5 py-2 text-sm text-white outline-none focus:border-white/40"
              />
              <p className="text-xs text-zinc-500">
                Slash commands (<code className="font-mono">/play</code>) always work alongside prefix commands (<code className="font-mono">{botPrefix || "?"}play</code>).
              </p>
            </label>

            <div className="space-y-2">
              <span className="text-sm font-medium text-zinc-200">
                Default Search Platform
              </span>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {SEARCH_PLATFORM_OPTIONS.map((option) => {
                  const selected = defaultSearchSource === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setDefaultSearchSource(option.id)}
                      className={`rounded-xl border p-3.5 text-left transition ${
                        selected
                          ? "border-white bg-white/10"
                          : "border-white/8 bg-[#121212] hover:border-white/20"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-white">
                          {option.name}
                        </span>
                        {selected && (
                          <CheckCircle2 className="h-4 w-4 text-white" />
                        )}
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">
                        {option.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-white/8 bg-white/[0.02] p-4 text-xs text-zinc-300">
              <div className="flex items-start gap-2.5">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <p className="leading-relaxed">
                  <strong>YouTube, YT Music, Spotify</strong> (via <code className="font-mono">spotify-tokener</code>),{" "}
                  <strong>SoundCloud</strong>, and <strong>Synced LRCLIB lyrics</strong> work automatically with no extra API keys.
                  Direct <strong>Deezer</strong> streams require <code className="font-mono">DEEZER_ENABLED=true</code> +{" "}
                  <code className="font-mono">DEEZER_MASTER_KEY</code> in <code className="font-mono">.env</code>.
                </p>
              </div>

              <details className="group mt-3">
                <summary className="cursor-pointer select-none text-xs font-medium text-zinc-300 transition hover:text-white">
                  Optional custom Spotify / Deezer / Apple Music &amp; Owner keys
                </summary>
                <div className="mt-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-400">
                      Desktop users can edit Music Providers directly inside{" "}
                      <strong className="text-zinc-200">Cadence Manager</strong>.
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopySnippet()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-white/20"
                    >
                      {copiedSnippet ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-300" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy Snippet
                        </>
                      )}
                    </button>
                  </div>
                  <p aria-live="polite" className="sr-only">
                    {copiedSnippet ? "Optional environment snippet copied to clipboard." : ""}
                  </p>
                  <pre className="overflow-x-auto rounded-lg border border-white/8 bg-[#0b0b0b] p-3 font-mono text-[11px] text-zinc-300">
                    {OPTIONAL_ENV_SNIPPET}
                  </pre>
                </div>
              </details>
            </div>

            {errorMsg && (
              <div
                aria-live="polite"
                className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-zinc-200 transition hover:bg-white/[0.08] disabled:opacity-50"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <button
                type="submit"
                disabled={saving}
                style={{
                  backgroundColor: "var(--cadence-accent)",
                  color: "var(--cadence-accent-fg)",
                }}
                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold shadow-lg transition hover:brightness-110 disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Connecting to Discord...
                  </>
                ) : (
                  <>
                    <Rocket className="h-4 w-4" />
                    Save &amp; Launch Cadence
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* Step 4: Ready to Play */}
        {step === 4 && (
          <div className="mt-6 space-y-6 text-center">
            <div className="mx-auto flex flex-col items-center">
              {completedMeta?.botAvatarUrl ? (
                <img
                  src={completedMeta.botAvatarUrl}
                  alt={completedMeta.botName}
                  className="h-20 w-20 rounded-2xl border border-white/15 object-cover shadow-xl"
                />
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
                  <CheckCircle2 className="h-10 w-10" />
                </div>
              )}

              <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
                {completedMeta?.botName || "Cadence"} is Online
              </span>

              <h2 className="mt-3 text-2xl font-semibold text-white">
                Setup Complete!
              </h2>
              <p className="mt-1.5 max-w-md text-sm text-zinc-400">
                Your Discord bot, interactive player controller, and mobile-ready web deck are ready. Invite the bot to a server and sign in with Discord.
              </p>
            </div>

            <div className="mx-auto flex max-w-sm flex-col gap-2.5">
              {completedMeta?.inviteUrl && (
                <a
                  href={completedMeta.inviteUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.05] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/[0.1]"
                >
                  <ExternalLink className="h-4 w-4" />
                  Invite Bot to Discord Server
                </a>
              )}

              <a
                href="/api/auth/login"
                style={{
                  backgroundColor: "var(--cadence-accent)",
                  color: "var(--cadence-accent-fg)",
                }}
                className="inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold shadow-lg transition hover:brightness-110"
              >
                <LogIn className="h-4 w-4" />
                Sign in with Discord &amp; Open Dashboard
              </a>

              <button
                type="button"
                onClick={() => void onComplete()}
                className="mt-1 text-xs text-zinc-400 transition hover:text-zinc-200"
              >
                Continue to login screen
              </button>
            </div>
          </div>
        )}

        <div className="mt-6 border-t border-white/[0.06] pt-3 text-center font-mono text-[11px] text-zinc-500">
          Cadence v{__CADENCE_VERSION__}
        </div>
      </div>
    </div>
  );
}
