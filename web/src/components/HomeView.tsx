import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Disc3, GripVertical, MoreVertical, Pin, Play, Plus, RefreshCw, Sparkles, Trash2, Users, Volume2 } from "lucide-react";
import type {
  DailyRecommendationsDTO,
  EnqueueMode,
  HistoryEntryDTO,
  PinnedTrackDTO,
  PlaylistDTO,
  SearchSource,
  TrackDTO,
  UserProfileDTO,
} from "@shared/types";
import { useI18n } from "../i18n";
import { getActivityHeaders, resolveApiUrl } from "../utils/discordActivity";
import { formatMs, sourceLabel } from "../utils/format";
import { ArtistLinks } from "./ArtistLinks";
import type { TrackMenuContext } from "./ContextMenu";
import { PlaylistArtwork } from "./PlaylistArtwork";
import { TrackArtwork } from "./TrackArtwork";

interface Props {
  user: UserProfileDTO;
  history: HistoryEntryDTO[];
  pinnedTracks: PinnedTrackDTO[];
  playlists: PlaylistDTO[];
  communityPlaylists?: PlaylistDTO[];
  guildName?: string;
  defaultSearchSource: SearchSource;
  onMoodSearch: (query: string, source?: SearchSource) => void;
  onEnqueue: (tracks: TrackDTO[], mode: EnqueueMode, sourceLabel?: string) => void;
  onTogglePinTrack: (track: TrackDTO) => void;
  onReorderPinnedTracks: (trackIds: string[]) => void;
  onSelectPlaylist: (playlistId: string) => void;
  onPlayPlaylist: (playlistId: string) => void;
  onTogglePinPlaylist: (playlistId: string) => void;
  onCreatePlaylistWithTracks: (name: string, tracks: TrackDTO[], pin?: boolean) => void;
  onViewHistory: () => void;
  onClearHistory: () => void;
  onOpenArtist: (artistName: string, seedTrack?: TrackDTO | null) => void;
  onTrackContextMenu: (e: MouseEvent, track: TrackDTO, ctx?: TrackMenuContext) => void;
  onPlaylistContextMenu: (e: MouseEvent, playlist: PlaylistDTO) => void;
  currentTrackId?: string | null;
  isPlaying?: boolean;
}

const MOOD_CHIPS = [
  "Energize",
  "Relax",
  "Focus",
  "Workout",
  "Party",
  "Commute",
  "Sad",
  "Lo-Fi",
  "Jazz",
  "Indie",
];

const QUICK_PICKS: { title: string; subtitle: string; query: string; gradient: string }[] = [
  {
    title: "Lo-Fi Beats",
    subtitle: "Chill study & coding mix",
    query: "lofi hip hop beats chill",
    gradient: "from-indigo-700/60 to-zinc-900",
  },
  {
    title: "Late Night Synth",
    subtitle: "Synthwave & electronic vibes",
    query: "synthwave night drive mix",
    gradient: "from-rose-700/60 to-zinc-900",
  },
  {
    title: "Workout Energy",
    subtitle: "High tempo motivation",
    query: "workout electronic hits",
    gradient: "from-amber-700/60 to-zinc-900",
  },
  {
    title: "Acoustic Coffeehouse",
    subtitle: "Warm indie & acoustic",
    query: "acoustic indie coffee shop",
    gradient: "from-emerald-700/60 to-zinc-900",
  },
  {
    title: "Classical Focus",
    subtitle: "Piano & orchestral calm",
    query: "classical piano focus study",
    gradient: "from-violet-700/60 to-zinc-900",
  },
];

export function HomeView({
  user,
  history,
  pinnedTracks,
  playlists,
  communityPlaylists = [],
  guildName,
  defaultSearchSource,
  onMoodSearch,
  onEnqueue,
  onTogglePinTrack,
  onReorderPinnedTracks,
  onSelectPlaylist,
  onPlayPlaylist,
  onTogglePinPlaylist,
  onCreatePlaylistWithTracks,
  onViewHistory,
  onClearHistory,
  onOpenArtist,
  onTrackContextMenu,
  onPlaylistContextMenu,
  currentTrackId = null,
  isPlaying = false,
}: Props) {
  const { t } = useI18n();
  const [recs, setRecs] = useState<DailyRecommendationsDTO | null>(null);
  const [recsLoading, setRecsLoading] = useState(false);
  const [dragPinnedId, setDragPinnedId] = useState<string | null>(null);
  const [dragOverPinnedId, setDragOverPinnedId] = useState<string | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const justDraggedRef = useRef(false);
  const dragTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearHistoryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
      if (clearHistoryTimerRef.current) clearTimeout(clearHistoryTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (history.length === 0 && confirmClearHistory) {
      setConfirmClearHistory(false);
      if (clearHistoryTimerRef.current) {
        clearTimeout(clearHistoryTimerRef.current);
        clearHistoryTimerRef.current = null;
      }
    }
  }, [confirmClearHistory, history.length]);

  const handleClearHistoryClick = () => {
    if (!confirmClearHistory) {
      setConfirmClearHistory(true);
      if (clearHistoryTimerRef.current) clearTimeout(clearHistoryTimerRef.current);
      clearHistoryTimerRef.current = setTimeout(() => {
        setConfirmClearHistory(false);
        clearHistoryTimerRef.current = null;
      }, 4000);
      return;
    }
    if (clearHistoryTimerRef.current) {
      clearTimeout(clearHistoryTimerRef.current);
      clearHistoryTimerRef.current = null;
    }
    setConfirmClearHistory(false);
    onClearHistory();
  };

  const handlePinnedDrop = useCallback(
    (targetTrackId: string) => {
      if (!dragPinnedId || dragPinnedId === targetTrackId) {
        setDragPinnedId(null);
        setDragOverPinnedId(null);
        return;
      }
      const ids = pinnedTracks.map((p) => p.track.identifier);
      const fromIdx = ids.indexOf(dragPinnedId);
      const toIdx = ids.indexOf(targetTrackId);
      setDragPinnedId(null);
      setDragOverPinnedId(null);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

      const reordered = [...ids];
      const [moved] = reordered.splice(fromIdx, 1);
      reordered.splice(toIdx, 0, moved);

      justDraggedRef.current = true;
      if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
      dragTimerRef.current = setTimeout(() => {
        justDraggedRef.current = false;
      }, 150);
      onReorderPinnedTracks(reordered);
    },
    [dragPinnedId, onReorderPinnedTracks, pinnedTracks]
  );

  const hasSeedSource = history.length > 0 || pinnedTracks.length > 0;

  const fetchRecommendations = useCallback(async (forceRefresh = false) => {
    setRecsLoading(true);
    try {
      const url = resolveApiUrl(
        forceRefresh ? "/api/recommendations?refresh=1" : "/api/recommendations"
      );
      const res = await fetch(url, { headers: getActivityHeaders() });
      if (res.ok) {
        const data = (await res.json()) as DailyRecommendationsDTO;
        setRecs(data);
      }
    } catch {
      // Ignore transient recommendations fetch failure
    } finally {
      setRecsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!hasSeedSource) {
      setRecs(null);
      return;
    }
    if (!recs && !recsLoading) {
      void fetchRecommendations(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSeedSource]);

  type ListenAgainEntry =
    | { kind: "track"; key: string; track: TrackDTO; isPinned: boolean }
    | { kind: "playlist"; key: string; playlist: PlaylistDTO; savedPlaylistId: string | null; tracks: TrackDTO[] };

  const listenAgainItems = useMemo(() => {
    const items: ListenAgainEntry[] = [];
    const seenTracks = new Set<string>();
    const seenPlaylists = new Set<string>();

    const playlistByNormName = new Map<string, PlaylistDTO>();
    for (const pl of playlists) {
      const key = pl.name.trim().toLowerCase();
      if (key && !playlistByNormName.has(key)) {
        playlistByNormName.set(key, pl);
      }
    }

    const historyTracksByPlaylist = new Map<string, TrackDTO[]>();
    for (const entry of history) {
      const plName = entry.playlistName?.trim();
      if (!plName) continue;
      const norm = plName.toLowerCase();
      const bucket = historyTracksByPlaylist.get(norm) ?? [];
      if (!bucket.some((t) => t.identifier === entry.track.identifier)) {
        bucket.push(entry.track);
      }
      historyTracksByPlaylist.set(norm, bucket);
    }

    for (const pinned of pinnedTracks) {
      if (!seenTracks.has(pinned.track.identifier)) {
        seenTracks.add(pinned.track.identifier);
        items.push({
          kind: "track",
          key: `track:${pinned.track.identifier}`,
          track: pinned.track,
          isPinned: true,
        });
      }
    }

    for (const pl of playlists) {
      if (!pl.isPinned || pl.isLiked) continue;
      const norm = pl.name.trim().toLowerCase();
      if (!norm || seenPlaylists.has(norm)) continue;
      seenPlaylists.add(norm);
      const historyTracks = historyTracksByPlaylist.get(norm) ?? [];
      items.push({
        kind: "playlist",
        key: `playlist:${norm}`,
        playlist: pl,
        savedPlaylistId: pl.id,
        tracks: pl.tracks.length > 0 ? pl.tracks : historyTracks,
      });
    }

    for (const entry of history) {
      const plName = entry.playlistName?.trim();
      if (plName) {
        const norm = plName.toLowerCase();
        if (seenPlaylists.has(norm)) continue;
        seenPlaylists.add(norm);
        const saved = playlistByNormName.get(norm) ?? null;
        const groupedTracks = historyTracksByPlaylist.get(norm) ?? [entry.track];
        const cardPlaylist: PlaylistDTO = saved ?? {
          id: `history-pl:${norm}`,
          name: plName,
          tracks: groupedTracks,
          createdAt: entry.playedAt,
          updatedAt: entry.playedAt,
        };
        items.push({
          kind: "playlist",
          key: `playlist:${norm}`,
          playlist: cardPlaylist,
          savedPlaylistId: saved ? saved.id : null,
          tracks: saved && saved.tracks.length > 0 ? saved.tracks : groupedTracks,
        });
        continue;
      }

      if (!seenTracks.has(entry.track.identifier)) {
        seenTracks.add(entry.track.identifier);
        items.push({
          kind: "track",
          key: `track:${entry.track.identifier}`,
          track: entry.track,
          isPinned: false,
        });
      }
    }
    return items;
  }, [history, pinnedTracks, playlists]);

  return (
    <div className="w-full min-w-0 space-y-8 sm:space-y-9">
      {/* Mood / Activity Chips */}
      <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {MOOD_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => onMoodSearch(`${chip} music`, defaultSearchSource)}
            className="shrink-0 rounded-lg border border-white/[0.08] bg-white/[0.10] px-3.5 py-1.5 text-[13px] font-medium text-zinc-100 transition hover:bg-white/[0.16]"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Listen Again */}
      <section className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.username}
                className="h-9 w-9 rounded-full object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-800 text-xs font-bold text-white">
                {user.username.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                {user.globalName || user.username}
              </p>
              <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">{t("home.listenAgain")}</h2>
            </div>
          </div>

          {history.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onViewHistory}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-white/25 hover:bg-white/10 hover:text-white"
              >
                {t("home.viewMore")}
              </button>
              <button
                type="button"
                onClick={handleClearHistoryClick}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                  confirmClearHistory
                    ? "border-rose-500/60 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
                    : "border-white/15 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {confirmClearHistory ? "Confirm clear?" : t("home.clearHistory")}
              </button>
            </div>
          )}
        </div>

        {listenAgainItems.length > 0 ? (
          <>
            {/* Mobile Speed Dial (3x3 full-bleed tiles) */}
            <div className="grid grid-cols-3 gap-2 sm:hidden">
              {listenAgainItems.slice(0, 9).map((item) => {
                if (item.kind === "playlist") {
                  const { playlist, savedPlaylistId, tracks } = item;
                  const isPinnedPlaylist = Boolean(playlist.isPinned);
                  return (
                    <div
                      key={`sd-${item.key}`}
                      onClick={() => {
                        if (savedPlaylistId) {
                          onPlayPlaylist(savedPlaylistId);
                        } else if (tracks.length > 0) {
                          onEnqueue(tracks, "replace", playlist.name);
                        }
                      }}
                      onContextMenu={(e) => onPlaylistContextMenu(e, playlist)}
                      className="group relative aspect-square cursor-pointer overflow-hidden rounded-lg bg-[#181818] transition active:scale-[0.98]"
                    >
                      <PlaylistArtwork playlist={playlist} className="h-full w-full" />
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                        <Play className="ml-0.5 h-5 w-5 fill-current" />
                      </span>
                      {isPinnedPlaylist && (
                        <span
                          aria-label="Pinned"
                          className="pointer-events-none absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white"
                        >
                          <Pin className="h-2.5 w-2.5 fill-current" />
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlaylistContextMenu(e, playlist);
                        }}
                        aria-label="More options"
                        title="More options"
                        className="absolute right-1.5 top-1.5 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white/90 backdrop-blur-sm transition hover:bg-black/85 active:scale-95"
                      >
                        <MoreVertical className="h-3.5 w-3.5" />
                      </button>
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent px-2 pb-1.5 pt-7">
                        <p className="line-clamp-2 text-[11px] font-semibold leading-tight text-white">
                          {playlist.name}
                        </p>
                      </div>
                    </div>
                  );
                }

                const { track, isPinned } = item;
                const inHistory = history.some((h) => h.track.identifier === track.identifier);
                const isActive = Boolean(currentTrackId && track.identifier === currentTrackId);
                return (
                  <div
                    key={`sd-${item.key}`}
                    onClick={() => onEnqueue([track], "now")}
                    onContextMenu={(e) => onTrackContextMenu(e, track, { inHistory })}
                    className={`group relative aspect-square cursor-pointer overflow-hidden rounded-lg bg-[#181818] transition active:scale-[0.98] ${
                      isActive ? "ring-1 ring-white/40" : ""
                    }`}
                  >
                    <TrackArtwork
                      track={track}
                      className="h-full w-full"
                      iconClassName="h-8 w-8"
                    />
                    {isActive ? (
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/55 text-white">
                        {isPlaying ? (
                          <Volume2 className="h-5 w-5" />
                        ) : (
                          <Play className="ml-0.5 h-5 w-5 fill-current" />
                        )}
                      </span>
                    ) : (
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                        <Play className="ml-0.5 h-5 w-5 fill-current" />
                      </span>
                    )}
                    {isPinned && (
                      <span
                        aria-label="Pinned"
                        className="pointer-events-none absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white"
                      >
                        <Pin className="h-2.5 w-2.5 fill-current" />
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTrackContextMenu(e, track, { inHistory });
                      }}
                      aria-label="More options"
                      title="More options"
                      className="absolute right-1.5 top-1.5 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white/90 backdrop-blur-sm transition hover:bg-black/85 active:scale-95"
                    >
                      <MoreVertical className="h-3.5 w-3.5" />
                    </button>
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent px-2 pb-1.5 pt-7">
                      <p
                        style={isActive ? { color: "var(--cadence-accent)" } : undefined}
                        className="line-clamp-2 text-[11px] font-semibold leading-tight text-white"
                      >
                        {track.title}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Listen Again grid */}
            <div className="hidden sm:grid sm:grid-cols-3 sm:gap-4 md:grid-cols-4 xl:grid-cols-5">
            {listenAgainItems.slice(0, 10).map((item) => {
              if (item.kind === "playlist") {
                const { playlist, savedPlaylistId, tracks } = item;
                const isPinnedPlaylist = Boolean(playlist.isPinned);
                return (
                  <div
                    key={item.key}
                    onClick={() => {
                      if (savedPlaylistId) {
                        onPlayPlaylist(savedPlaylistId);
                      } else if (tracks.length > 0) {
                        onEnqueue(tracks, "replace", playlist.name);
                      }
                    }}
                    onContextMenu={(e) => onPlaylistContextMenu(e, playlist)}
                    className="group w-[148px] shrink-0 snap-start cursor-pointer space-y-2.5 sm:w-auto"
                  >
                    <div className="relative aspect-square overflow-hidden rounded-lg bg-[#181818]">
                      <PlaylistArtwork
                        playlist={playlist}
                        className="h-full w-full transition duration-300 group-hover:scale-105 group-hover:brightness-75"
                      />
                      <span className="pointer-events-none absolute inset-0 bg-black/30 opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
                      {!playlist.isLiked && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (savedPlaylistId) {
                              onTogglePinPlaylist(savedPlaylistId);
                            } else {
                              onCreatePlaylistWithTracks(playlist.name, tracks, true);
                            }
                          }}
                          title={
                            isPinnedPlaylist
                              ? "Unpin playlist from Listen again"
                              : "Pin playlist to Listen again"
                          }
                          aria-label={
                            isPinnedPlaylist
                              ? "Unpin playlist from Listen again"
                              : "Pin playlist to Listen again"
                          }
                          className={`absolute left-2.5 top-2.5 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/75 text-white shadow transition ${
                            isPinnedPlaylist
                              ? "opacity-100"
                              : "opacity-100 sm:opacity-0 hover:bg-black sm:group-hover:opacity-100 focus-visible:opacity-100"
                          }`}
                        >
                          <Pin className={`h-3.5 w-3.5 ${isPinnedPlaylist ? "fill-current" : ""}`} />
                        </button>
                      )}
                      <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-200 backdrop-blur-sm">
                        <Disc3 className="h-3 w-3" />
                        {t("home.playlistLabel")}
                      </span>
                      <div className="absolute right-2 top-2 z-10 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (tracks.length > 0) {
                              onEnqueue(tracks, "end", playlist.name);
                            }
                          }}
                          title="Add playlist to queue"
                          className="rounded-full bg-black/75 p-1.5 text-white opacity-0 transition hover:bg-black group-hover:opacity-100 focus-visible:opacity-100"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlaylistContextMenu(e, playlist);
                          }}
                          aria-label="More options"
                          title="More options"
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white/95 opacity-85 transition hover:bg-black [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </div>
                      <span className="pointer-events-none absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-black/80 text-white opacity-0 shadow-lg transition group-hover:opacity-100">
                        <Play className="ml-0.5 h-5 w-5 fill-current" />
                      </span>
                    </div>

                    <div className="min-w-0">
                      <button
                        type="button"
                        data-inline-btn="true"
                        onClick={(e) => {
                          if (savedPlaylistId) {
                            e.stopPropagation();
                            onSelectPlaylist(savedPlaylistId);
                          }
                        }}
                        className="block w-full truncate text-left text-sm font-medium text-white hover:underline"
                      >
                        {playlist.name}
                      </button>
                      <p className="truncate text-xs text-zinc-400">
                        {t("home.playlistLabel")} • {tracks.length} {tracks.length === 1 ? "track" : "tracks"}
                      </p>
                    </div>
                  </div>
                );
              }

              const { track, isPinned } = item;
              const inHistory = history.some((h) => h.track.identifier === track.identifier);
              const isActive = Boolean(currentTrackId && track.identifier === currentTrackId);
              const isDragging = isPinned && dragPinnedId === track.identifier;
              const isDragTarget =
                isPinned &&
                dragPinnedId !== null &&
                dragOverPinnedId === track.identifier &&
                dragPinnedId !== track.identifier;
              return (
                <div
                  key={item.key}
                  draggable={isPinned}
                  onDragStart={(e) => {
                    if (!isPinned) return;
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", track.identifier);
                    setDragPinnedId(track.identifier);
                  }}
                  onDragOver={(e) => {
                    if (!isPinned || !dragPinnedId) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverPinnedId !== track.identifier) {
                      setDragOverPinnedId(track.identifier);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverPinnedId === track.identifier) {
                      setDragOverPinnedId(null);
                    }
                  }}
                  onDrop={(e) => {
                    if (!isPinned) return;
                    e.preventDefault();
                    handlePinnedDrop(track.identifier);
                  }}
                  onDragEnd={() => {
                    setDragPinnedId(null);
                    setDragOverPinnedId(null);
                  }}
                  onClick={() => {
                    if (justDraggedRef.current) return;
                    onEnqueue([track], "now");
                  }}
                  onContextMenu={(e) => onTrackContextMenu(e, track, { inHistory })}
                  className={`group w-[148px] shrink-0 snap-start space-y-2.5 transition sm:w-auto ${
                    isPinned ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                  } ${isDragging ? "opacity-40" : ""} ${
                    isActive ? "-m-1.5 rounded-xl bg-white/[0.08] p-1.5" : ""
                  }`}
                >
                  <div
                    style={
                      isDragTarget ? { boxShadow: "0 0 0 2px var(--cadence-accent)" } : undefined
                    }
                    className="relative aspect-square overflow-hidden rounded-lg bg-[#181818]"
                  >
                    <TrackArtwork
                      track={track}
                      className="h-full w-full transition duration-300 group-hover:scale-105 group-hover:brightness-75"
                      iconClassName="h-12 w-12"
                    />

                    {isActive ? (
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/55 text-white">
                        {isPlaying ? (
                          <Volume2 className="h-7 w-7" />
                        ) : (
                          <Play className="ml-0.5 h-7 w-7 fill-current" />
                        )}
                      </span>
                    ) : (
                      <span className="pointer-events-none absolute inset-0 bg-black/30 opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePinTrack(track);
                      }}
                      title={isPinned ? "Unpin from Listen again" : "Pin to Listen again"}
                      className={`absolute left-2.5 top-2.5 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/75 text-white shadow transition ${
                        isPinned ? "opacity-100" : "opacity-0 hover:bg-black group-hover:opacity-100 focus-visible:opacity-100"
                      }`}
                    >
                      <Pin className={`h-3.5 w-3.5 ${isPinned ? "fill-current" : ""}`} />
                    </button>

                    {isPinned && (
                      <span
                        title="Drag to reorder pin"
                        className="pointer-events-none absolute bottom-2.5 left-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/75 text-zinc-200 opacity-0 shadow transition group-hover:opacity-100"
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                      </span>
                    )}

                    <div className="absolute right-2 top-2 z-10 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEnqueue([track], "end");
                        }}
                        title="Add to queue"
                        className="rounded-full bg-black/75 p-1.5 text-white opacity-0 transition hover:bg-black group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTrackContextMenu(e, track, { inHistory });
                        }}
                        aria-label="More options"
                        title="More options"
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white/95 opacity-85 transition hover:bg-black [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </div>

                    {!isActive && (
                      <span className="pointer-events-none absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-black/80 text-white opacity-0 shadow-lg transition group-hover:opacity-100">
                        <Play className="ml-0.5 h-5 w-5 fill-current" />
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
                      <span> • {sourceLabel(track.sourceName)} • {formatMs(track.duration)}</span>
                    </p>
                  </div>
                </div>
              );
            })}
            </div>
          </>
        ) : (
          <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 scroll-px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 md:grid-cols-4 xl:grid-cols-5">
            {QUICK_PICKS.map((pick) => (
              <button
                key={pick.title}
                type="button"
                onClick={() => onMoodSearch(pick.query, defaultSearchSource)}
                className="group w-[148px] shrink-0 snap-start text-left sm:w-auto"
              >
                <div
                  className={`relative flex aspect-square items-end overflow-hidden rounded-lg bg-gradient-to-br ${pick.gradient} p-3 ring-1 ring-white/10 transition group-hover:ring-white/25 sm:p-4`}
                >
                  <div>
                    <p className="text-sm font-bold text-white sm:text-base">{pick.title}</p>
                    <p className="mt-0.5 text-xs text-zinc-300">{pick.subtitle}</p>
                  </div>
                  <span className="absolute bottom-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition group-hover:opacity-100">
                    <Play className="ml-0.5 h-4 w-4 fill-current" />
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Recommended for today */}
      {hasSeedSource && (recsLoading || (recs && recs.tracks.length > 0)) && (
        <section className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                <Sparkles className="h-3 w-3" style={{ color: "var(--cadence-accent)" }} />
                {recs?.basedOn && recs.basedOn.length > 0
                  ? `Based on ${recs.basedOn.slice(0, 2).join(", ")}`
                  : "Picked from your listening history"}
              </p>
              <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                Recommended for today
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(recs?.tracks?.length ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => onEnqueue(recs!.tracks, "replace", "Recommended for today")}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/15"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Play all
                </button>
              )}
              <button
                type="button"
                disabled={recsLoading}
                onClick={() => void fetchRecommendations(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-white/25 hover:bg-white/10 hover:text-white disabled:opacity-45"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${recsLoading ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
          </div>

          {recsLoading && (!recs || recs.tracks.length === 0) ? (
            <>
              <div className="no-scrollbar -mx-4 grid grid-flow-col grid-rows-4 auto-cols-[min(84vw,330px)] gap-x-3 gap-y-1.5 overflow-x-auto px-4 scroll-px-4 pb-1 snap-x snap-mandatory sm:hidden">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="flex min-w-0 snap-start items-center gap-3 py-1 pr-1">
                    <div className="h-12 w-12 shrink-0 animate-pulse rounded-md bg-white/[0.06]" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/[0.06]" />
                      <div className="h-3 w-1/2 animate-pulse rounded bg-white/[0.04]" />
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden sm:grid sm:grid-cols-3 sm:gap-4 md:grid-cols-4 xl:grid-cols-5">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="space-y-2.5">
                    <div className="aspect-square animate-pulse rounded-lg bg-white/[0.06]" />
                    <div className="h-4 w-3/4 animate-pulse rounded bg-white/[0.06]" />
                    <div className="h-3 w-1/2 animate-pulse rounded bg-white/[0.04]" />
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              {/* Mobile 4-row horizontal snap-paged Quick Picks shelf */}
              <div className="no-scrollbar -mx-4 grid grid-flow-col grid-rows-4 auto-cols-[min(84vw,330px)] gap-x-3 gap-y-1.5 overflow-x-auto px-4 scroll-px-4 pb-1 snap-x snap-mandatory sm:hidden">
                {(recs?.tracks ?? []).map((track) => {
                  const isActive = Boolean(currentTrackId && track.identifier === currentTrackId);
                  return (
                    <div
                      key={`rec-m-${track.identifier}`}
                      onClick={() => onEnqueue([track], "now")}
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
                          <span> · {sourceLabel(track.sourceName)}</span>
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

              {/* Desktop Recommendations grid */}
              <div className="hidden sm:grid sm:grid-cols-3 sm:gap-4 md:grid-cols-4 xl:grid-cols-5">
                {(recs?.tracks ?? []).slice(0, 10).map((track) => {
                  const isActive = Boolean(currentTrackId && track.identifier === currentTrackId);
                  return (
                    <div
                      key={`rec-${track.identifier}`}
                      onClick={() => onEnqueue([track], "now")}
                      onContextMenu={(e) => onTrackContextMenu(e, track)}
                      className={`group cursor-pointer space-y-2.5 ${
                        isActive ? "-m-1.5 rounded-xl bg-white/[0.08] p-1.5" : ""
                      }`}
                    >
                      <div className="relative aspect-square overflow-hidden rounded-lg bg-[#181818]">
                        <TrackArtwork
                          track={track}
                          className="h-full w-full transition duration-300 group-hover:scale-105 group-hover:brightness-75"
                          iconClassName="h-12 w-12"
                        />

                        {isActive ? (
                          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/55 text-white">
                            {isPlaying ? (
                              <Volume2 className="h-7 w-7" />
                            ) : (
                              <Play className="ml-0.5 h-7 w-7 fill-current" />
                            )}
                          </span>
                        ) : (
                          <span className="pointer-events-none absolute inset-0 bg-black/30 opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
                        )}

                        <div className="absolute right-2 top-2 z-10 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEnqueue([track], "end");
                            }}
                            title="Add to queue"
                            className="rounded-full bg-black/75 p-1.5 text-white opacity-0 transition hover:bg-black group-hover:opacity-100 focus-visible:opacity-100"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onTrackContextMenu(e, track);
                            }}
                            aria-label="More options"
                            title="More options"
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white/95 opacity-85 transition hover:bg-black [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </div>

                        {!isActive && (
                          <span className="pointer-events-none absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-black/80 text-white opacity-0 shadow-lg transition group-hover:opacity-100">
                            <Play className="ml-0.5 h-5 w-5 fill-current" />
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
                          <span> • {sourceLabel(track.sourceName)} • {formatMs(track.duration)}</span>
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      {/* Community Playlists (above Your playlists, under Recommended for today) */}
      {communityPlaylists.length > 0 && (
        <section className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                <Users className="h-3 w-3" style={{ color: "var(--cadence-accent)" }} />
                {guildName ? `Shared in ${guildName}` : "Shared server playlists"}
              </p>
              <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                {t("library.communityPlaylists")}
              </h2>
            </div>
          </div>

          <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 scroll-px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 md:grid-cols-4 xl:grid-cols-5">
            {communityPlaylists.map((pl) => (
              <div
                key={pl.id}
                onClick={() => onSelectPlaylist(pl.id)}
                onContextMenu={(e) => onPlaylistContextMenu(e, pl)}
                className="group w-[148px] shrink-0 snap-start cursor-pointer space-y-2.5 sm:w-auto"
              >
                <div className="relative aspect-square overflow-hidden rounded-lg bg-[#181818] ring-1 ring-white/10">
                  <PlaylistArtwork
                    playlist={pl}
                    className="h-full w-full transition duration-300 group-hover:scale-105 group-hover:brightness-75"
                  />
                  <span className="pointer-events-none absolute inset-0 bg-black/30 opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
                  <span
                    title="Community playlist"
                    className="absolute left-2.5 top-2.5 z-10 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-zinc-100 shadow"
                  >
                    <Users className="h-3 w-3" />
                    Server
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlaylistContextMenu(e, pl);
                    }}
                    aria-label="More options"
                    title="More options"
                    className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white/95 opacity-100 backdrop-blur-sm transition hover:bg-black [@media(hover:hover)]:sm:opacity-0 [@media(hover:hover)]:sm:group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </button>
                  {pl.tracks.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlayPlaylist(pl.id);
                      }}
                      title="Play playlist"
                      className="absolute bottom-2.5 right-2.5 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/80 text-white opacity-0 shadow-lg transition hover:scale-105 group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <Play className="ml-0.5 h-5 w-5 fill-current" />
                    </button>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">{pl.name}</p>
                  <p className="truncate text-xs text-zinc-400">
                    {pl.tracks.length} {pl.tracks.length === 1 ? "track" : "tracks"}
                    {pl.createdBy ? ` • by ${pl.createdBy.username}` : ""}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Your Playlists */}
      {playlists.length > 0 && (
        <section className="min-w-0 space-y-4">
          <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">Your playlists</h2>
          <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 scroll-px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 md:grid-cols-4 xl:grid-cols-5">
            {playlists.map((pl) => (
              <div
                key={pl.id}
                onClick={() => onSelectPlaylist(pl.id)}
                onContextMenu={(e) => onPlaylistContextMenu(e, pl)}
                className="group w-[148px] shrink-0 snap-start cursor-pointer space-y-2.5 sm:w-auto"
              >
                <div className="relative aspect-square overflow-hidden rounded-lg bg-[#181818] ring-1 ring-white/10">
                  <PlaylistArtwork
                    playlist={pl}
                    className="h-full w-full transition duration-300 group-hover:scale-105 group-hover:brightness-75"
                  />
                  <span className="pointer-events-none absolute inset-0 bg-black/30 opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
                  {(pl.sourceUrl || (pl.isPinned && !pl.isLiked)) && (
                    <div className="absolute left-2 top-2 z-10 flex items-center gap-1">
                      {pl.sourceUrl && (
                        <span
                          title="Synced online playlist"
                          className="flex h-6 w-6 items-center justify-center rounded-full bg-black/75 text-zinc-200 shadow"
                        >
                          <RefreshCw className="h-3 w-3" />
                        </span>
                      )}
                      {pl.isPinned && !pl.isLiked && (
                        <span
                          title="Pinned playlist"
                          className="flex h-6 w-6 items-center justify-center rounded-full bg-black/75 text-white shadow"
                        >
                          <Pin className="h-3 w-3 fill-current" />
                        </span>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlaylistContextMenu(e, pl);
                    }}
                    aria-label="More options"
                    title="More options"
                    className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white/95 opacity-100 backdrop-blur-sm transition hover:bg-black [@media(hover:hover)]:sm:opacity-0 [@media(hover:hover)]:sm:group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </button>
                  {pl.tracks.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlayPlaylist(pl.id);
                      }}
                      title="Play playlist"
                      className="absolute bottom-2.5 right-2.5 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/80 text-white opacity-0 shadow-lg transition hover:scale-105 group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <Play className="ml-0.5 h-5 w-5 fill-current" />
                    </button>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">{pl.name}</p>
                  <p className="flex items-center gap-1 truncate text-xs text-zinc-400">
                    {pl.isLiked ? (
                      <>
                        <Pin className="h-3 w-3 shrink-0 fill-current text-zinc-400" />
                        <span>
                          Auto playlist • {pl.tracks.length}{" "}
                          {pl.tracks.length === 1 ? "track" : "tracks"}
                        </span>
                      </>
                    ) : pl.isPinned ? (
                      <>
                        <Pin className="h-3 w-3 shrink-0 fill-current text-zinc-400" />
                        <span>
                          Pinned • {pl.tracks.length}{" "}
                          {pl.tracks.length === 1 ? "track" : "tracks"}
                        </span>
                      </>
                    ) : (
                      <span>
                        {pl.tracks.length} {pl.tracks.length === 1 ? "track" : "tracks"}
                      </span>
                    )}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
