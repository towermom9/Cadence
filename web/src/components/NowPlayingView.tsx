import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Equal,
  GripVertical,
  ListPlus,
  Loader2,
  MessageSquareText,
  Moon,
  MoreVertical,
  Pause,
  PhoneOff,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  ThumbsUp,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { splitArtists } from "@shared/artists";
import { collectSaveableQueueTracks } from "@shared/queue";
import type {
  AudioOutputMode,
  AutoplayMood,
  EnqueueMode,
  FilterPreset,
  LyricsDTO,
  PlayerStateDTO,
  RepeatModeType,
  SleepTimerAction,
  SleepTimerMode,
  TrackDTO,
  UserPreferencesDTO,
} from "@shared/types";
import type { PlaybackAnchor } from "../hooks/useCadenceSocket";
import { useVolumeControl } from "../hooks/useVolumeControl";
import { useI18n } from "../i18n";
import { getActivityHeaders, resolveApiUrl } from "../utils/discordActivity";
import { formatMs, sourceLabel } from "../utils/format";
import { parseSyncedLyrics, stripInlineTags, type SyncedLine } from "../utils/lrc";
import {
  MOBILE_ART_BASE_RADIUS,
  MOBILE_SHEET_FULL_Y,
  computeMobileSheetBounds,
  computeMobileSheetMetrics,
  computeSnapDurationMs,
  resolveMobileSheetSnap,
  type MobileSheetMetrics,
} from "../utils/mobileSheet";
import type { MobileSheetState } from "../utils/navigation";
import {
  canDropTimelineItem,
  isSameDragTimelineItem,
  resolveTimelineDropTarget,
  type DragTimelineItem,
  type TimelineDropCandidate,
} from "../utils/queueDrag";
import { ArtistLinks } from "./ArtistLinks";
import type { TrackMenuContext } from "./ContextMenu";
import { MobilePopupSheet } from "./MobilePopupSheet";
import { SwipeableQueueRow } from "./SwipeableQueueRow";
import { TrackArtwork } from "./TrackArtwork";

export type { MobileSheetState };
export type NowPlayingTab = "upnext" | "lyrics" | "related";

const AUTOPLAY_MOODS: { id: AutoplayMood; label: string }[] = [
  { id: "all", label: "All" },
  { id: "familiar", label: "Familiar" },
  { id: "discover", label: "Discover" },
  { id: "popular", label: "Popular" },
  { id: "deep_cuts", label: "Deep cuts" },
  { id: "chill", label: "Chill" },
  { id: "upbeat", label: "Upbeat" },
];

const EQ_FILTER_PRESETS: { id: FilterPreset; label: string }[] = [
  { id: "bassboost_low", label: "Bassboost Low" },
  { id: "bassboost", label: "Bassboost Med" },
  { id: "bassboost_high", label: "Bassboost High" },
  { id: "better_music", label: "Better Music" },
  { id: "rock", label: "Rock" },
  { id: "pop", label: "Pop" },
  { id: "electronic", label: "Electronic" },
  { id: "classic", label: "Classic" },
  { id: "gaming", label: "Gaming" },
  { id: "full_sound", label: "Full Sound" },
];

const DSP_EFFECT_PRESETS: { id: FilterPreset; label: string }[] = [
  { id: "nightcore", label: "Nightcore" },
  { id: "vaporwave", label: "Vaporwave" },
  { id: "8d", label: "8D" },
  { id: "karaoke", label: "Karaoke" },
  { id: "lowpass", label: "Lowpass" },
  { id: "tremolo", label: "Tremolo" },
  { id: "vibrato", label: "Vibrato" },
  { id: "normalize", label: "Normalize" },
  { id: "echo", label: "Echo" },
];

const FILTER_LABEL_MAP = new Map<FilterPreset, string>(
  [...EQ_FILTER_PRESETS, ...DSP_EFFECT_PRESETS].map((item) => [item.id, item.label])
);

const AUDIO_OUTPUT_OPTIONS: {
  id: AudioOutputMode;
  labelKey: "dsp.output.stereo" | "dsp.output.mono" | "dsp.output.left" | "dsp.output.right";
}[] = [
  { id: "stereo", labelKey: "dsp.output.stereo" },
  { id: "mono", labelKey: "dsp.output.mono" },
  { id: "left", labelKey: "dsp.output.left" },
  { id: "right", labelKey: "dsp.output.right" },
];

function computeLiveAnchorPosition(
  anchor: PlaybackAnchor | null | undefined,
  fallbackPosition: number,
  duration: number
): number {
  if (
    anchor &&
    anchor.playing &&
    !anchor.paused &&
    !anchor.isStream &&
    anchor.duration > 0
  ) {
    const estimated = anchor.position + (performance.now() - anchor.syncedAt);
    return Math.min(anchor.duration, Math.max(0, estimated));
  }
  const base = anchor ? anchor.position : fallbackPosition;
  return duration > 0 ? Math.min(duration, Math.max(0, base)) : Math.max(0, base);
}

function MobileSeekBar({
  duration,
  isStream,
  canSeek,
  playbackAnchor,
  fallbackPosition,
  onSeek,
}: {
  duration: number;
  isStream: boolean;
  canSeek: boolean;
  playbackAnchor?: PlaybackAnchor | null;
  fallbackPosition: number;
  onSeek: (ms: number) => void;
}) {
  const [scrubMs, setScrubMs] = useState<number | null>(null);
  const scrubMsRef = useRef<number | null>(null);
  const rangeRef = useRef<HTMLInputElement>(null);
  const elapsedRef = useRef<HTMLSpanElement>(null);
  const lastElapsedTextRef = useRef<string>("");

  const applyVisual = useCallback(
    (posMs: number) => {
      const clamped = duration > 0 ? Math.min(duration, Math.max(0, posMs)) : 0;
      const pct = duration > 0 ? Math.min(100, Math.max(0, (clamped / duration) * 100)) : 0;
      if (rangeRef.current) {
        rangeRef.current.value = String(clamped);
        rangeRef.current.style.background = `linear-gradient(to right, var(--cadence-accent) ${pct}%, rgba(255,255,255,0.25) ${pct}%)`;
      }
      const nextText = isStream ? "LIVE" : formatMs(clamped);
      if (elapsedRef.current && lastElapsedTextRef.current !== nextText) {
        lastElapsedTextRef.current = nextText;
        elapsedRef.current.textContent = nextText;
      }
    },
    [duration, isStream]
  );

  useEffect(() => {
    if (scrubMs !== null) {
      applyVisual(scrubMs);
      return;
    }
    applyVisual(computeLiveAnchorPosition(playbackAnchor, fallbackPosition, duration));

    if (
      !playbackAnchor?.playing ||
      playbackAnchor.paused ||
      playbackAnchor.isStream ||
      playbackAnchor.duration <= 0
    ) {
      return;
    }

    const id = setInterval(() => {
      if (scrubMsRef.current !== null) return;
      applyVisual(computeLiveAnchorPosition(playbackAnchor, fallbackPosition, duration));
    }, 100);

    return () => clearInterval(id);
  }, [applyVisual, duration, fallbackPosition, playbackAnchor, scrubMs]);

  const commitSeek = () => {
    const target = scrubMsRef.current;
    if (target === null) return;
    scrubMsRef.current = null;
    setScrubMs(null);
    onSeek(Math.round(target));
  };

  const cancelScrub = () => {
    if (scrubMsRef.current === null) return;
    scrubMsRef.current = null;
    setScrubMs(null);
    applyVisual(computeLiveAnchorPosition(playbackAnchor, fallbackPosition, duration));
  };

  const initialPos =
    scrubMs !== null
      ? scrubMs
      : computeLiveAnchorPosition(playbackAnchor, fallbackPosition, duration);
  const initialPct =
    duration > 0 ? Math.min(100, Math.max(0, (initialPos / duration) * 100)) : 0;

  return (
    <div className="space-y-1">
      <input
        ref={rangeRef}
        type="range"
        min={0}
        max={Math.max(1, duration)}
        defaultValue={initialPos}
        disabled={!canSeek}
        onChange={(e) => {
          const val = Number(e.target.value);
          scrubMsRef.current = val;
          setScrubMs(val);
          applyVisual(val);
        }}
        onPointerUp={commitSeek}
        onPointerCancel={cancelScrub}
        onTouchEnd={commitSeek}
        onTouchCancel={cancelScrub}
        onMouseUp={commitSeek}
        onBlur={commitSeek}
        onKeyUp={(e) => {
          if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End") {
            commitSeek();
          }
        }}
        aria-label="Seek track position"
        style={{
          accentColor: "var(--cadence-accent)",
          background: `linear-gradient(to right, var(--cadence-accent) ${initialPct}%, rgba(255,255,255,0.25) ${initialPct}%)`,
        }}
        className="cadence-range h-1 w-full cursor-pointer rounded-full disabled:opacity-40"
      />
      <div className="flex items-center justify-between text-[11px] tabular-nums text-zinc-300">
        <span ref={elapsedRef}>{isStream ? "LIVE" : formatMs(initialPos)}</span>
        <span>{isStream ? "LIVE" : formatMs(duration)}</span>
      </div>
    </div>
  );
}

function SyncedLyricsBody({
  parsedSynced,
  plainLyrics,
  trackId,
  isActiveTrack,
  canSeekLyrics,
  lyricsAutoScroll,
  playbackAnchor,
  fallbackPosition,
  appVersion,
  onSeek,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
}: {
  parsedSynced: SyncedLine[];
  plainLyrics: string | null | undefined;
  trackId: string;
  isActiveTrack: boolean;
  canSeekLyrics: boolean;
  lyricsAutoScroll: boolean;
  playbackAnchor?: PlaybackAnchor | null;
  fallbackPosition: number;
  appVersion: string;
  onSeek: (ms: number) => void;
  onTouchStart: (e: ReactTouchEvent<HTMLElement>) => void;
  onTouchMove: (e: ReactTouchEvent<HTMLElement>) => void;
  onTouchEnd: (e: ReactTouchEvent<HTMLElement>) => void;
  onTouchCancel: (e: ReactTouchEvent<HTMLElement>) => void;
}) {
  const lyricsContainerRef = useRef<HTMLDivElement>(null);
  const lyricLineRefs = useRef<(HTMLElement | null)[]>([]);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [userScrolledAway, setUserScrolledAway] = useState(false);
  const [livePosMs, setLivePosMs] = useState(() =>
    isActiveTrack
      ? computeLiveAnchorPosition(playbackAnchor, fallbackPosition, playbackAnchor?.duration ?? 0)
      : 0
  );

  useEffect(() => {
    setUserScrolledAway(false);
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, [trackId]);

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    };
  }, []);

  const hasWordTimings = useMemo(
    () => parsedSynced.some((line) => Boolean(line.words && line.words.length > 0)),
    [parsedSynced]
  );

  useEffect(() => {
    if (!isActiveTrack || parsedSynced.length === 0) {
      setLivePosMs(0);
      return;
    }

    const syncNow = () => {
      setLivePosMs(
        computeLiveAnchorPosition(
          playbackAnchor,
          fallbackPosition,
          playbackAnchor?.duration ?? 0
        )
      );
    };
    syncNow();

    if (
      !playbackAnchor?.playing ||
      playbackAnchor.paused ||
      playbackAnchor.isStream ||
      playbackAnchor.duration <= 0
    ) {
      return;
    }

    const intervalMs = hasWordTimings ? 100 : 250;
    const id = setInterval(syncNow, intervalMs);
    return () => clearInterval(id);
  }, [fallbackPosition, hasWordTimings, isActiveTrack, parsedSynced.length, playbackAnchor]);

  const activeSyncedIndex = useMemo(() => {
    if (parsedSynced.length === 0 || !isActiveTrack) {
      return -1;
    }
    let idx = -1;
    for (let i = 0; i < parsedSynced.length; i++) {
      if (parsedSynced[i].timeMs <= livePosMs + 250) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [isActiveTrack, livePosMs, parsedSynced]);

  const scrollActiveLyricIntoView = useCallback(
    (index: number, behavior: ScrollBehavior = "smooth") => {
      const container = lyricsContainerRef.current;
      const lineEl = lyricLineRefs.current[index];
      if (!container || !lineEl) return;
      const containerRect = container.getBoundingClientRect();
      const lineRect = lineEl.getBoundingClientRect();
      const offsetInContainer = lineRect.top - containerRect.top + container.scrollTop;
      const targetTop = Math.max(
        0,
        offsetInContainer - container.clientHeight * 0.36 + lineEl.clientHeight / 2
      );
      container.scrollTo({ top: targetTop, behavior });
    },
    []
  );

  useEffect(() => {
    if (!lyricsAutoScroll || userScrolledAway || activeSyncedIndex < 0) {
      return;
    }
    scrollActiveLyricIntoView(activeSyncedIndex, "smooth");
  }, [activeSyncedIndex, lyricsAutoScroll, scrollActiveLyricIntoView, userScrolledAway]);

  const handleManualLyricsScroll = useCallback(() => {
    if (!lyricsAutoScroll) return;
    setUserScrolledAway(true);
    if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    resumeTimerRef.current = setTimeout(() => {
      setUserScrolledAway(false);
    }, 5000);
  }, [lyricsAutoScroll]);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={lyricsContainerRef}
        onWheel={handleManualLyricsScroll}
        onTouchStart={onTouchStart}
        onTouchMove={(e) => {
          handleManualLyricsScroll();
          onTouchMove(e);
        }}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchCancel}
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 ${
          parsedSynced.length > 0 && userScrolledAway && lyricsAutoScroll ? "pb-14" : "pb-8"
        }`}
      >
        {parsedSynced.length > 0 ? (
          <div className="space-y-1">
            {parsedSynced.map((line, i) => {
              const activeLine = i === activeSyncedIndex;
              const renderLineContent = () => {
                if (activeLine && line.words && line.words.length > 0) {
                  return (
                    <span className="flex flex-wrap gap-x-1.5 gap-y-0.5">
                      {line.words.map((w, wi) => {
                        const spoken = w.timeMs <= livePosMs + 250;
                        return (
                          <span
                            key={`${w.timeMs}-${wi}`}
                            className={spoken ? "text-white" : "text-zinc-400"}
                          >
                            {w.text}
                          </span>
                        );
                      })}
                    </span>
                  );
                }
                return <span>{line.text}</span>;
              };

              if (!canSeekLyrics) {
                return (
                  <div
                    key={`${line.timeMs}-${i}`}
                    ref={(el) => {
                      lyricLineRefs.current[i] = el;
                    }}
                    className="flex items-baseline justify-between gap-3 rounded-lg px-2 py-1 text-base leading-relaxed text-zinc-400"
                  >
                    {renderLineContent()}
                    <span className="shrink-0 text-[11px] tabular-nums text-zinc-600">
                      {formatMs(line.timeMs)}
                    </span>
                  </div>
                );
              }

              return (
                <button
                  key={`${line.timeMs}-${i}`}
                  ref={(el) => {
                    lyricLineRefs.current[i] = el;
                  }}
                  type="button"
                  onClick={() => {
                    if (resumeTimerRef.current) {
                      clearTimeout(resumeTimerRef.current);
                      resumeTimerRef.current = null;
                    }
                    setUserScrolledAway(false);
                    onSeek(line.timeMs);
                  }}
                  title={`Jump to ${formatMs(line.timeMs)}`}
                  className={`group/line flex w-full items-baseline justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-base leading-relaxed transition ${
                    activeLine
                      ? "bg-white/[0.08] font-semibold text-white"
                      : "text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
                  }`}
                >
                  {renderLineContent()}
                  <span
                    className={`shrink-0 text-[11px] tabular-nums transition-opacity ${
                      activeLine
                        ? "text-zinc-300 opacity-100"
                        : "text-zinc-400 opacity-0 group-hover/line:opacity-100"
                    }`}
                  >
                    {formatMs(line.timeMs)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <pre className="whitespace-pre-wrap font-sans text-base leading-8 text-zinc-200">
            {stripInlineTags(plainLyrics!)}
          </pre>
        )}

        <div className="mt-6 border-t border-white/[0.06] pt-3 text-[11px] text-zinc-500">
          Cadence v{appVersion}
        </div>
      </div>

      {parsedSynced.length > 0 && userScrolledAway && lyricsAutoScroll && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center">
          <button
            type="button"
            onClick={() => {
              if (resumeTimerRef.current) {
                clearTimeout(resumeTimerRef.current);
                resumeTimerRef.current = null;
              }
              setUserScrolledAway(false);
              if (activeSyncedIndex >= 0) {
                scrollActiveLyricIntoView(activeSyncedIndex, "smooth");
              }
            }}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-zinc-900/90 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-md transition hover:bg-zinc-800"
          >
            Sync to current line
          </button>
        </div>
      )}
    </div>
  );
}

interface Props {
  playerState: PlayerStateDTO | null;
  playbackAnchor?: PlaybackAnchor | null;
  displayPosition: number;
  lyricsState: {
    guildId: string;
    lyrics: LyricsDTO | null;
    loading: boolean;
  };
  lyricsSubjectTrack: TrackDTO | null;
  relatedSubjectTrack: TrackDTO | null;
  activeTab: NowPlayingTab;
  ambienceMode: boolean;
  showArtworkSeekButtons: boolean;
  artworkSeekSeconds: number;
  lyricsAutoScroll: boolean;
  longPressMs?: number;
  mobileSheetState?: MobileSheetState;
  onMobileSheetStateChange?: (state: MobileSheetState) => void;
  likedTrackIds: Set<string>;
  onTabChange: (tab: NowPlayingTab) => void;
  onCloseMobile?: () => void;
  onTogglePause: () => void;
  onSkip: () => void;
  onPrevious: () => void;
  onRepeat: (mode: RepeatModeType) => void;
  onVolume: (vol: number) => void;
  onSetSleepTimer: (mode: SleepTimerMode | "off", minutes?: number, action?: SleepTimerAction) => void;
  onStop: () => void;
  onSeek: (ms: number) => void;
  onSeekBy: (deltaMs: number) => void;
  onPlayTrack: (index: number) => void;
  onPlayPrevious: (index: number) => void;
  onEnqueue: (tracks: TrackDTO[], mode: EnqueueMode, sourceLabel?: string) => void;
  onStartMix: (track: TrackDTO) => void;
  onMoveTrack: (from: number, to: number) => void;
  onMovePreviousTrack: (from: number, to: number) => void;
  onMovePreviousToQueue: (previousIndex: number, queueIndex: number) => void;
  onMoveQueueToPrevious: (queueIndex: number, previousIndex: number) => void;
  onMoveCurrentToQueue: (queueIndex: number) => void;
  onMoveCurrentToPrevious: (previousIndex: number) => void;
  onRemoveTrack: (index: number) => void;
  onRemovePreviousTrack: (index: number) => void;
  onShuffle: () => void;
  onClear: () => void;
  onToggleFilter?: (preset: FilterPreset) => void;
  onClearFilters?: () => void;
  onSetAudioOutput?: (output: AudioOutputMode) => void;
  onToggleLike: (track: TrackDTO) => void;
  onToggleAutoplay: (enabled: boolean) => void;
  onSetAutoplayMood: (mood: AutoplayMood) => void;
  onRefreshAutoplay?: () => void;
  onRestoreSession?: () => void;
  onUpdatePreferences: (patch: Partial<UserPreferencesDTO>) => void;
  onFetchLyrics: (title?: string, artist?: string, duration?: number) => void;
  onOpenSaveModal: (tracks: TrackDTO[]) => void;
  onOpenArtist: (artistName: string, seedTrack?: TrackDTO | null) => void;
  onTrackContextMenu: (e: MouseEvent, track: TrackDTO, ctx?: TrackMenuContext) => void;
  appVersion?: string;
}

export function NowPlayingView({
  playerState,
  playbackAnchor,
  displayPosition,
  lyricsState,
  lyricsSubjectTrack,
  relatedSubjectTrack,
  activeTab,
  ambienceMode,
  showArtworkSeekButtons,
  artworkSeekSeconds,
  lyricsAutoScroll,
  longPressMs = 450,
  mobileSheetState: mobileSheetStateProp,
  onMobileSheetStateChange,
  likedTrackIds,
  onTabChange,
  onCloseMobile,
  onTogglePause,
  onSkip,
  onPrevious,
  onRepeat,
  onVolume,
  onSetSleepTimer,
  onStop,
  onSeek,
  onSeekBy,
  onPlayTrack,
  onPlayPrevious,
  onEnqueue,
  onStartMix,
  onMoveTrack,
  onMovePreviousTrack,
  onMovePreviousToQueue,
  onMoveQueueToPrevious,
  onMoveCurrentToQueue,
  onMoveCurrentToPrevious,
  onRemoveTrack,
  onRemovePreviousTrack,
  onShuffle,
  onClear,
  onToggleFilter,
  onClearFilters,
  onSetAudioOutput,
  onToggleLike,
  onToggleAutoplay,
  onSetAutoplayMood,
  onRefreshAutoplay,
  onRestoreSession,
  onUpdatePreferences,
  onFetchLyrics,
  onOpenSaveModal,
  onOpenArtist,
  onTrackContextMenu,
  appVersion = __CADENCE_VERSION__,
}: Props) {
  const { t } = useI18n();
  const [relatedCache, setRelatedCache] = useState<Record<string, TrackDTO[]>>({});
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [internalSheetState, setInternalSheetState] = useState<MobileSheetState>("collapsed");
  const isControlledSheet = mobileSheetStateProp !== undefined;
  const mobileSheetState = isControlledSheet ? mobileSheetStateProp : internalSheetState;
  const setMobileSheetState = useCallback(
    (next: MobileSheetState) => {
      if (!isControlledSheet) {
        setInternalSheetState(next);
      }
      onMobileSheetStateChange?.(next);
    },
    [isControlledSheet, onMobileSheetStateChange]
  );
  const isSheetOpen = mobileSheetState !== "collapsed";
  const [mobileVolumeOpen, setMobileVolumeOpen] = useState(false);
  const [mobileSleepOpen, setMobileSleepOpen] = useState(false);
  const [sleepAction, setSleepAction] = useState<SleepTimerAction>("pause");
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false
  );
  const effectsMenuRef = useRef<HTMLDivElement>(null);
  const [sleepNowMs, setSleepNowMs] = useState(() => Date.now());
  const [dragSource, setDragSource] = useState<DragTimelineItem | null>(null);
  const [dragTarget, setDragTarget] = useState<DragTimelineItem | null>(null);
  const [dragOverPosition, setDragOverPosition] = useState<"above" | "below" | null>(null);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const [rootSize, setRootSize] = useState(() => ({
    width: typeof window !== "undefined" ? window.innerWidth || 390 : 390,
    height: typeof window !== "undefined" ? window.innerHeight || 780 : 780,
  }));
  const [mobileQueueReady, setMobileQueueReady] = useState(() =>
    mobileSheetState !== "collapsed" ||
    (typeof window !== "undefined" ? window.innerWidth >= 1024 : true)
  );
  const [canHtmlDrag, setCanHtmlDrag] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(hover: hover) and (pointer: fine)").matches
      : true
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const artRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const heroUiRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const titleBlockRef = useRef<HTMLDivElement>(null);
  const pillsWrapRef = useRef<HTMLDivElement>(null);
  const miniBarRef = useRef<HTMLDivElement>(null);
  const miniBarBgRef = useRef<HTMLDivElement>(null);
  const miniArtRef = useRef<HTMLSpanElement>(null);

  const sheetDraggedRef = useRef(false);
  const currentSheetYRef = useRef(0);
  const animFrameRef = useRef<number | null>(null);
  const animTargetRef = useRef<number | null>(null);
  const dragFrameRef = useRef<number | null>(null);
  const pendingDragYRef = useRef<number | null>(null);
  const prevSheetStateRef = useRef<MobileSheetState>(mobileSheetState);
  const prevHasCurrentRef = useRef<boolean>(Boolean(playerState?.current));
  const dismissResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sheetDragStartRef = useRef<{
    startY: number;
    baseOffset: number;
    samples: { y: number; t: number }[];
  } | null>(null);

  useEffect(() => {
    if (mobileQueueReady) return;
    if (isSheetOpen || rootSize.width >= 1024) {
      setMobileQueueReady(true);
      return;
    }
    const timer = setTimeout(() => setMobileQueueReady(true), 220);
    return () => clearTimeout(timer);
  }, [isSheetOpen, mobileQueueReady, rootSize.width]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => setCanHtmlDrag(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);
  const listPullRef = useRef<{
    startX: number;
    startY: number;
    engaged: boolean;
  } | null>(null);
  const topBarDismissRef = useRef<{
    startY: number;
    lastY: number;
    lastTime: number;
    vy: number;
    mode: "pending" | "sheet" | "dismiss";
  } | null>(null);
  const justDraggedRef = useRef(false);
  const dragClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const privileged = Boolean(playerState?.isPrivileged);
  const mobileVol = useVolumeControl({
    serverVolume: playerState?.volume ?? 100,
    disabled: !privileged,
    onCommit: onVolume,
  });

  const queueScrollRef = useRef<HTMLDivElement>(null);
  const currentTrackRowRef = useRef<HTMLDivElement>(null);
  const lastAutoScrolledTrackKeyRef = useRef<string | null>(null);
  const [currentTrackOutOfView, setCurrentTrackOutOfView] = useState(false);
  const touchDragSourceRef = useRef<DragTimelineItem | null>(null);
  const touchDragTargetRef = useRef<DragTimelineItem | null>(null);
  const touchDragPosRef = useRef<"above" | "below" | null>(null);
  const activeDragPointerIdRef = useRef<number | null>(null);
  const lastDragClientYRef = useRef<number | null>(null);
  const dragWindowCleanupRef = useRef<(() => void) | null>(null);
  const dragAutoScrollRafRef = useRef<number | null>(null);

  const current = playerState?.current ?? null;
  const queue = playerState?.queue ?? [];
  const currentChapter = playerState?.currentChapter ?? null;
  const activeFilters: FilterPreset[] = useMemo(() => {
    if (playerState?.activeFilters && playerState.activeFilters.length > 0) {
      return playerState.activeFilters.filter((f) => f !== "none");
    }
    if (playerState?.activeFilter && playerState.activeFilter !== "none") {
      return [playerState.activeFilter];
    }
    return [];
  }, [playerState?.activeFilter, playerState?.activeFilters]);
  const activeFilterSet = useMemo(() => new Set<FilterPreset>(activeFilters), [activeFilters]);
  const audioOutput: AudioOutputMode = playerState?.audioOutput ?? "stereo";
  const hasActiveDsp = activeFilters.length > 0 || audioOutput !== "stereo";

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 1023px)");
    const update = () => setIsMobileViewport(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (!effectsOpen || isMobileViewport) return;
    const onDocClick = (e: globalThis.MouseEvent) => {
      if (effectsMenuRef.current && !effectsMenuRef.current.contains(e.target as Node)) {
        setEffectsOpen(false);
      }
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setEffectsOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [effectsOpen, isMobileViewport]);

  const sleepTimerEndsAt =
    playerState?.sleepTimer?.mode === "duration" ? playerState.sleepTimer.endsAt : null;

  useEffect(() => {
    if (!sleepTimerEndsAt) return;
    setSleepNowMs(Date.now());
    const id = setInterval(() => {
      setSleepNowMs(Date.now());
    }, 15_000);
    return () => clearInterval(id);
  }, [sleepTimerEndsAt]);
  const autoplayEnabled = Boolean(playerState?.autoplay);
  const autoplayMood = playerState?.autoplayMood ?? "all";
  const stepSeconds = Math.max(5, Math.min(30, Math.round(artworkSeekSeconds || 10)));
  const resolvedQueueName =
    playerState?.queueName || current?.title || playerState?.guildName || "Queue";

  const previousEntries = useMemo(
    () =>
      (playerState?.previous ?? [])
        .map((track, prevIndex) => ({ track, prevIndex }))
        .reverse(),
    [playerState?.previous]
  );

  const currentTrackKey = current ? `${current.identifier}::${current.encoded}` : null;
  const isDesktopViewport = rootSize.width >= 1024;
  const wasQueueVisibleRef = useRef(false);

  const scrollCurrentTrackIntoView = useCallback((behavior: ScrollBehavior = "smooth") => {
    const container = queueScrollRef.current;
    const rowEl = currentTrackRowRef.current;
    if (!container || !rowEl) return;
    const containerRect = container.getBoundingClientRect();
    const rowRect = rowEl.getBoundingClientRect();
    if (containerRect.height <= 0 || rowRect.height <= 0) return;
    const prefersReduced =
      typeof window !== "undefined" &&
      (document.documentElement.dataset.motion === "reduced" ||
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    const effectiveBehavior: ScrollBehavior = prefersReduced ? "auto" : behavior;
    const offsetInContainer = rowRect.top - containerRect.top + container.scrollTop;
    const targetTop = Math.max(0, offsetInContainer - 8);
    container.scrollTo({ top: targetTop, behavior: effectiveBehavior });
    setCurrentTrackOutOfView(false);
  }, []);

  // Observe current track visibility via IntersectionObserver to avoid scroll-stop flicker
  useEffect(() => {
    const queueVisible =
      activeTab === "upnext" &&
      mobileQueueReady &&
      Boolean(currentTrackKey) &&
      (isDesktopViewport || isSheetOpen);

    if (!queueVisible) {
      setCurrentTrackOutOfView(false);
      return;
    }

    const container = queueScrollRef.current;
    const rowEl = currentTrackRowRef.current;
    if (!container || !rowEl) {
      setCurrentTrackOutOfView(false);
      return;
    }

    if (typeof IntersectionObserver !== "function") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        const outOfView = !entry.isIntersecting;
        setCurrentTrackOutOfView((prev) => (prev === outOfView ? prev : outOfView));
      },
      {
        root: container,
        threshold: 0.1,
      }
    );

    observer.observe(rowEl);
    return () => observer.disconnect();
  }, [activeTab, currentTrackKey, isDesktopViewport, isSheetOpen, mobileQueueReady]);

  useEffect(() => {
    const queueVisible =
      activeTab === "upnext" &&
      mobileQueueReady &&
      Boolean(currentTrackKey) &&
      (isDesktopViewport || isSheetOpen);

    if (!queueVisible) {
      wasQueueVisibleRef.current = false;
      return;
    }
    if (touchDragSourceRef.current) return;

    const justBecameVisible = !wasQueueVisibleRef.current;
    const prevKey = lastAutoScrolledTrackKeyRef.current;
    const trackChanged = prevKey !== currentTrackKey;
    wasQueueVisibleRef.current = true;

    if (!justBecameVisible && !trackChanged) return;

    const behavior: ScrollBehavior =
      !justBecameVisible && prevKey !== null && trackChanged ? "smooth" : "auto";
    lastAutoScrolledTrackKeyRef.current = currentTrackKey;

    const rafId = window.requestAnimationFrame(() => {
      scrollCurrentTrackIntoView(behavior);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    activeTab,
    currentTrackKey,
    isDesktopViewport,
    isSheetOpen,
    mobileQueueReady,
    scrollCurrentTrackIntoView,
  ]);

  const stopTouchDragSession = useCallback(() => {
    if (dragWindowCleanupRef.current) {
      dragWindowCleanupRef.current();
      dragWindowCleanupRef.current = null;
    }
    if (dragAutoScrollRafRef.current !== null) {
      cancelAnimationFrame(dragAutoScrollRafRef.current);
      dragAutoScrollRafRef.current = null;
    }
    activeDragPointerIdRef.current = null;
    lastDragClientYRef.current = null;
  }, []);

  const resetDragState = useCallback(() => {
    stopTouchDragSession();
    touchDragSourceRef.current = null;
    touchDragTargetRef.current = null;
    touchDragPosRef.current = null;
    setDragSource(null);
    setDragTarget(null);
    setDragOverPosition(null);
  }, [stopTouchDragSession]);

  useEffect(() => {
    resetDragState();
  }, [queue.length, previousEntries.length, resetDragState]);

  const markJustDragged = useCallback(() => {
    justDraggedRef.current = true;
    if (dragClearTimerRef.current) clearTimeout(dragClearTimerRef.current);
    dragClearTimerRef.current = setTimeout(() => {
      justDraggedRef.current = false;
    }, 150);
  }, []);

  const canDropTimeline = useCallback(
    (source: DragTimelineItem, target: DragTimelineItem): boolean =>
      canDropTimelineItem(source, target),
    []
  );

  const handleTimelineDrop = useCallback(
    (
      target: DragTimelineItem,
      sourceOverride?: DragTimelineItem | null,
      posOverride?: "above" | "below" | null
    ) => {
      const source = sourceOverride ?? dragSource;
      const pos = posOverride ?? dragOverPosition ?? "above";
      if (!privileged || !source || !canDropTimeline(source, target)) {
        resetDragState();
        return;
      }
      resetDragState();

      if (
        (source.section === "manual" && target.section === "manual") ||
        (source.section === "autoplay" && target.section === "autoplay")
      ) {
        const rawSlot = pos === "below" ? target.queueIndex + 1 : target.queueIndex;
        const to = rawSlot > source.queueIndex ? rawSlot - 1 : rawSlot;
        if (to !== source.queueIndex && to >= 0 && to < queue.length) {
          markJustDragged();
          onMoveTrack(source.queueIndex, to);
        }
        return;
      }

      if (source.section === "previous" && target.section === "previous") {
        const rawDisplaySlot = pos === "below" ? target.displayIdx + 1 : target.displayIdx;
        const finalDisplayIdx =
          rawDisplaySlot > source.displayIdx ? rawDisplaySlot - 1 : rawDisplaySlot;
        if (finalDisplayIdx !== source.displayIdx && previousEntries.length > 0) {
          const toPrev = Math.max(
            0,
            Math.min(previousEntries.length - 1, previousEntries.length - 1 - finalDisplayIdx)
          );
          if (toPrev !== source.prevIndex) {
            markJustDragged();
            onMovePreviousTrack(source.prevIndex, toPrev);
          }
        }
        return;
      }

      if (source.section === "previous" && target.section === "manual") {
        const rawQueueIdx = pos === "below" ? target.queueIndex + 1 : target.queueIndex;
        markJustDragged();
        onMovePreviousToQueue(source.prevIndex, Math.max(0, rawQueueIdx));
        return;
      }

      if (source.section === "manual" && target.section === "previous") {
        const rawDisplaySlot = pos === "below" ? target.displayIdx + 1 : target.displayIdx;
        const insertPrevIdx = Math.max(
          0,
          Math.min(previousEntries.length, previousEntries.length - rawDisplaySlot)
        );
        markJustDragged();
        onMoveQueueToPrevious(source.queueIndex, insertPrevIdx);
        return;
      }

      if (source.section === "manual" && target.section === "current") {
        markJustDragged();
        if (pos === "above") {
          onMoveQueueToPrevious(source.queueIndex, 0);
        } else if (source.queueIndex !== 0) {
          onMoveTrack(source.queueIndex, 0);
        }
        return;
      }

      if (source.section === "previous" && target.section === "current") {
        markJustDragged();
        if (pos === "above") {
          if (source.prevIndex !== 0) {
            onMovePreviousTrack(source.prevIndex, 0);
          }
        } else {
          onMovePreviousToQueue(source.prevIndex, 0);
        }
        return;
      }

      if (source.section === "current" && target.section === "manual") {
        const rawQueueIdx = pos === "below" ? target.queueIndex + 1 : target.queueIndex;
        if (rawQueueIdx > 0) {
          markJustDragged();
          onMoveCurrentToQueue(rawQueueIdx);
        }
        return;
      }

      if (source.section === "current" && target.section === "previous") {
        const rawDisplaySlot = pos === "below" ? target.displayIdx + 1 : target.displayIdx;
        const insertPrevIdx = Math.max(
          0,
          Math.min(previousEntries.length, previousEntries.length - rawDisplaySlot)
        );
        if (insertPrevIdx > 0) {
          markJustDragged();
          onMoveCurrentToPrevious(insertPrevIdx);
        }
      }
    },
    [
      canDropTimeline,
      dragOverPosition,
      dragSource,
      markJustDragged,
      onMoveCurrentToPrevious,
      onMoveCurrentToQueue,
      onMovePreviousToQueue,
      onMovePreviousTrack,
      onMoveQueueToPrevious,
      onMoveTrack,
      previousEntries.length,
      privileged,
      queue.length,
      resetDragState,
    ]
  );

  const parseTimelineElement = useCallback((el: HTMLElement | null): DragTimelineItem | null => {
    const row = el?.closest<HTMLElement>("[data-timeline-row='true']");
    if (!row) return null;
    const section = row.dataset.timelineSection;
    if (section === "current") {
      return { section: "current" };
    }
    if (section === "previous") {
      const prevIndex = Number.parseInt(row.dataset.timelineIndex ?? "", 10);
      const displayIdx = Number.parseInt(row.dataset.timelineDisplayIdx ?? "", 10);
      if (Number.isFinite(prevIndex) && Number.isFinite(displayIdx)) {
        return { section: "previous", prevIndex, displayIdx };
      }
      return null;
    }
    if (section === "manual" || section === "autoplay") {
      const queueIndex = Number.parseInt(row.dataset.timelineIndex ?? "", 10);
      if (Number.isFinite(queueIndex)) {
        return { section, queueIndex };
      }
    }
    return null;
  }, []);

  const evaluateTouchDragAt = useCallback(
    (clientY: number) => {
      const source = touchDragSourceRef.current;
      const container = queueScrollRef.current;
      if (!privileged || !source || !container) return;

      const rowEls = container.querySelectorAll<HTMLElement>("[data-timeline-row='true']");
      const candidates: TimelineDropCandidate[] = [];
      rowEls.forEach((row) => {
        const item = parseTimelineElement(row);
        if (!item) return;
        const rect = row.getBoundingClientRect();
        candidates.push({ item, top: rect.top, bottom: rect.bottom });
      });

      const next = resolveTimelineDropTarget(clientY, source, candidates);
      if (!next) {
        if (touchDragTargetRef.current !== null || touchDragPosRef.current !== null) {
          touchDragTargetRef.current = null;
          touchDragPosRef.current = null;
          setDragTarget(null);
          setDragOverPosition(null);
        }
        return;
      }

      if (
        !isSameDragTimelineItem(touchDragTargetRef.current, next.target) ||
        touchDragPosRef.current !== next.position
      ) {
        touchDragTargetRef.current = next.target;
        touchDragPosRef.current = next.position;
        setDragTarget(next.target);
        setDragOverPosition(next.position);
        try {
          navigator.vibrate?.(5);
        } catch {
          // Ignore vibration restrictions
        }
      }
    },
    [parseTimelineElement, privileged]
  );

  const handleTouchDragStart = useCallback(
    (e: ReactPointerEvent<HTMLElement>, item: DragTimelineItem) => {
      if (!privileged || (canHtmlDrag && e.pointerType === "mouse")) return;
      e.preventDefault();
      e.stopPropagation();

      // Guarantee sheet pull-down cannot steal this gesture
      listPullRef.current = null;
      sheetDragStartRef.current = null;
      stopTouchDragSession();

      const handleEl = e.currentTarget;
      const pointerId = e.pointerId;
      activeDragPointerIdRef.current = pointerId;
      lastDragClientYRef.current = e.clientY;
      touchDragSourceRef.current = item;
      touchDragTargetRef.current = null;
      touchDragPosRef.current = null;
      setDragSource(item);
      setDragTarget(null);
      setDragOverPosition(null);

      try {
        handleEl.setPointerCapture(pointerId);
      } catch {
        // Ignore pointer capture rejection
      }
      try {
        navigator.vibrate?.(12);
      } catch {
        // Ignore vibration restrictions
      }

      const onWindowPointerMove = (ev: PointerEvent) => {
        if (ev.pointerId !== activeDragPointerIdRef.current) return;
        if (ev.cancelable) ev.preventDefault();
        lastDragClientYRef.current = ev.clientY;
        evaluateTouchDragAt(ev.clientY);
      };

      const onWindowTouchMove = (ev: TouchEvent) => {
        if (touchDragSourceRef.current && ev.cancelable) {
          ev.preventDefault();
        }
      };

      const finishWindowDrag = (ev: PointerEvent) => {
        if (ev.pointerId !== activeDragPointerIdRef.current) return;
        try {
          if (handleEl.hasPointerCapture(pointerId)) {
            handleEl.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore release errors
        }
        const source = touchDragSourceRef.current;
        const target = touchDragTargetRef.current;
        const pos = touchDragPosRef.current;
        if (source && target && pos) {
          handleTimelineDrop(target, source, pos);
        } else {
          resetDragState();
        }
      };

      window.addEventListener("pointermove", onWindowPointerMove, { passive: false });
      window.addEventListener("pointerup", finishWindowDrag);
      window.addEventListener("pointercancel", finishWindowDrag);
      window.addEventListener("touchmove", onWindowTouchMove, { passive: false });

      dragWindowCleanupRef.current = () => {
        window.removeEventListener("pointermove", onWindowPointerMove);
        window.removeEventListener("pointerup", finishWindowDrag);
        window.removeEventListener("pointercancel", finishWindowDrag);
        window.removeEventListener("touchmove", onWindowTouchMove);
      };

      const tickAutoScroll = () => {
        if (!touchDragSourceRef.current) {
          dragAutoScrollRafRef.current = null;
          return;
        }
        const container = queueScrollRef.current;
        const y = lastDragClientYRef.current;
        if (container && y !== null) {
          const bounds = container.getBoundingClientRect();
          let delta = 0;
          if (y < bounds.top + 52) {
            const ratio = Math.min(1, (bounds.top + 52 - y) / 52);
            delta = -Math.ceil(4 + ratio * 10);
          } else if (y > bounds.bottom - 52) {
            const ratio = Math.min(1, (y - (bounds.bottom - 52)) / 52);
            delta = Math.ceil(4 + ratio * 10);
          }
          if (delta !== 0) {
            const prevTop = container.scrollTop;
            container.scrollTop += delta;
            if (container.scrollTop !== prevTop) {
              evaluateTouchDragAt(y);
            }
          }
        }
        dragAutoScrollRafRef.current = requestAnimationFrame(tickAutoScroll);
      };
      dragAutoScrollRafRef.current = requestAnimationFrame(tickAutoScroll);
    },
    [canHtmlDrag, evaluateTouchDragAt, handleTimelineDrop, privileged, resetDragState, stopTouchDragSession]
  );

  const { manualEntries, autoplayEntries } = useMemo(() => {
    const manual: { track: TrackDTO; queueIndex: number }[] = [];
    const auto: { track: TrackDTO; queueIndex: number }[] = [];
    queue.forEach((track, queueIndex) => {
      if (track.isAutoplay) {
        auto.push({ track, queueIndex });
      } else {
        manual.push({ track, queueIndex });
      }
    });
    return { manualEntries: manual, autoplayEntries: auto };
  }, [queue]);

  // Canonicalize desktop HTML5 drag-over slots so every internal gap maps to one edge (above the lower row)
  const canonicalizeTimelineDrop = useCallback(
    (
      target: DragTimelineItem,
      pos: "above" | "below"
    ): { target: DragTimelineItem; position: "above" | "below" } => {
      if (pos !== "below") return { target, position: pos };

      if (target.section === "previous") {
        const nextPrev = previousEntries[target.displayIdx + 1];
        if (nextPrev) {
          return {
            target: {
              section: "previous",
              prevIndex: nextPrev.prevIndex,
              displayIdx: target.displayIdx + 1,
            },
            position: "above",
          };
        }
        if (current) {
          return { target: { section: "current" }, position: "above" };
        }
        const firstManual = manualEntries[0];
        if (firstManual) {
          return {
            target: { section: "manual", queueIndex: firstManual.queueIndex },
            position: "above",
          };
        }
        return { target, position: "below" };
      }

      if (target.section === "current") {
        const firstManual = manualEntries[0];
        if (firstManual) {
          return {
            target: { section: "manual", queueIndex: firstManual.queueIndex },
            position: "above",
          };
        }
        return { target, position: "below" };
      }

      if (target.section === "manual") {
        const curManualPos = manualEntries.findIndex(
          (entry) => entry.queueIndex === target.queueIndex
        );
        const nextManual = curManualPos >= 0 ? manualEntries[curManualPos + 1] : undefined;
        if (nextManual) {
          return {
            target: { section: "manual", queueIndex: nextManual.queueIndex },
            position: "above",
          };
        }
        return { target, position: "below" };
      }

      if (target.section === "autoplay") {
        const curAutoPos = autoplayEntries.findIndex(
          (entry) => entry.queueIndex === target.queueIndex
        );
        const nextAuto = curAutoPos >= 0 ? autoplayEntries[curAutoPos + 1] : undefined;
        if (nextAuto) {
          return {
            target: { section: "autoplay", queueIndex: nextAuto.queueIndex },
            position: "above",
          };
        }
        return { target, position: "below" };
      }

      return { target, position: pos };
    },
    [autoplayEntries, current, manualEntries, previousEntries]
  );

  const activeLyricsTrack = lyricsSubjectTrack ?? current;
  const canSeekLyrics = Boolean(
    current &&
      !current.isStream &&
      activeLyricsTrack &&
      activeLyricsTrack.identifier === current.identifier
  );
  const parsedSynced = useMemo(
    () => parseSyncedLyrics(lyricsState.lyrics?.syncedLyrics),
    [lyricsState.lyrics?.syncedLyrics]
  );

  useEffect(() => {
    if (activeTab === "lyrics" && !lyricsSubjectTrack && current) {
      onFetchLyrics(current.title, current.author, current.duration);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, current?.identifier, lyricsSubjectTrack?.identifier]);

  useEffect(() => {
    return () => {
      stopTouchDragSession();
      if (dragClearTimerRef.current) clearTimeout(dragClearTimerRef.current);
      if (dismissResetTimerRef.current) clearTimeout(dismissResetTimerRef.current);
    };
  }, [stopTouchDragSession]);

  const loadRelated = useCallback(async (seed: TrackDTO, force = false) => {
    if (!force && relatedCache[seed.identifier]) return;
    setRelatedLoading(true);
    try {
      const params = new URLSearchParams({
        id: seed.identifier,
        title: seed.title,
        author: seed.author,
        source: seed.sourceName,
      });
      if (seed.uri) params.set("uri", seed.uri);
      const res = await fetch(resolveApiUrl(`/api/related?${params.toString()}`), {
        headers: getActivityHeaders(),
      });
      if (res.ok) {
        const data = (await res.json()) as { tracks?: TrackDTO[] };
        setRelatedCache((prev) => ({
          ...prev,
          [seed.identifier]: data.tracks ?? [],
        }));
      }
    } catch {
      // Ignore transient lookup errors
    } finally {
      setRelatedLoading(false);
    }
  }, [relatedCache]);

  const activeRelatedTrack = relatedSubjectTrack ?? current;

  useEffect(() => {
    if (activeTab === "related" && activeRelatedTrack && !relatedCache[activeRelatedTrack.identifier]) {
      void loadRelated(activeRelatedTrack);
    }
  }, [activeTab, activeRelatedTrack, loadRelated, relatedCache]);

  const tracksToSave: TrackDTO[] = useMemo(
    () =>
      collectSaveableQueueTracks({
        previous: playerState?.previous ?? [],
        current,
        queue,
      }),
    [playerState?.previous, current, queue]
  );

  const relatedTracks = activeRelatedTrack ? relatedCache[activeRelatedTrack.identifier] ?? [] : [];
  const duration = current?.duration || 0;
  const canSeekCurrent = Boolean(current && !current.isStream && duration > 0);
  const mobileVolumePct = Math.min(100, Math.max(0, mobileVol.localVolume));
  const cycleRepeat = () => {
    const mode = playerState?.repeatMode ?? "off";
    const next: RepeatModeType = mode === "off" ? "queue" : mode === "queue" ? "track" : "off";
    onRepeat(next);
  };
  const primaryArtist = current ? splitArtists(current.author)[0] || current.author : "";

  const activeFilterBadge =
    activeFilters.length > 0 ? (
      <span
        style={{
          backgroundColor: "var(--cadence-accent)",
          color: "var(--cadence-accent-fg)",
        }}
        className="rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums"
      >
        {activeFilters.length}
      </span>
    ) : null;

  const clearAllFiltersButton =
    hasActiveDsp && onClearFilters ? (
      <button
        type="button"
        disabled={!privileged}
        onClick={() => onClearFilters()}
        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-white/15 hover:text-white disabled:opacity-40"
      >
        <RotateCcw className="h-3 w-3" />
        {t("dsp.filters.clearAll")}
      </button>
    ) : null;

  const renderDspPanel = (mode: "desktop" | "sheet" = "desktop") => {
    const isSheet = mode === "sheet";
    return (
      <div className="space-y-3">
        {!isSheet && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                {t("player.audioEffects")}
              </span>
              {activeFilterBadge}
            </div>
            {clearAllFiltersButton}
          </div>
        )}

        {activeFilters.length > 0 && (
          <div className="space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              {t("dsp.filters.active")}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {activeFilters.map((preset) => (
                <button
                  key={`active-${preset}`}
                  type="button"
                  disabled={!privileged || !onToggleFilter}
                  onClick={() => onToggleFilter?.(preset)}
                  style={{
                    backgroundColor: "rgba(var(--cadence-accent-rgb), 0.18)",
                    borderColor: "var(--cadence-accent)",
                  }}
                  className={`inline-flex items-center gap-1 rounded-full border font-medium text-white transition hover:brightness-110 disabled:opacity-40 ${
                    isSheet ? "px-2.5 py-1 text-xs" : "px-2 py-0.5 text-[10px]"
                  }`}
                >
                  <span>{FILTER_LABEL_MAP.get(preset) ?? preset}</span>
                  <X className={isSheet ? "h-3 w-3 opacity-80" : "h-2.5 w-2.5 opacity-80"} />
                </button>
              ))}
            </div>
          </div>
        )}

        {onSetAudioOutput && (
          <div
            className={`space-y-1.5 ${
              !isSheet || activeFilters.length > 0 ? "border-t border-white/8 pt-2.5" : ""
            }`}
          >
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              {t("dsp.output.title")}
            </p>
            <div className="grid grid-cols-4 gap-1 rounded-lg border border-white/10 bg-[#111111] p-0.5">
              {AUDIO_OUTPUT_OPTIONS.map((opt) => {
                const selected = audioOutput === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!privileged}
                    aria-pressed={selected}
                    onClick={() => onSetAudioOutput(opt.id)}
                    style={
                      selected
                        ? {
                            backgroundColor: "var(--cadence-accent)",
                            color: "var(--cadence-accent-fg)",
                          }
                        : undefined
                    }
                    className={`rounded-md font-medium transition disabled:opacity-40 ${
                      isSheet ? "py-2 text-xs" : "py-1 text-[11px]"
                    } ${
                      selected ? "shadow-sm" : "text-zinc-300 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    {t(opt.labelKey)}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className={isSheet ? "space-y-3" : "max-h-64 space-y-2.5 overflow-y-auto pr-0.5"}>
          <div className="space-y-1.5 border-t border-white/8 pt-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              EQ Presets
            </p>
            <div className={isSheet ? "grid grid-cols-2 gap-1.5" : "grid grid-cols-2 gap-1"}>
              {EQ_FILTER_PRESETS.map((preset) => {
                const active = activeFilterSet.has(preset.id);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={!privileged || !onToggleFilter}
                    aria-pressed={active}
                    onClick={() => onToggleFilter?.(preset.id)}
                    style={
                      active
                        ? {
                            backgroundColor: "var(--cadence-accent)",
                            color: "var(--cadence-accent-fg)",
                            borderColor: "transparent",
                          }
                        : undefined
                    }
                    className={`flex items-center justify-between gap-1 rounded-lg border text-left font-medium transition disabled:opacity-40 ${
                      isSheet ? "px-2.5 py-2 text-xs" : "px-2 py-1.5 text-[11px]"
                    } ${
                      active
                        ? ""
                        : "border-white/8 bg-white/[0.04] text-zinc-200 hover:border-white/20 hover:bg-white/10"
                    }`}
                  >
                    <span className="truncate">{preset.label}</span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5 border-t border-white/8 pt-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              DSP Effects
            </p>
            <div className={isSheet ? "grid grid-cols-2 gap-1.5" : "grid grid-cols-2 gap-1"}>
              {DSP_EFFECT_PRESETS.map((preset) => {
                const active = activeFilterSet.has(preset.id);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={!privileged || !onToggleFilter}
                    aria-pressed={active}
                    onClick={() => onToggleFilter?.(preset.id)}
                    style={
                      active
                        ? {
                            backgroundColor: "var(--cadence-accent)",
                            color: "var(--cadence-accent-fg)",
                            borderColor: "transparent",
                          }
                        : undefined
                    }
                    className={`flex items-center justify-between gap-1 rounded-lg border text-left font-medium transition disabled:opacity-40 ${
                      isSheet ? "px-2.5 py-2 text-xs" : "px-2 py-1.5 text-[11px]"
                    } ${
                      active
                        ? ""
                        : "border-white/8 bg-white/[0.04] text-zinc-200 hover:border-white/20 hover:bg-white/10"
                    }`}
                  >
                    <span className="truncate">{preset.label}</span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const openTrackMenuAt = useCallback(
    (x: number, y: number, track: TrackDTO, ctx?: TrackMenuContext) => {
      onTrackContextMenu(
        {
          preventDefault: () => {},
          stopPropagation: () => {},
          clientX: x,
          clientY: y,
        } as unknown as MouseEvent,
        track,
        ctx
      );
    },
    [onTrackContextMenu]
  );

  const sheetBounds = useMemo(
    () => computeMobileSheetBounds(rootSize.height, mobileVolumeOpen, rootSize.width),
    [rootSize.height, rootSize.width, mobileVolumeOpen]
  );

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w > 0 && h > 0) {
        setRootSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const restSheetY =
    mobileSheetState === "full"
      ? sheetBounds.fullY
      : mobileSheetState === "half"
        ? sheetBounds.halfY
        : sheetBounds.collapsedY;

  const writeSheetMetrics = useCallback(
    (metrics: MobileSheetMetrics) => {
      currentSheetYRef.current = metrics.sheetY;
      if (rootSize.width >= 1024) {
        if (sheetRef.current) {
          sheetRef.current.style.removeProperty("transform");
          sheetRef.current.style.removeProperty("padding-bottom");
        }
        return;
      }

      if (sheetRef.current) {
        sheetRef.current.style.transform = `translate3d(0, ${metrics.sheetY}px, 0)`;
      }
      if (artRef.current) {
        artRef.current.style.transform = `translate3d(${metrics.artX}px, ${metrics.artY}px, 0) scale(${metrics.artScale})`;
        artRef.current.style.opacity = String(metrics.artOpacity);
      }
      if (scrimRef.current) {
        scrimRef.current.style.opacity = String(metrics.scrimOpacity);
      }
      if (heroUiRef.current) {
        heroUiRef.current.style.opacity = String(metrics.heroUiOpacity);
        heroUiRef.current.style.transform = `translate3d(0, ${metrics.heroUiOffsetY}px, 0)`;
      }
      if (controlsRef.current) {
        controlsRef.current.style.transform = `translate3d(0, calc(${metrics.controlsBottomY}px - 100%), 0)`;
      }
      if (titleBlockRef.current) {
        titleBlockRef.current.style.transform = `translate3d(0, ${metrics.titleDropY}px, 0)`;
      }
      if (pillsWrapRef.current) {
        pillsWrapRef.current.style.opacity = String(metrics.pillsOpacity);
        pillsWrapRef.current.style.transform = `scale(${metrics.pillsScale})`;
      }
      if (miniBarRef.current) {
        miniBarRef.current.style.opacity = String(metrics.miniBarOpacity);
      }
      if (miniBarBgRef.current) {
        miniBarBgRef.current.style.opacity = String(metrics.miniBarOpacity);
      }
      if (miniArtRef.current) {
        miniArtRef.current.style.opacity = String(metrics.miniArtOpacity);
      }
    },
    [rootSize.width]
  );

  useLayoutEffect(() => {
    if (rootSize.width >= 1024) {
      if (sheetRef.current) {
        sheetRef.current.style.removeProperty("transform");
        sheetRef.current.style.removeProperty("padding-bottom");
      }
      return;
    }
    if (artRef.current) {
      artRef.current.style.width = `${sheetBounds.artBaseSize}px`;
      artRef.current.style.height = `${sheetBounds.artBaseSize}px`;
    }
    if (scrimRef.current) {
      const midPx = Math.round(sheetBounds.halfY * 0.55);
      scrimRef.current.style.background = `linear-gradient(to bottom, rgba(0, 0, 0, 0.25) 0%, rgba(0, 0, 0, 0.45) ${midPx}px, var(--cadence-bg) ${sheetBounds.halfY}px, var(--cadence-bg) 100%)`;
    }
    if (sheetRef.current) {
      sheetRef.current.style.paddingBottom = `${
        mobileSheetState === "full" ? MOBILE_SHEET_FULL_Y : sheetBounds.halfY
      }px`;
    }
  }, [current, mobileSheetState, rootSize.width, sheetBounds]);

  const cancelSheetAnim = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (dragFrameRef.current !== null) {
      cancelAnimationFrame(dragFrameRef.current);
      dragFrameRef.current = null;
    }
    pendingDragYRef.current = null;
    animTargetRef.current = null;
  }, []);

  useEffect(() => () => cancelSheetAnim(), [cancelSheetAnim]);

  const animateSheetTo = useCallback(
    (targetY: number, durationMs = 200) => {
      cancelSheetAnim();
      const clampedTarget = Math.max(
        sheetBounds.fullY,
        Math.min(sheetBounds.collapsedY, targetY)
      );
      const startY =
        currentSheetYRef.current > 0 ? currentSheetYRef.current : restSheetY;
      const reducedMotion =
        typeof document !== "undefined" &&
        (document.documentElement.dataset.motion === "reduced" ||
          (typeof window !== "undefined" &&
            window.matchMedia?.("(prefers-reduced-motion: reduce)").matches));

      if (reducedMotion || Math.abs(clampedTarget - startY) < 0.5) {
        writeSheetMetrics(computeMobileSheetMetrics(clampedTarget, sheetBounds));
        return;
      }

      animTargetRef.current = clampedTarget;
      const startTime = performance.now();

      const step = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / Math.max(1, durationMs));
        const eased = 1 - Math.pow(1 - t, 3);
        const y = startY + (clampedTarget - startY) * eased;
        writeSheetMetrics(computeMobileSheetMetrics(y, sheetBounds));
        if (t < 1) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
          animTargetRef.current = null;
        }
      };

      animFrameRef.current = requestAnimationFrame(step);
    },
    [cancelSheetAnim, restSheetY, sheetBounds, writeSheetMetrics]
  );

  useLayoutEffect(() => {
    const stateChanged = prevSheetStateRef.current !== mobileSheetState;
    prevSheetStateRef.current = mobileSheetState;
    const hasCurrent = Boolean(currentTrackKey);
    const hasCurrentChanged = prevHasCurrentRef.current !== hasCurrent;
    prevHasCurrentRef.current = hasCurrent;

    if (sheetDragStartRef.current !== null) return;

    if (animFrameRef.current !== null && animTargetRef.current === restSheetY) {
      if (hasCurrentChanged && hasCurrent) {
        const y = currentSheetYRef.current > 0 ? currentSheetYRef.current : restSheetY;
        writeSheetMetrics(computeMobileSheetMetrics(y, sheetBounds));
      }
      return;
    }

    if (stateChanged) {
      animateSheetTo(restSheetY, 200);
    } else {
      cancelSheetAnim();
      writeSheetMetrics(computeMobileSheetMetrics(restSheetY, sheetBounds));
    }
  }, [
    animateSheetTo,
    cancelSheetAnim,
    currentTrackKey,
    mobileSheetState,
    restSheetY,
    sheetBounds,
    writeSheetMetrics,
  ]);

  const applyLiveSheetOffset = useCallback(
    (y: number) => {
      pendingDragYRef.current = y;
      if (dragFrameRef.current !== null) return;
      dragFrameRef.current = requestAnimationFrame(() => {
        dragFrameRef.current = null;
        const latestY = pendingDragYRef.current;
        if (latestY === null) return;
        writeSheetMetrics(computeMobileSheetMetrics(latestY, sheetBounds));
      });
    },
    [sheetBounds, writeSheetMetrics]
  );

  const beginSheetDrag = useCallback(
    (clientY: number) => {
      setMobileQueueReady(true);
      cancelSheetAnim();
      const fallbackOffset =
        mobileSheetState === "full"
          ? sheetBounds.fullY
          : mobileSheetState === "half"
            ? sheetBounds.halfY
            : sheetBounds.collapsedY;
      const baseOffset =
        currentSheetYRef.current > 0 ? currentSheetYRef.current : fallbackOffset;
      sheetDragStartRef.current = {
        startY: clientY,
        baseOffset,
        samples: [{ y: clientY, t: performance.now() }],
      };
    },
    [cancelSheetAnim, mobileSheetState, sheetBounds]
  );

  const updateSheetDrag = useCallback(
    (clientY: number) => {
      const start = sheetDragStartRef.current;
      if (!start) return;
      const now = performance.now();
      start.samples.push({ y: clientY, t: now });
      if (start.samples.length > 6) {
        start.samples.shift();
      }

      const dy = clientY - start.startY;
      if (Math.abs(dy) > 6 && !sheetDraggedRef.current) {
        sheetDraggedRef.current = true;
        setIsDraggingSheet(true);
      }
      if (sheetDraggedRef.current) {
        applyLiveSheetOffset(start.baseOffset + dy);
      }
    },
    [applyLiveSheetOffset]
  );

  const endSheetDrag = useCallback(
    (clientY: number | undefined) => {
      const start = sheetDragStartRef.current;
      sheetDragStartRef.current = null;
      if (dragFrameRef.current !== null) {
        cancelAnimationFrame(dragFrameRef.current);
        dragFrameRef.current = null;
      }
      if (pendingDragYRef.current !== null) {
        writeSheetMetrics(computeMobileSheetMetrics(pendingDragYRef.current, sheetBounds));
        pendingDragYRef.current = null;
      }

      if (!start || typeof clientY !== "number") {
        setIsDraggingSheet(false);
        animateSheetTo(restSheetY, 190);
        return;
      }

      const now = performance.now();
      const samples = start.samples;
      const lastSample = samples[samples.length - 1];
      let smoothVy = 0;
      if (lastSample && now - lastSample.t <= 100) {
        let oldest = samples[0];
        for (let i = samples.length - 2; i >= 0; i--) {
          if (lastSample.t - samples[i].t <= 80) {
            oldest = samples[i];
          } else {
            break;
          }
        }
        if (oldest && lastSample !== oldest) {
          smoothVy = (lastSample.y - oldest.y) / Math.max(16, lastSample.t - oldest.t);
        }
      }

      const dy = clientY - start.startY;
      const endOffset = Math.max(
        sheetBounds.fullY,
        Math.min(sheetBounds.collapsedY, start.baseOffset + dy)
      );
      const nextState = resolveMobileSheetSnap(
        mobileSheetState,
        endOffset,
        dy,
        smoothVy,
        sheetBounds
      );

      const targetY =
        nextState === "full"
          ? sheetBounds.fullY
          : nextState === "half"
            ? sheetBounds.halfY
            : sheetBounds.collapsedY;
      const dist = Math.abs(targetY - currentSheetYRef.current);
      const durationMs = computeSnapDurationMs(dist, Math.abs(smoothVy));

      animateSheetTo(targetY, durationMs);
      setIsDraggingSheet(false);
      if (nextState !== mobileSheetState) {
        setMobileSheetState(nextState);
      }
    },
    [animateSheetTo, mobileSheetState, restSheetY, setMobileSheetState, sheetBounds, writeSheetMetrics]
  );

  const handleSheetHandleTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      const y = e.touches[0]?.clientY;
      if (typeof y !== "number") return;
      sheetDraggedRef.current = false;
      beginSheetDrag(y);
    },
    [beginSheetDrag]
  );

  const handleSheetHandleTouchMove = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      const curY = e.touches[0]?.clientY;
      if (typeof curY !== "number") return;
      updateSheetDrag(curY);
    },
    [updateSheetDrag]
  );

  const handleSheetHandleTouchEnd = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      const endY = e.changedTouches[0]?.clientY;
      endSheetDrag(endY);
    },
    [endSheetDrag]
  );

  const handleListTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      if (!isSheetOpen || e.touches.length !== 1) return;
      if (
        touchDragSourceRef.current !== null ||
        (e.target as HTMLElement | null)?.closest("[data-drag-handle='true']")
      ) {
        listPullRef.current = null;
        return;
      }
      const t = e.touches[0];
      listPullRef.current = { startX: t.clientX, startY: t.clientY, engaged: false };
    },
    [isSheetOpen]
  );

  const handleListTouchMove = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      if (touchDragSourceRef.current !== null) {
        listPullRef.current = null;
        return;
      }
      const pull = listPullRef.current;
      if (!pull || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (!pull.engaged) {
        const dx = t.clientX - pull.startX;
        const dy = t.clientY - pull.startY;
        if (e.currentTarget.scrollTop <= 0 && dy > 10 && Math.abs(dy) > Math.abs(dx) * 1.25) {
          pull.engaged = true;
          sheetDraggedRef.current = true;
          beginSheetDrag(t.clientY);
          setIsDraggingSheet(true);
        } else if (e.currentTarget.scrollTop > 0 || dy < -8 || Math.abs(dx) > 12) {
          listPullRef.current = null;
        }
        return;
      }
      updateSheetDrag(t.clientY);
    },
    [beginSheetDrag, updateSheetDrag]
  );

  const handleListTouchEnd = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      const pull = listPullRef.current;
      listPullRef.current = null;
      if (pull?.engaged) {
        endSheetDrag(e.changedTouches[0]?.clientY);
      }
    },
    [endSheetDrag]
  );

  const finishRootDismissGesture = useCallback(
    (shouldClose: boolean) => {
      const root = rootRef.current;
      if (dismissResetTimerRef.current) {
        clearTimeout(dismissResetTimerRef.current);
        dismissResetTimerRef.current = null;
      }
      if (shouldClose) {
        if (root) {
          root.style.transition = "transform 160ms cubic-bezier(0.2, 0.9, 0.25, 1)";
          root.style.transform = "translate3d(0, 100%, 0)";
        }
        onCloseMobile?.();
        return;
      }
      if (root) {
        root.style.transition = "transform 180ms cubic-bezier(0.2, 0.9, 0.25, 1)";
        root.style.transform = "translate3d(0, 0, 0)";
        dismissResetTimerRef.current = setTimeout(() => {
          dismissResetTimerRef.current = null;
          if (rootRef.current) {
            rootRef.current.style.removeProperty("transition");
            rootRef.current.style.removeProperty("transform");
          }
        }, 190);
      }
    },
    [onCloseMobile]
  );

  return (
    <div
      ref={rootRef}
      data-dragging={isDraggingSheet ? "true" : "false"}
      className="mobile-np-root relative mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col lg:grid lg:grid-cols-12 lg:gap-10"
    >
      {ambienceMode && current && (
        <>
          <div className="pointer-events-none absolute inset-0 -z-0 hidden overflow-hidden opacity-25 blur-3xl lg:block">
            <TrackArtwork track={current} className="h-full w-full scale-110" iconClassName="h-24 w-24" />
          </div>
          <div className="pointer-events-none absolute inset-0 -z-0 flex items-center justify-center overflow-hidden opacity-30 [contain:strict] lg:hidden">
            <div className="h-32 w-32 scale-[6] blur-xl will-change-transform">
              <TrackArtwork track={current} className="h-full w-full" iconClassName="h-10 w-10" />
            </div>
          </div>
        </>
      )}

      {/* Fullscreen Compact Top Mini-Player Background (mobileSheetState -> full) */}
      {current && (
        <div
          ref={miniBarBgRef}
          style={{ opacity: 0 }}
          className="mobile-np-mini-bar-bg pointer-events-none absolute inset-x-0 top-0 z-20 h-[68px] border-b border-white/10 bg-[#111111] lg:hidden"
        />
      )}

      {/* Single Continuous Morphing Mobile Artwork (collapsed card -> half full-bleed -> full 44x44 mini-art) */}
      {current && (
        <div
          ref={artRef}
          aria-hidden="true"
          style={{ borderRadius: `${MOBILE_ART_BASE_RADIUS}px`, opacity: 0 }}
          className="mobile-np-art-morph pointer-events-none absolute left-0 top-0 z-[22] overflow-hidden bg-[#181818] lg:hidden"
        >
          <TrackArtwork track={current} className="h-full w-full" iconClassName="h-16 w-16" priority="high" />
        </div>
      )}

      {current && (
        <div
          ref={scrimRef}
          aria-hidden="true"
          style={{ opacity: 0 }}
          className="mobile-np-art-scrim pointer-events-none absolute inset-0 z-[23] lg:hidden"
        />
      )}

      {/* Fullscreen Compact Top Mini-Player Interactive Foreground (mobileSheetState === "full") */}
      {current && (
        <div
          ref={miniBarRef}
          aria-hidden={mobileSheetState !== "full"}
          inert={mobileSheetState !== "full" ? true : undefined}
          style={{ opacity: 0 }}
          onTouchStart={handleSheetHandleTouchStart}
          onTouchMove={handleSheetHandleTouchMove}
          onTouchEnd={handleSheetHandleTouchEnd}
          onTouchCancel={handleSheetHandleTouchEnd}
          className={`mobile-np-mini-bar absolute inset-x-0 top-0 z-[35] flex h-[68px] touch-none items-center gap-3 px-4 lg:hidden ${
            mobileSheetState === "full" ? "pointer-events-auto" : "pointer-events-none"
          }`}
        >
          <button
            type="button"
            data-inline-btn="true"
            tabIndex={mobileSheetState === "full" ? 0 : -1}
            onClick={() => {
              if (sheetDraggedRef.current) {
                sheetDraggedRef.current = false;
                return;
              }
              setMobileSheetState("collapsed");
            }}
            aria-label="Return to full artwork player"
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
          >
            <span
              ref={miniArtRef}
              aria-hidden="true"
              style={{ opacity: 0 }}
              className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-[#181818]"
            >
              <TrackArtwork track={current} className="h-full w-full" iconClassName="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{current.title}</p>
              <p className="truncate text-xs text-zinc-400">
                {splitArtists(current.author).join(", ")}
              </p>
            </div>
          </button>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-inline-btn="true"
              tabIndex={mobileSheetState === "full" ? 0 : -1}
              onClick={onTogglePause}
              aria-label={playerState?.paused ? "Play" : "Pause"}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/10"
            >
              {playerState?.paused ? (
                <Play className="ml-0.5 h-5 w-5 fill-current" />
              ) : (
                <Pause className="h-5 w-5 fill-current" />
              )}
            </button>
            <button
              type="button"
              data-inline-btn="true"
              tabIndex={mobileSheetState === "full" ? 0 : -1}
              onClick={onSkip}
              aria-label="Skip"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/10"
            >
              <SkipForward className="h-5 w-5 fill-current" />
            </button>
          </div>
        </div>
      )}

      {/* Left Clean Artwork Column (Desktop) + Smooth 3-State Mobile Hero UI (< lg) */}
      <div className="mobile-np-hero relative z-25 min-h-0 min-w-0 flex-1 overflow-hidden lg:col-span-7 lg:flex lg:flex-initial lg:flex-col lg:justify-center lg:overflow-visible">
        <div
          ref={heroUiRef}
          aria-hidden={mobileSheetState === "full"}
          inert={mobileSheetState === "full" ? true : undefined}
          className={`mobile-np-hero-ui max-lg:absolute max-lg:inset-0 max-lg:z-25 max-lg:flex max-lg:flex-col lg:hidden ${
            mobileSheetState === "full" && !isDraggingSheet
              ? "max-lg:pointer-events-none"
              : ""
          }`}
        >

          {/* Mobile Top Bar (< lg) */}
          <div
            onTouchStart={(e) => {
              const y = e.touches[0]?.clientY;
              if (typeof y !== "number") return;
              if (dismissResetTimerRef.current) {
                clearTimeout(dismissResetTimerRef.current);
                dismissResetTimerRef.current = null;
              }
              if (isSheetOpen) {
                sheetDraggedRef.current = false;
                beginSheetDrag(y);
                topBarDismissRef.current = {
                  startY: y,
                  lastY: y,
                  lastTime: performance.now(),
                  vy: 0,
                  mode: "sheet",
                };
              } else {
                topBarDismissRef.current = {
                  startY: y,
                  lastY: y,
                  lastTime: performance.now(),
                  vy: 0,
                  mode: "dismiss",
                };
              }
            }}
            onTouchMove={(e) => {
              const st = topBarDismissRef.current;
              const y = e.touches[0]?.clientY;
              if (!st || typeof y !== "number") return;
              if (st.mode === "sheet") {
                updateSheetDrag(y);
                return;
              }
              const now = performance.now();
              st.vy = (y - st.lastY) / Math.max(1, now - st.lastTime);
              st.lastY = y;
              st.lastTime = now;
              if (rootRef.current) {
                const dy = Math.max(0, y - st.startY);
                rootRef.current.style.transition = "none";
                rootRef.current.style.transform = `translate3d(0, ${dy}px, 0)`;
              }
            }}
            onTouchEnd={(e) => {
              const st = topBarDismissRef.current;
              topBarDismissRef.current = null;
              if (st?.mode === "sheet") {
                endSheetDrag(e.changedTouches[0]?.clientY);
                return;
              }
              const endY = e.changedTouches[0]?.clientY;
              const shouldClose =
                Boolean(st && typeof endY === "number" && (endY - st.startY > 36 || st.vy > 0.35));
              finishRootDismissGesture(shouldClose);
            }}
            onTouchCancel={() => {
              const st = topBarDismissRef.current;
              topBarDismissRef.current = null;
              if (st?.mode === "sheet") {
                endSheetDrag(undefined);
                return;
              }
              finishRootDismissGesture(false);
            }}
            className="mobile-np-top-bar relative z-20 flex shrink-0 touch-none items-center justify-between gap-2 px-4 pt-2 pb-1 lg:hidden"
          >
          <button
            type="button"
            onClick={() => {
              if (mobileSheetState === "full") {
                setMobileSheetState("half");
              } else if (mobileSheetState === "half") {
                setMobileSheetState("collapsed");
              } else {
                onCloseMobile?.();
              }
            }}
            aria-label={isSheetOpen ? "Collapse queue sheet" : "Minimize Now Playing"}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10"
          >
            <ChevronDown className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1 px-2 text-center">
            <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              {playerState?.voiceChannelName ? `#${playerState.voiceChannelName}` : t("np.playingFrom")}
            </p>
            <p className="truncate text-xs font-medium text-zinc-100">
              {resolvedQueueName}
            </p>
          </div>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={!current}
              onClick={(e) => current && onTrackContextMenu(e, current, { isCurrent: true })}
              aria-label="Track options"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10 disabled:opacity-35"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mobile Artwork Drag / Dismiss Gesture Capture Zone (rendered behind morph art on collapsed) */}
        <div
          onContextMenu={(e) => {
            if (!current) return;
            onTrackContextMenu(e, current, { isCurrent: true });
          }}
          onTouchStart={(e) => {
            if (
              typeof window !== "undefined" &&
              window.matchMedia("(min-width: 1024px)").matches
            ) {
              return;
            }
            const y = e.touches[0]?.clientY;
            if (typeof y !== "number" || isSheetOpen) return;
            if (dismissResetTimerRef.current) {
              clearTimeout(dismissResetTimerRef.current);
              dismissResetTimerRef.current = null;
            }
            topBarDismissRef.current = {
              startY: y,
              lastY: y,
              lastTime: performance.now(),
              vy: 0,
              mode: "pending",
            };
          }}
          onTouchMove={(e) => {
            const st = topBarDismissRef.current;
            const y = e.touches[0]?.clientY;
            if (!st || typeof y !== "number") return;
            const now = performance.now();
            st.vy = (y - st.lastY) / Math.max(1, now - st.lastTime);
            st.lastY = y;
            st.lastTime = now;
            const dy = y - st.startY;
            if (st.mode === "pending") {
              if (dy < -10) {
                st.mode = "sheet";
                sheetDraggedRef.current = false;
                beginSheetDrag(st.startY);
                updateSheetDrag(y);
              } else if (dy > 10) {
                st.mode = "dismiss";
              }
              return;
            }
            if (st.mode === "sheet") {
              updateSheetDrag(y);
            } else if (rootRef.current) {
              rootRef.current.style.transition = "none";
              rootRef.current.style.transform = `translate3d(0, ${Math.max(0, dy)}px, 0)`;
            }
          }}
          onTouchEnd={(e) => {
            const st = topBarDismissRef.current;
            topBarDismissRef.current = null;
            if (!st) return;
            if (st.mode === "sheet") {
              endSheetDrag(e.changedTouches[0]?.clientY);
              return;
            }
            const endY = e.changedTouches[0]?.clientY;
            const shouldClose =
              Boolean(typeof endY === "number" && (endY - st.startY > 44 || st.vy > 0.38));
            finishRootDismissGesture(shouldClose);
          }}
          onTouchCancel={() => {
            const st = topBarDismissRef.current;
            topBarDismissRef.current = null;
            if (st?.mode === "sheet") {
              endSheetDrag(undefined);
              return;
            }
            finishRootDismissGesture(false);
          }}
          className={`flex-1 touch-none lg:hidden ${isSheetOpen ? "pointer-events-none" : ""}`}
        />

          {/* Mobile Controls (< lg) anchored 4px above the sliding queue sheet between collapsed and half */}
          <div
            ref={controlsRef}
            className="mobile-np-controls pointer-events-none max-lg:absolute max-lg:inset-x-0 max-lg:top-0 max-lg:z-20 max-lg:px-5 max-lg:pb-2 lg:hidden"
          >
            {current ? (
              <>
                {/* Title & Artist */}
                <div
                  ref={titleBlockRef}
                  className="mobile-np-title-block pointer-events-auto min-w-0 text-left"
                >
                  <button
                    type="button"
                    data-inline-btn="true"
                    onClick={() => primaryArtist && onOpenArtist(primaryArtist, current)}
                    className="flex max-w-full items-center gap-1 text-left"
                  >
                    <h2 className="truncate text-[22px] font-bold leading-tight tracking-tight text-white">
                      {current.title}
                    </h2>
                    <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
                  </button>
                  <p className="mt-0.5 truncate text-sm text-zinc-300">
                    <ArtistLinks author={current.author} track={current} onOpenArtist={onOpenArtist} />
                    <span className="text-zinc-400"> · {sourceLabel(current.sourceName)}</span>
                  </p>
                  {currentChapter && (
                    <div
                      title={`${currentChapter.name} (${formatMs(currentChapter.start)})`}
                      className="mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-medium text-zinc-200"
                    >
                      <Bookmark className="h-3 w-3 shrink-0 text-zinc-400" />
                      <span className="truncate">{currentChapter.name}</span>
                    </div>
                  )}
                </div>

                {/* Horizontal Pill Actions Strip (fades & scales cleanly on GPU as pHalf -> 1) */}
                <div
                  ref={pillsWrapRef}
                  className={`mobile-np-pills-wrap mt-3 ${
                    isSheetOpen ? "pointer-events-none" : "pointer-events-auto"
                  }`}
                >
                <div className="no-scrollbar -mx-1 flex items-center gap-2 overflow-x-auto px-1 py-0.5">
                    <button
                      type="button"
                      disabled={current.isStream}
                      onClick={() => onToggleLike(current)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-3.5 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                        likedTrackIds.has(current.identifier)
                          ? "bg-white text-black"
                          : "bg-white/[0.08] text-zinc-100 hover:bg-white/15"
                      }`}
                    >
                      <ThumbsUp
                        className={`h-3.5 w-3.5 ${
                          likedTrackIds.has(current.identifier) ? "fill-current" : ""
                        }`}
                      />
                      <span>{likedTrackIds.has(current.identifier) ? "Liked" : "Like"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onTabChange("lyrics");
                        setMobileSheetState("half");
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-white/15"
                    >
                      <MessageSquareText className="h-3.5 w-3.5" />
                      <span>Lyrics</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenSaveModal([current])}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-white/15"
                    >
                      <ListPlus className="h-3.5 w-3.5" />
                      <span>Save</span>
                    </button>

                    <button
                      type="button"
                      disabled={!privileged}
                      onClick={() => {
                        setMobileVolumeOpen(false);
                        setEffectsOpen(false);
                        setMobileSleepOpen((v) => !v);
                      }}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-3.5 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                        mobileSleepOpen || playerState?.sleepTimer
                          ? "bg-white text-black"
                          : "bg-white/[0.08] text-zinc-100 hover:bg-white/15"
                      }`}
                    >
                      <Moon className="h-3.5 w-3.5" />
                      <span>
                        {playerState?.sleepTimer?.mode === "end_of_track"
                          ? "Sleep: End"
                          : playerState?.sleepTimer?.endsAt
                            ? `Sleep: ${Math.max(1, Math.ceil((playerState.sleepTimer.endsAt - sleepNowMs) / 60_000))}m`
                            : "Sleep"}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={!privileged}
                      onClick={() => {
                        setMobileSleepOpen(false);
                        setMobileVolumeOpen(false);
                        setEffectsOpen((v) => !v);
                      }}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-3.5 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                        effectsOpen || hasActiveDsp
                          ? "bg-white text-black"
                          : "bg-white/[0.08] text-zinc-100 hover:bg-white/15"
                      }`}
                    >
                      <Sliders className="h-3.5 w-3.5" />
                      <span>
                        {activeFilters.length > 0 ? `FX (${activeFilters.length})` : "FX"}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={!privileged}
                      onClick={() => {
                        setMobileSleepOpen(false);
                        setEffectsOpen(false);
                        setMobileVolumeOpen((v) => !v);
                      }}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-3.5 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                        mobileVolumeOpen
                          ? "bg-white text-black"
                          : "bg-white/[0.08] text-zinc-100 hover:bg-white/15"
                      }`}
                    >
                      {mobileVol.localVolume === 0 ? (
                        <VolumeX className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                      <span>{mobileVol.localVolume}%</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onStartMix(current)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-white/15"
                    >
                      <Radio className="h-3.5 w-3.5" />
                      <span>Mix</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onTabChange("related");
                        setMobileSheetState("half");
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-white/15"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Related</span>
                    </button>

                    <button
                      type="button"
                      disabled={!privileged}
                      onClick={onStop}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-40"
                    >
                      <PhoneOff className="h-3.5 w-3.5" />
                      <span>Leave</span>
                    </button>
                  </div>
                </div>

                <div className="mobile-np-transport-group pointer-events-auto mt-2.5 space-y-2.5">
                {/* Collapsible Inline Mobile Volume Control */}
                {mobileVolumeOpen && (
                  <div className="flex items-center gap-2.5 rounded-xl border border-white/12 bg-black/45 px-3 py-2 backdrop-blur-sm">
                    <button
                      type="button"
                      disabled={!privileged}
                      onClick={mobileVol.toggleMute}
                      className="text-zinc-300 disabled:opacity-40"
                      aria-label="Toggle mute"
                    >
                      {mobileVol.localVolume === 0 ? (
                        <VolumeX className="h-4 w-4" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={mobileVol.localVolume}
                      disabled={!privileged}
                      onPointerDown={mobileVol.handleSliderPointerDown}
                      onPointerUp={mobileVol.handleSliderCommit}
                      onPointerCancel={mobileVol.handleSliderCommit}
                      onBlur={mobileVol.handleSliderCommit}
                      onChange={(e) => mobileVol.handleSliderChange(Number(e.target.value))}
                      style={{
                        accentColor: "var(--cadence-accent)",
                        background: `linear-gradient(to right, var(--cadence-accent) ${mobileVolumePct}%, rgba(255,255,255,0.25) ${mobileVolumePct}%)`,
                      }}
                      aria-label="Mobile volume slider"
                      className="cadence-range h-1 flex-1 cursor-pointer rounded-full disabled:opacity-40"
                    />
                    <div className="flex items-center rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-0.5 focus-within:border-white/35">
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="Mobile volume percentage"
                        disabled={!privileged}
                        value={mobileVol.draft}
                        onFocus={(e) => {
                          mobileVol.startEditing();
                          e.currentTarget.select();
                        }}
                        onChange={(e) => mobileVol.updateDraft(e.target.value)}
                        onBlur={mobileVol.commitDraft}
                        onKeyDown={mobileVol.handleDraftKeyDown}
                        className="w-7 bg-transparent text-right text-xs tabular-nums text-zinc-200 outline-none disabled:opacity-40"
                      />
                      <span className="ml-0.5 text-[11px] text-zinc-400">%</span>
                    </div>
                  </div>
                )}

                {/* Mobile seek slider */}
                <MobileSeekBar
                  duration={duration}
                  isStream={Boolean(current.isStream)}
                  canSeek={canSeekCurrent}
                  playbackAnchor={playbackAnchor}
                  fallbackPosition={displayPosition}
                  onSeek={onSeek}
                />

                {/* Mobile transport buttons */}
                <div className="flex items-center justify-between px-1">
                  <button
                    type="button"
                    onClick={onShuffle}
                    disabled={queue.length < 2}
                    title="Shuffle queue"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full text-zinc-200 hover:bg-white/10 disabled:opacity-35"
                  >
                    <Shuffle className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={onPrevious}
                    title="Previous"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/10"
                  >
                    <SkipBack className="h-6 w-6 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={onTogglePause}
                    title={playerState?.paused ? "Play" : "Pause"}
                    className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-black shadow-lg transition active:scale-95"
                  >
                    {playerState?.paused ? (
                      <Play className="ml-0.5 h-6 w-6 fill-current" />
                    ) : (
                      <Pause className="h-6 w-6 fill-current" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onSkip}
                    title="Skip"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/10"
                  >
                    <SkipForward className="h-6 w-6 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={cycleRepeat}
                    title={`Repeat: ${playerState?.repeatMode ?? "off"}`}
                    className={`inline-flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10 ${
                      playerState?.repeatMode !== "off" ? "text-white" : "text-zinc-300"
                    }`}
                  >
                    {playerState?.repeatMode === "track" ? (
                      <Repeat1 className="h-5 w-5" />
                    ) : (
                      <Repeat className="h-5 w-5" />
                    )}
                  </button>
                </div>
                </div>
              </>
            ) : (
              <div className="space-y-3 py-6 text-center">
                <p className="text-sm text-zinc-400">Pick a track to start playing in Discord.</p>
              </div>
            )}
          </div>
        </div>

        {/* Desktop Centered Artwork Column (hidden on mobile; 100% preserved on >= lg) */}
        <div
          role={current ? "button" : undefined}
          tabIndex={current ? 0 : undefined}
          aria-label={
            current
              ? playerState?.paused
                ? `Resume ${current.title}`
                : `Pause ${current.title}`
              : undefined
          }
          title={
            current ? (playerState?.paused ? "Click to play" : "Click to pause") : undefined
          }
          onClick={() => {
            if (!current) return;
            onTogglePause();
          }}
          onKeyDown={(e) => {
            if (!current) return;
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onTogglePause();
            }
          }}
          onContextMenu={(e) => {
            if (!current) return;
            onTrackContextMenu(e, current, { isCurrent: true });
          }}
          className={`group relative mx-auto hidden aspect-square w-full max-w-[460px] overflow-hidden rounded-2xl bg-[#181818] shadow-2xl ring-1 ring-white/10 lg:block ${
            current ? "cursor-pointer" : ""
          }`}
        >
          <TrackArtwork
            track={current}
            className="h-full w-full transition duration-200 group-hover:brightness-90"
            iconClassName="h-20 w-20"
            priority="high"
          />
          {current && (
            <div
              className={`pointer-events-none absolute inset-0 flex items-center justify-center gap-5 transition-opacity duration-150 ${
                playerState?.paused
                  ? "bg-black/35 opacity-100"
                  : "bg-black/25 opacity-0 group-hover:opacity-100"
              }`}
            >
              {showArtworkSeekButtons && canSeekCurrent && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeekBy(-stepSeconds * 1000);
                  }}
                  title={`Rewind ${stepSeconds} seconds`}
                  aria-label={`Rewind ${stepSeconds} seconds`}
                  className="pointer-events-auto relative flex h-12 w-12 flex-col items-center justify-center rounded-full bg-black/70 text-white shadow-xl backdrop-blur-xs transition hover:scale-105 hover:bg-black/90"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span className="mt-0.5 text-[10px] font-bold leading-none">
                    {stepSeconds}s
                  </span>
                </button>
              )}

              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/70 text-white shadow-xl backdrop-blur-xs">
                {playerState?.paused ? (
                  <Play className="ml-1 h-8 w-8 fill-current" />
                ) : (
                  <Pause className="h-8 w-8 fill-current" />
                )}
              </span>

              {showArtworkSeekButtons && canSeekCurrent && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeekBy(stepSeconds * 1000);
                  }}
                  title={`Forward ${stepSeconds} seconds`}
                  aria-label={`Forward ${stepSeconds} seconds`}
                  className="pointer-events-auto relative flex h-12 w-12 flex-col items-center justify-center rounded-full bg-black/70 text-white shadow-xl backdrop-blur-xs transition hover:scale-105 hover:bg-black/90"
                >
                  <RotateCw className="h-4 w-4" />
                  <span className="mt-0.5 text-[10px] font-bold leading-none">
                    {stepSeconds}s
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
        {currentChapter && (
          <div className="mx-auto mt-3 hidden max-w-[460px] justify-center lg:flex">
            <div
              title={`${currentChapter.name} (${formatMs(currentChapter.start)})`}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.07] px-3 py-1 text-xs font-medium text-zinc-200"
            >
              <Bookmark className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="truncate">{currentChapter.name}</span>
              <span className="shrink-0 text-[10px] tabular-nums text-zinc-400">
                {formatMs(currentChapter.start)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Right Queue / Lyrics / Related Column (Desktop sidebar + 3-state Sliding Mobile Sheet: collapsed <-> half <-> full) */}
      <div
        ref={sheetRef}
        className={`mobile-queue-sheet flex min-h-0 min-w-0 flex-col max-lg:absolute max-lg:inset-0 max-lg:z-30 max-lg:border-t max-lg:border-white/10 max-lg:bg-[#121212] max-lg:px-4 max-lg:pt-0.5 lg:static lg:z-10 lg:col-span-5 ${
          mobileSheetState === "full" && !isDraggingSheet
            ? "max-lg:rounded-none"
            : "max-lg:rounded-t-2xl"
        }`}
      >
        {/* Mobile Generous Header Drag Zone (Grab Handle + Visible Bottom Peek Tabs: Up Next | Lyrics | Related) */}
        <div
          onTouchStart={handleSheetHandleTouchStart}
          onTouchMove={handleSheetHandleTouchMove}
          onTouchEnd={handleSheetHandleTouchEnd}
          onTouchCancel={handleSheetHandleTouchEnd}
          className="shrink-0 max-lg:touch-none"
        >
          <button
            type="button"
            data-inline-btn="true"
            onClick={() => {
              if (sheetDraggedRef.current) {
                sheetDraggedRef.current = false;
                return;
              }
              setMobileQueueReady(true);
              if (mobileSheetState === "collapsed") {
                onTabChange("upnext");
                setMobileSheetState("half");
              } else if (mobileSheetState === "half") {
                setMobileSheetState("collapsed");
              } else {
                setMobileSheetState("half");
              }
            }}
            aria-label={isSheetOpen ? "Collapse queue sheet" : "Expand queue sheet"}
            className="mx-auto flex w-full shrink-0 items-center justify-center py-1.5 text-center lg:hidden"
          >
            <span className="h-1 w-10 rounded-full bg-white/35" />
          </button>

          <div ref={effectsMenuRef} className="relative flex shrink-0 items-center gap-1 border-b border-white/10">
            {(
              [
                { id: "upnext", label: t("np.upNext") },
                { id: "lyrics", label: t("np.lyrics") },
                { id: "related", label: t("np.related") },
              ] as const
            ).map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-inline-btn="true"
                  onClick={() => {
                    if (sheetDraggedRef.current) {
                      sheetDraggedRef.current = false;
                      return;
                    }
                    setMobileQueueReady(true);
                    onTabChange(item.id);
                    if (mobileSheetState === "collapsed") {
                      setMobileSheetState("half");
                    }
                  }}
                  className={`flex-1 border-b-2 py-2 text-xs font-semibold uppercase tracking-wider transition ${
                    active
                      ? isSheetOpen
                        ? "border-white text-white"
                        : "border-transparent text-zinc-200 lg:border-white lg:text-white"
                      : isSheetOpen
                        ? "border-transparent text-zinc-400 hover:text-zinc-200"
                        : "border-transparent text-zinc-200 lg:text-zinc-400 lg:hover:text-zinc-200"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              data-inline-btn="true"
              disabled={!playerState}
              aria-label={t("player.audioEffects")}
              aria-expanded={effectsOpen}
              title={t("player.audioEffects")}
              onClick={() => {
                if (sheetDraggedRef.current) {
                  sheetDraggedRef.current = false;
                  return;
                }
                setEffectsOpen((v) => !v);
              }}
              style={hasActiveDsp ? { color: "var(--cadence-accent)" } : undefined}
              className={`relative ml-1 mr-0.5 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full transition hover:bg-white/10 disabled:opacity-35 lg:inline-flex ${
                effectsOpen || hasActiveDsp ? "bg-white/[0.08]" : "text-zinc-400 hover:text-white"
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              {activeFilters.length > 0 && (
                <span
                  style={{
                    backgroundColor: "var(--cadence-accent)",
                    color: "var(--cadence-accent-fg)",
                  }}
                  className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full px-0.5 text-[9px] font-bold leading-none tabular-nums"
                >
                  {activeFilters.length}
                </span>
              )}
            </button>

            {effectsOpen && !isMobileViewport && (
              <div
                onTouchStart={(e) => e.stopPropagation()}
                onTouchMove={(e) => e.stopPropagation()}
                onTouchEnd={(e) => e.stopPropagation()}
                onTouchCancel={(e) => e.stopPropagation()}
                className="animate-popover-in absolute right-0 top-full z-40 mt-2 w-[320px] max-w-[calc(100vw-2rem)] rounded-2xl border border-white/12 bg-[#1a1a1a]/95 p-3.5 shadow-2xl backdrop-blur-xl"
              >
                {renderDspPanel("desktop")}
              </div>
            )}
          </div>
        </div>

        {/* UP NEXT */}
        {activeTab === "upnext" && (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col pt-3">
            {/* Horizontal Mood Filter Pills on Mobile & Playing From Header */}
            <div className="mb-2.5 flex shrink-0 items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] text-zinc-400">{t("np.playingFrom")}</p>
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold text-white">
                    {resolvedQueueName}
                  </p>
                  {playerState && playerState.listeners.length > 0 && (
                    <span
                      title={playerState.listeners.map((l) => l.username).join(", ")}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-200"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      {playerState.listeners.length} in VC
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {queue.length > 0 && privileged && (
                  <>
                    <button
                      type="button"
                      disabled={queue.length < 2}
                      onClick={onShuffle}
                      title="Shuffle queue"
                      className="rounded-full bg-white/[0.08] p-2 text-zinc-200 transition hover:bg-white/15 hover:text-white disabled:opacity-40"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={onClear}
                      title="Clear upcoming queue"
                      className="rounded-full bg-white/[0.08] p-2 text-zinc-200 transition hover:bg-rose-500/20 hover:text-rose-200"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  disabled={tracksToSave.length === 0}
                  onClick={() => onOpenSaveModal(tracksToSave)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-40"
                >
                  <ListPlus className="h-3.5 w-3.5" />
                  {t("np.saveQueue")}
                </button>
              </div>
            </div>

            {/* Scrollable Queue Timeline */}
            <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            <div
              ref={queueScrollRef}
              onTouchStart={handleListTouchStart}
              onTouchMove={handleListTouchMove}
              onTouchEnd={handleListTouchEnd}
              onTouchCancel={handleListTouchEnd}
              className="min-h-0 min-w-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain pr-1"
            >
              {mobileQueueReady && (
                <>
              {!current && queue.length === 0 && previousEntries.length === 0 && (
                <div className="mb-3 rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-zinc-400">
                  <p>Nothing in the queue yet. Search or click a song to play.</p>
                  {playerState?.hasSavedSession && onRestoreSession && (
                    <button
                      type="button"
                      onClick={onRestoreSession}
                      className="mt-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restore Last Session
                      {playerState.savedSessionCount
                        ? ` (${playerState.savedSessionCount} ${
                            playerState.savedSessionCount === 1 ? "track" : "tracks"
                          })`
                        : ""}
                    </button>
                  )}
                </div>
              )}

              {/* Previous tracks in queue timeline */}
              {previousEntries.map(({ track, prevIndex }, displayIdx) => {
                const liked = likedTrackIds.has(track.identifier);
                const isDragging =
                  dragSource?.section === "previous" && dragSource.prevIndex === prevIndex;
                const isOver =
                  dragTarget?.section === "previous" &&
                  dragTarget.prevIndex === prevIndex &&
                  !isDragging;
                return (
                  <SwipeableQueueRow
                    key={`prev-${track.identifier}-${prevIndex}`}
                    swipeEnabled={privileged}
                    longPressMs={longPressMs}
                    resetKey={previousEntries.length}
                    onSwipeRemove={() => onRemovePreviousTrack(prevIndex)}
                    onLongPress={(x, y) => openTrackMenuAt(x, y, track, { previousIndex: prevIndex })}
                    className="rounded-lg"
                  >
                  <div
                    data-timeline-row="true"
                    data-timeline-section="previous"
                    data-timeline-index={prevIndex}
                    data-timeline-display-idx={displayIdx}
                    draggable={privileged && canHtmlDrag}
                    onDragStart={(e) => {
                      if (!privileged || !canHtmlDrag) return;
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", `prev:${prevIndex}`);
                      setDragSource({ section: "previous", prevIndex, displayIdx });
                    }}
                    onDragOver={(e) => {
                      const targetItem: DragTimelineItem = {
                        section: "previous",
                        prevIndex,
                        displayIdx,
                      };
                      if (!privileged || !dragSource || !canDropTimeline(dragSource, targetItem)) {
                        return;
                      }
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      const rect = e.currentTarget.getBoundingClientRect();
                      const rawPos = e.clientY >= rect.top + rect.height / 2 ? "below" : "above";
                      const canonical = canonicalizeTimelineDrop(targetItem, rawPos);
                      if (
                        !isSameDragTimelineItem(dragTarget, canonical.target) ||
                        dragOverPosition !== canonical.position
                      ) {
                        setDragTarget(canonical.target);
                        setDragOverPosition(canonical.position);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const rawPos = e.clientY >= rect.top + rect.height / 2 ? "below" : "above";
                      const canonical = canonicalizeTimelineDrop(
                        { section: "previous", prevIndex, displayIdx },
                        rawPos
                      );
                      handleTimelineDrop(canonical.target, dragSource, canonical.position);
                    }}
                    onDragEnd={resetDragState}
                    onClick={() => {
                      if (justDraggedRef.current) return;
                      onPlayPrevious(prevIndex);
                    }}
                    onContextMenu={(e) =>
                      onTrackContextMenu(e, track, { previousIndex: prevIndex })
                    }
                    className={`group relative rounded-lg transition hover:bg-white/[0.06] ${
                      isDragging ? "bg-white/[0.12] ring-1 ring-white/25" : ""
                    }`}
                  >
                    {isOver && dragOverPosition === "above" && (
                      <div
                        style={{ backgroundColor: "var(--cadence-accent)" }}
                        className="pointer-events-none absolute inset-x-2 top-0 z-20 h-[3px] rounded-full"
                      />
                    )}
                    {isOver && dragOverPosition === "below" && (
                      <div
                        style={{ backgroundColor: "var(--cadence-accent)" }}
                        className="pointer-events-none absolute inset-x-2 bottom-0 z-20 h-[3px] rounded-full"
                      />
                    )}
                    <div
                      className={`flex cursor-pointer items-center gap-3 px-2.5 py-2 transition-opacity ${
                        isDragging ? "opacity-75" : "opacity-65 group-hover:opacity-100"
                      }`}
                    >
                    {privileged && (
                      <button
                        type="button"
                        data-drag-handle="true"
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) =>
                          handleTouchDragStart(e, { section: "previous", prevIndex, displayIdx })
                        }
                        aria-label="Drag track to reorder"
                        className="hidden touch-none shrink-0 cursor-grab rounded p-1 text-zinc-500 transition hover:text-zinc-200 active:cursor-grabbing lg:inline-flex"
                      >
                        <GripVertical className="h-4 w-4" />
                      </button>
                    )}
                    <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded">
                      <TrackArtwork
                        track={track}
                        className="h-10 w-10"
                        iconClassName="h-4 w-4"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                      >
                        <Play className="ml-0.5 h-4 w-4 fill-current text-white" />
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-zinc-200">{track.title}</p>
                      <p className="truncate text-xs text-zinc-400">
                        <ArtistLinks author={track.author} track={track} onOpenArtist={onOpenArtist} />
                        {track.sourceName && (
                          <span className="text-zinc-500"> · {sourceLabel(track.sourceName)}</span>
                        )}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-zinc-400 lg:group-hover:hidden">
                      {track.isStream ? "LIVE" : formatMs(track.duration)}
                    </span>
                    <div className="hidden shrink-0 items-center gap-0.5 lg:group-hover:flex">
                      {!track.isStream && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleLike(track);
                          }}
                          title={liked ? "Remove from Liked Music" : "Save to Liked Music"}
                          className={`rounded-full p-1 transition hover:bg-white/10 ${
                            liked ? "text-white" : "text-zinc-300 hover:text-white"
                          }`}
                        >
                          <ThumbsUp className={`h-3.5 w-3.5 ${liked ? "fill-current" : ""}`} />
                        </button>
                      )}
                      {privileged && (
                        <>
                          <button
                            type="button"
                            disabled={displayIdx === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              onMovePreviousTrack(prevIndex, prevIndex + 1);
                            }}
                            title="Move up"
                            className="rounded-full p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (prevIndex === 0) {
                                onMovePreviousToQueue(0, 0);
                              } else {
                                onMovePreviousTrack(prevIndex, prevIndex - 1);
                              }
                            }}
                            title="Move down"
                            className="rounded-full p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemovePreviousTrack(prevIndex);
                            }}
                            title="Remove from queue"
                            className="rounded-full p-1 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTrackContextMenu(e, track, { previousIndex: prevIndex });
                        }}
                        title="More options"
                        className="rounded-full p-1 text-zinc-300 hover:bg-white/10 hover:text-white"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </div>
                    {privileged && (
                      <button
                        type="button"
                        draggable={false}
                        data-drag-handle="true"
                        data-inline-btn="true"
                        style={{ WebkitTouchCallout: "none" }}
                        onClick={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        onTouchMove={(e) => e.stopPropagation()}
                        onTouchEnd={(e) => e.stopPropagation()}
                        onTouchCancel={(e) => e.stopPropagation()}
                        onPointerDown={(e) =>
                          handleTouchDragStart(e, { section: "previous", prevIndex, displayIdx })
                        }
                        aria-label="Drag track to reorder"
                        className="inline-flex h-10 w-10 -mr-1.5 touch-none select-none shrink-0 items-center justify-center rounded-lg text-zinc-400 active:bg-white/10 active:text-white lg:hidden"
                      >
                        <Equal className="h-4 w-4" />
                      </button>
                    )}
                    </div>
                  </div>
                  </SwipeableQueueRow>
                );
              })}

              {/* Currently playing highlighted row (draggable & drop boundary between past & manual) */}
              {current && (() => {
                const liked = likedTrackIds.has(current.identifier);
                const isDraggingCurrent = dragSource?.section === "current";
                return (
                  <SwipeableQueueRow
                    swipeEnabled={false}
                    longPressMs={longPressMs}
                    onLongPress={(x, y) => openTrackMenuAt(x, y, current, { isCurrent: true })}
                    className="rounded-lg"
                  >
                  <div
                    ref={currentTrackRowRef}
                    data-timeline-row="true"
                    data-timeline-section="current"
                    draggable={privileged && canHtmlDrag}
                    onDragStart={(e) => {
                      if (!privileged || !canHtmlDrag) return;
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", "current");
                      setDragSource({ section: "current" });
                    }}
                    onDragOver={(e) => {
                      if (!privileged || !dragSource || dragSource.section === "autoplay" || dragSource.section === "current") {
                        return;
                      }
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      const rect = e.currentTarget.getBoundingClientRect();
                      const rawPos = e.clientY >= rect.top + rect.height / 2 ? "below" : "above";
                      const canonical = canonicalizeTimelineDrop({ section: "current" }, rawPos);
                      if (
                        !isSameDragTimelineItem(dragTarget, canonical.target) ||
                        dragOverPosition !== canonical.position
                      ) {
                        setDragTarget(canonical.target);
                        setDragOverPosition(canonical.position);
                      }
                    }}
                    onDrop={(e) => {
                      if (!privileged || !dragSource || dragSource.section === "autoplay" || dragSource.section === "current") {
                        resetDragState();
                        return;
                      }
                      e.preventDefault();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const rawPos = e.clientY >= rect.top + rect.height / 2 ? "below" : "above";
                      const canonical = canonicalizeTimelineDrop({ section: "current" }, rawPos);
                      handleTimelineDrop(canonical.target, dragSource, canonical.position);
                    }}
                    onDragEnd={resetDragState}
                    onContextMenu={(e) => onTrackContextMenu(e, current, { isCurrent: true })}
                    className={`group relative flex items-center gap-3 rounded-lg bg-white/[0.10] px-2.5 py-2 ${
                      isDraggingCurrent ? "bg-white/[0.12] ring-1 ring-white/25 opacity-75" : ""
                    }`}
                  >
                    {dragTarget?.section === "current" &&
                      !isDraggingCurrent &&
                      dragOverPosition === "above" && (
                        <div
                          style={{ backgroundColor: "var(--cadence-accent)" }}
                          className="pointer-events-none absolute inset-x-2 top-0 z-20 h-[3px] rounded-full"
                        />
                      )}
                    {dragTarget?.section === "current" &&
                      !isDraggingCurrent &&
                      dragOverPosition === "below" && (
                        <div
                          style={{ backgroundColor: "var(--cadence-accent)" }}
                          className="pointer-events-none absolute inset-x-2 bottom-0 z-20 h-[3px] rounded-full"
                        />
                      )}
                    {privileged && (
                      <button
                        type="button"
                        data-drag-handle="true"
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => handleTouchDragStart(e, { section: "current" })}
                        aria-label="Drag active track to reorder"
                        className="hidden touch-none shrink-0 cursor-grab rounded p-1 text-zinc-500 transition hover:text-zinc-200 active:cursor-grabbing lg:inline-flex"
                      >
                        <GripVertical className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onTogglePause}
                      title={playerState?.paused ? "Play" : "Pause"}
                      className="group/thumb relative h-10 w-10 shrink-0 overflow-hidden rounded"
                    >
                      <TrackArtwork
                        track={current}
                        className="h-10 w-10"
                        iconClassName="h-4 w-4"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                        {playerState?.paused ? (
                          <Play className="ml-0.5 h-4 w-4 fill-current text-white" />
                        ) : (
                          <>
                            <Volume2 className="h-4 w-4 text-white group-hover/thumb:hidden" />
                            <Pause className="hidden h-4 w-4 fill-current text-white group-hover/thumb:block" />
                          </>
                        )}
                      </div>
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">{current.title}</p>
                      <p className="truncate text-xs text-zinc-300">
                        <ArtistLinks author={current.author} track={current} onOpenArtist={onOpenArtist} />
                        {current.sourceName && (
                          <span className="text-zinc-400"> · {sourceLabel(current.sourceName)}</span>
                        )}
                      </p>
                      {currentChapter && (
                        <p
                          title={`${currentChapter.name} (${formatMs(currentChapter.start)})`}
                          className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-zinc-300"
                        >
                          <Bookmark className="h-2.5 w-2.5 shrink-0 text-zinc-400" />
                          <span className="truncate">{currentChapter.name}</span>
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-zinc-300 lg:group-hover:hidden">
                      {current.isStream ? "LIVE" : formatMs(current.duration)}
                    </span>
                    <div className="hidden shrink-0 items-center gap-0.5 lg:group-hover:flex">
                      {!current.isStream && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleLike(current);
                          }}
                          title={liked ? "Remove from Liked Music" : "Save to Liked Music"}
                          className={`rounded-full p-1 transition hover:bg-white/10 ${
                            liked ? "text-white" : "text-zinc-200 hover:text-white"
                          }`}
                        >
                          <ThumbsUp className={`h-3.5 w-3.5 ${liked ? "fill-current" : ""}`} />
                        </button>
                      )}
                      {privileged && (
                        <>
                          <button
                            type="button"
                            disabled={previousEntries.length === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveCurrentToPrevious(1);
                            }}
                            title="Move up in queue"
                            className="rounded-full p-1 text-zinc-300 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={manualEntries.length === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveCurrentToQueue(1);
                            }}
                            title="Move down in queue"
                            className="rounded-full p-1 text-zinc-300 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTrackContextMenu(e, current, { isCurrent: true });
                        }}
                        title="More options"
                        className="rounded-full p-1 text-zinc-200 hover:bg-white/10 hover:text-white"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </div>
                    {privileged && (
                      <button
                        type="button"
                        draggable={false}
                        data-drag-handle="true"
                        data-inline-btn="true"
                        style={{ WebkitTouchCallout: "none" }}
                        onClick={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        onTouchMove={(e) => e.stopPropagation()}
                        onTouchEnd={(e) => e.stopPropagation()}
                        onTouchCancel={(e) => e.stopPropagation()}
                        onPointerDown={(e) => handleTouchDragStart(e, { section: "current" })}
                        aria-label="Drag active track to reorder"
                        className="inline-flex h-10 w-10 -mr-1.5 touch-none select-none shrink-0 items-center justify-center rounded-lg text-zinc-300 active:bg-white/10 active:text-white lg:hidden"
                      >
                        <Equal className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  </SwipeableQueueRow>
                );
              })()}

              {/* User-queued upcoming tracks */}
              {manualEntries.map(({ track, queueIndex }, manualPos) => {
                const liked = likedTrackIds.has(track.identifier);
                const isDragging =
                  dragSource?.section === "manual" && dragSource.queueIndex === queueIndex;
                const isOver =
                  dragTarget?.section === "manual" &&
                  dragTarget.queueIndex === queueIndex &&
                  !isDragging;
                return (
                  <SwipeableQueueRow
                    key={`q-${track.identifier}-${queueIndex}`}
                    swipeEnabled={privileged}
                    longPressMs={longPressMs}
                    resetKey={queue.length}
                    onSwipeRemove={() => onRemoveTrack(queueIndex)}
                    onLongPress={(x, y) => openTrackMenuAt(x, y, track, { queueIndex })}
                    className="rounded-lg"
                  >
                  <div
                    data-timeline-row="true"
                    data-timeline-section="manual"
                    data-timeline-index={queueIndex}
                    draggable={privileged && canHtmlDrag}
                    onDragStart={(e) => {
                      if (!privileged || !canHtmlDrag) return;
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", `manual:${queueIndex}`);
                      setDragSource({ section: "manual", queueIndex });
                    }}
                    onDragOver={(e) => {
                      const targetItem: DragTimelineItem = { section: "manual", queueIndex };
                      if (!privileged || !dragSource || !canDropTimeline(dragSource, targetItem)) {
                        return;
                      }
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      const rect = e.currentTarget.getBoundingClientRect();
                      const rawPos = e.clientY >= rect.top + rect.height / 2 ? "below" : "above";
                      const canonical = canonicalizeTimelineDrop(targetItem, rawPos);
                      if (
                        !isSameDragTimelineItem(dragTarget, canonical.target) ||
                        dragOverPosition !== canonical.position
                      ) {
                        setDragTarget(canonical.target);
                        setDragOverPosition(canonical.position);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const rawPos = e.clientY >= rect.top + rect.height / 2 ? "below" : "above";
                      const canonical = canonicalizeTimelineDrop(
                        { section: "manual", queueIndex },
                        rawPos
                      );
                      handleTimelineDrop(canonical.target, dragSource, canonical.position);
                    }}
                    onDragEnd={resetDragState}
                    onClick={() => {
                      if (justDraggedRef.current) return;
                      onPlayTrack(queueIndex);
                    }}
                    onContextMenu={(e) => onTrackContextMenu(e, track, { queueIndex })}
                    className={`group relative flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 transition hover:bg-white/[0.06] ${
                      isDragging ? "bg-white/[0.12] ring-1 ring-white/25 opacity-75" : ""
                    }`}
                  >
                    {isOver && dragOverPosition === "above" && (
                      <div
                        style={{ backgroundColor: "var(--cadence-accent)" }}
                        className="pointer-events-none absolute inset-x-2 top-0 z-20 h-[3px] rounded-full"
                      />
                    )}
                    {isOver && dragOverPosition === "below" && (
                      <div
                        style={{ backgroundColor: "var(--cadence-accent)" }}
                        className="pointer-events-none absolute inset-x-2 bottom-0 z-20 h-[3px] rounded-full"
                      />
                    )}
                    {privileged && (
                      <button
                        type="button"
                        data-drag-handle="true"
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) =>
                          handleTouchDragStart(e, { section: "manual", queueIndex })
                        }
                        aria-label="Drag queued track to reorder"
                        className="hidden touch-none shrink-0 cursor-grab rounded p-1 text-zinc-500 transition hover:text-zinc-200 active:cursor-grabbing lg:inline-flex"
                      >
                        <GripVertical className="h-4 w-4" />
                      </button>
                    )}
                    <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded">
                      <TrackArtwork
                        track={track}
                        className="h-10 w-10"
                        iconClassName="h-4 w-4"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                      >
                        <Play className="ml-0.5 h-4 w-4 fill-current text-white" />
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">{track.title}</p>
                      <p className="truncate text-xs text-zinc-400">
                        <ArtistLinks author={track.author} track={track} onOpenArtist={onOpenArtist} />
                        {track.sourceName && (
                          <span className="text-zinc-500"> · {sourceLabel(track.sourceName)}</span>
                        )}
                      </p>
                    </div>

                    <span className="shrink-0 text-xs tabular-nums text-zinc-400 lg:group-hover:hidden">
                      {track.isStream ? "LIVE" : formatMs(track.duration)}
                    </span>

                    <div className="hidden shrink-0 items-center gap-0.5 lg:group-hover:flex">
                      {!track.isStream && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleLike(track);
                          }}
                          title={liked ? "Remove from Liked Music" : "Save to Liked Music"}
                          className={`rounded-full p-1 transition hover:bg-white/10 ${
                            liked ? "text-white" : "text-zinc-300 hover:text-white"
                          }`}
                        >
                          <ThumbsUp className={`h-3.5 w-3.5 ${liked ? "fill-current" : ""}`} />
                        </button>
                      )}
                      {privileged && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (manualPos === 0) {
                                onMoveQueueToPrevious(queueIndex, 0);
                              } else {
                                const prevTarget = manualEntries[manualPos - 1];
                                if (prevTarget) onMoveTrack(queueIndex, prevTarget.queueIndex);
                              }
                            }}
                            title="Move up"
                            className="rounded-full p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={manualPos === manualEntries.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              const nextTarget = manualEntries[manualPos + 1];
                              if (nextTarget) onMoveTrack(queueIndex, nextTarget.queueIndex);
                            }}
                            title="Move down"
                            className="rounded-full p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveTrack(queueIndex);
                            }}
                            title="Remove from queue"
                            className="rounded-full p-1 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTrackContextMenu(e, track, { queueIndex });
                        }}
                        title="More options"
                        className="rounded-full p-1 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                      >
                        <MoreVertical className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {privileged && (
                      <button
                        type="button"
                        draggable={false}
                        data-drag-handle="true"
                        data-inline-btn="true"
                        style={{ WebkitTouchCallout: "none" }}
                        onClick={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        onTouchMove={(e) => e.stopPropagation()}
                        onTouchEnd={(e) => e.stopPropagation()}
                        onTouchCancel={(e) => e.stopPropagation()}
                        onPointerDown={(e) =>
                          handleTouchDragStart(e, { section: "manual", queueIndex })
                        }
                        aria-label="Drag queued track to reorder"
                        className="inline-flex h-10 w-10 -mr-1.5 touch-none select-none shrink-0 items-center justify-center rounded-lg text-zinc-400 active:bg-white/10 active:text-white lg:hidden"
                      >
                        <Equal className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  </SwipeableQueueRow>
                );
              })}

              {/* YouTube Music Autoplay Switch Section (also acts as bottom drop zone for manual queue) */}
              <div
                onDragOver={(e) => {
                  if (
                    !privileged ||
                    !dragSource ||
                    dragSource.section === "autoplay" ||
                    manualEntries.length === 0
                  ) {
                    return;
                  }
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  const lastManual = manualEntries[manualEntries.length - 1];
                  if (
                    dragTarget?.section !== "manual" ||
                    dragTarget.queueIndex !== lastManual.queueIndex ||
                    dragOverPosition !== "below"
                  ) {
                    setDragTarget({ section: "manual", queueIndex: lastManual.queueIndex });
                    setDragOverPosition("below");
                  }
                }}
                onDrop={(e) => {
                  if (
                    !privileged ||
                    !dragSource ||
                    dragSource.section === "autoplay" ||
                    manualEntries.length === 0
                  ) {
                    resetDragState();
                    return;
                  }
                  e.preventDefault();
                  const lastManual = manualEntries[manualEntries.length - 1];
                  handleTimelineDrop(
                    { section: "manual", queueIndex: lastManual.queueIndex },
                    dragSource,
                    "below"
                  );
                }}
                className="relative mt-4 border-t border-white/10 px-2.5 pb-2 pt-3.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">Autoplay</p>
                    <p className="text-xs text-zinc-400">
                      Add similar content to the end of the queue
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoplayEnabled}
                    disabled={!playerState}
                    onClick={() => onToggleAutoplay(!autoplayEnabled)}
                    style={
                      autoplayEnabled ? { backgroundColor: "var(--cadence-accent)" } : undefined
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-40 ${
                      autoplayEnabled ? "" : "bg-zinc-600"
                    }`}
                    title={autoplayEnabled ? "Disable Autoplay" : "Enable Autoplay"}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        autoplayEnabled ? "translate-x-4" : "translate-x-0.5"
                      }`}
                    />
                  </button>
                </div>

                {autoplayEnabled && (
                  <div className="mt-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-zinc-400">Autoplay is on</p>
                      {onRefreshAutoplay && (
                        <button
                          type="button"
                          disabled={!privileged || !current}
                          onClick={() => onRefreshAutoplay()}
                          title="Generate a fresh batch of Autoplay suggestions"
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-white/15 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Refresh
                        </button>
                      )}
                    </div>

                    <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1.5">
                      {AUTOPLAY_MOODS.map((chip) => {
                        const selected = autoplayMood === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => onSetAutoplayMood(chip.id)}
                            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                              selected
                                ? "bg-white text-black"
                                : "bg-white/10 text-zinc-200 hover:bg-white/15"
                            }`}
                          >
                            {chip.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Autoplay Upcoming Track List */}
              {autoplayEnabled && (
                autoplayEntries.length > 0 ? (
                  autoplayEntries.map(({ track, queueIndex }) => {
                    const liked = likedTrackIds.has(track.identifier);
                    const isDragging =
                      dragSource?.section === "autoplay" && dragSource.queueIndex === queueIndex;
                    const isOver =
                      dragTarget?.section === "autoplay" &&
                      dragTarget.queueIndex === queueIndex &&
                      !isDragging;
                    return (
                      <SwipeableQueueRow
                        key={`auto-${track.identifier}-${queueIndex}`}
                        swipeEnabled={privileged}
                        longPressMs={longPressMs}
                        resetKey={queue.length}
                        onSwipeRemove={() => onRemoveTrack(queueIndex)}
                        onLongPress={(x, y) => openTrackMenuAt(x, y, track, { queueIndex })}
                        className="rounded-lg"
                      >
                      <div
                        data-timeline-row="true"
                        data-timeline-section="autoplay"
                        data-timeline-index={queueIndex}
                        draggable={privileged && canHtmlDrag}
                        onDragStart={(e) => {
                          if (!privileged || !canHtmlDrag) return;
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", `autoplay:${queueIndex}`);
                          setDragSource({ section: "autoplay", queueIndex });
                        }}
                        onDragOver={(e) => {
                          const targetItem: DragTimelineItem = { section: "autoplay", queueIndex };
                          if (!privileged || !dragSource || !canDropTimeline(dragSource, targetItem)) {
                            return;
                          }
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          const rect = e.currentTarget.getBoundingClientRect();
                          const rawPos = e.clientY >= rect.top + rect.height / 2 ? "below" : "above";
                          const canonical = canonicalizeTimelineDrop(targetItem, rawPos);
                          if (
                            !isSameDragTimelineItem(dragTarget, canonical.target) ||
                            dragOverPosition !== canonical.position
                          ) {
                            setDragTarget(canonical.target);
                            setDragOverPosition(canonical.position);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const rawPos = e.clientY >= rect.top + rect.height / 2 ? "below" : "above";
                          const canonical = canonicalizeTimelineDrop(
                            { section: "autoplay", queueIndex },
                            rawPos
                          );
                          handleTimelineDrop(canonical.target, dragSource, canonical.position);
                        }}
                        onDragEnd={resetDragState}
                        onClick={() => {
                          if (justDraggedRef.current) return;
                          onPlayTrack(queueIndex);
                        }}
                        onContextMenu={(e) => onTrackContextMenu(e, track, { queueIndex })}
                        className={`group relative flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 transition hover:bg-white/[0.06] ${
                          isDragging ? "bg-white/[0.12] ring-1 ring-white/25 opacity-75" : ""
                        }`}
                      >
                        {isOver && dragOverPosition === "above" && (
                          <div
                            style={{ backgroundColor: "var(--cadence-accent)" }}
                            className="pointer-events-none absolute inset-x-2 top-0 z-20 h-[3px] rounded-full"
                          />
                        )}
                        {isOver && dragOverPosition === "below" && (
                          <div
                            style={{ backgroundColor: "var(--cadence-accent)" }}
                            className="pointer-events-none absolute inset-x-2 bottom-0 z-20 h-[3px] rounded-full"
                          />
                        )}
                        {privileged && (
                          <button
                            type="button"
                            data-drag-handle="true"
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) =>
                              handleTouchDragStart(e, { section: "autoplay", queueIndex })
                            }
                            aria-label="Drag autoplay track to reorder"
                            className="hidden touch-none shrink-0 cursor-grab rounded p-1 text-zinc-500 transition hover:text-zinc-200 active:cursor-grabbing lg:inline-flex"
                          >
                            <GripVertical className="h-4 w-4" />
                          </button>
                        )}
                        <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded">
                          <TrackArtwork
                            track={track}
                            className="h-10 w-10"
                            iconClassName="h-4 w-4"
                          />
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                          >
                            <Play className="ml-0.5 h-4 w-4 fill-current text-white" />
                          </div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-white">{track.title}</p>
                          <p className="truncate text-xs text-zinc-400">
                            <ArtistLinks author={track.author} track={track} onOpenArtist={onOpenArtist} />
                            {track.sourceName && (
                              <span className="text-zinc-500"> · {sourceLabel(track.sourceName)}</span>
                            )}
                          </p>
                        </div>

                        <span className="shrink-0 text-xs tabular-nums text-zinc-400 lg:group-hover:hidden">
                          {track.isStream ? "LIVE" : formatMs(track.duration)}
                        </span>

                        <div className="hidden shrink-0 items-center gap-0.5 lg:group-hover:flex">
                          {!track.isStream && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleLike(track);
                              }}
                              title={liked ? "Remove from Liked Music" : "Save to Liked Music"}
                              className={`rounded-full p-1 transition hover:bg-white/10 ${
                                liked ? "text-white" : "text-zinc-300 hover:text-white"
                              }`}
                            >
                              <ThumbsUp className={`h-3.5 w-3.5 ${liked ? "fill-current" : ""}`} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveTrack(queueIndex);
                            }}
                            title="Remove suggestion"
                            className="rounded-full p-1 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onTrackContextMenu(e, track, { queueIndex });
                            }}
                            title="More options"
                            className="rounded-full p-1 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                          >
                            <MoreVertical className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {privileged && (
                          <button
                            type="button"
                            draggable={false}
                            data-drag-handle="true"
                            data-inline-btn="true"
                            style={{ WebkitTouchCallout: "none" }}
                            onClick={(e) => e.stopPropagation()}
                            onTouchStart={(e) => e.stopPropagation()}
                            onTouchMove={(e) => e.stopPropagation()}
                            onTouchEnd={(e) => e.stopPropagation()}
                            onTouchCancel={(e) => e.stopPropagation()}
                            onPointerDown={(e) =>
                              handleTouchDragStart(e, { section: "autoplay", queueIndex })
                            }
                            aria-label="Drag autoplay track to reorder"
                            className="inline-flex h-10 w-10 -mr-1.5 touch-none select-none shrink-0 items-center justify-center rounded-lg text-zinc-400 active:bg-white/10 active:text-white lg:hidden"
                          >
                            <Equal className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      </SwipeableQueueRow>
                    );
                  })
                ) : current ? (
                  <div className="flex items-center gap-2 px-2.5 py-3 text-xs text-zinc-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-300" />
                    <span>Finding similar tracks...</span>
                  </div>
                ) : null
              )}

              <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] px-2.5 py-3 text-[11px] text-zinc-500">
                <span>Cadence v{appVersion}</span>
                <span>Up Next Queue</span>
              </div>
                </>
              )}
            </div>
            {current && (
              <div
                aria-hidden={!currentTrackOutOfView || Boolean(dragSource)}
                className={`pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center transition-all duration-150 ${
                  currentTrackOutOfView && !dragSource
                    ? "translate-y-0 opacity-100"
                    : "translate-y-2 opacity-0"
                }`}
              >
                <button
                  type="button"
                  tabIndex={currentTrackOutOfView && !dragSource ? 0 : -1}
                  onClick={() => scrollCurrentTrackIntoView("smooth")}
                  className={`inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/85 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-md transition hover:bg-black/95 ${
                    currentTrackOutOfView && !dragSource
                      ? "pointer-events-auto"
                      : "pointer-events-none"
                  }`}
                >
                  <Volume2 className="h-3.5 w-3.5" style={{ color: "var(--cadence-accent)" }} />
                  <span>{t("player.currentSong")}</span>
                </button>
              </div>
            )}
            </div>
          </div>
        )}

        {/* LYRICS */}
        {activeTab === "lyrics" && (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col pt-3">
            {!activeLyricsTrack ? (
              <div className="rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-zinc-400">
                Play a track to load lyrics.
              </div>
            ) : lyricsState.loading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin text-white" />
                Searching lyrics for &ldquo;{activeLyricsTrack.title}&rdquo;...
              </div>
            ) : parsedSynced.length > 0 || lyricsState.lyrics?.plainLyrics ? (
              <>
                <div className="mb-2.5 flex shrink-0 items-center justify-between gap-2 border-b border-white/10 pb-2.5 text-xs text-zinc-400">
                  <span className="min-w-0 truncate">
                    {activeLyricsTrack.title} • {lyricsState.lyrics?.source}
                    {canSeekLyrics && parsedSynced.length > 0 ? " • Click line to seek" : ""}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {parsedSynced.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdatePreferences({ lyricsAutoScroll: !lyricsAutoScroll })
                        }
                        aria-pressed={lyricsAutoScroll}
                        title={
                          lyricsAutoScroll
                            ? "Auto-scroll is on (click to pause)"
                            : "Auto-scroll is off (click to enable)"
                        }
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                          lyricsAutoScroll
                            ? "bg-white/15 text-white"
                            : "bg-white/[0.06] text-zinc-400 hover:bg-white/12 hover:text-zinc-200"
                        }`}
                      >
                        <span>Auto</span>
                        <span className={lyricsAutoScroll ? "text-emerald-400" : "text-zinc-500"}>
                          {lyricsAutoScroll ? "On" : "Off"}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onFetchLyrics(
                          activeLyricsTrack.title,
                          activeLyricsTrack.author,
                          activeLyricsTrack.duration
                        )
                      }
                      title="Refresh lyrics"
                      aria-label="Refresh lyrics"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-zinc-300 transition hover:bg-white/12 hover:text-white"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <SyncedLyricsBody
                  parsedSynced={parsedSynced}
                  plainLyrics={lyricsState.lyrics?.plainLyrics}
                  trackId={activeLyricsTrack.identifier}
                  isActiveTrack={Boolean(
                    current && current.identifier === activeLyricsTrack.identifier
                  )}
                  canSeekLyrics={canSeekLyrics}
                  lyricsAutoScroll={lyricsAutoScroll}
                  playbackAnchor={playbackAnchor}
                  fallbackPosition={displayPosition}
                  appVersion={appVersion}
                  onSeek={onSeek}
                  onTouchStart={handleListTouchStart}
                  onTouchMove={handleListTouchMove}
                  onTouchEnd={handleListTouchEnd}
                  onTouchCancel={handleListTouchEnd}
                />
              </>
            ) : (
              <div className="rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-zinc-400">
                No lyrics found for &ldquo;{activeLyricsTrack.title}&rdquo;.
              </div>
            )}
          </div>
        )}

        {/* RELATED / SUGGESTIONS */}
        {activeTab === "related" && (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col pt-3">
            {!activeRelatedTrack ? (
              <div className="rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-zinc-400">
                Play or right-click a track to see related song suggestions.
              </div>
            ) : (
              <>
                <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] text-zinc-400">Related to</p>
                    <p className="truncate text-sm font-semibold text-white">
                      {activeRelatedTrack.title}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onStartMix(activeRelatedTrack)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-black transition hover:bg-zinc-200"
                    >
                      <Radio className="h-3.5 w-3.5" />
                      Start mix
                    </button>
                    <button
                      type="button"
                      disabled={relatedLoading}
                      onClick={() => void loadRelated(activeRelatedTrack, true)}
                      title="Refresh suggestions"
                      className="rounded-full bg-white/[0.06] p-1.5 text-zinc-300 transition hover:bg-white/12 hover:text-white disabled:opacity-40"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${relatedLoading ? "animate-spin" : ""}`} />
                    </button>
                  </div>
                </div>

                <div
                  onTouchStart={handleListTouchStart}
                  onTouchMove={handleListTouchMove}
                  onTouchEnd={handleListTouchEnd}
                  onTouchCancel={handleListTouchEnd}
                  className="min-h-0 min-w-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain pr-1"
                >
                  {relatedLoading && relatedTracks.length === 0 ? (
                    <div className="flex items-center justify-center gap-2 py-12 text-sm text-zinc-400">
                      <Loader2 className="h-4 w-4 animate-spin text-white" />
                      Finding related tracks...
                    </div>
                  ) : relatedTracks.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-zinc-400">
                      No related suggestions available for this track yet.
                    </div>
                  ) : (
                    relatedTracks.map((track, idx) => {
                      const liked = likedTrackIds.has(track.identifier);
                      return (
                        <div
                          key={`rel-${track.identifier}-${idx}`}
                          onClick={() => onEnqueue([track], "now")}
                          onContextMenu={(e) => onTrackContextMenu(e, track)}
                          className="group flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 transition hover:bg-white/[0.06]"
                        >
                          <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded">
                            <TrackArtwork
                              track={track}
                              className="h-10 w-10"
                              iconClassName="h-4 w-4"
                            />
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                            >
                              <Play className="ml-0.5 h-4 w-4 fill-current text-white" />
                            </div>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-white">{track.title}</p>
                            <p className="truncate text-xs text-zinc-400">
                              <ArtistLinks author={track.author} track={track} onOpenArtist={onOpenArtist} />
                            </p>
                          </div>
                          <span className="shrink-0 text-xs tabular-nums text-zinc-400 group-hover:hidden">
                            {track.isStream ? "LIVE" : formatMs(track.duration)}
                          </span>
                          <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                            {!track.isStream && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleLike(track);
                                }}
                                title={liked ? "Remove from Liked Music" : "Save to Liked Music"}
                                className={`rounded-full p-1 transition hover:bg-white/10 ${
                                  liked ? "text-white" : "text-zinc-300 hover:text-white"
                                }`}
                              >
                                <ThumbsUp className={`h-3.5 w-3.5 ${liked ? "fill-current" : ""}`} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onEnqueue([track], "end");
                              }}
                              title="Add to queue"
                              className="rounded-full p-1 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onTrackContextMenu(e, track);
                              }}
                              title="More options"
                              className="rounded-full p-1 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                            >
                              <MoreVertical className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div className="mt-4 border-t border-white/[0.06] px-2.5 py-3 text-[11px] text-zinc-500">
                    Cadence v{appVersion}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <MobilePopupSheet
        open={effectsOpen && isMobileViewport}
        onClose={() => setEffectsOpen(false)}
        title={t("player.audioEffects")}
        badge={activeFilterBadge}
        headerAction={clearAllFiltersButton}
      >
        {renderDspPanel("sheet")}
      </MobilePopupSheet>

      <MobilePopupSheet
        open={mobileSleepOpen && isMobileViewport}
        onClose={() => setMobileSleepOpen(false)}
        title={t("player.sleepTimer")}
        headerAction={
          playerState?.sleepTimer ? (
            <button
              type="button"
              onClick={() => {
                onSetSleepTimer("off");
                setMobileSleepOpen(false);
              }}
              className="rounded-full bg-rose-500/20 px-2.5 py-1 text-xs font-medium text-rose-200 transition hover:bg-rose-500/30"
            >
              {t("player.sleepTimerOff")}
            </button>
          ) : undefined
        }
      >
        <div className="space-y-3">
          <div className="flex rounded-lg border border-white/10 bg-[#141414] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setSleepAction("pause")}
              className={`flex-1 rounded-md py-2 font-medium transition ${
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
              className={`flex-1 rounded-md py-2 font-medium transition ${
                sleepAction === "disconnect"
                  ? "bg-white text-black"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              {t("player.actionDisconnect")}
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[5, 15, 30, 45, 60, 90].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => {
                  onSetSleepTimer("duration", mins, sleepAction);
                  setMobileSleepOpen(false);
                }}
                className="rounded-xl bg-white/[0.06] px-3 py-2.5 text-sm font-medium text-zinc-100 transition hover:bg-white/15 hover:text-white"
              >
                {mins}m
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              onSetSleepTimer("end_of_track", undefined, sleepAction);
              setMobileSleepOpen(false);
            }}
            className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm transition ${
              playerState?.sleepTimer?.mode === "end_of_track"
                ? "bg-white/15 font-semibold text-white"
                : "bg-white/[0.04] text-zinc-200 hover:bg-white/10"
            }`}
          >
            <span>{t("player.endOfSong")}</span>
            {playerState?.sleepTimer?.mode === "end_of_track" && (
              <span className="h-2 w-2 rounded-full bg-white" />
            )}
          </button>
        </div>
      </MobilePopupSheet>
    </div>
  );
}
