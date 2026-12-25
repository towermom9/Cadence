import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type MouseEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  Disc3,
  LayoutGrid,
  Link2,
  List,
  ListMusic,
  Loader2,
  MoreVertical,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Users,
} from "lucide-react";
import type {
  EnqueueMode,
  HistoryEntryDTO,
  PlaylistDTO,
  PlaylistSortMode,
  TrackDTO,
} from "@shared/types";
import { formatMs, sourceLabel } from "../utils/format";
import { PLAYLIST_SORT_OPTIONS, playlistSortLabel } from "../utils/playlists";
import { useI18n } from "../i18n";
import { ArtistLinks } from "./ArtistLinks";
import type { TrackMenuContext } from "./ContextMenu";
import { MobilePopupSheet } from "./MobilePopupSheet";
import { PlaylistArtwork } from "./PlaylistArtwork";
import { TrackArtwork } from "./TrackArtwork";
import { WrappedStatsPanel } from "./WrappedStatsPanel";

interface Props {
  playlists: PlaylistDTO[];
  communityPlaylists?: PlaylistDTO[];
  guildId?: string | null;
  guildName?: string;
  monthlyWrappedDm?: boolean;
  onToggleMonthlyWrappedDm?: (enabled: boolean) => void;
  onToast?: (level: "info" | "success" | "error", message: string) => void;
  playlistSort: PlaylistSortMode;
  history: HistoryEntryDTO[];
  historyTotal?: number;
  historyHasMore?: boolean;
  loadingMoreHistory?: boolean;
  initialTab?: "playlists" | "community" | "wrapped" | "history";
  onCreatePlaylist: (name: string) => void;
  onCreateCommunityPlaylist?: (name: string) => void;
  onImportPlaylist: (url: string, name?: string) => void;
  onSetPlaylistSort: (sort: PlaylistSortMode) => void;
  onReorderPlaylists: (playlistIds: string[]) => void;
  onTogglePinPlaylist: (playlistId: string) => void;
  onSelectPlaylist: (playlistId: string) => void;
  onPlayPlaylist: (playlistId: string) => void;
  onPlayCommunityPlaylist?: (playlistId: string) => void;
  onEnqueue: (tracks: TrackDTO[], mode: EnqueueMode, sourceLabel?: string) => void;
  onLoadMoreHistory?: () => void;
  onClearHistory: () => void;
  onOpenArtist: (artistName: string, seedTrack?: TrackDTO | null) => void;
  onTrackContextMenu: (e: MouseEvent, track: TrackDTO, ctx?: TrackMenuContext) => void;
  onPlaylistContextMenu: (e: MouseEvent, playlist: PlaylistDTO) => void;
}

type HistoryDisplayItem =
  | { kind: "entry"; entry: HistoryEntryDTO }
  | { kind: "playlist"; key: string; playlistName: string; entries: HistoryEntryDTO[] };

export function LibraryView({
  playlists,
  communityPlaylists = [],
  guildId = null,
  guildName,
  monthlyWrappedDm = false,
  onToggleMonthlyWrappedDm,
  onToast,
  playlistSort,
  history,
  historyTotal,
  historyHasMore = false,
  loadingMoreHistory = false,
  initialTab = "playlists",
  onCreatePlaylist,
  onCreateCommunityPlaylist,
  onImportPlaylist,
  onSetPlaylistSort,
  onReorderPlaylists,
  onTogglePinPlaylist,
  onSelectPlaylist,
  onPlayPlaylist,
  onPlayCommunityPlaylist,
  onEnqueue,
  onLoadMoreHistory,
  onClearHistory,
  onOpenArtist,
  onTrackContextMenu,
  onPlaylistContextMenu,
}: Props) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"playlists" | "community" | "wrapped" | "history">(initialTab);
  const [newName, setNewName] = useState("");
  const [newCommunityName, setNewCommunityName] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importUrl, setImportUrl] = useState("");
  const [importName, setImportName] = useState("");
  const [sortOpen, setSortOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"list" | "grid">(() => {
    if (typeof window === "undefined") return "list";
    try {
      const saved = window.localStorage.getItem("cadence:libraryViewMode");
      return saved === "grid" || saved === "list" ? saved : "list";
    } catch {
      return "list";
    }
  });
  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  const [createSheetTab, setCreateSheetTab] = useState<"create" | "import">("create");
  const [isPhone, setIsPhone] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 640 : false
  );
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false
  );
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [visibleHistoryLimit, setVisibleHistoryLimit] = useState(40);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const sortRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (tab !== "history") {
      setVisibleHistoryLimit(40);
      setConfirmClearHistory(false);
    }
  }, [tab]);

  useEffect(() => {
    if (history.length === 0) {
      setConfirmClearHistory(false);
    }
  }, [history.length]);

  useEffect(() => {
    if (!confirmClearHistory) return;
    const timer = setTimeout(() => {
      setConfirmClearHistory(false);
    }, 4000);
    return () => clearTimeout(timer);
  }, [confirmClearHistory]);

  const historyDisplayItems = useMemo<HistoryDisplayItem[]>(() => {
    const items: HistoryDisplayItem[] = [];
    let i = 0;
    while (i < history.length) {
      const current = history[i];
      const plName = current.playlistName?.trim();
      if (plName) {
        const group: HistoryEntryDTO[] = [current];
        let j = i + 1;
        while (j < history.length && history[j].playlistName?.trim() === plName) {
          group.push(history[j]);
          j++;
        }
        if (group.length > 1) {
          items.push({
            kind: "playlist",
            key: `pl-${current.id}-${plName}`,
            playlistName: plName,
            entries: group,
          });
          i = j;
          continue;
        }
      }
      items.push({ kind: "entry", entry: current });
      i++;
    }
    return items;
  }, [history]);

  const visibleHistoryItems = useMemo(
    () => historyDisplayItems.slice(0, visibleHistoryLimit),
    [historyDisplayItems, visibleHistoryLimit]
  );

  const resolvedHistoryTotal = Math.max(history.length, historyTotal ?? history.length);
  const hasMoreRendered = visibleHistoryLimit < historyDisplayItems.length;

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const phoneMq = window.matchMedia("(max-width: 639px)");
    const compactMq = window.matchMedia("(max-width: 1023px)");
    const updatePhone = () => setIsPhone(phoneMq.matches);
    const updateCompact = () => setIsCompactViewport(compactMq.matches);
    updatePhone();
    updateCompact();
    phoneMq.addEventListener?.("change", updatePhone);
    compactMq.addEventListener?.("change", updateCompact);
    return () => {
      phoneMq.removeEventListener?.("change", updatePhone);
      compactMq.removeEventListener?.("change", updateCompact);
    };
  }, []);

  useEffect(() => {
    if (!sortOpen || isCompactViewport) return;
    const onDocClick = (e: globalThis.MouseEvent) => {
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) {
        setSortOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSortOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [sortOpen, isCompactViewport]);

  const toggleViewMode = () => {
    setViewMode((prev) => {
      const next = prev === "list" ? "grid" : "list";
      try {
        window.localStorage.setItem("cadence:libraryViewMode", next);
      } catch {
        // Ignore storage quota or access errors
      }
      return next;
    });
  };

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreatePlaylist(newName.trim());
    setNewName("");
  };

  const handleCreateCommunity = (e: FormEvent) => {
    e.preventDefault();
    if (!newCommunityName.trim() || !onCreateCommunityPlaylist) return;
    onCreateCommunityPlaylist(newCommunityName.trim());
    setNewCommunityName("");
  };

  const handleImportSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!importUrl.trim()) return;
    onImportPlaylist(importUrl.trim(), importName.trim() || undefined);
    setImportUrl("");
    setImportName("");
    setImportOpen(false);
  };

  const customPlaylists = playlists.filter((p) => !p.isLiked);

  const moveCustomPlaylist = (playlistId: string, delta: -1 | 1) => {
    const ids = customPlaylists.map((p) => p.id);
    const idx = ids.indexOf(playlistId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[idx], next[target]] = [next[target], next[idx]];
    onReorderPlaylists(next);
  };

  const handleDropOn = (targetId: string) => {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      setDragOverId(null);
      return;
    }
    const ids = customPlaylists.map((p) => p.id);
    const fromIdx = ids.indexOf(dragId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx >= 0 && toIdx >= 0) {
      const next = [...ids];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      onReorderPlaylists(next);
    }
    setDragId(null);
    setDragOverId(null);
  };

  return (
    <div className="w-full min-w-0 space-y-6">
      <div className="flex flex-col gap-3 border-b border-white/10 pb-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
        <div className="no-scrollbar -mx-4 flex max-w-[calc(100%+2rem)] items-center gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:max-w-full sm:px-0">
          <button
            type="button"
            onClick={() => setTab("playlists")}
            className={`shrink-0 whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium transition ${
              tab === "playlists"
                ? "bg-white text-black"
                : "bg-white/[0.06] text-zinc-300 hover:bg-white/12"
            }`}
          >
            {t("library.playlists")} ({playlists.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("community")}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium transition ${
              tab === "community"
                ? "bg-white text-black"
                : "bg-white/[0.06] text-zinc-300 hover:bg-white/12"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            {t("library.community")} ({communityPlaylists.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("wrapped")}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium transition ${
              tab === "wrapped"
                ? "bg-white text-black"
                : "bg-white/[0.06] text-zinc-300 hover:bg-white/12"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Wrapped
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`shrink-0 whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium transition ${
              tab === "history"
                ? "bg-white text-black"
                : "bg-white/[0.06] text-zinc-300 hover:bg-white/12"
            }`}
          >
            {t("library.history")} ({resolvedHistoryTotal})
          </button>
        </div>

        {tab === "playlists" && (
          <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 sm:justify-start lg:w-auto">
            {/* YTM-style Sort by pill + dropdown */}
            <div ref={sortRef} className="relative">
              <button
                type="button"
                onClick={() => setSortOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-sm font-medium text-zinc-100 transition hover:bg-white/12"
              >
                <span>{playlistSortLabel(playlistSort)}</span>
                <ChevronDown className="h-4 w-4 text-zinc-400" />
              </button>

              {sortOpen && !isCompactViewport && (
                <div className="animate-popover-in absolute left-0 top-10 z-30 w-52 overflow-hidden rounded-xl border border-white/12 bg-[#212121] py-1.5 shadow-2xl sm:left-auto sm:right-0">
                  <div className="border-b border-white/10 px-4 py-2 text-xs font-semibold text-zinc-400">
                    Sort by
                  </div>
                  {PLAYLIST_SORT_OPTIONS.map((opt) => {
                    const active = opt.id === playlistSort;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onSetPlaylistSort(opt.id);
                          setSortOpen(false);
                        }}
                        className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm text-zinc-100 transition hover:bg-white/10"
                      >
                        <Check
                          className={`h-4 w-4 shrink-0 ${
                            active ? "text-white opacity-100" : "opacity-0"
                          }`}
                        />
                        <span className={active ? "font-semibold text-white" : "text-zinc-200"}>
                          {opt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleViewMode}
              aria-label="Toggle library layout"
              title={viewMode === "list" ? "Switch to grid view" : "Switch to list view"}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-zinc-200 transition hover:bg-white/12 sm:hidden"
            >
              {viewMode === "list" ? (
                <LayoutGrid className="h-4 w-4" />
              ) : (
                <List className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setImportOpen((v) => !v)}
              className={`hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm font-medium transition sm:inline-flex ${
                importOpen
                  ? "border-white bg-white/15 text-white"
                  : "border-white/15 bg-white/[0.06] text-zinc-200 hover:bg-white/12"
              }`}
            >
              <Link2 className="h-4 w-4" />
              {t("library.importUrl")}
            </button>

            <form onSubmit={handleCreate} className="hidden w-full min-w-0 items-center gap-2 sm:flex sm:w-auto">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t("library.newPlaylistPlaceholder")}
                className="min-w-0 flex-1 rounded-full border border-white/15 bg-[#121212] px-4 py-1.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40 sm:w-52 sm:flex-none"
              />
              <button
                type="submit"
                disabled={!newName.trim()}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-4 py-1.5 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
                {t("common.create")}
              </button>
            </form>
          </div>
        )}

        {tab === "community" && onCreateCommunityPlaylist && (
          <form onSubmit={handleCreateCommunity} className="hidden w-full min-w-0 items-center gap-2 sm:flex sm:w-auto">
            <input
              type="text"
              value={newCommunityName}
              onChange={(e) => setNewCommunityName(e.target.value)}
              placeholder={t("library.newCommunityPlaceholder")}
              className="min-w-0 flex-1 rounded-full border border-white/15 bg-[#121212] px-4 py-1.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40 sm:w-52 sm:flex-none"
            />
            <button
              type="submit"
              disabled={!newCommunityName.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-4 py-1.5 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
              {t("common.create")}
            </button>
          </form>
        )}

        {tab === "history" && history.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (!confirmClearHistory) {
                setConfirmClearHistory(true);
                return;
              }
              setConfirmClearHistory(false);
              onClearHistory();
            }}
            onBlur={() => setConfirmClearHistory(false)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-medium transition ${
              confirmClearHistory
                ? "border-rose-500/60 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30"
                : "border-white/15 bg-white/[0.04] text-zinc-200 hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-200"
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {confirmClearHistory ? "Confirm clear?" : t("home.clearHistory")}
          </button>
        )}
      </div>

      {tab === "playlists" && (
        <>
          {importOpen && (
            <form
              onSubmit={handleImportSubmit}
              className="hidden flex-col gap-2.5 rounded-xl border border-white/12 bg-[#141414] p-4 sm:flex sm:flex-row sm:items-center"
            >
              <input
                type="url"
                value={importUrl}
                onChange={(e) => setImportUrl(e.target.value)}
                placeholder="Paste YouTube, Spotify, or SoundCloud playlist URL..."
                autoFocus
                className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#0b0b0b] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40"
              />
              <input
                type="text"
                value={importName}
                onChange={(e) => setImportName(e.target.value)}
                placeholder="Custom name (optional)"
                className="sm:w-52 rounded-lg border border-white/15 bg-[#0b0b0b] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={!importUrl.trim()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-40"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Save &amp; Sync
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="rounded-full px-3 py-2 text-xs text-zinc-400 hover:text-white"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {playlists.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-[#121212] p-12 text-center">
              <Disc3 className="mx-auto h-10 w-10 text-zinc-600" />
              <p className="mt-3 text-sm font-medium text-white">No playlists yet</p>
              <p className="mt-1 text-xs text-zinc-400">
                Create a playlist above, or click Import URL to save and sync an online playlist.
              </p>
            </div>
          ) : (
            <>
              {viewMode === "list" && (
                <div className="space-y-1 sm:hidden">
                  {playlists.map((pl) => (
                    <div
                      key={`m-list-${pl.id}`}
                      onClick={() => onSelectPlaylist(pl.id)}
                      onContextMenu={(e) => onPlaylistContextMenu(e, pl)}
                      className="flex cursor-pointer items-center gap-3 rounded-lg p-1.5 transition hover:bg-white/[0.05] active:bg-white/[0.08]"
                    >
                      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-md bg-[#181818] ring-1 ring-white/10">
                        <PlaylistArtwork playlist={pl} className="h-full w-full" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-semibold text-white">{pl.name}</p>
                        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-zinc-400">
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
                          {pl.sourceUrl && (
                            <RefreshCw
                              className="ml-0.5 h-3 w-3 shrink-0 text-zinc-400"
                              aria-label="Synced with online playlist"
                            />
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlaylistContextMenu(e, pl);
                        }}
                        aria-label={`Options for ${pl.name}`}
                        className="shrink-0 rounded-full p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div
                className={
                  viewMode === "list"
                    ? "hidden gap-4 sm:grid sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5"
                    : "grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5"
                }
              >
                {playlists.map((pl) => {
                const canReorder = playlistSort === "manual" && !pl.isLiked;
                const customIdx = canReorder ? customPlaylists.findIndex((c) => c.id === pl.id) : -1;
                return (
                  <div
                    key={pl.id}
                    draggable={canReorder}
                    onDragStart={() => canReorder && setDragId(pl.id)}
                    onDragOver={(e: DragEvent<HTMLDivElement>) => {
                      if (!canReorder || !dragId || dragId === pl.id) return;
                      e.preventDefault();
                      setDragOverId(pl.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverId === pl.id) setDragOverId(null);
                    }}
                    onDrop={(e: DragEvent<HTMLDivElement>) => {
                      if (!canReorder) return;
                      e.preventDefault();
                      handleDropOn(pl.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setDragOverId(null);
                    }}
                    onClick={() => onSelectPlaylist(pl.id)}
                    onContextMenu={(e) => onPlaylistContextMenu(e, pl)}
                    className={`group cursor-pointer space-y-2.5 rounded-xl transition ${
                      dragOverId === pl.id ? "ring-2 ring-white/50 p-1 -m-1" : ""
                    } ${dragId === pl.id ? "opacity-50" : ""}`}
                  >
                    <div className="relative aspect-square overflow-hidden rounded-lg bg-[#181818] ring-1 ring-white/10">
                      <PlaylistArtwork
                        playlist={pl}
                        className="h-full w-full transition duration-300 group-hover:brightness-75"
                      />
                      {pl.sourceUrl && (
                        <span
                          title="Synced with online playlist"
                          className="absolute left-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/75 text-zinc-200 shadow"
                        >
                          <RefreshCw className="h-3 w-3" />
                        </span>
                      )}
                      {!pl.isLiked && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePinPlaylist(pl.id);
                          }}
                          title={pl.isPinned ? "Unpin playlist" : "Pin playlist"}
                          className={`absolute top-2.5 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/75 text-white shadow transition ${
                            pl.sourceUrl ? "left-10" : "left-2.5"
                          } ${pl.isPinned ? "opacity-100" : "opacity-0 hover:bg-black group-hover:opacity-100"}`}
                        >
                          <Pin className={`h-3.5 w-3.5 ${pl.isPinned ? "fill-current" : ""}`} />
                        </button>
                      )}
                      {canReorder && customPlaylists.length > 1 && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-2 top-2 flex items-center gap-1 opacity-0 transition group-hover:opacity-100"
                        >
                          <button
                            type="button"
                            disabled={customIdx <= 0}
                            onClick={() => moveCustomPlaylist(pl.id, -1)}
                            title="Move earlier"
                            className="rounded-full bg-black/75 p-1 text-zinc-200 hover:bg-black hover:text-white disabled:opacity-35"
                          >
                            <ArrowLeft className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={customIdx >= customPlaylists.length - 1}
                            onClick={() => moveCustomPlaylist(pl.id, 1)}
                            title="Move later"
                            className="rounded-full bg-black/75 p-1 text-zinc-200 hover:bg-black hover:text-white disabled:opacity-35"
                          >
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                      {pl.tracks.length > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlayPlaylist(pl.id);
                          }}
                          title="Play playlist"
                          className="absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-black/80 text-white opacity-0 shadow-lg transition hover:scale-105 group-hover:opacity-100"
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
                );
              })}
              </div>
            </>
          )}
        </>
      )}

      {tab === "community" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.03] px-4 py-3 text-xs text-zinc-300">
            <span className="inline-flex items-center gap-2">
              <Users className="h-4 w-4 text-zinc-400" />
              <span>
                {guildId ? (
                  <>
                    Shared playlists for{" "}
                    <strong className="text-white">{guildName || "this server"}</strong> - everyone
                    in this server can contribute songs and see who added each track.
                  </>
                ) : (
                  "Select a Discord server in the top right to view or create Community playlists."
                )}
              </span>
            </span>
          </div>

          {!guildId ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-[#121212] p-12 text-center">
              <Users className="mx-auto h-10 w-10 text-zinc-600" />
              <p className="mt-3 text-sm font-medium text-white">No server selected</p>
              <p className="mt-1 text-xs text-zinc-400">
                Choose a Discord server from the server menu in the top bar to browse and create shared playlists.
              </p>
            </div>
          ) : communityPlaylists.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-[#121212] p-12 text-center">
              <Users className="mx-auto h-10 w-10 text-zinc-600" />
              <p className="mt-3 text-sm font-medium text-white">No community playlists yet</p>
              <p className="mt-1 text-xs text-zinc-400">
                Create a shared playlist above so anyone in {guildName || "this server"} can add songs together.
              </p>
            </div>
          ) : (
            <>
              {viewMode === "list" && (
                <div className="space-y-1 sm:hidden">
                  {communityPlaylists.map((pl) => (
                    <div
                      key={`m-community-${pl.id}`}
                      onClick={() => onSelectPlaylist(pl.id)}
                      onContextMenu={(e) => onPlaylistContextMenu(e, pl)}
                      className="flex cursor-pointer items-center gap-3 rounded-lg p-1.5 transition hover:bg-white/[0.05] active:bg-white/[0.08]"
                    >
                      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-md bg-[#181818] ring-1 ring-white/10">
                        <PlaylistArtwork playlist={pl} className="h-full w-full" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-semibold text-white">{pl.name}</p>
                        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-zinc-400">
                          <span className="truncate">
                            {pl.tracks.length} {pl.tracks.length === 1 ? "track" : "tracks"}
                            {pl.createdBy ? ` • by ${pl.createdBy.username}` : ""}
                          </span>
                          {pl.sourceUrl && (
                            <RefreshCw
                              className="ml-0.5 h-3 w-3 shrink-0 text-zinc-400"
                              aria-label="Synced with online playlist"
                            />
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlaylistContextMenu(e, pl);
                        }}
                        aria-label={`Options for ${pl.name}`}
                        className="shrink-0 rounded-full p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div
                className={
                  viewMode === "list"
                    ? "hidden gap-4 sm:grid sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5"
                    : "grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5"
                }
              >
                {communityPlaylists.map((pl) => (
                <div
                  key={pl.id}
                  onClick={() => onSelectPlaylist(pl.id)}
                  onContextMenu={(e) => onPlaylistContextMenu(e, pl)}
                  className="group cursor-pointer space-y-2.5 rounded-xl transition"
                >
                  <div className="relative aspect-square overflow-hidden rounded-lg bg-[#181818] ring-1 ring-white/10">
                    <PlaylistArtwork
                      playlist={pl}
                      className="h-full w-full transition duration-300 group-hover:brightness-75"
                    />
                    <span
                      title="Community playlist"
                      className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-zinc-100 shadow"
                    >
                      <Users className="h-3 w-3" />
                      Server
                    </span>
                    {pl.tracks.length > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onPlayCommunityPlaylist) {
                            onPlayCommunityPlaylist(pl.id);
                          } else {
                            onPlayPlaylist(pl.id);
                          }
                        }}
                        title="Play playlist"
                        className="absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-black/80 text-white opacity-0 shadow-lg transition hover:scale-105 group-hover:opacity-100"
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
            </>
          )}
        </>
      )}

      {tab === "wrapped" && (
        <WrappedStatsPanel
          guildId={guildId}
          guildName={guildName}
          monthlyWrappedDm={monthlyWrappedDm}
          onToggleMonthlyWrappedDm={(enabled) => onToggleMonthlyWrappedDm?.(enabled)}
          onOpenArtist={onOpenArtist}
          onToast={onToast}
        />
      )}

      {tab === "history" && (
        <>
          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-[#121212] p-10 text-center text-sm text-zinc-400">
              Songs you play will show up here.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="divide-y divide-white/8 rounded-xl border border-white/8 bg-[#121212]">
                {visibleHistoryItems.map((item, idx) => {
                  const deferredRowClass = idx >= 12 ? "cadence-deferred-row" : "";
                  if (item.kind === "playlist") {
                    const expanded = Boolean(expandedGroups[item.key]);
                    const tracksForPlay = item.entries.toReversed().map((e) => e.track);
                    const coverTrack = item.entries[0]?.track;
                    const normName = item.playlistName.trim().toLowerCase();
                    const savedPl =
                      playlists.find((p) => p.name.trim().toLowerCase() === normName) ?? null;
                    const uniqueTracks: TrackDTO[] = [];
                    const seenIds = new Set<string>();
                    for (const t of tracksForPlay) {
                      if (!seenIds.has(t.identifier)) {
                        seenIds.add(t.identifier);
                        uniqueTracks.push(t);
                      }
                    }
                    const latestPlayedAt = item.entries[0]?.playedAt ?? Date.now();
                    const contextPlaylist: PlaylistDTO = savedPl ?? {
                      id: `history-pl:${normName}`,
                      name: item.playlistName,
                      tracks: uniqueTracks,
                      createdAt: latestPlayedAt,
                      updatedAt: latestPlayedAt,
                    };
                    return (
                      <div key={item.key} className={`divide-y divide-white/[0.05] ${deferredRowClass}`.trim()}>
                        <div
                          onContextMenu={(e) => onPlaylistContextMenu(e, contextPlaylist)}
                          onClick={() =>
                            setExpandedGroups((prev) => ({
                              ...prev,
                              [item.key]: !prev[item.key],
                            }))
                          }
                          className="flex cursor-pointer items-center gap-3 px-4 py-2.5 transition hover:bg-white/[0.04]"
                        >
                          <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded">
                            <TrackArtwork
                              track={coverTrack}
                              className="h-10 w-10"
                              iconClassName="h-4 w-4"
                            />
                            <span className="absolute bottom-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded bg-black/80 text-white">
                              <ListMusic className="h-2.5 w-2.5" />
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-white">
                              {item.playlistName}
                            </p>
                            <p className="truncate text-xs text-zinc-400">
                              Playlist • {item.entries.length} tracks played
                            </p>
                          </div>
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                onEnqueue(tracksForPlay, "replace", item.playlistName)
                              }
                              title="Play playlist"
                              className="rounded-full p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                            >
                              <Play className="h-4 w-4 fill-current" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onEnqueue(tracksForPlay, "end", item.playlistName)
                              }
                              title="Add playlist to queue"
                              className="rounded-full p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedGroups((prev) => ({
                                  ...prev,
                                  [item.key]: !prev[item.key],
                                }))
                              }
                              title={expanded ? "Collapse tracks" : "Show tracks"}
                              className="rounded-full p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                            >
                              {expanded ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        {expanded && (
                          <div className="divide-y divide-white/[0.04] bg-black/25 pl-8">
                            {item.entries.map((entry) => (
                              <div
                                key={entry.id}
                                onClick={() => onEnqueue([entry.track], "now")}
                                onContextMenu={(e) =>
                                  onTrackContextMenu(e, entry.track, {
                                    historyId: entry.id,
                                    inHistory: true,
                                  })
                                }
                                className="flex cursor-pointer items-center gap-3 px-4 py-2 transition hover:bg-white/[0.04]"
                              >
                                <TrackArtwork
                                  track={entry.track}
                                  className="h-8 w-8 shrink-0 rounded"
                                  iconClassName="h-3.5 w-3.5"
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs font-medium text-zinc-100">
                                    {entry.track.title}
                                  </p>
                                  <p className="truncate text-[11px] text-zinc-400">
                                    <ArtistLinks
                                      author={entry.track.author}
                                      track={entry.track}
                                      onOpenArtist={onOpenArtist}
                                    />
                                    <span>
                                      {" "}
                                      • {sourceLabel(entry.track.sourceName)} •{" "}
                                      {formatMs(entry.track.duration)}
                                    </span>
                                  </p>
                                </div>
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="flex items-center gap-0.5"
                                >
                                  <button
                                    type="button"
                                    onClick={() => onEnqueue([entry.track], "now")}
                                    title="Play now"
                                    className="rounded-full p-1.5 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                                  >
                                    <Play className="h-3.5 w-3.5 fill-current" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onEnqueue([entry.track], "end")}
                                    title="Add to queue"
                                    className="rounded-full p-1.5 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  }

                  const entry = item.entry;
                  return (
                    <div
                      key={entry.id}
                      onClick={() => onEnqueue([entry.track], "now")}
                      onContextMenu={(e) =>
                        onTrackContextMenu(e, entry.track, { historyId: entry.id, inHistory: true })
                      }
                      className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 transition hover:bg-white/[0.04] ${deferredRowClass}`.trim()}
                    >
                      <TrackArtwork
                        track={entry.track}
                        className="h-10 w-10 shrink-0 rounded"
                        iconClassName="h-4 w-4"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-white">{entry.track.title}</p>
                        <p className="truncate text-xs text-zinc-400">
                          <ArtistLinks author={entry.track.author} track={entry.track} onOpenArtist={onOpenArtist} />
                          <span> • {sourceLabel(entry.track.sourceName)} • {formatMs(entry.track.duration)}</span>
                        </p>
                      </div>
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-0.5"
                      >
                        <button
                          type="button"
                          onClick={() => onEnqueue([entry.track], "now")}
                          title="Play now"
                          className="rounded-full p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                        >
                          <Play className="h-4 w-4 fill-current" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEnqueue([entry.track], "end")}
                          title="Add to queue"
                          className="rounded-full p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) =>
                            onTrackContextMenu(e, entry.track, { historyId: entry.id, inHistory: true })
                          }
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

              {(hasMoreRendered || historyHasMore) && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={loadingMoreHistory}
                    onClick={() => {
                      if (hasMoreRendered) {
                        setVisibleHistoryLimit((prev) => prev + 40);
                      } else if (onLoadMoreHistory) {
                        onLoadMoreHistory();
                        setVisibleHistoryLimit((prev) => prev + 50);
                      }
                    }}
                    className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
                  >
                    {loadingMoreHistory && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {loadingMoreHistory
                      ? "Loading history..."
                      : `Load more history (${historyDisplayItems.length - visibleHistoryItems.length > 0 ? `${historyDisplayItems.length - visibleHistoryItems.length} ready` : `${resolvedHistoryTotal - history.length} more`})`}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {(tab === "playlists" || (tab === "community" && onCreateCommunityPlaylist && guildId)) && (
        <button
          type="button"
          onClick={() => {
            setCreateSheetTab("create");
            setCreateSheetOpen(true);
          }}
          className="fixed bottom-[calc(8.25rem+env(safe-area-inset-bottom))] right-4 z-30 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-3 text-sm font-semibold text-black shadow-2xl ring-1 ring-black/10 transition active:scale-95 sm:hidden"
        >
          <Plus className="h-4 w-4 stroke-[2.5]" />
          <span>New</span>
        </button>
      )}

      <MobilePopupSheet
        open={createSheetOpen && isPhone}
        onClose={() => setCreateSheetOpen(false)}
        title={tab === "community" ? "New community playlist" : "New playlist"}
      >
        {tab === "community" ? (
          <form
            onSubmit={(e) => {
              handleCreateCommunity(e);
              if (newCommunityName.trim()) {
                setCreateSheetOpen(false);
              }
            }}
            className="space-y-3"
          >
            <input
              type="text"
              value={newCommunityName}
              onChange={(e) => setNewCommunityName(e.target.value)}
              placeholder={t("library.newCommunityPlaceholder")}
              autoFocus
              className="w-full rounded-xl border border-white/15 bg-[#121212] px-4 py-2.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40"
            />
            <button
              type="submit"
              disabled={!newCommunityName.trim()}
              className="w-full rounded-full bg-white py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-40"
            >
              {t("common.create")}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex rounded-full bg-white/[0.08] p-1">
              <button
                type="button"
                onClick={() => setCreateSheetTab("create")}
                className={`flex-1 rounded-full py-1.5 text-sm font-medium transition ${
                  createSheetTab === "create"
                    ? "bg-white text-black"
                    : "text-zinc-300 hover:text-white"
                }`}
              >
                {t("common.create")}
              </button>
              <button
                type="button"
                onClick={() => setCreateSheetTab("import")}
                className={`flex-1 rounded-full py-1.5 text-sm font-medium transition ${
                  createSheetTab === "import"
                    ? "bg-white text-black"
                    : "text-zinc-300 hover:text-white"
                }`}
              >
                {t("library.importUrl")}
              </button>
            </div>

            {createSheetTab === "create" ? (
              <form
                onSubmit={(e) => {
                  handleCreate(e);
                  if (newName.trim()) {
                    setCreateSheetOpen(false);
                  }
                }}
                className="space-y-3"
              >
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t("library.newPlaylistPlaceholder")}
                  autoFocus
                  className="w-full rounded-xl border border-white/15 bg-[#121212] px-4 py-2.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40"
                />
                <button
                  type="submit"
                  disabled={!newName.trim()}
                  className="w-full rounded-full bg-white py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-40"
                >
                  {t("common.create")}
                </button>
              </form>
            ) : (
              <form
                onSubmit={(e) => {
                  handleImportSubmit(e);
                  if (importUrl.trim()) {
                    setCreateSheetOpen(false);
                  }
                }}
                className="space-y-3"
              >
                <input
                  type="url"
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  placeholder="Paste YouTube, Spotify, or SoundCloud playlist URL..."
                  autoFocus
                  className="w-full rounded-xl border border-white/15 bg-[#121212] px-4 py-2.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40"
                />
                <input
                  type="text"
                  value={importName}
                  onChange={(e) => setImportName(e.target.value)}
                  placeholder="Custom name (optional)"
                  className="w-full rounded-xl border border-white/15 bg-[#121212] px-4 py-2.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40"
                />
                <button
                  type="submit"
                  disabled={!importUrl.trim()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-white py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-40"
                >
                  <RefreshCw className="h-4 w-4" />
                  Save &amp; Sync
                </button>
              </form>
            )}
          </div>
        )}
      </MobilePopupSheet>

      <MobilePopupSheet
        open={sortOpen && isCompactViewport}
        onClose={() => setSortOpen(false)}
        title="Sort by"
      >
        <div className="-mx-1 space-y-0.5">
          {PLAYLIST_SORT_OPTIONS.map((opt) => {
            const active = opt.id === playlistSort;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onSetPlaylistSort(opt.id);
                  setSortOpen(false);
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] text-zinc-100 transition hover:bg-white/10"
              >
                <Check
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-white opacity-100" : "opacity-0"
                  }`}
                />
                <span className={active ? "font-semibold text-white" : "text-zinc-200"}>
                  {opt.label}
                </span>
              </button>
            );
          })}
        </div>
      </MobilePopupSheet>
    </div>
  );
}
