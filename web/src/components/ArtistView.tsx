import { useEffect, useRef, useState, type MouseEvent } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Flame,
  ListPlus,
  Loader2,
  MoreVertical,
  Play,
  Plus,
  Radio,
  Shuffle,
  Volume2,
} from "lucide-react";
import type {
  ArtistProfileDTO,
  ArtistSortMode,
  EnqueueMode,
  SearchSource,
  TrackDTO,
} from "@shared/types";
import { getActivityHeaders, resolveApiUrl } from "../utils/discordActivity";
import { formatMs, sourceLabel } from "../utils/format";
import { useI18n } from "../i18n";
import { ArtistLinks } from "./ArtistLinks";
import type { TrackMenuContext } from "./ContextMenu";
import { TrackArtwork } from "./TrackArtwork";

const ARTIST_SOURCES: { id: SearchSource; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "ytmsearch", label: "YT Music" },
  { id: "ytsearch", label: "YouTube" },
  { id: "spsearch", label: "Spotify" },
  { id: "scsearch", label: "SoundCloud" },
  { id: "dzsearch", label: "Deezer" },
];

function formatPlayOrViewCount(count: number, sourceName?: string): string {
  const unit = sourceName === "youtubemusic" ? "plays" : "views";
  if (count >= 1_000_000_000) return `${(count / 1_000_000_000).toFixed(1).replace(/\.0$/, "")}B ${unit}`;
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, "")}M ${unit}`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, "")}K ${unit}`;
  return `${count} ${unit}`;
}

interface Props {
  artistName: string;
  seedTrack?: TrackDTO | null;
  browseId?: string | null;
  onBack: () => void;
  onEnqueue: (tracks: TrackDTO[], mode: EnqueueMode, sourceLabel?: string) => void;
  onStartMix: (track: TrackDTO) => void;
  onOpenArtist: (
    artistName: string,
    seedTrack?: TrackDTO | null,
    browseId?: string | null
  ) => void;
  onOpenSaveModal: (tracks: TrackDTO[]) => void;
  onTrackContextMenu: (e: MouseEvent, track: TrackDTO, ctx?: TrackMenuContext) => void;
  currentTrackId?: string | null;
  isPlaying?: boolean;
}

export function ArtistView({
  artistName,
  seedTrack = null,
  browseId = null,
  onBack,
  onEnqueue,
  onStartMix,
  onOpenArtist,
  onOpenSaveModal,
  onTrackContextMenu,
  currentTrackId = null,
  isPlaying = false,
}: Props) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<ArtistProfileDTO | null>(null);
  const [showAllSongs, setShowAllSongs] = useState(false);
  const [filterQuery, setFilterQuery] = useState("");
  const [sortMode, setSortMode] = useState<ArtistSortMode>("popular");
  const [source, setSource] = useState<SearchSource>("auto");
  const [avatarFailed, setAvatarFailed] = useState(false);
  const lastArtistKeyRef = useRef<string>("");

  const seedTrackId = seedTrack?.identifier || "";
  const seedTrackUri = seedTrack?.uri || "";
  const seedTrackAuthor = seedTrack?.author || "";
  const seedBrowseId = browseId || "";

  useEffect(() => {
    const clean = artistName.trim();
    if (!clean) {
      lastArtistKeyRef.current = "";
      setProfile(null);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    const artistKey = `${clean.toLowerCase()}::${seedBrowseId || seedTrackId}`;
    const artistChanged = lastArtistKeyRef.current !== artistKey;
    if (artistChanged) {
      lastArtistKeyRef.current = artistKey;
      setShowAllSongs(false);
      setFilterQuery("");
      setAvatarFailed(false);
      setLoading(true);
      setRefreshing(false);
      setProfile(null);
    } else {
      setShowAllSongs(false);
      setRefreshing(true);
    }

    const controller = new AbortController();
    setError(null);

    const params = new URLSearchParams({
      name: clean,
      sort: sortMode,
      source,
    });
    if (seedBrowseId) params.set("browseId", seedBrowseId);
    if (seedTrackId) params.set("trackId", seedTrackId);
    if (seedTrackUri) params.set("trackUri", seedTrackUri);
    if (seedTrackAuthor) params.set("trackAuthor", seedTrackAuthor);

    fetch(resolveApiUrl(`/api/artist?${params.toString()}`), {
      signal: controller.signal,
      headers: getActivityHeaders(),
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error || "Failed to load artist page.");
        }
        return (await res.json()) as ArtistProfileDTO;
      })
      .then((data) => {
        setProfile(data);
        setAvatarFailed(false);
        setLoading(false);
        setRefreshing(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load artist page.");
        setLoading(false);
        setRefreshing(false);
      });

    return () => controller.abort();
  }, [artistName, seedBrowseId, seedTrackAuthor, seedTrackId, seedTrackUri, sortMode, source]);

  const handleShuffle = () => {
    if (!profile || profile.topSongs.length === 0) return;
    const shuffled = [...profile.topSongs];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    onEnqueue(shuffled, "replace", profile.name);
  };

  if (loading && !profile) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-zinc-400 transition hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
        <div className="flex min-h-72 flex-col items-center justify-center gap-3 text-sm text-zinc-400">
          <Loader2 className="h-6 w-6 animate-spin text-white" />
          <span>Loading {artistName}...</span>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-zinc-400 transition hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
        <div className="rounded-xl border border-white/10 bg-[#121212] p-10 text-center text-sm text-zinc-400">
          {error || `Could not load creator page for "${artistName}".`}
        </div>
      </div>
    );
  }

  const heroTrack = profile.topSongs[0] ?? null;
  const trimmedFilter = filterQuery.trim().toLowerCase();
  const filteredSongs = trimmedFilter
    ? profile.topSongs.filter(
        (s) =>
          s.title.toLowerCase().includes(trimmedFilter) ||
          s.author.toLowerCase().includes(trimmedFilter)
      )
    : profile.topSongs;
  const visibleSongs = showAllSongs || trimmedFilter ? filteredSongs : filteredSongs.slice(0, 15);

  return (
    <div className="w-full min-w-0 space-y-8">
      {/* YouTube Music style artist banner */}
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#121212]">
        {heroTrack && (
          <div className="pointer-events-none absolute inset-0">
            <TrackArtwork
              track={heroTrack}
              className="h-full w-full scale-110 opacity-45 blur-md"
              iconClassName="h-24 w-24"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#030303] via-[#030303]/70 to-black/30" />
          </div>
        )}

        <div className="relative z-10 flex min-h-64 flex-col justify-between p-6 sm:p-8">
          <div>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 rounded-full bg-black/50 px-3 py-1.5 text-xs font-medium text-zinc-200 backdrop-blur-md transition hover:bg-black/75 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>
          </div>

          <div className="mt-10 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-end gap-5">
              <div className="hidden h-24 w-24 shrink-0 overflow-hidden rounded-full bg-[#181818] shadow-2xl ring-2 ring-white/20 sm:block">
                {profile.artworkUrl && !avatarFailed ? (
                  <img
                    src={resolveApiUrl(`/api/artwork?url=${encodeURIComponent(profile.artworkUrl)}`)}
                    alt={profile.name}
                    onError={() => setAvatarFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <TrackArtwork
                    track={heroTrack}
                    className="h-full w-full"
                    iconClassName="h-10 w-10"
                  />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Artist
                </p>
                <h1 className="mt-1 truncate text-3xl font-bold tracking-tight text-white sm:text-5xl">
                  {profile.name}
                </h1>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-zinc-300">
                  {profile.subtitle && <span>{profile.subtitle}</span>}
                  {profile.subtitle && <span className="text-zinc-500">•</span>}
                  <span>
                    {profile.topSongs.length}{" "}
                    {profile.topSongs.length === 1 ? "song" : "songs"}
                  </span>
                  {profile.channelUrl && (
                    <a
                      href={profile.channelUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-zinc-100 transition hover:bg-white/20"
                    >
                      <span>{profile.channelHandle || "Channel"}</span>
                      <ExternalLink className="h-3 w-3 opacity-80" />
                    </a>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={profile.topSongs.length === 0 || refreshing}
                onClick={handleShuffle}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-40"
              >
                <Shuffle className="h-4 w-4" />
                {t("common.shuffle")}
              </button>

              <button
                type="button"
                disabled={!heroTrack || refreshing}
                onClick={() => heroTrack && onStartMix(heroTrack)}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-40"
              >
                <Radio className="h-4 w-4" />
                {t("artist.mix")}
              </button>

              <button
                type="button"
                disabled={profile.topSongs.length === 0 || refreshing}
                onClick={() => onEnqueue(profile.topSongs, "replace", profile.name)}
                className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/50 px-5 py-2 text-sm font-medium text-white backdrop-blur-md transition hover:bg-white/15 disabled:opacity-40"
              >
                <Play className="h-4 w-4 fill-current" />
                {t("artist.playAll")}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Songs Catalog */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight text-white">
              {sortMode === "recent" ? t("artist.recentSongs") : t("artist.popularSongs")} ({profile.topSongs.length})
            </h2>
            {refreshing && <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Popular / Recent Toggle */}
            <div
              role="group"
              aria-label="Sort artist songs"
              className="inline-flex items-center rounded-full border border-white/15 bg-[#121212] p-0.5"
            >
              <button
                type="button"
                aria-pressed={sortMode === "popular"}
                onClick={() => setSortMode("popular")}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                  sortMode === "popular"
                    ? "bg-white text-black"
                    : "text-zinc-300 hover:text-white"
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                {t("artist.popular")}
              </button>
              <button
                type="button"
                aria-pressed={sortMode === "recent"}
                onClick={() => setSortMode("recent")}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                  sortMode === "recent"
                    ? "bg-white text-black"
                    : "text-zinc-300 hover:text-white"
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {t("artist.recent")}
              </button>
            </div>

            {/* Audio Source Selector */}
            <select
              aria-label="Audio source"
              value={source}
              onChange={(e) => setSource(e.target.value as SearchSource)}
              className="rounded-full border border-white/15 bg-[#121212] px-3 py-1.5 text-xs font-medium text-zinc-200 outline-none transition hover:border-white/30 focus:border-white/40"
            >
              {ARTIST_SOURCES.map((opt) => (
                <option key={opt.id} value={opt.id} className="bg-[#181818] text-white">
                  {t("artist.source")}: {opt.label}
                </option>
              ))}
            </select>

            {profile.topSongs.length > 6 && (
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Filter artist songs..."
                className="w-44 rounded-full border border-white/15 bg-[#121212] px-3.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/40 sm:w-52"
              />
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {visibleSongs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-[#121212] p-8 text-center text-sm text-zinc-400">
            No songs found matching &ldquo;{trimmedFilter || profile.name}&rdquo;.
          </div>
        ) : (
          <div
            className={`divide-y divide-white/8 rounded-xl border border-white/8 bg-[#121212] transition-opacity ${
              refreshing ? "opacity-60" : "opacity-100"
            }`}
          >
            {visibleSongs.map((track, idx) => {
              const isActive = Boolean(currentTrackId && track.identifier === currentTrackId);
              return (
                <div
                  key={`artist-top-${track.identifier}-${idx}`}
                  onClick={() => onEnqueue([track], "now")}
                  onContextMenu={(e) => onTrackContextMenu(e, track)}
                  className={`group flex cursor-pointer items-center gap-3 px-4 py-2.5 transition ${
                    isActive ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded">
                    <TrackArtwork
                      track={track}
                      className="h-full w-full"
                      iconClassName="h-4 w-4"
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
                      <span> • {sourceLabel(track.sourceName)}</span>
                      {track.viewCount && track.viewCount > 0 ? (
                        <span> • {formatPlayOrViewCount(track.viewCount, track.sourceName)}</span>
                      ) : null}
                      {track.publishedText ? <span> • {track.publishedText}</span> : null}
                    </p>
                  </div>
                  <span className="hidden text-xs tabular-nums text-zinc-400 sm:inline">
                    {track.isStream ? "LIVE" : formatMs(track.duration)}
                  </span>
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => onEnqueue([track], "now")}
                      title="Play now"
                      className="rounded-full p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                    >
                      <Play className="h-4 w-4 fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnqueue([track], "end")}
                      title="Add to queue"
                      className="rounded-full p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSaveModal([track])}
                      title="Save to playlist"
                      className="rounded-full p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                    >
                      <ListPlus className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => onTrackContextMenu(e, track)}
                      title="More options"
                      className="rounded-full p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Show all / Show less moved to the bottom of the songs catalog */}
        {!trimmedFilter && filteredSongs.length > 15 && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setShowAllSongs((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-5 py-2 text-xs font-semibold text-zinc-200 transition hover:border-white/25 hover:bg-white/12 hover:text-white"
            >
              {showAllSongs ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  {t("artist.showLess")}
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  {t("artist.showAll")} ({filteredSongs.length})
                </>
              )}
            </button>
          </div>
        )}
      </section>

      {/* Fans might also like (Related Artists from YouTube Music artist page) */}
      {profile.relatedArtists && profile.relatedArtists.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-bold tracking-tight text-white">Fans might also like</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {profile.relatedArtists.map((rel) => (
              <button
                key={rel.browseId}
                type="button"
                onClick={() => onOpenArtist(rel.name, null, rel.browseId)}
                className="group flex flex-col items-center space-y-2 rounded-xl p-2 text-center transition hover:bg-white/[0.05]"
              >
                <div className="relative h-28 w-28 overflow-hidden rounded-full bg-[#181818] ring-1 ring-white/10 transition group-hover:ring-white/25">
                  {rel.artworkUrl ? (
                    <img
                      src={resolveApiUrl(`/api/artwork?url=${encodeURIComponent(rel.artworkUrl)}`)}
                      alt={rel.name}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-2xl font-bold text-zinc-400">
                      {rel.name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="w-full min-w-0">
                  <p className="truncate text-sm font-semibold text-white group-hover:underline">
                    {rel.name}
                  </p>
                  {rel.subtitle && (
                    <p className="truncate text-xs text-zinc-400">{rel.subtitle}</p>
                  )}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Related / More Tracks */}
      {profile.relatedTracks.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-bold tracking-tight text-white">More results</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {profile.relatedTracks.map((track, idx) => {
              const isActive = Boolean(currentTrackId && track.identifier === currentTrackId);
              return (
                <div
                  key={`artist-rel-${track.identifier}-${idx}`}
                  onClick={() => onEnqueue([track], "now")}
                  onContextMenu={(e) => onTrackContextMenu(e, track)}
                  className={`group cursor-pointer space-y-2 ${
                    isActive ? "-m-1.5 rounded-xl bg-white/[0.08] p-1.5" : ""
                  }`}
                >
                  <div className="relative aspect-square overflow-hidden rounded-lg bg-[#181818]">
                    <TrackArtwork
                      track={track}
                      className="h-full w-full transition duration-300 group-hover:scale-105 group-hover:brightness-75"
                      iconClassName="h-10 w-10"
                    />
                    {isActive ? (
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/55 text-white">
                        {isPlaying ? (
                          <Volume2 className="h-6 w-6" />
                        ) : (
                          <Play className="ml-0.5 h-6 w-6 fill-current" />
                        )}
                      </span>
                    ) : (
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                        <Play className="ml-0.5 h-6 w-6 fill-current" />
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p
                      style={isActive ? { color: "var(--cadence-accent)" } : undefined}
                      className="truncate text-sm font-medium text-white"
                    >
                      {track.title}
                    </p>
                    <p className="truncate text-xs text-zinc-400">
                      <ArtistLinks author={track.author} track={track} onOpenArtist={onOpenArtist} />
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
