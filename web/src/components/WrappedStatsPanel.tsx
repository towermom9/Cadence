import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Clock,
  Disc3,
  Download,
  Flame,
  Loader2,
  Send,
  Sparkles,
  UserRound,
  Users,
} from "lucide-react";
import type { ListeningStatsDTO, WrappedPeriod, WrappedScope } from "@shared/types";
import { getActivityHeaders, resolveApiUrl } from "../utils/discordActivity";

interface Props {
  guildId: string | null;
  guildName?: string;
  monthlyWrappedDm: boolean;
  onToggleMonthlyWrappedDm: (enabled: boolean) => void;
  onOpenArtist: (artistName: string) => void;
  onToast?: (level: "info" | "success" | "error", message: string) => void;
}

function formatHours(ms: number): string {
  const mins = Math.round(Math.max(0, ms) / 60_000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

export function WrappedStatsPanel({
  guildId,
  guildName,
  monthlyWrappedDm,
  onToggleMonthlyWrappedDm,
  onOpenArtist,
  onToast,
}: Props) {
  const [scope, setScope] = useState<WrappedScope>("user");
  const [period, setPeriod] = useState<WrappedPeriod>("month");
  const [stats, setStats] = useState<ListeningStatsDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [sendingDm, setSendingDm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cardTick, setCardTick] = useState(() => Date.now());
  const [cardBlobUrl, setCardBlobUrl] = useState<string | null>(null);

  const fetchStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      scope,
      period,
      ...(guildId ? { guildId } : {}),
    });
    try {
      const res = await fetch(resolveApiUrl(`/api/stats?${params.toString()}`), {
        headers: getActivityHeaders(),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error || "Failed to load listening stats.");
      }
      const data = (await res.json()) as ListeningStatsDTO;
      setStats(data);
      setCardTick(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load listening stats.");
    } finally {
      setLoading(false);
    }
  }, [guildId, period, scope]);

  useEffect(() => {
    void fetchStats();
  }, [fetchStats]);

  const cardUrl = resolveApiUrl(
    `/api/stats/card.png?scope=${encodeURIComponent(scope)}&period=${encodeURIComponent(period)}${guildId ? `&guildId=${encodeURIComponent(guildId)}` : ""}&t=${cardTick}`
  );

  useEffect(() => {
    const headers = getActivityHeaders();
    if (!headers.Authorization) {
      setCardBlobUrl(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    const controller = new AbortController();

    fetch(cardUrl, { headers, signal: controller.signal })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!blob || cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setCardBlobUrl(objectUrl);
      })
      .catch(() => {
        // Fall back to direct resolved card URL on transient failure
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [cardUrl]);

  const resolvedCardSrc = cardBlobUrl ?? cardUrl;

  const handleSendDm = async () => {
    setSendingDm(true);
    try {
      const res = await fetch(resolveApiUrl("/api/stats/send-dm"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getActivityHeaders(),
        },
        body: JSON.stringify({ scope, period, guildId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error || "Could not send Wrapped DM.");
      }
      onToast?.("success", "Sent your Wrapped PNG card to your Discord DMs!");
    } catch (err) {
      onToast?.("error", err instanceof Error ? err.message : "Could not send Wrapped DM.");
    } finally {
      setSendingDm(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#121212] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-white/12 bg-black/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScope("user")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-medium transition ${
                scope === "user" ? "bg-white text-black" : "text-zinc-300 hover:text-white"
              }`}
            >
              <UserRound className="h-3.5 w-3.5" />
              Personal
            </button>
            <button
              type="button"
              disabled={!guildId}
              onClick={() => setScope("guild")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-medium transition disabled:opacity-40 ${
                scope === "guild" ? "bg-white text-black" : "text-zinc-300 hover:text-white"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              {guildName || "Server"}
            </button>
          </div>

          <div className="inline-flex rounded-full border border-white/12 bg-black/40 p-0.5 text-xs">
            {(
              [
                { id: "month", label: "This Month" },
                { id: "year", label: "This Year" },
                { id: "all", label: "All Time" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`rounded-full px-3 py-1.5 font-medium transition ${
                  period === opt.id ? "bg-white text-black" : "text-zinc-300 hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleMonthlyWrappedDm(!monthlyWrappedDm)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
              monthlyWrappedDm
                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                : "border-white/15 bg-white/[0.05] text-zinc-300 hover:bg-white/10"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Monthly DM: {monthlyWrappedDm ? "On" : "Off"}
          </button>

          <a
            href={resolvedCardSrc}
            download={`cadence-wrapped-${scope}-${period}.png`}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-white/15"
          >
            <Download className="h-3.5 w-3.5" />
            Download PNG
          </a>

          <button
            type="button"
            disabled={sendingDm}
            onClick={() => void handleSendDm()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-50"
          >
            {sendingDm ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Send to Discord DM
          </button>
        </div>
      </div>

      {loading && !stats ? (
        <div className="flex min-h-56 items-center justify-center rounded-xl border border-white/8 bg-[#121212] text-zinc-400">
          <Loader2 className="h-5 w-5 animate-spin text-white" />
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-center text-sm text-rose-200">
          {error}
        </div>
      ) : stats ? (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-white/8 bg-[#121212] p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                <BarChart3 className="h-3.5 w-3.5" />
                Total Plays
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-white">{stats.totalPlays}</p>
            </div>
            <div className="rounded-xl border border-white/8 bg-[#121212] p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                <Clock className="h-3.5 w-3.5" />
                Listening Time
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-white">
                {formatHours(stats.totalDurationMs)}
              </p>
            </div>
            <div className="rounded-xl border border-white/8 bg-[#121212] p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                <Disc3 className="h-3.5 w-3.5" />
                Unique Artists
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-white">
                {stats.uniqueArtists}
              </p>
            </div>
            <div className="rounded-xl border border-white/8 bg-[#121212] p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                <Flame className="h-3.5 w-3.5" />
                {stats.peakHour !== null ? "Peak Hour" : "Active Days"}
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-white">
                {stats.peakHour !== null
                  ? `${String(stats.peakHour).padStart(2, "0")}:00`
                  : `${stats.activeDays}d`}
              </p>
            </div>
          </div>

          {/* Generated Wrapped PNG Card Preview */}
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0d0d12] p-3">
            <img
              src={resolvedCardSrc}
              alt={`${stats.title} card`}
              className="mx-auto w-full max-w-3xl rounded-xl shadow-2xl ring-1 ring-white/10"
            />
          </div>

          {/* Detailed Top Lists */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-white/8 bg-[#121212] p-4">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
                Top Tracks ({stats.periodLabel})
              </h3>
              {stats.topTracks.length === 0 ? (
                <p className="mt-4 text-xs text-zinc-500">No tracks recorded for this period yet.</p>
              ) : (
                <div className="mt-3 divide-y divide-white/[0.06]">
                  {stats.topTracks.slice(0, 8).map((track, idx) => (
                    <div key={`${track.identifier}-${idx}`} className="flex items-center gap-3 py-2">
                      <span className="w-5 text-right text-xs font-semibold tabular-nums text-zinc-500">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-white">{track.title}</p>
                        <p className="truncate text-xs text-zinc-400">{track.author}</p>
                      </div>
                      <span className="shrink-0 rounded-full bg-white/[0.07] px-2.5 py-0.5 text-xs font-medium tabular-nums text-zinc-200">
                        {track.plays}x
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-4">
              <div className="rounded-xl border border-white/8 bg-[#121212] p-4">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
                  Top Artists
                </h3>
                {stats.topArtists.length === 0 ? (
                  <p className="mt-4 text-xs text-zinc-500">No artists recorded yet.</p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {stats.topArtists.slice(0, 6).map((artist, idx) => {
                      const maxPlays = Math.max(1, stats.topArtists[0]?.plays ?? 1);
                      const pct = Math.max(8, Math.round((artist.plays / maxPlays) * 100));
                      return (
                        <button
                          key={artist.name}
                          type="button"
                          onClick={() => onOpenArtist(artist.name)}
                          className="block w-full text-left group"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="truncate font-medium text-zinc-100 group-hover:underline">
                              {idx + 1}. {artist.name}
                            </span>
                            <span className="shrink-0 tabular-nums text-zinc-400">
                              {artist.plays} plays · {formatHours(artist.durationMs)}
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                            <div
                              style={{
                                width: `${pct}%`,
                                backgroundColor: "var(--cadence-accent)",
                              }}
                              className="h-full rounded-full"
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {scope === "guild" && stats.topListeners.length > 0 && (
                <div className="rounded-xl border border-white/8 bg-[#121212] p-4">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
                    Most Active DJs &amp; Listeners
                  </h3>
                  <div className="mt-3 divide-y divide-white/[0.06]">
                    {stats.topListeners.slice(0, 5).map((listener, idx) => (
                      <div key={listener.userId} className="flex items-center justify-between gap-3 py-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="w-4 text-right font-semibold text-zinc-500">{idx + 1}</span>
                          {listener.avatarUrl ? (
                            <img
                              src={listener.avatarUrl}
                              alt={listener.username}
                              referrerPolicy="no-referrer"
                              className="h-6 w-6 rounded-full object-cover"
                            />
                          ) : (
                            <div className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-700 text-[10px] font-semibold text-white">
                              {listener.username.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <span className="truncate font-medium text-white">{listener.username}</span>
                        </div>
                        <span className="shrink-0 tabular-nums text-zinc-400">
                          {listener.plays} plays · {formatHours(listener.durationMs)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
