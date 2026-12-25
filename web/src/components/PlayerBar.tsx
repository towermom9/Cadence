import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";
import {
  ChevronUp,
  ListPlus,
  Moon,
  MoreVertical,
  Pause,
  PhoneOff,
  Play,
  Radio,
  Repeat,
  Repeat1,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  ThumbsUp,
  Volume2,
  VolumeX,
} from "lucide-react";
import type {
  FilterPreset,
  PlayerStateDTO,
  RepeatModeType,
  SleepTimerAction,
  SleepTimerMode,
  TrackDTO,
} from "@shared/types";
import type { PlaybackAnchor } from "../hooks/useCadenceSocket";
import { useVolumeControl } from "../hooks/useVolumeControl";
import { useI18n } from "../i18n";
import { formatMs, sourceLabel } from "../utils/format";
import { ArtistLinks } from "./ArtistLinks";
import type { TrackMenuContext } from "./ContextMenu";
import { TrackArtwork } from "./TrackArtwork";

const FILTER_PRESETS: { id: FilterPreset; name: string }[] = [
  { id: "none", name: "Clean / Off" },
  { id: "bassboost", name: "Bass Boost" },
  { id: "nightcore", name: "Nightcore" },
  { id: "vaporwave", name: "Vaporwave" },
  { id: "8d", name: "8D Audio" },
  { id: "karaoke", name: "Karaoke" },
  { id: "lowpass", name: "Low Pass" },
  { id: "tremolo", name: "Tremolo" },
  { id: "vibrato", name: "Vibrato" },
];

interface Props {
  playerState: PlayerStateDTO | null;
  playbackAnchor: PlaybackAnchor | null;
  displayPosition: number;
  drawerOpen: boolean;
  isCurrentLiked: boolean;
  artworkSeekSeconds?: number;
  onToggleDrawer: () => void;
  onTogglePause: () => void;
  onSkip: () => void;
  onPrevious: () => void;
  onSeek: (ms: number) => void;
  onVolume: (vol: number) => void;
  onRepeat: (mode: RepeatModeType) => void;
  onShuffle: () => void;
  onSetFilter: (preset: FilterPreset) => void;
  onSetSleepTimer: (mode: SleepTimerMode | "off", minutes?: number, action?: SleepTimerAction) => void;
  onStop: () => void;
  onToggleLike: (track: TrackDTO) => void;
  onOpenSaveModal: (tracks: TrackDTO[]) => void;
  onOpenArtist: (artistName: string, seedTrack?: TrackDTO | null) => void;
  onTrackContextMenu: (e: MouseEvent, track: TrackDTO, ctx?: TrackMenuContext) => void;
}

function PlaybackTimestamp({
  playbackAnchor,
  isSeeking,
  scrubPosition,
  fallbackPosition,
  duration,
}: {
  playbackAnchor: PlaybackAnchor | null;
  isSeeking: boolean;
  scrubPosition: number;
  fallbackPosition: number;
  duration: number;
}) {
  const computeSec = () => {
    if (isSeeking) return Math.floor(Math.max(0, scrubPosition) / 1000);
    if (
      playbackAnchor &&
      playbackAnchor.playing &&
      !playbackAnchor.paused &&
      !playbackAnchor.isStream &&
      playbackAnchor.duration > 0
    ) {
      const estimated = Math.min(
        playbackAnchor.duration,
        Math.max(0, playbackAnchor.position + (performance.now() - playbackAnchor.syncedAt))
      );
      return Math.floor(estimated / 1000);
    }
    const base = playbackAnchor ? playbackAnchor.position : fallbackPosition;
    return Math.floor(Math.max(0, duration > 0 ? Math.min(duration, base) : base) / 1000);
  };

  const [sec, setSec] = useState(computeSec);

  useEffect(() => {
    setSec(computeSec());
    if (
      isSeeking ||
      !playbackAnchor ||
      !playbackAnchor.playing ||
      playbackAnchor.paused ||
      playbackAnchor.isStream ||
      playbackAnchor.duration <= 0
    ) {
      return;
    }

    const id = setInterval(() => {
      const nextSec = computeSec();
      setSec((prev) => (prev === nextSec ? prev : nextSec));
    }, 500);

    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSeeking, scrubPosition, fallbackPosition, duration, playbackAnchor]);

  const displayMs = isSeeking
    ? scrubPosition
    : Math.min(duration || sec * 1000, sec * 1000);

  return (
    <>
      {formatMs(displayMs)} / {formatMs(duration)}
    </>
  );
}

export const PlayerBar = memo(function PlayerBar({
  playerState,
  playbackAnchor,
  displayPosition,
  drawerOpen,
  isCurrentLiked,
  artworkSeekSeconds = 10,
  onToggleDrawer,
  onTogglePause,
  onSkip,
  onPrevious,
  onSeek,
  onVolume,
  onRepeat,
  onShuffle,
  onSetFilter,
  onSetSleepTimer,
  onStop,
  onToggleLike,
  onOpenSaveModal,
  onOpenArtist,
  onTrackContextMenu,
}: Props) {
  const { t } = useI18n();
  const [isSeeking, setIsSeeking] = useState(false);
  const [scrubPosition, setScrubPosition] = useState(0);
  const [hoverInfo, setHoverInfo] = useState<{ pct: number; ms: number } | null>(null);
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [sleepAction, setSleepAction] = useState<SleepTimerAction>("pause");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [shuffleActive, setShuffleActive] = useState(false);

  const barRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const scrubPosRef = useRef(0);
  const isSeekingRef = useRef(false);
  const effectsRef = useRef<HTMLDivElement>(null);
  const sleepRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const justSwipedRef = useRef(false);
  const shuffleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (shuffleTimerRef.current) clearTimeout(shuffleTimerRef.current);
    };
  }, []);

  const track = playerState?.current ?? null;
  const duration = track?.duration || 0;
  const clampedPos = duration > 0 ? Math.min(duration, Math.max(0, displayPosition)) : 0;
  const effectivePos = isSeeking ? scrubPosition : clampedPos;
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (effectivePos / duration) * 100)) : 0;
  const isConnected = Boolean(playerState?.connected || playerState?.voiceChannelId || track);
  const hasPlayer = Boolean(isConnected && track);
  const canSeek = Boolean(hasPlayer && !track?.isStream && duration > 0);
  const activeFilter = playerState?.activeFilter ?? "none";
  const privileged = Boolean(playerState?.isPrivileged);

  const volume = useVolumeControl({
    serverVolume: playerState?.volume ?? 100,
    disabled: !isConnected || !privileged,
    onCommit: onVolume,
  });

  const emptyVcPauseAt = playerState?.emptyVcPauseAt ?? null;
  const sleepTimer = playerState?.sleepTimer ?? null;
  const countingDownEmptyVc = Boolean(
    emptyVcPauseAt && !playerState?.paused && emptyVcPauseAt > Date.now()
  );
  const needsClockTick = Boolean(
    (emptyVcPauseAt && !playerState?.paused) ||
      (sleepTimer?.mode === "duration" && sleepTimer.endsAt)
  );

  useEffect(() => {
    if (!needsClockTick) return;
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [needsClockTick]);

  const sleepRemainingSec =
    sleepTimer?.mode === "duration" && sleepTimer.endsAt
      ? Math.max(0, Math.ceil((sleepTimer.endsAt - nowMs) / 1000))
      : 0;
  const sleepCountdownText =
    sleepTimer?.mode === "end_of_track"
      ? "End"
      : sleepRemainingSec > 0
        ? `${Math.floor(sleepRemainingSec / 60)}:${String(sleepRemainingSec % 60).padStart(2, "0")}`
        : null;

  const emptyVcRemainingSec =
    emptyVcPauseAt && !playerState?.paused
      ? Math.max(0, Math.ceil((emptyVcPauseAt - nowMs) / 1000))
      : 0;

  const emptyVcCountdownText =
    emptyVcRemainingSec > 0
      ? `${Math.floor(emptyVcRemainingSec / 60)}:${String(emptyVcRemainingSec % 60).padStart(2, "0")}`
      : null;

  const applyBarVisualPct = useCallback((pct: number) => {
    const safe = Math.min(100, Math.max(0, pct));
    if (fillRef.current) {
      fillRef.current.style.width = `${safe}%`;
    }
    if (thumbRef.current) {
      thumbRef.current.style.left = `${safe}%`;
    }
  }, []);

  // 60fps smooth DOM bar updates driven purely by performance.now() anchor
  useEffect(() => {
    if (isSeeking) {
      const pct = duration > 0 ? (scrubPosition / duration) * 100 : 0;
      applyBarVisualPct(pct);
      return;
    }

    if (
      !playbackAnchor ||
      !playbackAnchor.playing ||
      playbackAnchor.paused ||
      playbackAnchor.isStream ||
      playbackAnchor.duration <= 0
    ) {
      const pos = playbackAnchor?.position ?? clampedPos;
      const dur = playbackAnchor?.duration || duration;
      applyBarVisualPct(dur > 0 ? (pos / dur) * 100 : 0);
      return;
    }

    let rafId = 0;
    const tick = () => {
      const elapsed = performance.now() - playbackAnchor.syncedAt;
      const pos = Math.min(playbackAnchor.duration, Math.max(0, playbackAnchor.position + elapsed));
      applyBarVisualPct((pos / playbackAnchor.duration) * 100);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [applyBarVisualPct, clampedPos, duration, isSeeking, playbackAnchor, scrubPosition]);

  const computeFromClientX = useCallback(
    (clientX: number): { pct: number; ms: number } | null => {
      const el = barRef.current;
      if (!el || duration <= 0) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return { pct: ratio * 100, ms: Math.round(ratio * duration) };
    },
    [duration]
  );

  const handleBarPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canSeek || e.button !== 0) return;
    const hit = computeFromClientX(e.clientX);
    if (!hit) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isSeekingRef.current = true;
    scrubPosRef.current = hit.ms;
    setScrubPosition(hit.ms);
    setHoverInfo(hit);
    setIsSeeking(true);
    applyBarVisualPct(hit.pct);
  };

  const handleBarPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canSeek) return;
    const hit = computeFromClientX(e.clientX);
    if (!hit) return;
    setHoverInfo(hit);
    if (isSeekingRef.current) {
      scrubPosRef.current = hit.ms;
      setScrubPosition(hit.ms);
      applyBarVisualPct(hit.pct);
    }
  };

  const finishPointerSeek = (e: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    if (!isSeekingRef.current) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if pointer capture already released
    }
    const targetMs = scrubPosRef.current;
    isSeekingRef.current = false;
    setIsSeeking(false);
    setHoverInfo(null);
    if (commit) {
      onSeek(targetMs);
    }
  };

  const handleBarKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!canSeek) return;
    const stepMs = Math.max(5, Math.min(30, artworkSeekSeconds)) * 1000;
    let next: number | null = null;
    if (e.key === "ArrowLeft") next = Math.max(0, clampedPos - stepMs);
    else if (e.key === "ArrowRight") next = Math.min(duration, clampedPos + stepMs);
    else if (e.key === "PageDown") next = Math.max(0, clampedPos - 15_000);
    else if (e.key === "PageUp") next = Math.min(duration, clampedPos + 15_000);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = duration;
    if (next !== null) {
      e.preventDefault();
      onSeek(Math.round(next));
    }
  };

  useEffect(() => {
    if (!effectsOpen && !sleepOpen) return;
    const onDocClick = (e: globalThis.MouseEvent) => {
      if (effectsOpen && effectsRef.current && !effectsRef.current.contains(e.target as Node)) {
        setEffectsOpen(false);
      }
      if (sleepOpen && sleepRef.current && !sleepRef.current.contains(e.target as Node)) {
        setSleepOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [effectsOpen, sleepOpen]);

  const cycleRepeat = () => {
    const current = playerState?.repeatMode ?? "off";
    const next: RepeatModeType =
      current === "off" ? "queue" : current === "queue" ? "track" : "off";
    onRepeat(next);
  };

  const handleShuffleClick = () => {
    onShuffle();
    setShuffleActive(true);
    if (shuffleTimerRef.current) clearTimeout(shuffleTimerRef.current);
    shuffleTimerRef.current = setTimeout(() => {
      setShuffleActive(false);
    }, 1200);
  };

  const repeatActive = Boolean(playerState?.repeatMode && playerState.repeatMode !== "off");

  return (
    <footer
      className={`relative z-40 bg-[#212121] ${!track && !isConnected ? "hidden lg:block" : ""}`}
    >
      {/* Thin YouTube Music red seek bar across the top edge (pointer-captured 60fps scrub) */}
      <div
        ref={barRef}
        role="slider"
        tabIndex={canSeek ? 0 : -1}
        aria-label="Seek track position"
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={Math.round(effectivePos)}
        onPointerDown={handleBarPointerDown}
        onPointerMove={handleBarPointerMove}
        onPointerUp={(e) => finishPointerSeek(e, true)}
        onPointerCancel={(e) => finishPointerSeek(e, false)}
        onPointerLeave={() => {
          if (!isSeekingRef.current) setHoverInfo(null);
        }}
        onKeyDown={handleBarKeyDown}
        className={`group/bar relative flex h-3 w-full touch-none select-none items-start -mt-1 pt-1 outline-none ${
          canSeek ? "cursor-pointer" : "cursor-default"
        }`}
      >
        {hoverInfo && canSeek && (
          <div
            style={{ left: `${Math.min(97, Math.max(3, hoverInfo.pct))}%` }}
            className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded bg-black/90 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white shadow ring-1 ring-white/15"
          >
            {formatMs(hoverInfo.ms)}
          </div>
        )}
        <div
          className={`relative w-full bg-white/15 transition-[height] ${
            canSeek ? "h-[3px] group-hover/bar:h-[5px]" : "h-[3px]"
          } ${isSeeking ? "!h-[5px]" : ""}`}
        >
          <div
            ref={fillRef}
            style={{ width: `${progressPct}%` }}
            className="pointer-events-none h-full bg-[var(--cadence-accent)]"
          />
          {canSeek && (
            <div
              ref={thumbRef}
              style={{ left: `${progressPct}%` }}
              className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--cadence-accent)] shadow transition-opacity ${
                isSeeking ? "scale-110 opacity-100" : "opacity-0 group-hover/bar:opacity-100"
              }`}
            />
          )}
        </div>
      </div>

      {/* Mobile Mini-Player (< lg) */}
      <div
        className="flex h-14 items-center justify-between gap-2 px-3 lg:hidden"
        onTouchStart={(e: ReactTouchEvent<HTMLDivElement>) => {
          const touch = e.touches[0];
          if (!touch) return;
          justSwipedRef.current = false;
          touchStartRef.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchMove={(e: ReactTouchEvent<HTMLDivElement>) => {
          const start = touchStartRef.current;
          if (!start || !hasPlayer) return;
          const touch = e.touches[0];
          if (!touch) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            setSwipeOffsetX(Math.max(-72, Math.min(72, dx)));
          }
        }}
        onTouchEnd={(e: ReactTouchEvent<HTMLDivElement>) => {
          const start = touchStartRef.current;
          touchStartRef.current = null;
          setSwipeOffsetX(0);
          if (!start) return;
          const touch = e.changedTouches[0];
          if (!touch) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (dy < -36 && Math.abs(dy) > Math.abs(dx) * 1.2) {
            justSwipedRef.current = true;
            onToggleDrawer();
          } else if (dx < -56 && Math.abs(dx) > Math.abs(dy) * 1.3 && hasPlayer) {
            justSwipedRef.current = true;
            onSkip();
          } else if (dx > 56 && Math.abs(dx) > Math.abs(dy) * 1.3 && hasPlayer) {
            justSwipedRef.current = true;
            onPrevious();
          }
        }}
        onTouchCancel={() => {
          touchStartRef.current = null;
          setSwipeOffsetX(0);
        }}
      >
        <button
          type="button"
          onClick={() => {
            if (justSwipedRef.current) {
              justSwipedRef.current = false;
              return;
            }
            onToggleDrawer();
          }}
          onContextMenu={(e) => {
            if (!track) return;
            onTrackContextMenu(e, track, { isCurrent: true });
          }}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <TrackArtwork
            track={track}
            className="h-10 w-10 shrink-0 rounded"
            iconClassName="h-4 w-4"
          />
          <div
            className="min-w-0 flex-1"
            style={{
              transform: swipeOffsetX !== 0 ? `translate3d(${swipeOffsetX}px, 0, 0)` : undefined,
              transition: swipeOffsetX === 0 ? "transform 160ms ease-out" : "none",
            }}
          >
            <p className="truncate text-sm font-medium text-white">
              {track ? track.title : t("player.nothingPlaying")}
            </p>
            <p className="truncate text-xs text-zinc-400">
              {track ? (
                <>
                  {track.author}
                  {playerState?.autoPausedEmptyVc && playerState?.paused ? (
                    <span className="text-amber-300"> • Paused (Empty VC)</span>
                  ) : countingDownEmptyVc && emptyVcCountdownText ? (
                    <span className="text-amber-300">
                      {" "}
                      • Pausing in {emptyVcCountdownText}
                    </span>
                  ) : null}
                </>
              ) : playerState?.voiceChannelName ? (
                `Connected to #${playerState.voiceChannelName}`
              ) : (
                "Tap a song to play"
              )}
            </p>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          {track && (
            <button
              type="button"
              disabled={track.isStream}
              onClick={() => onToggleLike(track)}
              title={isCurrentLiked ? "Remove from Liked Music" : "Save to Liked Music"}
              className={`rounded-full p-2 transition hover:bg-white/10 active:scale-95 disabled:opacity-35 ${
                isCurrentLiked ? "text-white" : "text-zinc-400"
              }`}
            >
              <ThumbsUp className={`h-4 w-4 ${isCurrentLiked ? "fill-current" : ""}`} />
            </button>
          )}

          <button
            type="button"
            disabled={!hasPlayer}
            onClick={onTogglePause}
            title={playerState?.paused ? "Play" : "Pause"}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white transition hover:bg-white/10 active:scale-95 disabled:opacity-40"
          >
            {playerState?.paused || !hasPlayer ? (
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            ) : (
              <Pause className="h-5 w-5 fill-current" />
            )}
          </button>

          <button
            type="button"
            disabled={!hasPlayer}
            onClick={onSkip}
            title="Next"
            className="rounded-full p-2 text-zinc-200 transition hover:bg-white/10 active:scale-95 disabled:opacity-40"
          >
            <SkipForward className="h-4 w-4 fill-current" />
          </button>

          {track && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTrackContextMenu(e, track, { isCurrent: true });
              }}
              title="More options"
              aria-label="More options"
              className="hidden rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white active:scale-95 min-[375px]:inline-flex"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Desktop Player Bar (>= lg) */}
      <div className="hidden min-h-[72px] items-center justify-between gap-3 px-4 lg:flex">
        {/* Left: Playback transport + timestamp */}
        <div className="flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            disabled={!hasPlayer}
            onClick={onPrevious}
            title="Previous"
            className="rounded-full p-2 text-zinc-200 transition hover:bg-white/10 hover:text-white active:scale-95 disabled:opacity-40"
          >
            <SkipBack className="h-5 w-5 fill-current" />
          </button>

          <button
            type="button"
            disabled={!hasPlayer}
            onClick={onTogglePause}
            title={playerState?.paused ? "Play" : "Pause"}
            className="flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/10 active:scale-95 disabled:opacity-40"
          >
            {playerState?.paused || !hasPlayer ? (
              <Play className="ml-0.5 h-6 w-6 fill-current" />
            ) : (
              <Pause className="h-6 w-6 fill-current" />
            )}
          </button>

          <button
            type="button"
            disabled={!hasPlayer}
            onClick={onSkip}
            title={
              playerState?.voteSkip?.enabled && !privileged
                ? `Vote to skip (${playerState.voteSkip.voters.length}/${playerState.voteSkip.required})`
                : playerState?.voteSkip?.active
                  ? `Next (${playerState.voteSkip.voters.length}/${playerState.voteSkip.required} vote-skip)`
                  : "Next"
            }
            className="inline-flex items-center gap-1 rounded-full p-2 text-zinc-200 transition hover:bg-white/10 hover:text-white active:scale-95 disabled:opacity-40"
          >
            <SkipForward className="h-5 w-5 fill-current" />
            {playerState?.voteSkip?.active && (
              <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                {playerState.voteSkip.voters.length}/{playerState.voteSkip.required}
              </span>
            )}
          </button>

          <span className="ml-2 hidden text-xs tabular-nums text-zinc-400 md:inline">
            {track?.isStream ? (
              <span className="inline-flex items-center gap-1 text-[var(--cadence-accent)]">
                <Radio className="h-3 w-3" />
                LIVE
              </span>
            ) : (
              <PlaybackTimestamp
                playbackAnchor={playbackAnchor}
                isSeeking={isSeeking}
                scrubPosition={scrubPosition}
                fallbackPosition={clampedPos}
                duration={duration}
              />
            )}
          </span>
        </div>

        {/* Center: Track info (click toggles Now Playing view) */}
        <div className="flex min-w-0 max-w-md flex-1 items-center justify-center gap-2">
          <div
            onClick={onToggleDrawer}
            onContextMenu={(e) => {
              if (!track) return;
              onTrackContextMenu(e, track, { isCurrent: true });
            }}
            className="flex min-w-0 cursor-pointer items-center gap-3 rounded-lg px-2 py-1 text-left transition hover:bg-white/[0.06]"
          >
            <button
              type="button"
              data-inline-btn="true"
              onClick={(e) => {
                e.stopPropagation();
                onToggleDrawer();
              }}
              aria-label={drawerOpen ? "Close Now Playing" : "Open Now Playing"}
              className="shrink-0 rounded focus:outline-none"
            >
              <TrackArtwork
                track={track}
                className="h-10 w-10 shrink-0 rounded"
                iconClassName="h-5 w-5"
              />
            </button>
            <div className="min-w-0">
              <button
                type="button"
                data-inline-btn="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleDrawer();
                }}
                className="block max-w-full truncate text-left text-sm font-medium text-white hover:underline"
              >
                {track ? track.title : "Nothing playing"}
              </button>
              <p className="truncate text-xs text-zinc-400">
                {track ? (
                  <>
                    <ArtistLinks author={track.author} track={track} onOpenArtist={onOpenArtist} />
                    <span> • {sourceLabel(track.sourceName)}</span>
                    {playerState?.autoPausedEmptyVc && playerState?.paused ? (
                      <span className="text-amber-300">
                        {" "}
                        • Paused (Empty VC • Waiting for listener)
                      </span>
                    ) : countingDownEmptyVc && emptyVcCountdownText ? (
                      <span className="text-amber-300">
                        {" "}
                        • Empty VC • Pausing in {emptyVcCountdownText}
                      </span>
                    ) : null}
                  </>
                ) : playerState?.voiceChannelName ? (
                  `Connected to #${playerState.voiceChannelName}`
                ) : (
                  t("player.queuePrompt")
                )}
              </p>
            </div>
          </div>

          {track && (
            <div className="hidden items-center gap-0.5 sm:flex">
              <button
                type="button"
                disabled={track.isStream}
                onClick={() => onToggleLike(track)}
                title={isCurrentLiked ? "Remove from Liked Music" : "Save to Liked Music"}
                aria-label={isCurrentLiked ? "Remove from Liked Music" : "Save to Liked Music"}
                className={`rounded-full p-2 transition hover:bg-white/10 active:scale-95 disabled:opacity-35 ${
                  isCurrentLiked ? "text-white" : "text-zinc-400 hover:text-white"
                }`}
              >
                <ThumbsUp className={`h-4 w-4 ${isCurrentLiked ? "fill-current" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => onOpenSaveModal([track])}
                title="Save to playlist"
                className="rounded-full p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white active:scale-95"
              >
                <ListPlus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTrackContextMenu(e, track, { isCurrent: true });
                }}
                title="More options"
                aria-label="More options"
                className="rounded-full p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white active:scale-95"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Right: Volume + Percentage, Effects, Repeat, Shuffle, Disconnect, Now Playing toggle */}
        <div className="flex items-center gap-1 sm:gap-1.5">
          <div className="hidden items-center gap-1.5 md:flex">
            <button
              type="button"
              disabled={!isConnected || !privileged}
              onClick={volume.toggleMute}
              title="Mute / Unmute"
              className="rounded-full p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white active:scale-95 disabled:opacity-40"
            >
              {volume.localVolume === 0 ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={volume.localVolume}
              disabled={!isConnected || !privileged}
              onPointerDown={volume.handleSliderPointerDown}
              onPointerUp={volume.handleSliderCommit}
              onPointerCancel={volume.handleSliderCommit}
              onBlur={volume.handleSliderCommit}
              onChange={(e) => volume.handleSliderChange(Number(e.target.value))}
              aria-label="Volume slider"
              className="h-1 w-20 cursor-pointer appearance-none rounded-full bg-white/25 accent-white disabled:opacity-40"
            />
            <div className="flex items-center rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-0.5 focus-within:border-white/35">
              <input
                type="text"
                inputMode="numeric"
                aria-label="Volume percentage"
                disabled={!isConnected || !privileged}
                value={volume.draft}
                onFocus={(e) => {
                  volume.startEditing();
                  e.currentTarget.select();
                }}
                onChange={(e) => volume.updateDraft(e.target.value)}
                onBlur={volume.commitDraft}
                onKeyDown={volume.handleDraftKeyDown}
                className="w-7 bg-transparent text-right text-xs tabular-nums text-zinc-200 outline-none disabled:opacity-40"
              />
              <span className="ml-0.5 text-[11px] text-zinc-400">%</span>
            </div>
          </div>

          {/* Sleep Timer Popover */}
          <div ref={sleepRef} className="relative hidden sm:block">
            <button
              type="button"
              disabled={!hasPlayer || !privileged}
              onClick={() => {
                setEffectsOpen(false);
                setSleepOpen((v) => !v);
              }}
              title={sleepTimer ? `${t("player.sleepTimer")}: ${sleepCountdownText || "Active"}` : t("player.sleepTimer")}
              style={sleepTimer ? { color: "var(--cadence-accent)" } : undefined}
              className={`inline-flex items-center gap-1 rounded-full p-2 transition hover:bg-white/10 active:scale-95 disabled:opacity-40 ${
                sleepTimer ? "" : "text-zinc-400 hover:text-white"
              }`}
            >
              <Moon className="h-4 w-4" />
              {sleepCountdownText && (
                <span className="text-[11px] font-semibold tabular-nums">
                  {sleepCountdownText}
                </span>
              )}
            </button>

            {sleepOpen && (
              <div className="animate-popover-in absolute bottom-11 right-0 z-50 w-56 rounded-xl border border-white/12 bg-[#212121] p-2 shadow-2xl">
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    {t("player.sleepTimer")}
                  </span>
                  {sleepTimer && (
                    <button
                      type="button"
                      onClick={() => {
                        onSetSleepTimer("off");
                        setSleepOpen(false);
                      }}
                      className="text-[11px] font-medium text-rose-300 hover:text-rose-200"
                    >
                      {t("player.sleepTimerOff")}
                    </button>
                  )}
                </div>
                <div className="mt-1.5 flex rounded-lg border border-white/10 bg-[#141414] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSleepAction("pause")}
                    className={`flex-1 rounded-md py-1 font-medium transition ${
                      sleepAction === "pause"
                        ? "bg-white text-black"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    {t("player.actionPause")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSleepAction("disconnect")}
                    className={`flex-1 rounded-md py-1 font-medium transition ${
                      sleepAction === "disconnect"
                        ? "bg-white text-black"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    {t("player.actionDisconnect")}
                  </button>
                </div>
                <div className="mt-1.5 grid grid-cols-3 gap-1">
                  {[5, 15, 30, 45, 60, 90].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => {
                        onSetSleepTimer("duration", mins, sleepAction);
                        setSleepOpen(false);
                      }}
                      className="rounded-lg bg-white/[0.06] px-2 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/15 hover:text-white"
                    >
                      {mins}m
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSetSleepTimer("end_of_track", undefined, sleepAction);
                    setSleepOpen(false);
                  }}
                  className={`mt-1.5 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                    sleepTimer?.mode === "end_of_track"
                      ? "bg-white/15 font-semibold text-white"
                      : "text-zinc-300 hover:bg-white/10"
                  }`}
                >
                  <span>{t("player.endOfSong")}</span>
                  {sleepTimer?.mode === "end_of_track" && (
                    <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* DSP Audio Effects Popover */}
          <div ref={effectsRef} className="relative hidden sm:block">
            <button
              type="button"
              disabled={!isConnected || !privileged}
              onClick={() => {
                setSleepOpen(false);
                setEffectsOpen((v) => !v);
              }}
              title={t("player.audioEffects")}
              style={activeFilter !== "none" ? { color: "var(--cadence-accent)" } : undefined}
              className={`rounded-full p-2 transition hover:bg-white/10 active:scale-95 disabled:opacity-40 ${
                activeFilter !== "none" ? "" : "text-zinc-400 hover:text-white"
              }`}
            >
              <Sliders className="h-4 w-4" />
            </button>

            {effectsOpen && (
              <div className="animate-popover-in absolute bottom-11 right-0 z-50 w-52 rounded-xl border border-white/12 bg-[#212121] p-1.5 shadow-2xl">
                <div className="flex items-center justify-between px-2.5 py-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    {t("player.audioEffects")}
                  </span>
                  {activeFilter !== "none" && (
                    <button
                      type="button"
                      onClick={() => {
                        onSetFilter("none");
                        setEffectsOpen(false);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-zinc-300 hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  )}
                </div>
                <div className="mt-1 space-y-0.5">
                  {FILTER_PRESETS.map((preset) => {
                    const selected = activeFilter === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          onSetFilter(selected && preset.id !== "none" ? "none" : preset.id);
                          setEffectsOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                          selected
                            ? "bg-white/15 font-semibold text-white"
                            : "text-zinc-300 hover:bg-white/10"
                        }`}
                      >
                        <span>{preset.name}</span>
                        {selected && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!hasPlayer}
            onClick={cycleRepeat}
            aria-pressed={repeatActive}
            title={`Repeat: ${playerState?.repeatMode ?? "off"}`}
            style={repeatActive ? { color: "var(--cadence-accent)" } : undefined}
            className={`relative hidden rounded-full p-2 transition hover:bg-white/10 active:scale-95 disabled:opacity-40 sm:inline-flex ${
              repeatActive ? "bg-white/[0.06]" : "text-zinc-400 hover:text-white"
            }`}
          >
            {playerState?.repeatMode === "track" ? (
              <Repeat1 className="h-4 w-4" />
            ) : (
              <Repeat className="h-4 w-4" />
            )}
            {repeatActive && (
              <span
                aria-hidden="true"
                style={{ backgroundColor: "var(--cadence-accent)" }}
                className="pointer-events-none absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full"
              />
            )}
          </button>

          <button
            type="button"
            disabled={!hasPlayer}
            onClick={handleShuffleClick}
            title="Shuffle queue"
            style={shuffleActive ? { color: "var(--cadence-accent)" } : undefined}
            className={`relative hidden items-center justify-center rounded-full p-2 transition hover:bg-white/10 active:scale-95 disabled:opacity-40 sm:inline-flex ${
              shuffleActive ? "bg-white/[0.06]" : "text-zinc-400 hover:text-white"
            }`}
          >
            <Shuffle className="h-4 w-4" />
            {shuffleActive && (
              <span
                aria-hidden="true"
                style={{ backgroundColor: "var(--cadence-accent)" }}
                className="pointer-events-none absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full"
              />
            )}
          </button>

          <button
            type="button"
            disabled={!isConnected || !privileged}
            onClick={onStop}
            title={
              playerState?.voiceChannelName
                ? `Disconnect from #${playerState.voiceChannelName}`
                : "Disconnect"
            }
            className="rounded-full p-2 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-300 active:scale-95 disabled:opacity-35"
          >
            <PhoneOff className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleDrawer}
            title={drawerOpen ? "Close Now Playing" : "Open Up Next, Lyrics & Related"}
            aria-expanded={drawerOpen}
            className="inline-flex items-center gap-1 rounded-full p-2 text-zinc-200 transition hover:bg-white/10 hover:text-white active:scale-95"
          >
            <ChevronUp
              className={`h-5 w-5 transition-transform duration-200 ${
                drawerOpen ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>
      </div>
    </footer>
  );
});
