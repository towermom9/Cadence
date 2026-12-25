import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import {
  ArrowLeft,
  Copy,
  ExternalLink,
  GripVertical,
  Link2,
  MoreVertical,
  Pencil,
  Pin,
  Play,
  RefreshCw,
  Shuffle,
  Trash2,
  Users,
  Volume2,
  X,
} from "lucide-react";
import type { PlaylistDTO, TrackDTO } from "@shared/types";
import { useI18n } from "../i18n";
import { formatMs, formatRelativeTime, sourceLabel } from "../utils/format";
import { ArtistLinks } from "./ArtistLinks";
import type { TrackMenuContext } from "./ContextMenu";
import { PlaylistArtwork } from "./PlaylistArtwork";
import { TrackArtwork } from "./TrackArtwork";

interface Props {
  playlist: PlaylistDTO | null;
  onBack: () => void;
  onPlayPlaylist: (playlistId: string, shuffle?: boolean, startIndex?: number) => void;
  onTogglePinPlaylist: (playlistId: string) => void;
  onRenamePlaylist: (playlistId: string, name: string) => void;
  onSyncPlaylist: (playlistId: string, url?: string) => void;
  onPublishToCommunity?: (playlistId: string) => void;
  onDuplicateAsLocal?: (playlistId: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onRemoveTrack: (playlistId: string, index: number) => void;
  onReorderTracks: (playlistId: string, fromIndex: number, toIndex: number) => void;
  onOpenArtist: (artistName: string, seedTrack?: TrackDTO | null) => void;
  onTrackContextMenu: (e: MouseEvent, track: TrackDTO, ctx?: TrackMenuContext) => void;
  currentTrackId?: string | null;
  isPlaying?: boolean;
}

export function PlaylistDetailView({
  playlist,
  onBack,
  onPlayPlaylist,
  onTogglePinPlaylist,
  onRenamePlaylist,
  onSyncPlaylist,
  onPublishToCommunity,
  onDuplicateAsLocal,
  onDeletePlaylist,
  onRemoveTrack,
  onReorderTracks,
  onOpenArtist,
  onTrackContextMenu,
  currentTrackId = null,
  isPlaying = false,
}: Props) {
  const { t } = useI18n();
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [linkingUrl, setLinkingUrl] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [dragOverPos, setDragOverPos] = useState<"above" | "below" | null>(null);
  const justDraggedRef = useRef(false);
  const dragTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
      if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setConfirmDelete(false);
    if (deleteTimerRef.current) {
      clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = null;
    }
  }, [playlist?.id]);

  const resetDrag = () => {
    setDragIndex(null);
    setDragOverIndex(null);
    setDragOverPos(null);
  };

  if (!playlist) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#121212] p-10 text-center text-sm text-zinc-400">
        Playlist not found.
        <button
          type="button"
          onClick={onBack}
          className="ml-3 text-white underline hover:text-zinc-200"
        >
          Back to Library
        </button>
      </div>
    );
  }

  const totalMs = playlist.tracks.reduce((sum, t) => sum + (t.duration || 0), 0);

  const handleRenameSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!renameValue.trim()) return;
    onRenamePlaylist(playlist.id, renameValue.trim());
    setRenaming(false);
  };

  const handleLinkSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    onSyncPlaylist(playlist.id, urlInput.trim());
    setLinkingUrl(false);
    setUrlInput("");
  };

  return (
    <div className="w-full min-w-0 space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-xs font-medium text-zinc-400 transition hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        {t("common.backToLibrary")}
      </button>

      {/* Hero Header */}
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
        <div className="mx-auto h-52 w-52 shrink-0 overflow-hidden rounded-xl bg-[#181818] shadow-2xl ring-1 ring-white/10 sm:mx-0 sm:h-52 sm:w-52">
          <PlaylistArtwork playlist={playlist} className="h-full w-full" />
        </div>

        <div className="flex min-w-0 flex-1 flex-col items-center space-y-3 text-center sm:items-start sm:text-left">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              {playlist.isCommunity ? t("library.communityPlaylist") : t("home.playlistLabel")}
            </span>
            {playlist.isCommunity && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-zinc-100">
                <Users className="h-3 w-3" />
                {playlist.createdBy ? `${t("library.createdBy")} ${playlist.createdBy.username}` : t("library.community")}
              </span>
            )}
            {playlist.isLiked && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-zinc-200">
                <Pin className="h-3 w-3 fill-current" />
                Auto playlist
              </span>
            )}
            {playlist.isPinned && !playlist.isLiked && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-zinc-200">
                <Pin className="h-3 w-3 fill-current" />
                Pinned
              </span>
            )}
            {playlist.sourceUrl && (
              <a
                href={playlist.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-zinc-200 transition hover:bg-white/15"
              >
                <RefreshCw className="h-3 w-3" />
                Synced {formatRelativeTime(playlist.lastSyncedAt)}
                <ExternalLink className="h-2.5 w-2.5 opacity-70" />
              </a>
            )}
          </div>

          {renaming && !playlist.isLiked ? (
            <form onSubmit={handleRenameSubmit} className="flex max-w-md items-center gap-2">
              <input
                type="text"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                autoFocus
                className="min-w-0 flex-1 rounded-lg border border-white/20 bg-[#121212] px-3 py-1.5 text-xl font-bold text-white outline-none"
              />
              <button
                type="submit"
                className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setRenaming(false)}
                className="rounded-full px-3 py-1.5 text-xs text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
            </form>
          ) : (
            <div className="flex max-w-full items-center justify-center gap-3 sm:justify-start">
              <h2 className="truncate text-3xl font-bold tracking-tight text-white">
                {playlist.name}
              </h2>
              {!playlist.isLiked && (
                <button
                  type="button"
                  onClick={() => {
                    setRenameValue(playlist.name);
                    setRenaming(true);
                  }}
                  title="Rename playlist"
                  className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )}
            </div>
          )}

          <p className="text-sm text-zinc-400">
            {playlist.tracks.length} {playlist.tracks.length === 1 ? "song" : "songs"} •{" "}
            {formatMs(totalMs)}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1 sm:justify-start">
            <button
              type="button"
              disabled={playlist.tracks.length === 0}
              onClick={() => onPlayPlaylist(playlist.id, false)}
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-40"
            >
              <Play className="h-4 w-4 fill-current" />
              {t("common.play")}
            </button>
            <button
              type="button"
              disabled={playlist.tracks.length === 0}
              onClick={() => onPlayPlaylist(playlist.id, true)}
              className="inline-flex items-center gap-2 rounded-full bg-white/10 px-5 py-2 text-sm font-medium text-white transition hover:bg-white/20 disabled:opacity-40"
            >
              <Shuffle className="h-4 w-4" />
              {t("common.shuffle")}
            </button>

            {!playlist.isLiked && !playlist.isCommunity && (
              <button
                type="button"
                onClick={() => onTogglePinPlaylist(playlist.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium transition ${
                  playlist.isPinned
                    ? "border-white/30 bg-white/15 text-white"
                    : "border-white/15 bg-white/[0.06] text-zinc-200 hover:bg-white/15 hover:text-white"
                }`}
              >
                <Pin className={`h-4 w-4 ${playlist.isPinned ? "fill-current" : ""}`} />
                {playlist.isPinned ? "Pinned" : "Pin"}
              </button>
            )}

            {!playlist.isLiked && !playlist.isCommunity && (
              playlist.sourceUrl ? (
                <>
                  <button
                    type="button"
                    onClick={() => onSyncPlaylist(playlist.id)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-sm font-medium text-white transition hover:bg-white/15"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Sync
                  </button>
                  {onDuplicateAsLocal && (
                    <button
                      type="button"
                      onClick={() => onDuplicateAsLocal(playlist.id)}
                      title="Create an editable local copy detached from the synced URL"
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-sm font-medium text-zinc-200 transition hover:bg-white/15 hover:text-white"
                    >
                      <Copy className="h-4 w-4" />
                      Make Local Copy
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setUrlInput("");
                      setLinkingUrl((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-sm font-medium text-zinc-200 transition hover:bg-white/15 hover:text-white"
                  >
                    <Link2 className="h-4 w-4" />
                    Link URL
                  </button>
                  {onPublishToCommunity && (
                    <button
                      type="button"
                      disabled={playlist.tracks.length === 0}
                      onClick={() => onPublishToCommunity(playlist.id)}
                      title="Publish a copy of this local playlist to this server's Community Playlists"
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-sm font-medium text-zinc-200 transition hover:bg-white/15 hover:text-white disabled:opacity-40"
                    >
                      <Users className="h-4 w-4" />
                      Make Community
                    </button>
                  )}
                </>
              )
            )}

            {!playlist.isLiked && (
              <button
                type="button"
                onClick={() => {
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
                    deleteTimerRef.current = setTimeout(() => {
                      setConfirmDelete(false);
                      deleteTimerRef.current = null;
                    }, 4000);
                    return;
                  }
                  if (deleteTimerRef.current) {
                    clearTimeout(deleteTimerRef.current);
                    deleteTimerRef.current = null;
                  }
                  setConfirmDelete(false);
                  onDeletePlaylist(playlist.id);
                  onBack();
                }}
                className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium transition ${
                  confirmDelete
                    ? "border-rose-500/60 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
                    : "border-white/10 text-zinc-300 hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-200"
                }`}
              >
                <Trash2 className="h-4 w-4" />
                {confirmDelete ? "Confirm delete?" : "Delete"}
              </button>
            )}
          </div>

          {linkingUrl && (
            <form
              onSubmit={handleLinkSubmit}
              className="flex max-w-xl flex-wrap items-center gap-2 pt-2"
            >
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Paste online playlist URL to sync..."
                autoFocus
                className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#121212] px-3 py-1.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-white/40"
              />
              <button
                type="submit"
                disabled={!urlInput.trim()}
                className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-40"
              >
                Save &amp; Sync
              </button>
              <button
                type="button"
                onClick={() => setLinkingUrl(false)}
                className="rounded-full px-3 py-1.5 text-xs text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Tracks */}
      {playlist.tracks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 bg-[#121212] p-10 text-center text-sm text-zinc-400">
          This playlist has no tracks yet. Add songs from Search or the Player bar.
        </div>
      ) : (
        <div className="divide-y divide-white/8 rounded-xl border border-white/8 bg-[#121212]">
          {playlist.tracks.map((track, idx) => {
            const isActive = Boolean(currentTrackId && track.identifier === currentTrackId);
            const isDragging = dragIndex === idx;
            const isOver = dragOverIndex === idx && dragIndex !== idx;
            return (
              <div
                key={`${track.identifier}-${idx}`}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", String(idx));
                  setDragIndex(idx);
                }}
                onDragOver={(e) => {
                  if (dragIndex === null) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos = e.clientY >= rect.top + rect.height / 2 ? "below" : "above";
                  if (dragOverIndex !== idx || dragOverPos !== pos) {
                    setDragOverIndex(idx);
                    setDragOverPos(pos);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIndex === null) {
                    resetDrag();
                    return;
                  }
                  const from = dragIndex;
                  const rawSlot = dragOverPos === "below" ? idx + 1 : idx;
                  const to = rawSlot > from ? rawSlot - 1 : rawSlot;
                  resetDrag();
                  if (to !== from && to >= 0 && to < playlist.tracks.length) {
                    justDraggedRef.current = true;
                    if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
                    dragTimerRef.current = setTimeout(() => {
                      justDraggedRef.current = false;
                    }, 150);
                    onReorderTracks(playlist.id, from, to);
                  }
                }}
                onDragEnd={resetDrag}
                onClick={() => {
                  if (justDraggedRef.current) return;
                  onPlayPlaylist(playlist.id, false, idx);
                }}
                onContextMenu={(e) =>
                  onTrackContextMenu(e, track, {
                    playlistId: playlist.id,
                    playlistTrackIndex: idx,
                  })
                }
                className={`group relative flex cursor-pointer items-center gap-3 px-4 py-2.5 transition ${
                  isActive ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
                } ${idx >= 12 ? "cadence-deferred-row " : ""}${isDragging ? "opacity-40" : ""}`}
              >
                {isOver && dragOverPos === "above" && (
                  <div
                    style={{ backgroundColor: "var(--cadence-accent)" }}
                    className="pointer-events-none absolute inset-x-3 top-0 h-0.5 rounded-full"
                  />
                )}
                {isOver && dragOverPos === "below" && (
                  <div
                    style={{ backgroundColor: "var(--cadence-accent)" }}
                    className="pointer-events-none absolute inset-x-3 bottom-0 h-0.5 rounded-full"
                  />
                )}
                <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-zinc-600 transition group-hover:text-zinc-300 active:cursor-grabbing" />
                <span
                  style={isActive ? { color: "var(--cadence-accent)" } : undefined}
                  className="w-6 text-center text-xs tabular-nums text-zinc-500"
                >
                  {idx + 1}
                </span>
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
                <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 truncate text-xs text-zinc-400">
                  <ArtistLinks author={track.author} track={track} onOpenArtist={onOpenArtist} />
                  <span>• {sourceLabel(track.sourceName)}</span>
                  {playlist.isCommunity && track.addedBy && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.07] px-2 py-0.5 text-[10px] font-medium text-zinc-200">
                      {track.addedBy.avatarUrl && (
                        <img
                          src={track.addedBy.avatarUrl}
                          alt=""
                          className="h-3.5 w-3.5 rounded-full object-cover"
                        />
                      )}
                      {t("library.addedBy")} {track.addedBy.username}
                    </span>
                  )}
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
                  onClick={() => onPlayPlaylist(playlist.id, false, idx)}
                  title="Play playlist from here"
                  className="rounded-full p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                >
                  <Play className="h-4 w-4 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveTrack(playlist.id, idx)}
                  title="Remove from playlist"
                  className="rounded-full p-2 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                >
                  <X className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={(e) =>
                    onTrackContextMenu(e, track, {
                      playlistId: playlist.id,
                      playlistTrackIndex: idx,
                    })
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
      )}
    </div>
  );
}
