import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AppMetaDTO,
  AudioOutputMode,
  AutoplayMood,
  EnqueueMode,
  EqualizerBandDTO,
  FilterPreset,
  GuildSettingsDTO,
  HistoryEntryDTO,
  LyricsDTO,
  PinnedTrackDTO,
  PlayerStateDTO,
  PlaylistDTO,
  PlaylistSortMode,
  RepeatModeType,
  SearchSource,
  SleepTimerAction,
  SleepTimerMode,
  ToastLevel,
  TrackDTO,
  UserPreferencesDTO,
  WsClientMessage,
  WsServerMessage,
} from "@shared/types";
import { getActivityHeaders, resolveApiUrl, resolveWsUrl } from "../utils/discordActivity";
import {
  applyThemePreferences,
  loadCachedPreferences,
  saveCachedPreferences,
  saveUiPrefs,
} from "../utils/theme";

import type { ToastAction, ToastItem } from "../components/ToastStack";
export type { ToastAction, ToastItem } from "../components/ToastStack";

export interface PlaybackAnchor {
  guildId?: string;
  position: number;
  syncedAt: number;
  playing: boolean;
  paused: boolean;
  duration: number;
  trackId: string | null;
  isStream: boolean;
}

export function useCadenceSocket(
  enabled: boolean,
  initialPreferences?: UserPreferencesDTO | null
) {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const retryCountRef = useRef(0);
  const toastIdRef = useRef(1);
  const anchorRef = useRef<PlaybackAnchor | null>(null);
  const selectedGuildIdRef = useRef<string | null>(null);
  const seekLockRef = useRef<{
    guildId: string;
    target: number;
    startedAt: number;
    until: number;
    trackId: string | null;
  } | null>(null);
  const volumeLockRef = useRef<{
    guildId: string;
    value: number;
    until: number;
  } | null>(null);

  const [connected, setConnected] = useState(false);
  const [liveMeta, setLiveMeta] = useState<AppMetaDTO | null>(null);
  const [selectedGuildId, setSelectedGuildId] = useState<string | null>(null);
  const [playerState, setPlayerState] = useState<PlayerStateDTO | null>(null);
  const [playbackAnchor, setPlaybackAnchor] = useState<PlaybackAnchor | null>(null);
  const [displayPosition, setDisplayPosition] = useState(0);
  const [searchResults, setSearchResults] = useState<{
    query: string;
    source: SearchSource;
    tracks: TrackDTO[];
    playlistName: string | null;
  } | null>(null);
  const [searching, setSearching] = useState(false);
  const [playlists, setPlaylists] = useState<PlaylistDTO[]>([]);
  const [communityPlaylists, setCommunityPlaylists] = useState<PlaylistDTO[]>([]);
  const [pinnedTracks, setPinnedTracks] = useState<PinnedTrackDTO[]>([]);
  const [preferences, setPreferences] = useState<UserPreferencesDTO>(() =>
    loadCachedPreferences()
  );

  useEffect(() => {
    if (!initialPreferences) return;
    setPreferences(initialPreferences);
    saveCachedPreferences(initialPreferences);
    applyThemePreferences(initialPreferences);
  }, [initialPreferences]);
  const playlistSort: PlaylistSortMode = preferences.playlistSort;
  const [history, setHistory] = useState<HistoryEntryDTO[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
  const [settings, setSettings] = useState<GuildSettingsDTO | null>(null);
  const [lyricsState, setLyricsState] = useState<{
    guildId: string;
    lyrics: LyricsDTO | null;
    loading: boolean;
  }>({ guildId: "", lyrics: null, loading: false });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const pendingToastActionRef = useRef<{
    matchPrefix: string;
    action: ToastAction;
    overrideMessage?: string;
    expiresAt: number;
  } | null>(null);

  const pushToast = useCallback((level: ToastLevel, message: string, action?: ToastAction) => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, level, message, action }]);
    setTimeout(
      () => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      },
      action ? 6000 : 4000
    );
  }, []);

  const registerPendingToastAction = useCallback(
    (matchPrefix: string, action: ToastAction, overrideMessage?: string) => {
      pendingToastActionRef.current = {
        matchPrefix,
        action,
        overrideMessage,
        expiresAt: Date.now() + 4000,
      };
    },
    []
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const send = useCallback((msg: WsClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;

    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const ws = new WebSocket(resolveWsUrl("/ws"));
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        retryCountRef.current = 0;
        setConnected(true);
        if (pingTimerRef.current) clearInterval(pingTimerRef.current);
        pingTimerRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" } satisfies WsClientMessage));
          }
        }, 25_000);
      };

      ws.onmessage = (event) => {
        let msg: WsServerMessage;
        try {
          msg = JSON.parse(event.data) as WsServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case "ready":
            selectedGuildIdRef.current = msg.selectedGuildId;
            setSelectedGuildId(msg.selectedGuildId);
            if (msg.selectedGuildId) {
              saveUiPrefs({ selectedGuildId: msg.selectedGuildId });
            }
            break;
          case "meta":
            setLiveMeta(msg.meta);
            break;
          case "playerState": {
            if (selectedGuildIdRef.current && msg.state.guildId !== selectedGuildIdRef.current) {
              break;
            }
            const now = performance.now();
            const lock = seekLockRef.current;
            const incomingTrackId = msg.state.current?.identifier ?? null;
            const duration = msg.state.current?.duration ?? 0;
            const isStream = Boolean(msg.state.current?.isStream);
            const prevAnchor = anchorRef.current;

            let resolvedPos = msg.state.position;
            if (lock) {
              if (
                lock.guildId === msg.state.guildId &&
                now < lock.until &&
                incomingTrackId === lock.trackId
              ) {
                const expected = msg.state.paused
                  ? lock.target
                  : lock.target + (now - lock.startedAt);
                if (Math.abs(msg.state.position - expected) > 2000) {
                  resolvedPos = Math.min(duration || expected, Math.max(0, expected));
                } else {
                  seekLockRef.current = null;
                }
              } else {
                seekLockRef.current = null;
              }
            } else if (
              prevAnchor &&
              prevAnchor.guildId === msg.state.guildId &&
              prevAnchor.trackId === incomingTrackId &&
              prevAnchor.playing &&
              !prevAnchor.paused &&
              msg.state.playing &&
              !msg.state.paused &&
              !isStream &&
              duration > 0
            ) {
              const estimated = Math.min(
                duration,
                Math.max(0, prevAnchor.position + (now - prevAnchor.syncedAt))
              );
              if (Math.abs(msg.state.position - estimated) < 1200) {
                resolvedPos = estimated;
              }
            }

            const nextAnchor: PlaybackAnchor = {
              guildId: msg.state.guildId,
              position: resolvedPos,
              syncedAt: now,
              playing: msg.state.playing,
              paused: msg.state.paused,
              duration,
              trackId: incomingTrackId,
              isStream,
            };

            let resolvedVolume = msg.state.volume;
            const volLock = volumeLockRef.current;
            if (volLock) {
              if (
                volLock.guildId === msg.state.guildId &&
                now < volLock.until &&
                msg.state.volume !== volLock.value
              ) {
                resolvedVolume = volLock.value;
              } else {
                volumeLockRef.current = null;
              }
            }

            anchorRef.current = nextAnchor;
            setPlaybackAnchor(nextAnchor);
            setPlayerState(
              resolvedVolume === msg.state.volume
                ? msg.state
                : { ...msg.state, volume: resolvedVolume }
            );
            if (!selectedGuildIdRef.current && msg.state.guildId) {
              selectedGuildIdRef.current = msg.state.guildId;
              setSelectedGuildId(msg.state.guildId);
              saveUiPrefs({ selectedGuildId: msg.state.guildId });
            }
            setDisplayPosition(Math.round(resolvedPos));
            break;
          }
          case "positionSync": {
            if (selectedGuildIdRef.current && msg.guildId !== selectedGuildIdRef.current) {
              break;
            }
            const prevAnchor = anchorRef.current;
            if (!prevAnchor || (prevAnchor.guildId && prevAnchor.guildId !== msg.guildId)) break;
            const now = performance.now();
            const lock = seekLockRef.current;
            const duration = prevAnchor.duration;
            const statusChanged =
              prevAnchor.playing !== msg.playing || prevAnchor.paused !== msg.paused;

            let resolvedPos = msg.position;
            if (lock) {
              if (
                lock.guildId === msg.guildId &&
                now < lock.until &&
                prevAnchor.trackId === lock.trackId
              ) {
                const expected = msg.paused
                  ? lock.target
                  : lock.target + (now - lock.startedAt);
                if (Math.abs(msg.position - expected) > 2000) {
                  resolvedPos = Math.min(duration || expected, Math.max(0, expected));
                } else {
                  seekLockRef.current = null;
                }
              } else {
                seekLockRef.current = null;
              }
            } else if (
              !statusChanged &&
              prevAnchor.playing &&
              !prevAnchor.paused &&
              !prevAnchor.isStream &&
              duration > 0
            ) {
              const estimated = Math.min(
                duration,
                Math.max(0, prevAnchor.position + (now - prevAnchor.syncedAt))
              );
              // When client interpolation is already within 1.2s of Lavalink, skip React re-renders
              if (Math.abs(msg.position - estimated) < 1200) {
                break;
              }
            }

            const nextAnchor: PlaybackAnchor = {
              ...prevAnchor,
              position: resolvedPos,
              syncedAt: now,
              playing: msg.playing,
              paused: msg.paused,
            };
            anchorRef.current = nextAnchor;
            setPlaybackAnchor(nextAnchor);
            setDisplayPosition(Math.round(resolvedPos));
            if (statusChanged) {
              setPlayerState((prev) =>
                prev && prev.guildId === msg.guildId
                  ? { ...prev, playing: msg.playing, paused: msg.paused, position: resolvedPos }
                  : prev
              );
            }
            break;
          }
          case "searchResults":
            setSearching(false);
            setSearchResults({
              query: msg.query,
              source: msg.source,
              tracks: msg.tracks,
              playlistName: msg.playlistName ?? null,
            });
            break;
          case "playlists":
            setPlaylists(msg.playlists);
            if (msg.playlistSort) {
              setPreferences((prev) => {
                if (prev.playlistSort === msg.playlistSort) return prev;
                const next = { ...prev, playlistSort: msg.playlistSort! };
                saveCachedPreferences(next);
                return next;
              });
            }
            break;
          case "communityPlaylists":
            if (!selectedGuildIdRef.current || msg.guildId === selectedGuildIdRef.current) {
              setCommunityPlaylists(msg.playlists);
            }
            break;
          case "pinnedTracks":
            setPinnedTracks(msg.tracks);
            break;
          case "preferences":
            setPreferences(msg.preferences);
            saveCachedPreferences(msg.preferences);
            applyThemePreferences(msg.preferences);
            break;
          case "history":
            setHistory(msg.entries);
            setHistoryTotal(typeof msg.total === "number" ? msg.total : msg.entries.length);
            setHistoryHasMore(Boolean(msg.hasMore));
            break;
          case "settings":
            setSettings(msg.settings);
            break;
          case "lyrics":
            if (selectedGuildIdRef.current && msg.guildId !== selectedGuildIdRef.current) {
              break;
            }
            setLyricsState({
              guildId: msg.guildId,
              lyrics: msg.lyrics,
              loading: false,
            });
            break;
          case "toast": {
            setSearching(false);
            const pending = pendingToastActionRef.current;
            if (
              pending &&
              msg.level === "info" &&
              Date.now() <= pending.expiresAt &&
              msg.message.startsWith(pending.matchPrefix)
            ) {
              pendingToastActionRef.current = null;
              pushToast(msg.level, pending.overrideMessage ?? msg.message, pending.action);
            } else {
              if (pending && Date.now() > pending.expiresAt) {
                pendingToastActionRef.current = null;
              }
              pushToast(msg.level, msg.message);
            }
            break;
          }
          case "pong":
            break;
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (pingTimerRef.current) {
          clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (!disposed) {
          const delay = Math.min(1500 * Math.pow(2, retryCountRef.current), 20_000);
          retryCountRef.current += 1;
          reconnectTimerRef.current = setTimeout(connect, delay);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (pingTimerRef.current) clearInterval(pingTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [enabled, pushToast]);

  const selectGuild = useCallback(
    (guildId: string) => {
      volumeLockRef.current = null;
      seekLockRef.current = null;
      anchorRef.current = null;
      selectedGuildIdRef.current = guildId;
      setSelectedGuildId(guildId);
      setPlaybackAnchor(null);
      setDisplayPosition(0);
      setPlayerState((prev) => (prev && prev.guildId === guildId ? prev : null));
      setCommunityPlaylists([]);
      setSettings(null);
      setLyricsState({ guildId, lyrics: null, loading: false });
      saveUiPrefs({ selectedGuildId: guildId });
      send({ type: "selectGuild", guildId });
    },
    [send]
  );

  const search = useCallback(
    (query: string, source: SearchSource) => {
      if (!query.trim()) return;
      setSearching(true);
      send({ type: "search", query, source });
    },
    [send]
  );

  const enqueue = useCallback(
    (tracks: TrackDTO[], mode: EnqueueMode = "end", queueName?: string) => {
      if (!selectedGuildId) {
        pushToast("error", "Select a server first.");
        return;
      }
      send({ type: "enqueue", guildId: selectedGuildId, tracks, mode, queueName });
    },
    [pushToast, selectedGuildId, send]
  );

  const startMix = useCallback(
    (track: TrackDTO) => {
      if (!selectedGuildId) {
        pushToast("error", "Select a server first.");
        return;
      }
      send({ type: "startMix", guildId: selectedGuildId, track });
    },
    [pushToast, selectedGuildId, send]
  );

  const requestLyrics = useCallback(
    (title?: string, artist?: string, duration?: number) => {
      if (!selectedGuildId) return;
      setLyricsState((prev) => ({ ...prev, guildId: selectedGuildId, loading: true }));
      send({ type: "getLyrics", guildId: selectedGuildId, title, artist, duration });
    },
    [selectedGuildId, send]
  );

  const requestSettings = useCallback(
    (guildId?: string) => {
      const target = guildId || selectedGuildId;
      if (!target) return;
      send({ type: "getSettings", guildId: target });
    },
    [selectedGuildId, send]
  );

  const updateSettings = useCallback(
    (
      patch: Partial<Omit<GuildSettingsDTO, "guildId" | "roles">>,
      silent = false,
      guildIdOverride?: string
    ) => {
      const targetGuildId = guildIdOverride || selectedGuildId;
      if (!targetGuildId) return;
      send({ type: "updateSettings", guildId: targetGuildId, settings: patch, silent });
    },
    [selectedGuildId, send]
  );

  const resetSettings = useCallback(
    (guildIdOverride?: string) => {
      const targetGuildId = guildIdOverride || selectedGuildId;
      if (!targetGuildId) return;
      send({ type: "resetSettings", guildId: targetGuildId });
    },
    [selectedGuildId, send]
  );

  const seekTo = useCallback(
    (position: number) => {
      if (!selectedGuildId) return;
      const now = performance.now();
      const duration = playerState?.current?.duration ?? position;
      const clamped = Math.round(Math.max(0, Math.min(position, duration || position)));
      seekLockRef.current = {
        guildId: selectedGuildId,
        target: clamped,
        startedAt: now,
        until: now + 3500,
        trackId: playerState?.current?.identifier ?? null,
      };
      const nextAnchor: PlaybackAnchor = {
        guildId: selectedGuildId,
        position: clamped,
        syncedAt: now,
        playing: Boolean(playerState?.playing),
        paused: Boolean(playerState?.paused),
        duration,
        trackId: playerState?.current?.identifier ?? null,
        isStream: Boolean(playerState?.current?.isStream),
      };
      anchorRef.current = nextAnchor;
      setPlaybackAnchor(nextAnchor);
      setDisplayPosition(clamped);
      setPlayerState((prev) => (prev ? { ...prev, position: clamped } : prev));
      send({ type: "seek", guildId: selectedGuildId, position: clamped });
    },
    [playerState, selectedGuildId, send]
  );

  const seekBy = useCallback(
    (deltaMs: number) => {
      const a = anchorRef.current;
      const dur = a?.duration || playerState?.current?.duration || 0;
      const basePos = a
        ? a.playing && !a.paused
          ? a.position + (performance.now() - a.syncedAt)
          : a.position
        : displayPosition;
      const rawTarget = basePos + deltaMs;
      const target = dur > 0 ? Math.min(dur, Math.max(0, rawTarget)) : Math.max(0, rawTarget);
      seekTo(Math.round(target));
    },
    [displayPosition, playerState?.current?.duration, seekTo]
  );

  const persistPrefsHttp = useCallback((patch: Partial<UserPreferencesDTO>) => {
    void fetch(resolveApiUrl("/api/preferences"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...getActivityHeaders() },
      body: JSON.stringify(patch),
    }).catch(() => {});
  }, []);

  const loadMoreHistory = useCallback(async () => {
    if (loadingMoreHistory || !historyHasMore) return;
    setLoadingMoreHistory(true);
    try {
      const res = await fetch(resolveApiUrl(`/api/history?limit=50&offset=${history.length}`), {
        headers: getActivityHeaders(),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        entries?: HistoryEntryDTO[];
        total?: number;
        hasMore?: boolean;
      };
      const incoming = data.entries ?? [];
      if (incoming.length > 0) {
        setHistory((prev) => {
          const seen = new Set(prev.map((e) => e.id));
          const merged = [...prev];
          for (const item of incoming) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
          return merged;
        });
      }
      if (typeof data.total === "number") {
        setHistoryTotal(data.total);
      }
      setHistoryHasMore(Boolean(data.hasMore));
    } catch {
      // Ignore transient pagination error
    } finally {
      setLoadingMoreHistory(false);
    }
  }, [history.length, historyHasMore, loadingMoreHistory]);

  return {
    connected,
    meta: liveMeta,
    selectedGuildId,
    playerState,
    playbackAnchor,
    displayPosition,
    searchResults,
    searching,
    playlists,
    communityPlaylists,
    pinnedTracks,
    playlistSort,
    preferences,
    history,
    historyTotal,
    historyHasMore,
    loadingMoreHistory,
    settings,
    lyricsState,
    toasts,
    pushToast,
    dismissToast,
    registerPendingToastAction,
    selectGuild,
    search,
    enqueue,
    startMix,
    playTrack: (index: number) =>
      selectedGuildId && send({ type: "playTrack", guildId: selectedGuildId, index }),
    playPrevious: (index: number) =>
      selectedGuildId && send({ type: "playPrevious", guildId: selectedGuildId, index }),
    togglePause: () => {
      if (!selectedGuildId || !playerState) return;
      send({ type: playerState.paused ? "resume" : "pause", guildId: selectedGuildId });
    },
    skip: () => selectedGuildId && send({ type: "skip", guildId: selectedGuildId }),
    previous: () => selectedGuildId && send({ type: "previous", guildId: selectedGuildId }),
    seek: seekTo,
    seekBy,
    setVolume: (volume: number) => {
      if (!selectedGuildId) return;
      const clamped = Math.max(0, Math.min(100, Math.round(volume)));
      volumeLockRef.current = {
        guildId: selectedGuildId,
        value: clamped,
        until: performance.now() + 2500,
      };
      setPlayerState((prev) =>
        prev && prev.guildId === selectedGuildId ? { ...prev, volume: clamped } : prev
      );
      send({ type: "volume", guildId: selectedGuildId, volume: clamped });
    },
    setRepeat: (mode: RepeatModeType) =>
      selectedGuildId && send({ type: "repeat", guildId: selectedGuildId, mode }),
    shuffle: () => selectedGuildId && send({ type: "shuffle", guildId: selectedGuildId }),
    moveTrack: (from: number, to: number) =>
      selectedGuildId && send({ type: "moveTrack", guildId: selectedGuildId, from, to }),
    movePreviousTrack: (from: number, to: number) =>
      selectedGuildId && send({ type: "movePreviousTrack", guildId: selectedGuildId, from, to }),
    movePreviousToQueue: (previousIndex: number, queueIndex: number) =>
      selectedGuildId &&
      send({ type: "movePreviousToQueue", guildId: selectedGuildId, previousIndex, queueIndex }),
    moveQueueToPrevious: (queueIndex: number, previousIndex: number) =>
      selectedGuildId &&
      send({ type: "moveQueueToPrevious", guildId: selectedGuildId, queueIndex, previousIndex }),
    moveCurrentToQueue: (queueIndex: number) =>
      selectedGuildId && send({ type: "moveCurrentToQueue", guildId: selectedGuildId, queueIndex }),
    moveCurrentToPrevious: (previousIndex: number) =>
      selectedGuildId &&
      send({ type: "moveCurrentToPrevious", guildId: selectedGuildId, previousIndex }),
    removeTrack: (index: number) =>
      selectedGuildId && send({ type: "removeTrack", guildId: selectedGuildId, index }),
    removePreviousTrack: (index: number) =>
      selectedGuildId && send({ type: "removePreviousTrack", guildId: selectedGuildId, index }),
    clearQueue: () => selectedGuildId && send({ type: "clearQueue", guildId: selectedGuildId }),
    dismissQueue: () => selectedGuildId && send({ type: "dismissQueue", guildId: selectedGuildId }),
    stop: () => selectedGuildId && send({ type: "stop", guildId: selectedGuildId }),
    toggleAutoplay: (enabledValue: boolean) =>
      selectedGuildId &&
      send({ type: "toggleAutoplay", guildId: selectedGuildId, enabled: enabledValue }),
    setAutoplayMood: (mood: AutoplayMood) =>
      selectedGuildId && send({ type: "setAutoplayMood", guildId: selectedGuildId, mood }),
    refreshAutoplay: () =>
      selectedGuildId && send({ type: "refreshAutoplay", guildId: selectedGuildId }),
    restoreSession: () =>
      selectedGuildId && send({ type: "restoreSession", guildId: selectedGuildId }),
    publishPlaylistToCommunity: (playlistId: string) =>
      selectedGuildId &&
      send({ type: "publishPlaylistToCommunity", guildId: selectedGuildId, playlistId }),
    duplicatePlaylistAsLocal: (playlistId: string) =>
      send({ type: "duplicatePlaylistAsLocal", playlistId }),
    setFilter: (preset: FilterPreset) =>
      selectedGuildId && send({ type: "setFilter", guildId: selectedGuildId, preset }),
    setEq: (bands: EqualizerBandDTO[]) =>
      selectedGuildId && send({ type: "setEq", guildId: selectedGuildId, bands }),
    setAudioOutput: (output: AudioOutputMode) =>
      selectedGuildId && send({ type: "setAudioOutput", guildId: selectedGuildId, output }),
    toggleFilter: (preset: FilterPreset) =>
      selectedGuildId && send({ type: "toggleFilter", guildId: selectedGuildId, preset }),
    clearFilters: () =>
      selectedGuildId && send({ type: "clearFilters", guildId: selectedGuildId }),
    playRadio: (opts: { stationId?: string; url?: string; name?: string }) =>
      selectedGuildId && send({ type: "playRadio", guildId: selectedGuildId, ...opts }),
    setSleepTimer: (
      mode: SleepTimerMode | "off",
      minutes?: number,
      action: SleepTimerAction = "pause"
    ) =>
      selectedGuildId &&
      send({ type: "setSleepTimer", guildId: selectedGuildId, mode, minutes, action }),
    requestLyrics,
    requestSettings,
    updateSettings,
    resetSettings,
    createPlaylist: (name: string) => send({ type: "createPlaylist", name }),
    createPlaylistWithTracks: (name: string, tracks: TrackDTO[], pin?: boolean) =>
      send({ type: "createPlaylistWithTracks", name, tracks, pin }),
    createCommunityPlaylist: (name: string, tracks?: TrackDTO[]) =>
      selectedGuildId &&
      send({ type: "createCommunityPlaylist", guildId: selectedGuildId, name, tracks }),
    renameCommunityPlaylist: (playlistId: string, name: string) =>
      selectedGuildId &&
      send({ type: "renameCommunityPlaylist", guildId: selectedGuildId, playlistId, name }),
    deleteCommunityPlaylist: (playlistId: string) =>
      selectedGuildId &&
      send({ type: "deleteCommunityPlaylist", guildId: selectedGuildId, playlistId }),
    addTracksToCommunityPlaylist: (playlistId: string, tracks: TrackDTO[]) =>
      selectedGuildId &&
      send({
        type: "addTracksToCommunityPlaylist",
        guildId: selectedGuildId,
        playlistId,
        tracks,
      }),
    removeTrackFromCommunityPlaylist: (playlistId: string, index: number) =>
      selectedGuildId &&
      send({
        type: "removeTrackFromCommunityPlaylist",
        guildId: selectedGuildId,
        playlistId,
        index,
      }),
    reorderCommunityPlaylistTracks: (playlistId: string, fromIndex: number, toIndex: number) =>
      selectedGuildId &&
      send({
        type: "reorderCommunityPlaylistTracks",
        guildId: selectedGuildId,
        playlistId,
        fromIndex,
        toIndex,
      }),
    playCommunityPlaylist: (playlistId: string, shuffle = false, startIndex?: number) =>
      selectedGuildId &&
      send({
        type: "playCommunityPlaylist",
        guildId: selectedGuildId,
        playlistId,
        shuffle,
        startIndex,
      }),
    importPlaylist: (url: string, name?: string) =>
      send({ type: "importPlaylist", url, name }),
    syncPlaylist: (playlistId: string, url?: string) =>
      send({ type: "syncPlaylist", playlistId, url }),
    renamePlaylist: (playlistId: string, name: string) =>
      send({ type: "renamePlaylist", playlistId, name }),
    deletePlaylist: (playlistId: string) => send({ type: "deletePlaylist", playlistId }),
    togglePinPlaylist: (playlistId: string) =>
      send({ type: "togglePinPlaylist", playlistId }),
    addTrackToPlaylist: (playlistId: string, track: TrackDTO) =>
      send({ type: "addTrackToPlaylist", playlistId, track }),
    addTracksToPlaylist: (playlistId: string, tracks: TrackDTO[]) =>
      send({ type: "addTracksToPlaylist", playlistId, tracks }),
    removeTrackFromPlaylist: (playlistId: string, index: number) =>
      send({ type: "removeTrackFromPlaylist", playlistId, index }),
    reorderPlaylistTracks: (playlistId: string, fromIndex: number, toIndex: number) =>
      send({ type: "reorderPlaylistTracks", playlistId, fromIndex, toIndex }),
    toggleLike: (track: TrackDTO) => send({ type: "toggleLike", track }),
    togglePinTrack: (track: TrackDTO) => send({ type: "togglePinTrack", track }),
    reorderPinnedTracks: (trackIds: string[]) => send({ type: "reorderPinnedTracks", trackIds }),
    setPlaylistSort: (sort: PlaylistSortMode) => {
      setPreferences((prev) => {
        const next = { ...prev, playlistSort: sort };
        saveCachedPreferences(next);
        return next;
      });
      persistPrefsHttp({ playlistSort: sort });
      send({ type: "setPlaylistSort", sort });
    },
    reorderPlaylists: (playlistIds: string[]) => {
      setPreferences((prev) => {
        const next = { ...prev, playlistSort: "manual" as const };
        saveCachedPreferences(next);
        return next;
      });
      persistPrefsHttp({ playlistSort: "manual" });
      send({ type: "reorderPlaylists", playlistIds });
    },
    updatePreferences: (patch: Partial<UserPreferencesDTO>) => {
      setPreferences((prev) => {
        const next = { ...prev, ...patch };
        saveCachedPreferences(next);
        applyThemePreferences(next);
        return next;
      });
      persistPrefsHttp(patch);
      send({ type: "updatePreferences", preferences: patch });
    },
    playPlaylist: (playlistId: string, shuffle = false, startIndex?: number) =>
      selectedGuildId &&
      send({ type: "playPlaylist", guildId: selectedGuildId, playlistId, shuffle, startIndex }),
    refreshHistory: () => send({ type: "getHistory" }),
    loadMoreHistory,
    clearHistory: () => send({ type: "clearHistory" }),
    removeHistoryEntry: (opts: { historyId?: number; trackIdentifier?: string }) =>
      send({
        type: "removeHistoryEntry",
        historyId: opts.historyId,
        trackIdentifier: opts.trackIdentifier,
      }),
  };
}
