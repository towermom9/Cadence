import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUpToLine,
  BookmarkPlus,
  CircleMinus,
  Copy,
  ListPlus,
  ListStart,
  ListX,
  Mic2,
  Pin,
  PinOff,
  Play,
  Radio,
  RefreshCw,
  Share2,
  Shuffle,
  SkipForward,
  Sparkles,
  ThumbsUp,
  Trash2,
  UserRound,
  Users,
} from "lucide-react";
import { splitArtists } from "@shared/artists";
import type { EnqueueMode, PlaylistDTO, ToastLevel, TrackDTO } from "@shared/types";
import { formatMs } from "../utils/format";
import { MobilePopupSheet } from "./MobilePopupSheet";

export interface TrackMenuContext {
  queueIndex?: number;
  previousIndex?: number;
  isCurrent?: boolean;
  playlistId?: string;
  playlistTrackIndex?: number;
  historyId?: number;
  inHistory?: boolean;
}

export type ContextMenuState =
  | ({
      kind: "track";
      x: number;
      y: number;
      track: TrackDTO;
    } & TrackMenuContext)
  | {
      kind: "playlist";
      x: number;
      y: number;
      playlist: PlaylistDTO;
    };

interface Props {
  menu: ContextMenuState | null;
  privileged: boolean;
  currentUserId: string;
  likedTrackIds: Set<string>;
  pinnedTrackIds: Set<string>;
  onClose: () => void;
  onStartMix: (track: TrackDTO) => void;
  onEnqueue: (tracks: TrackDTO[], mode: EnqueueMode, sourceLabel?: string) => void;
  onToggleLike: (track: TrackDTO) => void;
  onTogglePinTrack: (track: TrackDTO) => void;
  onFindRelated: (track: TrackDTO) => void;
  onSkip: () => void;
  onOpenSaveModal: (tracks: TrackDTO[]) => void;
  onOpenArtist: (artistName: string, seedTrack?: TrackDTO | null) => void;
  onViewLyrics: (track: TrackDTO) => void;
  onMoveTrack: (from: number, to: number) => void;
  onRemoveTrack: (index: number) => void;
  onRemovePreviousTrack: (index: number) => void;
  onDismissQueue: () => void;
  onRemoveFromPlaylist: (playlistId: string, index: number) => void;
  onRemoveFromHistory?: (opts: { historyId?: number; trackIdentifier?: string }) => void;
  onPlayPlaylist: (playlistId: string, shuffle?: boolean) => void;
  onTogglePinPlaylist: (playlistId: string) => void;
  onCreatePlaylistWithTracks: (name: string, tracks: TrackDTO[], pin?: boolean) => void;
  onSyncPlaylist: (playlistId: string) => void;
  onPublishPlaylistToCommunity?: (playlistId: string) => void;
  onDuplicatePlaylistAsLocal?: (playlistId: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onToast: (level: ToastLevel, message: string) => void;
}

const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function ContextMenu({
  menu,
  privileged,
  currentUserId,
  likedTrackIds,
  pinnedTrackIds,
  onClose,
  onStartMix,
  onEnqueue,
  onToggleLike,
  onTogglePinTrack,
  onFindRelated,
  onSkip,
  onOpenSaveModal,
  onOpenArtist,
  onViewLyrics,
  onMoveTrack,
  onRemoveTrack,
  onRemovePreviousTrack,
  onDismissQueue,
  onRemoveFromPlaylist,
  onRemoveFromHistory,
  onPlayPlaylist,
  onTogglePinPlaylist,
  onCreatePlaylistWithTracks,
  onSyncPlaylist,
  onPublishPlaylistToCommunity,
  onDuplicatePlaylistAsLocal,
  onDeletePlaylist,
  onToast,
}: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const [confirmDeletePlaylist, setConfirmDeletePlaylist] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false
  );

  useEffect(() => {
    setConfirmDeletePlaylist(false);
  }, [menu]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 1023px)");
    const update = () => setIsMobileViewport(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current || isMobileViewport) return;
    const rect = menuRef.current.getBoundingClientRect();
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - rect.width - margin);
    const maxTop = Math.max(margin, window.innerHeight - rect.height - margin);
    setPosition({
      left: Math.min(Math.max(margin, menu.x), maxLeft),
      top: Math.min(Math.max(margin, menu.y), maxTop),
    });
  }, [isMobileViewport, menu]);

  useEffect(() => {
    if (!menu || isMobileViewport) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const handleScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      onClose();
    };
    const handleResize = () => {
      if (typeof window === "undefined") return;
      if (window.innerWidth < 1024) {
        setIsMobileViewport(true);
      } else {
        onClose();
      }
    };

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleResize);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleResize);
    };
  }, [isMobileViewport, menu, onClose]);

  const handleShareTrack = async (track: TrackDTO) => {
    const shareText =
      track.uri ||
      (YOUTUBE_ID_REGEX.test(track.identifier) && track.sourceName === "youtube"
        ? `https://www.youtube.com/watch?v=${track.identifier}`
        : `${track.title} - ${track.author}`);
    const copied = await copyText(shareText);
    onToast(copied ? "success" : "error", copied ? "Link copied to clipboard" : "Failed to copy link");
    onClose();
  };

  const renderTrackMenuBody = (activeMenu: Extract<ContextMenuState, { kind: "track" }>) => {
    const liked = likedTrackIds.has(activeMenu.track.identifier);
    const pinned = pinnedTrackIds.has(activeMenu.track.identifier);
    const rowPad = isMobileViewport ? "px-5 py-3 text-[15px]" : "px-4 py-2 text-sm";

    return (
      <>
        {isMobileViewport ? (
          <div className="grid grid-cols-3 gap-2.5 px-4 py-3.5">
            <button
              type="button"
              onClick={() => {
                onEnqueue([activeMenu.track], "next");
                onClose();
              }}
              className="flex flex-col items-center justify-center gap-2 rounded-xl bg-white/[0.08] px-2 py-3 text-center transition hover:bg-white/15"
            >
              <ListStart className="h-5 w-5 text-white" />
              <span className="text-xs font-medium text-zinc-100">Play next</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenSaveModal([activeMenu.track]);
                onClose();
              }}
              className="flex flex-col items-center justify-center gap-2 rounded-xl bg-white/[0.08] px-2 py-3 text-center transition hover:bg-white/15"
            >
              <ListPlus className="h-5 w-5 text-white" />
              <span className="text-xs font-medium text-zinc-100">Save to playlist</span>
            </button>
            <button
              type="button"
              onClick={() => void handleShareTrack(activeMenu.track)}
              className="flex flex-col items-center justify-center gap-2 rounded-xl bg-white/[0.08] px-2 py-3 text-center transition hover:bg-white/15"
            >
              <Share2 className="h-5 w-5 text-white" />
              <span className="text-xs font-medium text-zinc-100">Share</span>
            </button>
          </div>
        ) : (
          <div className="border-b border-white/8 px-4 py-2">
            <p className="truncate text-xs font-semibold text-white">{activeMenu.track.title}</p>
            <p className="truncate text-[11px] text-zinc-400">{activeMenu.track.author}</p>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            onStartMix(activeMenu.track);
            onClose();
          }}
          className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
        >
          <Radio className="h-4 w-4 shrink-0 text-zinc-300" />
          <span>Start mix</span>
        </button>

        {!isMobileViewport && (
          <button
            type="button"
            onClick={() => {
              onEnqueue([activeMenu.track], "next");
              onClose();
            }}
            className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
          >
            <ListStart className="h-4 w-4 shrink-0 text-zinc-300" />
            <span>Play next</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onEnqueue([activeMenu.track], "end");
            onClose();
          }}
          className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
        >
          <ListPlus className="h-4 w-4 shrink-0 text-zinc-300" />
          <span>Add to queue</span>
        </button>

        {!activeMenu.isCurrent && (
          <button
            type="button"
            onClick={() => {
              onEnqueue([activeMenu.track], "now");
              onClose();
            }}
            className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
          >
            <Play className="h-4 w-4 shrink-0 text-zinc-300" />
            <span>Play now</span>
          </button>
        )}

        {!isMobileViewport && (
          <>
            <button
              type="button"
              disabled={activeMenu.track.isStream}
              onClick={() => {
                onToggleLike(activeMenu.track);
                onClose();
              }}
              className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 disabled:opacity-40 ${rowPad}`}
            >
              <ThumbsUp
                className={`h-4 w-4 shrink-0 ${
                  liked ? "fill-current text-white" : "text-zinc-300"
                }`}
              />
              <span>{liked ? "Remove from liked songs" : "Add to liked songs"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onOpenSaveModal([activeMenu.track]);
                onClose();
              }}
              className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
            >
              <BookmarkPlus className="h-4 w-4 shrink-0 text-zinc-300" />
              <span>Save to playlist</span>
            </button>
          </>
        )}

        {(typeof activeMenu.queueIndex === "number" || typeof activeMenu.previousIndex === "number") && (
          <>
            {(() => {
              const canRemove =
                privileged ||
                Boolean(activeMenu.track.isAutoplay) ||
                activeMenu.track.requester?.id === currentUserId;
              return (
                <button
                  type="button"
                  disabled={!canRemove}
                  title={
                    canRemove
                      ? "Remove from queue"
                      : "Requires DJ role or being the track requester"
                  }
                  onClick={() => {
                    if (typeof activeMenu.queueIndex === "number") {
                      onRemoveTrack(activeMenu.queueIndex);
                    } else if (typeof activeMenu.previousIndex === "number") {
                      onRemovePreviousTrack(activeMenu.previousIndex);
                    }
                    onClose();
                  }}
                  className={`flex w-full items-center gap-3.5 text-left text-zinc-200 transition hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-40 ${rowPad}`}
                >
                  <CircleMinus className="h-4 w-4 shrink-0" />
                  <span>Remove from queue</span>
                </button>
              );
            })()}

            {privileged && typeof activeMenu.queueIndex === "number" && activeMenu.queueIndex > 0 && (
              <button
                type="button"
                onClick={() => {
                  onMoveTrack(activeMenu.queueIndex!, 0);
                  onClose();
                }}
                className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
              >
                <ArrowUpToLine className="h-4 w-4 shrink-0 text-zinc-300" />
                <span>Move to top</span>
              </button>
            )}
          </>
        )}

        {activeMenu.isCurrent && (
          <button
            type="button"
            disabled={!privileged}
            title={!privileged ? "Requires DJ role" : undefined}
            onClick={() => {
              onSkip();
              onClose();
            }}
            className={`flex w-full items-center gap-3.5 text-left text-zinc-200 transition hover:bg-white/10 disabled:opacity-40 ${rowPad}`}
          >
            <SkipForward className="h-4 w-4 shrink-0 text-zinc-300" />
            <span>Skip current track</span>
          </button>
        )}

        {(() => {
          const artists = splitArtists(activeMenu.track.author).slice(0, 3);
          return artists.map((artistName, idx) => (
            <button
              key={`${artistName}-${idx}`}
              type="button"
              onClick={() => {
                onOpenArtist(artistName, activeMenu.track);
                onClose();
              }}
              className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
            >
              <UserRound className="h-4 w-4 shrink-0 text-zinc-300" />
              <span className="truncate">
                {artists.length > 1 ? `Go to ${artistName}` : "Go to artist"}
              </span>
            </button>
          ));
        })()}

        <button
          type="button"
          onClick={() => {
            onFindRelated(activeMenu.track);
            onClose();
          }}
          className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
        >
          <Sparkles className="h-4 w-4 shrink-0 text-zinc-300" />
          <span>Find related songs</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onViewLyrics(activeMenu.track);
            onClose();
          }}
          className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
        >
          <Mic2 className="h-4 w-4 shrink-0 text-zinc-300" />
          <span>View lyrics</span>
        </button>

        {!isMobileViewport && (
          <button
            type="button"
            onClick={() => void handleShareTrack(activeMenu.track)}
            className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
          >
            <Share2 className="h-4 w-4 shrink-0 text-zinc-300" />
            <span>Share</span>
          </button>
        )}

        <button
          type="button"
          disabled={activeMenu.track.isStream}
          onClick={() => {
            onTogglePinTrack(activeMenu.track);
            onClose();
          }}
          className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 disabled:opacity-40 ${rowPad}`}
        >
          {pinned ? (
            <>
              <PinOff className="h-4 w-4 shrink-0 text-zinc-300" />
              <span>Unpin from Listen again</span>
            </>
          ) : (
            <>
              <Pin className="h-4 w-4 shrink-0 text-zinc-300" />
              <span>Pin to Listen again</span>
            </>
          )}
        </button>

        {(activeMenu.isCurrent ||
          typeof activeMenu.queueIndex === "number" ||
          typeof activeMenu.previousIndex === "number") && (
          <button
            type="button"
            disabled={!privileged}
            title={!privileged ? "Requires DJ role" : "Clear queue and stop playback"}
            onClick={() => {
              onDismissQueue();
              onClose();
            }}
            className={`flex w-full items-center gap-3.5 text-left text-zinc-200 transition hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-40 ${rowPad}`}
          >
            <ListX className="h-4 w-4 shrink-0" />
            <span>Dismiss queue</span>
          </button>
        )}

        {activeMenu.playlistId && typeof activeMenu.playlistTrackIndex === "number" && (
          <>
            <div className="my-1 border-t border-white/10" />
            <button
              type="button"
              onClick={() => {
                onRemoveFromPlaylist(activeMenu.playlistId!, activeMenu.playlistTrackIndex!);
                onClose();
              }}
              className={`flex w-full items-center gap-3.5 text-left text-zinc-200 transition hover:bg-rose-500/15 hover:text-rose-200 ${rowPad}`}
            >
              <Trash2 className="h-4 w-4 shrink-0" />
              <span>Remove from playlist</span>
            </button>
          </>
        )}

        {(activeMenu.inHistory || typeof activeMenu.historyId === "number") && onRemoveFromHistory && (
          <>
            <div className="my-1 border-t border-white/10" />
            <button
              type="button"
              onClick={() => {
                onRemoveFromHistory({
                  historyId: activeMenu.historyId,
                  trackIdentifier: activeMenu.track.identifier,
                });
                onClose();
              }}
              className={`flex w-full items-center gap-3.5 text-left text-zinc-200 transition hover:bg-rose-500/15 hover:text-rose-200 ${rowPad}`}
            >
              <Trash2 className="h-4 w-4 shrink-0" />
              <span>Remove from history</span>
            </button>
          </>
        )}
      </>
    );
  };

  const renderPlaylistMenuBody = (activeMenu: Extract<ContextMenuState, { kind: "playlist" }>) => {
    const isHistoryPlaylist = activeMenu.playlist.id.startsWith("history-pl:");
    const rowPad = isMobileViewport ? "px-5 py-3 text-[15px]" : "px-4 py-2 text-sm";

    return (
      <>
        {!isMobileViewport && (
          <div className="border-b border-white/10 px-4 py-2">
            <p className="truncate text-xs font-semibold text-white">{activeMenu.playlist.name}</p>
            <p className="truncate text-xs text-zinc-400">
              {activeMenu.playlist.tracks.length}{" "}
              {activeMenu.playlist.tracks.length === 1 ? "track" : "tracks"}
            </p>
          </div>
        )}

        <button
          type="button"
          disabled={activeMenu.playlist.tracks.length === 0}
          onClick={() => {
            if (isHistoryPlaylist) {
              onEnqueue(activeMenu.playlist.tracks, "replace", activeMenu.playlist.name);
            } else {
              onPlayPlaylist(activeMenu.playlist.id, false);
            }
            onClose();
          }}
          className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 disabled:opacity-40 ${rowPad}`}
        >
          <Play className="h-4 w-4 shrink-0 text-zinc-300" />
          <span>Play</span>
        </button>

        <button
          type="button"
          disabled={activeMenu.playlist.tracks.length === 0}
          onClick={() => {
            if (isHistoryPlaylist) {
              const shuffled = [...activeMenu.playlist.tracks];
              for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
              }
              onEnqueue(shuffled, "replace", activeMenu.playlist.name);
            } else {
              onPlayPlaylist(activeMenu.playlist.id, true);
            }
            onClose();
          }}
          className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 disabled:opacity-40 ${rowPad}`}
        >
          <Shuffle className="h-4 w-4 shrink-0 text-zinc-300" />
          <span>Shuffle play</span>
        </button>

        <button
          type="button"
          disabled={activeMenu.playlist.tracks.length === 0}
          onClick={() => {
            onEnqueue(activeMenu.playlist.tracks, "end", activeMenu.playlist.name);
            onClose();
          }}
          className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 disabled:opacity-40 ${rowPad}`}
        >
          <ListPlus className="h-4 w-4 shrink-0 text-zinc-300" />
          <span>Add to queue</span>
        </button>

        {isHistoryPlaylist ? (
          <>
            <button
              type="button"
              disabled={activeMenu.playlist.tracks.length === 0}
              onClick={() => {
                onCreatePlaylistWithTracks(activeMenu.playlist.name, activeMenu.playlist.tracks, false);
                onClose();
              }}
              className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 disabled:opacity-40 ${rowPad}`}
            >
              <BookmarkPlus className="h-4 w-4 shrink-0 text-zinc-300" />
              <span>Save to Library</span>
            </button>
            <button
              type="button"
              disabled={activeMenu.playlist.tracks.length === 0}
              onClick={() => {
                onCreatePlaylistWithTracks(activeMenu.playlist.name, activeMenu.playlist.tracks, true);
                onClose();
              }}
              className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 disabled:opacity-40 ${rowPad}`}
            >
              <Pin className="h-4 w-4 shrink-0 text-zinc-300" />
              <span>Pin to Listen again</span>
            </button>
          </>
        ) : (
          <>
            {!activeMenu.playlist.isLiked && !activeMenu.playlist.isCommunity && (
              <button
                type="button"
                onClick={() => {
                  onTogglePinPlaylist(activeMenu.playlist.id);
                  onClose();
                }}
                className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
              >
                {activeMenu.playlist.isPinned ? (
                  <>
                    <PinOff className="h-4 w-4 shrink-0 text-zinc-300" />
                    <span>Unpin playlist</span>
                  </>
                ) : (
                  <>
                    <Pin className="h-4 w-4 shrink-0 text-zinc-300" />
                    <span>Pin playlist</span>
                  </>
                )}
              </button>
            )}

            {activeMenu.playlist.sourceUrl && !activeMenu.playlist.isCommunity && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onSyncPlaylist(activeMenu.playlist.id);
                    onClose();
                  }}
                  className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
                >
                  <RefreshCw className="h-4 w-4 shrink-0 text-zinc-300" />
                  <span>Sync playlist</span>
                </button>
                {!activeMenu.playlist.isLiked && onDuplicatePlaylistAsLocal && (
                  <button
                    type="button"
                    onClick={() => {
                      onDuplicatePlaylistAsLocal(activeMenu.playlist.id);
                      onClose();
                    }}
                    className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 ${rowPad}`}
                  >
                    <Copy className="h-4 w-4 shrink-0 text-zinc-300" />
                    <span>Make local copy</span>
                  </button>
                )}
              </>
            )}

            {!activeMenu.playlist.sourceUrl &&
              !activeMenu.playlist.isLiked &&
              !activeMenu.playlist.isCommunity &&
              onPublishPlaylistToCommunity && (
                <button
                  type="button"
                  disabled={activeMenu.playlist.tracks.length === 0}
                  onClick={() => {
                    onPublishPlaylistToCommunity(activeMenu.playlist.id);
                    onClose();
                  }}
                  className={`flex w-full items-center gap-3.5 text-left transition hover:bg-white/10 disabled:opacity-40 ${rowPad}`}
                >
                  <Users className="h-4 w-4 shrink-0 text-zinc-300" />
                  <span>Make Community playlist</span>
                </button>
              )}

            {!activeMenu.playlist.isLiked && (
              <>
                <div className="my-1 border-t border-white/10" />
                <button
                  type="button"
                  onClick={() => {
                    if (!confirmDeletePlaylist) {
                      setConfirmDeletePlaylist(true);
                      return;
                    }
                    setConfirmDeletePlaylist(false);
                    onDeletePlaylist(activeMenu.playlist.id);
                    onClose();
                  }}
                  className={`flex w-full items-center gap-3.5 text-left transition ${rowPad} ${
                    confirmDeletePlaylist
                      ? "bg-rose-500/20 font-semibold text-rose-200 hover:bg-rose-500/30"
                      : "text-zinc-200 hover:bg-rose-500/15 hover:text-rose-200"
                  }`}
                >
                  <Trash2 className="h-4 w-4 shrink-0" />
                  <span>{confirmDeletePlaylist ? "Confirm delete" : "Delete playlist"}</span>
                </button>
              </>
            )}
          </>
        )}
      </>
    );
  };

  const mobileSheetTitle =
    menu?.kind === "track"
      ? menu.track.title
      : menu?.kind === "playlist"
        ? menu.playlist.name
        : "";

  const mobileSheetSubtitle =
    menu?.kind === "track"
      ? `${menu.track.author}${menu.track.duration > 0 ? ` • ${formatMs(menu.track.duration)}` : ""}`
      : menu?.kind === "playlist"
        ? `${menu.playlist.tracks.length} ${menu.playlist.tracks.length === 1 ? "track" : "tracks"}`
        : undefined;

  const mobileSheetHeaderAction =
    menu?.kind === "track" ? (
      <button
        type="button"
        disabled={menu.track.isStream}
        onClick={() => {
          onToggleLike(menu.track);
          onClose();
        }}
        aria-label={
          likedTrackIds.has(menu.track.identifier)
            ? "Remove from liked songs"
            : "Add to liked songs"
        }
        className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white/10 disabled:opacity-40 ${
          likedTrackIds.has(menu.track.identifier) ? "text-white" : "text-zinc-300"
        }`}
      >
        <ThumbsUp
          className={`h-5 w-5 ${likedTrackIds.has(menu.track.identifier) ? "fill-current" : ""}`}
        />
      </button>
    ) : undefined;

  if (isMobileViewport) {
    return (
      <MobilePopupSheet
        open={Boolean(menu)}
        onClose={onClose}
        title={mobileSheetTitle}
        subtitle={mobileSheetSubtitle}
        headerAction={mobileSheetHeaderAction}
      >
        {menu && (
          <div
            role="menu"
            data-context-menu="true"
            onContextMenu={(e) => e.preventDefault()}
            className="-mx-4 -my-3.5 pb-2"
          >
            {menu.kind === "track" ? renderTrackMenuBody(menu) : renderPlaylistMenuBody(menu)}
          </div>
        )}
      </MobilePopupSheet>
    );
  }

  if (!menu) return null;

  return (
    <div
      ref={menuRef}
      role="menu"
      data-context-menu="true"
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: `${position.left}px`, top: `${position.top}px` }}
      className="animate-popover-in fixed z-50 max-h-[calc(100vh-16px)] w-64 overflow-y-auto rounded-lg border border-white/10 bg-[#212121] py-1.5 text-sm text-zinc-100 shadow-2xl select-none"
    >
      {menu.kind === "track" ? renderTrackMenuBody(menu) : renderPlaylistMenuBody(menu)}
    </div>
  );
}
