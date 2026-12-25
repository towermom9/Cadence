import { useCallback, useEffect, useState, type MouseEvent } from "react";
import {
  ArrowRight,
  Check,
  Compass,
  Disc3,
  Flame,
  Headphones,
  ListPlus,
  Loader2,
  MoreVertical,
  Music2,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  SkipForward,
  Volume2,
} from "lucide-react";
import type { EnqueueMode, SearchSource, TrackDTO } from "@shared/types";
import { getActivityHeaders, resolveApiUrl } from "../utils/discordActivity";
import { formatMs, sourceLabel } from "../utils/format";
import { loadUiPrefs, saveUiPrefs } from "../utils/theme";
import { ArtistLinks } from "./ArtistLinks";
import type { TrackMenuContext } from "./ContextMenu";
import { TrackArtwork } from "./TrackArtwork";

interface Props {
  defaultSearchSource: SearchSource;
  onSearch: (query: string, source: SearchSource) => void;
  onEnqueue: (tracks: TrackDTO[], mode: EnqueueMode, queueName?: string) => void;
  onOpenSaveModal: (tracks: TrackDTO[]) => void;
  onOpenArtist: (artistName: string, seedTrack?: TrackDTO | null) => void;
  onTrackContextMenu: (e: MouseEvent, track: TrackDTO, ctx?: TrackMenuContext) => void;
  currentTrackId?: string | null;
  isPlaying?: boolean;
}

const GENRE_TILES: { label: string; query: string; accent: string }[] = [
  { label: "Pop Hits", query: "top pop hits", accent: "border-l-rose-500" },
  { label: "Hip-Hop & Rap", query: "hip hop rap hits", accent: "border-l-amber-500" },
  { label: "Electronic & EDM", query: "electronic dance music", accent: "border-l-cyan-500" },
  { label: "Rock & Alt", query: "alternative rock hits", accent: "border-l-red-500" },
  { label: "R&B & Soul", query: "r&b soul classics", accent: "border-l-purple-500" },
  { label: "J-Pop & Anime", query: "jpop anime openings", accent: "border-l-pink-500" },
  { label: "K-Pop", query: "kpop top tracks", accent: "border-l-fuchsia-500" },
  { label: "Lo-Fi & Chill", query: "lofi chill beats", accent: "border-l-indigo-500" },
  { label: "Jazz & Blues", query: "smooth jazz instrumental", accent: "border-l-emerald-500" },
  { label: "Classical", query: "classical essentials", accent: "border-l-sky-500" },
  { label: "Metal", query: "heavy metal hits", accent: "border-l-zinc-400" },
  { label: "Soundtracks", query: "film game soundtracks", accent: "border-l-orange-500" },
];

const PLATFORM_CARDS: {
  name: string;
  source: SearchSource;
  sampleQuery: string;
  description: string;
  icon: typeof Music2;
}[] = [
  {
    name: "YouTube Music",
    source: "ytmsearch",
    sampleQuery: "top global hits",
    description: "Official tracks, albums, and clean audio streams.",
    icon: Flame,
  },
  {
    name: "YouTube",
    source: "ytsearch",
    sampleQuery: "trending music video",
    description: "Music videos, live sessions, remixes, and DJ mixes.",
    icon: Radio,
  },
  {
    name: "Spotify",
    source: "spsearch",
    sampleQuery: "today top hits",
    description: "Search Spotify catalog or paste any Spotify track/playlist link.",
    icon: Disc3,
  },
  {
    name: "SoundCloud",
    source: "scsearch",
    sampleQuery: "electronic chill remix",
    description: "Independent artists, underground edits, and long mixes.",
    icon: Headphones,
  },
];

export function ExploreView({
  defaultSearchSource,
  onSearch,
  onEnqueue,
  onOpenSaveModal,
  onOpenArtist,
  onTrackContextMenu,
  currentTrackId = null,
  isPlaying = false,
}: Props) {
  const [selectedSource, setSelectedSource] = useState<SearchSource>(() => {
    const saved = loadUiPrefs().searchSource;
    const candidate = saved === "auto" ? defaultSearchSource : saved;
    return PLATFORM_CARDS.some((c) => c.source === candidate) ? candidate : "ytmsearch";
  });
  const [tracksBySource, setTracksBySource] = useState<Record<string, TrackDTO[]>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeCard =
    PLATFORM_CARDS.find((c) => c.source === selectedSource) ?? PLATFORM_CARDS[0];
  const currentTracks = tracksBySource[activeCard.source] ?? [];

  const fetchExploreTracks = useCallback(
    async (source: SearchSource, query: string, forceRefresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          source,
          q: query,
          ...(forceRefresh ? { refresh: "1" } : {}),
        });
        const res = await fetch(resolveApiUrl(`/api/explore?${params.toString()}`), {
          headers: getActivityHeaders(),
        });
        const data = (await res.json().catch(() => ({}))) as {
          tracks?: TrackDTO[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || `Failed to load ${source} tracks`);
        }
        setTracksBySource((prev) => ({
          ...prev,
          [source]: data.tracks ?? [],
        }));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load featured tracks.");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!tracksBySource[activeCard.source]) {
      void fetchExploreTracks(activeCard.source, activeCard.sampleQuery, false);
    }
  }, [activeCard.sampleQuery, activeCard.source, fetchExploreTracks, tracksBySource]);

  const handleSelectPlatform = (card: (typeof PLATFORM_CARDS)[number]) => {
    setSelectedSource(card.source);
    saveUiPrefs({ searchSource: card.source });
    window.dispatchEvent(new CustomEvent("cadence:set-search-source", { detail: card.source }));
    if (!tracksBySource[card.source] || tracksBySource[card.source].length === 0) {
      void fetchExploreTracks(card.source, card.sampleQuery, false);
    }
  };

  return (
    <div className="w-full min-w-0 space-y-8 sm:space-y-9">
      <section className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Compass className="h-5 w-5 text-white sm:h-6 sm:w-6" />
            <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">Explore</h2>
          </div>
          <span className="text-xs text-zinc-400">
            Active platform: <strong className="text-white">{activeCard.name}</strong>
          </span>
        </div>

        {/* Mobile source pills */}
        <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-0.5 sm:hidden">
          {PLATFORM_CARDS.map((card) => {
            const Icon = card.icon;
            const active = card.source === activeCard.source;
            return (
              <button
                key={`pill-${card.source}`}
                type="button"
                onClick={() => handleSelectPlatform(card)}
                aria-pressed={active}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] transition ${
                  active
                    ? "bg-white font-semibold text-black"
                    : "border border-white/10 bg-white/[0.08] font-medium text-zinc-100 hover:bg-white/[0.14]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{card.name}</span>
              </button>
            );
          })}
        </div>

        {/* Desktop platform cards */}
        <div className="hidden sm:grid sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
          {PLATFORM_CARDS.map((card) => {
            const Icon = card.icon;
            const active = card.source === activeCard.source;
            return (
              <button
                key={card.source}
                type="button"
                onClick={() => handleSelectPlatform(card)}
                style={
                  active
                    ? {
                        borderColor: "var(--cadence-accent)",
                        boxShadow: "0 0 0 1px var(--cadence-accent)",
                      }
                    : undefined
                }
                className={`flex w-[220px] shrink-0 snap-start items-start gap-3.5 rounded-xl border p-4 text-left transition sm:w-auto ${
                  active
                    ? "bg-[#222222]"
                    : "border-white/10 bg-[#181818] hover:border-white/25 hover:bg-[#222222]"
                }`}
              >
                <div
                  style={
                    active
                      ? {
                          backgroundColor: "var(--cadence-accent)",
                          color: "var(--cadence-accent-fg)",
                        }
                      : undefined
                  }
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                    active ? "" : "bg-white/10 text-white"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-white">{card.name}</p>
                    {active && <Check className="h-4 w-4 shrink-0 text-white" />}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">
                    {card.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Featured & Trending Shelf for Selected Platform */}
      <section className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
              Featured catalog
            </p>
            <h3 className="text-lg font-bold tracking-tight text-white sm:text-xl">
              Trending on {activeCard.name}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {currentTracks.length > 0 && (
              <button
                type="button"
                onClick={() => onEnqueue(currentTracks, "replace", `Trending on ${activeCard.name}`)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/15"
              >
                <Play className="h-3 w-3 fill-current" />
                Play all
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                void fetchExploreTracks(activeCard.source, activeCard.sampleQuery, true)
              }
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-white/25 hover:bg-white/10 hover:text-white disabled:opacity-40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => onSearch(activeCard.sampleQuery, activeCard.source)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/15"
            >
              <span>Open in Search</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {loading && currentTracks.length === 0 ? (
          <div className="flex items-center justify-center gap-2.5 rounded-xl border border-white/10 bg-[#121212] p-10 text-sm text-zinc-400">
            <Loader2 className="h-5 w-5 animate-spin text-white" />
            <span>Loading {activeCard.name} tracks...</span>
          </div>
        ) : error && currentTracks.length === 0 ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-center text-xs text-rose-200">
            {error}
          </div>
        ) : currentTracks.length > 0 ? (
          <>
            {/* Mobile 4-row horizontal snap-paged track shelf */}
            <div className="no-scrollbar -mx-4 grid grid-flow-col grid-rows-4 auto-cols-[min(84vw,330px)] gap-x-3 gap-y-1.5 overflow-x-auto px-4 scroll-px-4 pb-1 snap-x snap-mandatory sm:hidden">
              {currentTracks.map((track, idx) => {
                const isActive = Boolean(currentTrackId && track.identifier === currentTrackId);
                return (
                  <div
                    key={`m-${track.identifier}-${idx}`}
                    onClick={() => onEnqueue([track], "now", `Trending on ${activeCard.name}`)}
                    onContextMenu={(e) => onTrackContextMenu(e, track)}
                    className={`group flex min-w-0 snap-start cursor-pointer items-center gap-3 rounded-lg px-1.5 py-1 transition ${
                      isActive ? "bg-white/[0.08]" : "active:bg-white/[0.06]"
                    }`}
                  >
                    <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md">
                      <TrackArtwork
                        track={track}
                        className="h-full w-full"
                        iconClassName="h-5 w-5"
                      />
                      {isActive ? (
                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/55 text-white">
                          {isPlaying ? (
                            <Volume2 className="h-4 w-4" />
                          ) : (
                            <Play className="ml-0.5 h-4 w-4 fill-current" />
                          )}
                        </span>
                      ) : (
                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                          <Play className="ml-0.5 h-4 w-4 fill-current" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        style={isActive ? { color: "var(--cadence-accent)" } : undefined}
                        className="truncate text-sm font-medium text-white"
                      >
                        {track.title}
                      </p>
                      <p className="truncate text-xs text-zinc-400">
                        <ArtistLinks author={track.author} track={track} onOpenArtist={onOpenArtist} />
                        <span> · {track.isStream ? "LIVE" : formatMs(track.duration)}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTrackContextMenu(e, track);
                      }}
                      aria-label="More options"
                      className="shrink-0 rounded-full p-2 text-zinc-400 hover:bg-white/10 hover:text-white"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Desktop track list card */}
            <div className="hidden min-w-0 divide-y divide-white/8 overflow-hidden rounded-xl border border-white/8 bg-[#121212] sm:block">
            {currentTracks.map((track, idx) => {
              const isActive = Boolean(currentTrackId && track.identifier === currentTrackId);
              return (
                <div
                  key={`${track.identifier}-${idx}`}
                  onClick={() => onEnqueue([track], "now", `Trending on ${activeCard.name}`)}
                  onContextMenu={(e) => onTrackContextMenu(e, track)}
                  className={`group flex min-w-0 cursor-pointer items-center gap-3 px-3 py-2.5 transition sm:px-4 ${
                    isActive ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded">
                    <TrackArtwork
                      track={track}
                      className="h-full w-full"
                      iconClassName="h-5 w-5"
                    />
                    {isActive ? (
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/55 text-white">
                        {isPlaying ? (
                          <Volume2 className="h-4 w-4" />
                        ) : (
                          <Play className="ml-0.5 h-4 w-4 fill-current" />
                        )}
                      </span>
                    ) : (
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                        <Play className="ml-0.5 h-4 w-4 fill-current" />
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      style={isActive ? { color: "var(--cadence-accent)" } : undefined}
                      className="truncate text-sm font-medium text-white"
                    >
                      {track.title}
                    </p>
                    <p className="truncate text-xs text-zinc-400">
                      <ArtistLinks author={track.author} track={track} onOpenArtist={onOpenArtist} />
                      <span>
                        {" "}• {sourceLabel(track.sourceName)} •{" "}
                        {track.isStream ? "LIVE" : formatMs(track.duration)}
                      </span>
                    </p>
                  </div>
                  <div onClick={(e) => e.stopPropagation()} className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onEnqueue([track], "now", `Trending on ${activeCard.name}`)}
                      title="Play now"
                      className="rounded-full p-2 text-zinc-200 transition hover:bg-white/12 hover:text-white"
                    >
                      <Play className="h-4 w-4 fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnqueue([track], "next", `Trending on ${activeCard.name}`)}
                      title="Play next"
                      className="hidden rounded-full p-2 text-zinc-400 transition hover:bg-white/12 hover:text-white sm:inline-flex"
                    >
                      <SkipForward className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnqueue([track], "end", `Trending on ${activeCard.name}`)}
                      title="Add to queue"
                      className="hidden rounded-full p-2 text-zinc-400 transition hover:bg-white/12 hover:text-white sm:inline-flex"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSaveModal([track])}
                      title="Save to playlist"
                      className="hidden rounded-full p-2 text-zinc-400 transition hover:bg-white/12 hover:text-white sm:inline-flex"
                    >
                      <ListPlus className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => onTrackContextMenu(e, track)}
                      title="More options"
                      className="rounded-full p-2 text-zinc-400 transition hover:bg-white/12 hover:text-white"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
            </div>
          </>
        ) : null}
      </section>

      <section className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-bold tracking-tight text-white sm:text-xl">Moods &amp; genres</h3>
          <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
            <Search className="h-3.5 w-3.5" />
            Searches on {activeCard.name}
          </span>
        </div>

        <div className="no-scrollbar -mx-4 grid grid-flow-col grid-rows-3 auto-cols-[152px] gap-2.5 overflow-x-auto px-4 scroll-px-4 pb-1 sm:mx-0 sm:grid-flow-row sm:grid-rows-none sm:grid-cols-3 sm:gap-3 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-4">
          {GENRE_TILES.map((genre) => (
            <button
              key={genre.label}
              type="button"
              onClick={() => onSearch(genre.query, activeCard.source)}
              className={`min-w-0 truncate rounded-lg border border-white/8 border-l-4 ${genre.accent} bg-[#181818] px-3 py-3 text-left text-sm font-medium text-white transition hover:bg-[#242424] sm:px-4 sm:py-3.5`}
            >
              {genre.label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
