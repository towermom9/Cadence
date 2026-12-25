import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { Bookmark, Compass, Home, Loader2, WifiOff } from "lucide-react";
import type {
  AppMetaDTO,
  EnqueueMode,
  GuildSummaryDTO,
  PlaylistDTO,
  SearchSource,
  TrackDTO,
  UserPreferencesDTO,
  UserProfileDTO,
} from "@shared/types";
import {
  getActivityHeaders,
  initDiscordActivity,
  isDiscordActivity,
  resolveApiUrl,
} from "./utils/discordActivity";
import { loadUiPrefs } from "./utils/theme";
import { AppFooter } from "./components/AppFooter";
import { ContextMenu, type ContextMenuState, type TrackMenuContext } from "./components/ContextMenu";
import { HomeView } from "./components/HomeView";
import { LoginView } from "./components/LoginView";
import type { NowPlayingTab } from "./components/NowPlayingView";
import { PlayerBar } from "./components/PlayerBar";
import { Sidebar, type MainView } from "./components/Sidebar";
import { ToastStack } from "./components/ToastStack";
import { TopBar } from "./components/TopBar";
import { useCadenceSocket } from "./hooks/useCadenceSocket";
import { useGlobalLongPress } from "./hooks/useGlobalLongPress";
import { I18nProvider, useI18n } from "./i18n";
import {
  computeBackDepth,
  reconcilePopState,
  resolveBackAction,
  type BackStackSnapshot,
  type MobileSheetState,
} from "./utils/navigation";
import { sortPlaylists } from "./utils/playlists";

const loadNowPlayingView = () =>
  import("./components/NowPlayingView").then((m) => ({ default: m.NowPlayingView }));
const NowPlayingView = lazy(loadNowPlayingView);
const ArtistView = lazy(() =>
  import("./components/ArtistView").then((m) => ({ default: m.ArtistView }))
);
const ExploreView = lazy(() =>
  import("./components/ExploreView").then((m) => ({ default: m.ExploreView }))
);
const LibraryView = lazy(() =>
  import("./components/LibraryView").then((m) => ({ default: m.LibraryView }))
);
const PlaylistDetailView = lazy(() =>
  import("./components/PlaylistDetailView").then((m) => ({ default: m.PlaylistDetailView }))
);
const SearchResultsView = lazy(() =>
  import("./components/SearchResultsView").then((m) => ({ default: m.SearchResultsView }))
);
const SettingsView = lazy(() =>
  import("./components/SettingsView").then((m) => ({ default: m.SettingsView }))
);
const OnboardingWizard = lazy(() =>
  import("./components/OnboardingWizard").then((m) => ({ default: m.OnboardingWizard }))
);
const KeyboardShortcutsModal = lazy(() =>
  import("./components/KeyboardShortcutsModal").then((m) => ({
    default: m.KeyboardShortcutsModal,
  }))
);
const SaveToPlaylistModal = lazy(() =>
  import("./components/SaveToPlaylistModal").then((m) => ({ default: m.SaveToPlaylistModal }))
);

function ViewFallback() {
  return (
    <div className="flex min-h-64 items-center justify-center text-zinc-400">
      <Loader2 className="h-5 w-5 animate-spin text-white" />
    </div>
  );
}

function SkipToContentLink() {
  const { t } = useI18n();
  return (
    <a href="#main-content" className="skip-link">
      {t("nav.skipToContent")}
    </a>
  );
}

function MobileBottomNav({
  activeView,
  onNavigate,
}: {
  activeView: MainView;
  onNavigate: (view: MainView) => void;
}) {
  const { t } = useI18n();
  const items = [
    { id: "home", label: t("nav.home"), icon: Home },
    { id: "explore", label: t("nav.explore"), icon: Compass },
    { id: "library", label: t("nav.library"), icon: Bookmark },
  ] as const;

  return (
    <nav className="pb-safe flex shrink-0 items-center justify-around border-t border-white/8 bg-[#212121] px-2 py-1.5 lg:hidden">
      {items.map((item) => {
        const Icon = item.icon;
        const active =
          item.id === "library"
            ? activeView === "library" || activeView === "playlist"
            : activeView === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            className={`flex flex-1 flex-col items-center gap-0.5 rounded-lg py-1 text-[11px] font-medium transition ${
              active ? "text-white" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.75} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

interface MeResponse {
  authenticated: boolean;
  user?: UserProfileDTO;
  isBotOwner?: boolean;
  canAccessSystem?: boolean;
  meta: AppMetaDTO;
  guilds?: GuildSummaryDTO[];
  preferences?: UserPreferencesDTO;
}

interface NavRouteEntry {
  view: MainView;
  playlistId: string | null;
  artist: string;
  artistTrack: TrackDTO | null;
  artistBrowseId: string | null;
}

interface NavState {
  current: NavRouteEntry;
  history: NavRouteEntry[];
}

const INITIAL_NAV_STATE: NavState = {
  current: {
    view: "home",
    playlistId: null,
    artist: "",
    artistTrack: null,
    artistBrowseId: null,
  },
  history: [],
};

function appendNavHistory(history: NavRouteEntry[], entry: NavRouteEntry): NavRouteEntry[] {
  const appended = [...history, entry];
  return appended.length > 20 ? appended.slice(appended.length - 20) : appended;
}

export function App() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfileDTO | null>(null);
  const [isBotOwner, setIsBotOwner] = useState(false);
  const [canAccessSystem, setCanAccessSystem] = useState(false);
  const [meta, setMeta] = useState<AppMetaDTO | null>(null);
  const [guilds, setGuilds] = useState<GuildSummaryDTO[]>([]);
  const [initialPreferences, setInitialPreferences] = useState<UserPreferencesDTO | null>(null);

  const [navState, setNavState] = useState<NavState>(INITIAL_NAV_STATE);
  const activeView = navState.current.view;
  const selectedPlaylistId = navState.current.playlistId;
  const selectedArtist = navState.current.artist;
  const selectedArtistTrack = navState.current.artistTrack;
  const selectedArtistBrowseId = navState.current.artistBrowseId;
  const viewHistory = useMemo(
    () => navState.history.map((entry) => entry.view),
    [navState.history]
  );
  const [libraryTab, setLibraryTab] = useState<"playlists" | "community" | "wrapped" | "history">("playlists");
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [mobileSheetState, setMobileSheetState] = useState<MobileSheetState>("collapsed");
  const [nowPlayingMounted, setNowPlayingMounted] = useState(false);
  const [nowPlayingVisible, setNowPlayingVisible] = useState(false);
  const [nowPlayingTab, setNowPlayingTab] = useState<NowPlayingTab>("upnext");

  useEffect(() => {
    if (nowPlayingOpen) {
      setNowPlayingMounted(true);
      let raf2: number | null = null;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setNowPlayingVisible(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2 !== null) cancelAnimationFrame(raf2);
      };
    }

    setMobileSheetState("collapsed");
    setLyricsSubjectTrack(null);
    setRelatedSubjectTrack(null);
    setNowPlayingVisible(false);
    const timer = setTimeout(() => {
      setNowPlayingMounted(false);
    }, 240);
    return () => clearTimeout(timer);
  }, [nowPlayingOpen]);
  const [lyricsSubjectTrack, setLyricsSubjectTrack] = useState<TrackDTO | null>(null);
  const [relatedSubjectTrack, setRelatedSubjectTrack] = useState<TrackDTO | null>(null);
  const [saveModalTracks, setSaveModalTracks] = useState<TrackDTO[] | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [showReconnectBanner, setShowReconnectBanner] = useState(false);
  const gPrefixUntilRef = useRef<number>(0);
  const preMuteVolumeRef = useRef<number>(50);
  const activityGuildIdRef = useRef<string | null>(null);
  const activityInitAttemptedRef = useRef(false);

  const authError = new URLSearchParams(window.location.search).get("error");

  const applyMeResponse = useCallback((data: MeResponse) => {
    setUser(data.user ?? null);
    setIsBotOwner(Boolean(data.isBotOwner));
    setCanAccessSystem(Boolean(data.canAccessSystem));
    setMeta(data.meta);
    setGuilds(data.guilds ?? []);
    if (data.preferences) {
      setInitialPreferences(data.preferences);
    }
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const meUrl = resolveApiUrl("/api/me");
      const res = await fetch(meUrl, { headers: getActivityHeaders() });
      if (res.ok) {
        const data = (await res.json()) as MeResponse;
        applyMeResponse(data);
        return;
      }

      const unauthData = (await res.json().catch(() => null)) as Partial<MeResponse> | null;
      let fallbackMeta: AppMetaDTO | null = unauthData?.meta ?? null;

      if (isDiscordActivity() && !activityInitAttemptedRef.current) {
        activityInitAttemptedRef.current = true;
        if (!fallbackMeta) {
          const metaRes = await fetch(resolveApiUrl("/api/meta")).catch(() => null);
          if (metaRes?.ok) {
            fallbackMeta = (await metaRes.json().catch(() => null)) as AppMetaDTO | null;
          }
        }
        const metaWithClient = fallbackMeta as (AppMetaDTO & { discordClientId?: string | null }) | null;
        const clientId =
          metaWithClient?.discordClientId ||
          fallbackMeta?.botId ||
          (import.meta.env.VITE_DISCORD_CLIENT_ID as string | undefined) ||
          new URLSearchParams(window.location.search).get("client_id") ||
          "";

        if (clientId) {
          try {
            const activity = await initDiscordActivity(clientId);
            if (activity?.guildId) {
              activityGuildIdRef.current = activity.guildId;
            }
            const retryRes = await fetch(meUrl, { headers: getActivityHeaders() });
            if (retryRes.ok) {
              const retryData = (await retryRes.json()) as MeResponse;
              applyMeResponse(retryData);
              return;
            }
          } catch {
            // Fall through to unauthenticated state if Activity auth fails
          }
        }
      }

      setUser(null);
      setIsBotOwner(false);
      setCanAccessSystem(false);
      if (fallbackMeta) {
        setMeta(fallbackMeta);
      } else {
        const metaRes = await fetch(resolveApiUrl("/api/meta"));
        if (metaRes.ok) {
          setMeta((await metaRes.json()) as AppMetaDTO);
        }
      }
    } catch {
      // Handled cleanly by showing onboarding/login status view
    } finally {
      setLoading(false);
    }
  }, [applyMeResponse]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const socket = useCadenceSocket(Boolean(user), initialPreferences);
  useGlobalLongPress(socket.preferences.longPressMs, Boolean(user));

  // Refresh /api/me automatically after a server restart / WS reconnect or when the bot finishes booting
  const hasConnectedOnceRef = useRef(false);
  const prevSocketConnectedRef = useRef(false);
  const retriedMissingMutualRef = useRef(false);
  const lastGuildRefreshRef = useRef(0);
  const deferredGuildRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!user) {
      hasConnectedOnceRef.current = false;
      prevSocketConnectedRef.current = false;
      retriedMissingMutualRef.current = false;
      if (deferredGuildRefreshRef.current) {
        clearTimeout(deferredGuildRefreshRef.current);
        deferredGuildRefreshRef.current = null;
      }
      return;
    }

    const wasConnected = prevSocketConnectedRef.current;
    prevSocketConnectedRef.current = socket.connected;
    if (!socket.connected) return;

    const isRealReconnect = hasConnectedOnceRef.current && !wasConnected;
    hasConnectedOnceRef.current = true;

    const hasMutual = guilds.some((g) => g.botPresent);
    if (hasMutual || !socket.meta?.botReady) {
      retriedMissingMutualRef.current = false;
    }
    const missingMutual = Boolean(socket.meta?.botReady) && !hasMutual;
    const shouldRefreshForMissing = missingMutual && !retriedMissingMutualRef.current;

    if (!isRealReconnect && !shouldRefreshForMissing) return;
    if (shouldRefreshForMissing) {
      retriedMissingMutualRef.current = true;
    }

    const now = Date.now();
    const elapsed = now - lastGuildRefreshRef.current;
    if (elapsed > 4000) {
      if (deferredGuildRefreshRef.current) {
        clearTimeout(deferredGuildRefreshRef.current);
        deferredGuildRefreshRef.current = null;
      }
      lastGuildRefreshRef.current = now;
      void loadSession();
    } else if (!deferredGuildRefreshRef.current) {
      deferredGuildRefreshRef.current = setTimeout(() => {
        deferredGuildRefreshRef.current = null;
        lastGuildRefreshRef.current = Date.now();
        void loadSession();
      }, 4000 - elapsed + 20);
    }
  }, [guilds, loadSession, socket.connected, socket.meta?.botReady, user]);

  useEffect(() => {
    return () => {
      if (deferredGuildRefreshRef.current) {
        clearTimeout(deferredGuildRefreshRef.current);
        deferredGuildRefreshRef.current = null;
      }
    };
  }, []);

  // Show a non-intrusive reconnecting banner only after initial connection or a 2.5s cold-load delay
  useEffect(() => {
    if (!user || socket.connected) {
      setShowReconnectBanner(false);
      return;
    }
    const delayMs = hasConnectedOnceRef.current ? 400 : 2500;
    const timer = setTimeout(() => {
      setShowReconnectBanner(true);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [socket.connected, user]);

  // Auto-select Activity/saved/mutual guild with the bot if server didn't preselect one
  useEffect(() => {
    if (!socket.connected || socket.selectedGuildId) return;
    const activityGuildId = activityGuildIdRef.current;
    const savedGuildId = loadUiPrefs().selectedGuildId;
    const preferred =
      (activityGuildId ? guilds.find((g) => g.id === activityGuildId && g.botPresent) : null) ??
      (savedGuildId ? guilds.find((g) => g.id === savedGuildId && g.botPresent) : null) ??
      guilds.find((g) => g.botPresent);
    if (preferred) {
      socket.selectGuild(preferred.id);
    }
  }, [guilds, socket]);

  const navigateTo = useCallback((view: MainView) => {
    setNowPlayingOpen(false);
    setMobileSheetState("collapsed");
    setNavState((prev) => {
      if (view === "home") {
        if (prev.current.view === "home" && prev.history.length === 0) return prev;
        return {
          current: { ...prev.current, view: "home" },
          history: [],
        };
      }
      if (prev.current.view === view) {
        return prev;
      }
      return {
        current: { ...prev.current, view },
        history: appendNavHistory(prev.history, prev.current),
      };
    });
  }, []);

  const goBackView = useCallback(() => {
    setNavState((prev) => {
      const target = prev.history[prev.history.length - 1];
      if (!target) {
        return {
          current: { ...prev.current, view: "home" },
          history: [],
        };
      }
      return {
        current: target,
        history: prev.history.slice(0, -1),
      };
    });
  }, []);

  const handleSearch = useCallback(
    (query: string, source: SearchSource = socket.preferences.defaultSearchSource) => {
      navigateTo("search");
      socket.search(query, source);
    },
    [navigateTo, socket]
  );

  const handleEnqueue = useCallback(
    (tracks: TrackDTO[], mode: EnqueueMode, queueName?: string) => {
      socket.enqueue(tracks, mode, queueName);
      if (mode === "now" || mode === "replace") {
        setLyricsSubjectTrack(null);
        setRelatedSubjectTrack(null);
        setNowPlayingTab("upnext");
        setNowPlayingOpen(true);
      }
    },
    [socket]
  );

  const handleStartMix = useCallback(
    (track: TrackDTO) => {
      socket.startMix(track);
      setLyricsSubjectTrack(null);
      setRelatedSubjectTrack(null);
      setNowPlayingTab("upnext");
      setNowPlayingOpen(true);
    },
    [socket]
  );

  const isCommunityPlaylistId = useCallback(
    (playlistId: string) => socket.communityPlaylists.some((p) => p.id === playlistId),
    [socket.communityPlaylists]
  );

  const handlePlayPlaylist = useCallback(
    (playlistId: string, shuffle = false, startIndex?: number) => {
      if (isCommunityPlaylistId(playlistId)) {
        socket.playCommunityPlaylist(playlistId, shuffle, startIndex);
      } else {
        socket.playPlaylist(playlistId, shuffle, startIndex);
      }
      setLyricsSubjectTrack(null);
      setRelatedSubjectTrack(null);
      setNowPlayingTab("upnext");
      setNowPlayingOpen(true);
    },
    [isCommunityPlaylistId, socket]
  );

  const handleRenameAnyPlaylist = useCallback(
    (playlistId: string, name: string) => {
      if (isCommunityPlaylistId(playlistId)) {
        socket.renameCommunityPlaylist(playlistId, name);
      } else {
        socket.renamePlaylist(playlistId, name);
      }
    },
    [isCommunityPlaylistId, socket]
  );

  const handleDeleteAnyPlaylist = useCallback(
    (playlistId: string) => {
      if (isCommunityPlaylistId(playlistId)) {
        socket.deleteCommunityPlaylist(playlistId);
      } else {
        socket.deletePlaylist(playlistId);
      }
    },
    [isCommunityPlaylistId, socket]
  );

  const handleRemoveTrackFromAnyPlaylist = useCallback(
    (playlistId: string, index: number) => {
      const isCommunity = isCommunityPlaylistId(playlistId);
      const playlist = (isCommunity ? socket.communityPlaylists : socket.playlists).find(
        (p) => p.id === playlistId
      );
      const removedTrack = playlist?.tracks[index];
      if (removedTrack) {
        socket.registerPendingToastAction(
          isCommunity ? "Removed " : "Removed track from playlist",
          {
            label: "Undo",
            onClick: () => {
              if (isCommunity) {
                socket.addTracksToCommunityPlaylist(playlistId, [removedTrack]);
              } else {
                socket.addTrackToPlaylist(playlistId, removedTrack);
              }
            },
          },
          `Removed "${removedTrack.title}" from "${playlist?.name ?? "playlist"}"`
        );
      }
      if (isCommunity) {
        socket.removeTrackFromCommunityPlaylist(playlistId, index);
      } else {
        socket.removeTrackFromPlaylist(playlistId, index);
      }
    },
    [isCommunityPlaylistId, socket]
  );

  const handleRemoveQueueTrack = useCallback(
    (index: number) => {
      const removedTrack = socket.playerState?.queue[index];
      if (removedTrack) {
        socket.registerPendingToastAction(
          "Removed track from queue",
          {
            label: "Undo",
            onClick: () => socket.enqueue([removedTrack], "next"),
          },
          `Removed "${removedTrack.title}" from queue`
        );
      }
      socket.removeTrack(index);
    },
    [socket]
  );

  const handleReorderAnyPlaylistTracks = useCallback(
    (playlistId: string, fromIndex: number, toIndex: number) => {
      if (isCommunityPlaylistId(playlistId)) {
        socket.reorderCommunityPlaylistTracks(playlistId, fromIndex, toIndex);
      } else {
        socket.reorderPlaylistTracks(playlistId, fromIndex, toIndex);
      }
    },
    [isCommunityPlaylistId, socket]
  );

  const handleOpenArtist = useCallback(
    (artistName: string, seedTrack?: TrackDTO | null, browseId?: string | null) => {
      const clean = artistName.trim();
      if (!clean) return;
      setNowPlayingOpen(false);
      setMobileSheetState("collapsed");
      setNavState((prev) => {
        const nextBrowseId = browseId ?? null;
        const nextSeed = seedTrack ?? null;
        if (
          prev.current.view === "artist" &&
          prev.current.artist.toLowerCase() === clean.toLowerCase() &&
          (prev.current.artistBrowseId ?? null) === nextBrowseId &&
          (prev.current.artistTrack?.identifier ?? null) === (nextSeed?.identifier ?? null)
        ) {
          return prev;
        }
        return {
          current: {
            ...prev.current,
            view: "artist",
            artist: clean,
            artistTrack: nextSeed,
            artistBrowseId: nextBrowseId,
          },
          history: appendNavHistory(prev.history, prev.current),
        };
      });
    },
    []
  );

  const handleOpenSaveModal = useCallback((tracks: TrackDTO[]) => {
    if (tracks.length === 0) return;
    setSaveModalTracks(tracks);
  }, []);

  const handleViewLyrics = useCallback(
    (track: TrackDTO) => {
      const isCurrent = socket.playerState?.current?.identifier === track.identifier;
      setLyricsSubjectTrack(isCurrent ? null : track);
      setNowPlayingTab("lyrics");
      setNowPlayingOpen(true);
      if (typeof window !== "undefined" && !window.matchMedia("(min-width: 1024px)").matches) {
        setMobileSheetState("half");
      }
      socket.requestLyrics(track.title, track.author, track.duration);
    },
    [socket]
  );

  const handleFindRelated = useCallback(
    (track: TrackDTO) => {
      const isCurrent = socket.playerState?.current?.identifier === track.identifier;
      setRelatedSubjectTrack(isCurrent ? null : track);
      setNowPlayingTab("related");
      setNowPlayingOpen(true);
      if (typeof window !== "undefined" && !window.matchMedia("(min-width: 1024px)").matches) {
        setMobileSheetState("half");
      }
    },
    [socket.playerState?.current?.identifier]
  );

  const handleTrackContextMenu = useCallback(
    (e: MouseEvent, track: TrackDTO, ctx?: TrackMenuContext) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({
        kind: "track",
        x: e.clientX,
        y: e.clientY,
        track,
        ...ctx,
      });
    },
    []
  );

  const handlePlaylistContextMenu = useCallback((e: MouseEvent, playlist: PlaylistDTO) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      kind: "playlist",
      x: e.clientX,
      y: e.clientY,
      playlist,
    });
  }, []);

  const handleLogout = useCallback(async () => {
    await fetch(resolveApiUrl("/api/auth/logout"), {
      method: "POST",
      headers: getActivityHeaders(),
    }).catch(() => {});
    setUser(null);
    window.location.href = "/";
  }, []);

  const handleToggleDrawer = useCallback(() => {
    setNowPlayingOpen((v) => !v);
  }, []);

  const handleOpenMobileSearch = useCallback(() => {
    setMobileSearchOpen(true);
  }, []);

  const handleCloseMobileSearch = useCallback(() => {
    setMobileSearchOpen(false);
  }, []);

  const handleNavigateHome = useCallback(() => {
    navigateTo("home");
  }, [navigateTo]);

  const handleOpenHistory = useCallback(() => {
    setLibraryTab("history");
    navigateTo("library");
  }, [navigateTo]);

  const handleOpenWrapped = useCallback(() => {
    setLibraryTab("wrapped");
    navigateTo("library");
  }, [navigateTo]);

  const handleOpenSettings = useCallback(() => {
    navigateTo("settings");
  }, [navigateTo]);

  const handleOpenShortcuts = useCallback(() => {
    setShortcutsOpen(true);
  }, []);

  const handleSelectPlaylist = useCallback((id: string) => {
    setNowPlayingOpen(false);
    setMobileSheetState("collapsed");
    setNavState((prev) => {
      if (prev.current.view === "playlist" && prev.current.playlistId === id) {
        return prev;
      }
      return {
        current: { ...prev.current, view: "playlist", playlistId: id },
        history: appendNavHistory(prev.history, prev.current),
      };
    });
  }, []);

  const handlePlayPlaylistDefault = useCallback(
    (id: string) => {
      handlePlayPlaylist(id, false);
    },
    [handlePlayPlaylist]
  );

  const handlePlayTrackNow = useCallback(
    (track: TrackDTO) => {
      handleEnqueue([track], "now");
    },
    [handleEnqueue]
  );

  const handleLogoutClick = useCallback(() => {
    void handleLogout();
  }, [handleLogout]);

  const sortedPlaylists = useMemo(
    () => sortPlaylists(socket.playlists, socket.playlistSort),
    [socket.playlists, socket.playlistSort]
  );

  const likedTrackIds = useMemo(() => {
    const liked = socket.playlists.find((p) => p.isLiked);
    return new Set((liked?.tracks ?? []).map((t) => t.identifier));
  }, [socket.playlists]);

  const pinnedTrackIds = useMemo(
    () => new Set(socket.pinnedTracks.map((p) => p.track.identifier)),
    [socket.pinnedTracks]
  );

  const effectiveMeta = socket.meta ?? meta;
  const stepSeconds = Math.max(
    5,
    Math.min(30, Math.round(socket.preferences.artworkSeekSeconds || 10))
  );
  const appVersion = effectiveMeta?.appVersion || __CADENCE_VERSION__;

  const backSnapshot: BackStackSnapshot = useMemo(
    () => ({
      contextMenuOpen: Boolean(contextMenu),
      saveModalOpen: Boolean(saveModalTracks),
      shortcutsOpen,
      mobileSearchOpen,
      nowPlayingOpen,
      mobileSheetState,
      activeView,
      viewHistory,
    }),
    [
      activeView,
      contextMenu,
      mobileSearchOpen,
      mobileSheetState,
      nowPlayingOpen,
      saveModalTracks,
      shortcutsOpen,
      viewHistory,
    ]
  );
  const backSnapshotRef = useRef<BackStackSnapshot>(backSnapshot);
  backSnapshotRef.current = backSnapshot;
  const targetDepth = computeBackDepth(backSnapshot);
  const targetDepthRef = useRef(targetDepth);
  targetDepthRef.current = targetDepth;
  const historyDepthRef = useRef(0);
  const suppressCountRef = useRef(0);
  const historyInitRef = useRef(false);

  useEffect(() => {
    if (!user) {
      historyInitRef.current = false;
      historyDepthRef.current = 0;
      suppressCountRef.current = 0;
      return;
    }
    if (!historyInitRef.current) {
      historyInitRef.current = true;
      historyDepthRef.current = 0;
      window.history.replaceState({ cadenceDepth: 0 }, "");
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const currentDepth = historyDepthRef.current;
    if (targetDepth > currentDepth) {
      for (let d = currentDepth + 1; d <= targetDepth; d++) {
        window.history.pushState({ cadenceDepth: d }, "");
      }
      historyDepthRef.current = targetDepth;
    } else if (targetDepth < currentDepth) {
      const delta = targetDepth - currentDepth;
      suppressCountRef.current += 1;
      historyDepthRef.current = targetDepth;
      window.history.go(delta);
    }
  }, [targetDepth, user]);

  useEffect(() => {
    if (!user) return;
    const onPopState = (e: PopStateEvent) => {
      const rawState = e.state as { cadenceDepth?: unknown } | null;
      const poppedDepth =
        typeof rawState?.cadenceDepth === "number" && Number.isFinite(rawState.cadenceDepth)
          ? Math.max(0, Math.round(rawState.cadenceDepth))
          : 0;

      const reconciled = reconcilePopState({
        poppedDepth,
        historyDepth: historyDepthRef.current,
        targetDepth: targetDepthRef.current,
        suppressCount: suppressCountRef.current,
      });
      suppressCountRef.current = reconciled.nextSuppressCount;
      historyDepthRef.current = reconciled.nextHistoryDepth;

      if (reconciled.pushToDepth !== null) {
        for (let d = poppedDepth + 1; d <= reconciled.pushToDepth; d++) {
          window.history.pushState({ cadenceDepth: d }, "");
        }
        return;
      }
      if (reconciled.goDelta !== null) {
        window.history.go(reconciled.goDelta);
        return;
      }

      if (reconciled.unwindSteps > 0) {
        let steps = reconciled.unwindSteps;
        const working: BackStackSnapshot = { ...backSnapshotRef.current };
        let popViewCount = 0;

        while (steps > 0) {
          steps -= 1;
          const action = resolveBackAction(working);
          if (action === "none") break;
          switch (action) {
            case "close_context_menu":
              setContextMenu(null);
              working.contextMenuOpen = false;
              break;
            case "close_save_modal":
              setSaveModalTracks(null);
              working.saveModalOpen = false;
              break;
            case "close_shortcuts":
              setShortcutsOpen(false);
              working.shortcutsOpen = false;
              break;
            case "close_mobile_search":
              setMobileSearchOpen(false);
              working.mobileSearchOpen = false;
              break;
            case "collapse_sheet_to_half":
              setMobileSheetState("half");
              working.mobileSheetState = "half";
              break;
            case "collapse_now_playing_sheet":
              setMobileSheetState("collapsed");
              working.mobileSheetState = "collapsed";
              break;
            case "close_now_playing":
              setNowPlayingOpen(false);
              setMobileSheetState("collapsed");
              working.nowPlayingOpen = false;
              working.mobileSheetState = "collapsed";
              break;
            case "pop_view": {
              popViewCount += 1;
              const target = working.viewHistory[working.viewHistory.length - 1] ?? "home";
              const nextHist = working.viewHistory.slice(0, -1);
              working.activeView = target;
              working.viewHistory = nextHist;
              break;
            }
          }
        }

        if (popViewCount > 0) {
          setNavState((prev) => {
            let next = prev;
            for (let i = 0; i < popViewCount; i++) {
              const last = next.history[next.history.length - 1];
              if (!last) {
                next = {
                  current: { ...next.current, view: "home" },
                  history: [],
                };
              } else {
                next = {
                  current: last,
                  history: next.history.slice(0, -1),
                };
              }
            }
            return next;
          });
        }
      }
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isInput =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        Boolean(target?.isContentEditable);

      if (e.key === "Escape") {
        gPrefixUntilRef.current = 0;
        if (shortcutsOpen) {
          e.preventDefault();
          setShortcutsOpen(false);
          return;
        }
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (saveModalTracks) {
          setSaveModalTracks(null);
          return;
        }
        if (mobileSearchOpen) {
          e.preventDefault();
          setMobileSearchOpen(false);
          return;
        }
        if (isInput) {
          target?.blur();
          return;
        }
        if (nowPlayingOpen) {
          e.preventDefault();
          setNowPlayingOpen(false);
        }
        return;
      }

      if (isInput || e.metaKey || e.altKey) return;
      if (
        e.key === "Shift" ||
        e.key === "Control" ||
        e.key === "Alt" ||
        e.key === "Meta"
      ) {
        return;
      }

      const isCtrlShiftArrow =
        e.ctrlKey &&
        e.shiftKey &&
        (e.key === "ArrowRight" || e.key === "ArrowLeft");
      if (e.ctrlKey && !isCtrlShiftArrow) return;

      if (e.key === "?" || (e.code === "Slash" && e.shiftKey)) {
        gPrefixUntilRef.current = 0;
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      if (shortcutsOpen) return;

      if (Date.now() < gPrefixUntilRef.current) {
        gPrefixUntilRef.current = 0;
        const chordKey = e.key.toLowerCase();
        if (chordKey === "h") {
          e.preventDefault();
          navigateTo("home");
          return;
        }
        if (chordKey === "e") {
          e.preventDefault();
          navigateTo("explore");
          return;
        }
        if (chordKey === "l") {
          e.preventDefault();
          navigateTo("library");
          return;
        }
        if (chordKey === ",") {
          e.preventDefault();
          navigateTo("settings");
          return;
        }
      }

      if (!e.shiftKey && !e.ctrlKey && e.key.toLowerCase() === "g") {
        e.preventDefault();
        gPrefixUntilRef.current = Date.now() + 1200;
        return;
      }

      if (!e.ctrlKey && !e.shiftKey && e.key === "/") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("cadence:focus-search"));
        return;
      }

      if ((e.code === "Space" || e.key === " ") && !e.ctrlKey && !e.shiftKey) {
        if (
          target?.closest(
            "button, a, [role='button'], [role='switch'], [role='slider']"
          )
        ) {
          return;
        }
        e.preventDefault();
        socket.togglePause();
        return;
      }

      if (!e.ctrlKey && !e.shiftKey && e.key === ";") {
        e.preventDefault();
        socket.togglePause();
        return;
      }

      if (
        (e.ctrlKey && e.shiftKey && e.key === "ArrowRight") ||
        (!e.ctrlKey && e.shiftKey && e.code === "KeyL")
      ) {
        e.preventDefault();
        socket.seekBy(1000);
        return;
      }
      if (
        (e.ctrlKey && e.shiftKey && e.key === "ArrowLeft") ||
        (!e.ctrlKey && e.shiftKey && e.code === "KeyH")
      ) {
        e.preventDefault();
        socket.seekBy(-1000);
        return;
      }

      if (
        (!e.ctrlKey && e.shiftKey && e.key === "ArrowRight") ||
        (!e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "l")
      ) {
        e.preventDefault();
        socket.seekBy(stepSeconds * 1000);
        return;
      }
      if (
        (!e.ctrlKey && e.shiftKey && e.key === "ArrowLeft") ||
        (!e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "h")
      ) {
        e.preventDefault();
        socket.seekBy(-stepSeconds * 1000);
        return;
      }

      if (
        (!e.ctrlKey && e.shiftKey && e.code === "KeyN") ||
        (!e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "j")
      ) {
        e.preventDefault();
        socket.skip();
        return;
      }
      if (
        (!e.ctrlKey && e.shiftKey && e.code === "KeyP") ||
        (!e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "k")
      ) {
        e.preventDefault();
        socket.previous();
        return;
      }

      if (!e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        socket.shuffle();
        return;
      }

      if (!e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "r") {
        e.preventDefault();
        const mode = socket.playerState?.repeatMode ?? "off";
        const nextMode =
          mode === "off" ? "queue" : mode === "queue" ? "track" : "off";
        socket.setRepeat(nextMode);
        return;
      }

      if (!e.ctrlKey && e.key === "+") {
        e.preventDefault();
        const curr = socket.playerState?.current;
        if (curr && !curr.isStream) {
          socket.toggleLike(curr);
        }
        return;
      }

      if (!e.ctrlKey && !e.shiftKey && e.key === "=") {
        e.preventDefault();
        const vol = socket.playerState?.volume ?? 100;
        socket.setVolume(Math.min(100, vol + 5));
        return;
      }

      if (!e.ctrlKey && !e.shiftKey && e.key === "-") {
        e.preventDefault();
        const vol = socket.playerState?.volume ?? 100;
        socket.setVolume(Math.max(0, vol - 5));
        return;
      }

      if (!e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        const vol = socket.playerState?.volume ?? 100;
        if (vol > 0) {
          preMuteVolumeRef.current = vol;
          socket.setVolume(0);
        } else {
          socket.setVolume(preMuteVolumeRef.current || 50);
        }
        return;
      }

      if (!e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "q") {
        e.preventDefault();
        setNowPlayingOpen((v) => !v);
        return;
      }

      if (!e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        if (!document.fullscreenElement) {
          void document.documentElement.requestFullscreen?.().catch(() => {});
        } else {
          void document.exitFullscreen?.().catch(() => {});
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    contextMenu,
    mobileSearchOpen,
    navigateTo,
    nowPlayingOpen,
    saveModalTracks,
    shortcutsOpen,
    socket,
    stepSeconds,
    user,
  ]);

  // Warm the Now Playing chunk during browser idle time after sign-in so opening it feels instant
  useEffect(() => {
    if (!user) return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const id = win.requestIdleCallback(() => void loadNowPlayingView(), { timeout: 2500 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = setTimeout(() => void loadNowPlayingView(), 1200);
    return () => clearTimeout(timer);
  }, [user]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#030303] text-zinc-400">
        <Loader2 className="h-6 w-6 animate-spin text-white" />
      </div>
    );
  }

  if (!user) {
    if (meta?.needsSetup) {
      return (
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-[#030303] text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin text-white" />
            </div>
          }
        >
          <OnboardingWizard onComplete={loadSession} />
        </Suspense>
      );
    }
    return <LoginView meta={meta} errorCode={authError} />;
  }

  const currentGuild = guilds.find((g) => g.id === socket.selectedGuildId) ?? null;
  const activePlaylist =
    socket.playlists.find((p) => p.id === selectedPlaylistId) ??
    socket.communityPlaylists.find((p) => p.id === selectedPlaylistId) ??
    null;

  const currentTrackId = socket.playerState?.current?.identifier ?? null;
  const isTrackPlaying = Boolean(socket.playerState?.playing && !socket.playerState?.paused);

  const currentTrackAnnouncement =
    socket.preferences.screenReaderAnnouncements !== false && socket.playerState?.current
      ? `${socket.playerState.paused ? "Paused" : "Now playing"}: ${socket.playerState.current.title} by ${socket.playerState.current.author}`
      : "";

  return (
    <I18nProvider locale={socket.preferences.locale}>
    <div className="flex h-[100dvh] w-full max-w-full flex-col overflow-hidden bg-[#030303] text-zinc-100">
      <SkipToContentLink />
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {currentTrackAnnouncement}
      </div>
      <ToastStack toasts={socket.toasts} onDismiss={socket.dismissToast} />

      {saveModalTracks !== null && (
        <Suspense fallback={null}>
          <SaveToPlaylistModal
            tracks={saveModalTracks}
            playlists={sortedPlaylists}
            communityPlaylists={socket.communityPlaylists}
            guildName={currentGuild?.name}
            onClose={() => setSaveModalTracks(null)}
            onSaveToPlaylist={socket.addTracksToPlaylist}
            onCreatePlaylistWithTracks={socket.createPlaylistWithTracks}
            onSaveToCommunityPlaylist={
              socket.selectedGuildId ? socket.addTracksToCommunityPlaylist : undefined
            }
            onCreateCommunityPlaylistWithTracks={
              socket.selectedGuildId ? socket.createCommunityPlaylist : undefined
            }
          />
        </Suspense>
      )}

      {shortcutsOpen && (
        <Suspense fallback={null}>
          <KeyboardShortcutsModal
            open={shortcutsOpen}
            stepSeconds={stepSeconds}
            onClose={() => setShortcutsOpen(false)}
          />
        </Suspense>
      )}

      <ContextMenu
        menu={contextMenu}
        privileged={Boolean(socket.playerState?.isPrivileged)}
        currentUserId={user.id}
        likedTrackIds={likedTrackIds}
        pinnedTrackIds={pinnedTrackIds}
        onClose={() => setContextMenu(null)}
        onStartMix={handleStartMix}
        onEnqueue={handleEnqueue}
        onToggleLike={socket.toggleLike}
        onTogglePinTrack={socket.togglePinTrack}
        onFindRelated={handleFindRelated}
        onSkip={socket.skip}
        onOpenSaveModal={handleOpenSaveModal}
        onOpenArtist={handleOpenArtist}
        onViewLyrics={handleViewLyrics}
        onMoveTrack={socket.moveTrack}
        onRemoveTrack={handleRemoveQueueTrack}
        onRemovePreviousTrack={socket.removePreviousTrack}
        onDismissQueue={socket.dismissQueue}
        onRemoveFromPlaylist={handleRemoveTrackFromAnyPlaylist}
        onRemoveFromHistory={socket.removeHistoryEntry}
        onPlayPlaylist={handlePlayPlaylist}
        onTogglePinPlaylist={socket.togglePinPlaylist}
        onCreatePlaylistWithTracks={socket.createPlaylistWithTracks}
        onSyncPlaylist={(id) => socket.syncPlaylist(id)}
        onPublishPlaylistToCommunity={(id) => socket.publishPlaylistToCommunity(id)}
        onDuplicatePlaylistAsLocal={(id) => socket.duplicatePlaylistAsLocal(id)}
        onDeletePlaylist={(id) => {
          handleDeleteAnyPlaylist(id);
          if (selectedPlaylistId === id && activeView === "playlist") {
            navigateTo("library");
          }
        }}
        onToast={socket.pushToast}
      />

      <div className="relative flex min-h-0 w-full min-w-0 flex-1">
        <Sidebar
          activeView={activeView}
          nowPlayingOpen={nowPlayingOpen}
          selectedPlaylistId={selectedPlaylistId}
          playlists={sortedPlaylists}
          playlistSort={socket.playlistSort}
          onSelectView={navigateTo}
          onSelectPlaylist={handleSelectPlaylist}
          onCreatePlaylist={socket.createPlaylist}
          onImportPlaylist={socket.importPlaylist}
          onReorderPlaylists={socket.reorderPlaylists}
          onPlayPlaylist={handlePlayPlaylistDefault}
          onPlaylistContextMenu={handlePlaylistContextMenu}
        />

        <div className="ytm-ambient flex min-w-0 flex-1 flex-col">
          <TopBar
            user={user}
            meta={effectiveMeta}
            isBotOwner={isBotOwner}
            guilds={guilds}
            selectedGuildId={socket.selectedGuildId}
            listeners={socket.playerState?.listeners}
            voiceChannelName={socket.playerState?.voiceChannelName}
            defaultSearchSource={socket.preferences.defaultSearchSource}
            searching={socket.searching}
            activeView={activeView}
            activeSearchQuery={socket.searchResults?.query}
            mobileSearchOpen={mobileSearchOpen}
            onOpenMobileSearch={handleOpenMobileSearch}
            onCloseMobileSearch={handleCloseMobileSearch}
            onNavigateHome={handleNavigateHome}
            onOpenHistory={handleOpenHistory}
            onOpenWrapped={handleOpenWrapped}
            onGoBack={goBackView}
            onSearch={handleSearch}
            onPlayTrack={handlePlayTrackNow}
            onOpenArtist={handleOpenArtist}
            onTrackContextMenu={handleTrackContextMenu}
            onSelectGuild={socket.selectGuild}
            onOpenSettings={handleOpenSettings}
            onOpenShortcuts={handleOpenShortcuts}
            onLogout={handleLogoutClick}
          />

          {showReconnectBanner && (
            <div
              role="status"
              aria-live="polite"
              className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-500/25 bg-amber-500/12 px-4 py-1.5 text-xs font-medium text-amber-200"
            >
              <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span className="truncate">Connection lost - reconnecting to Cadence...</span>
              <Loader2 className="h-3 w-3 shrink-0 animate-spin text-amber-300" />
            </div>
          )}

          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <main
              id="main-content"
              tabIndex={-1}
              className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-6 focus:outline-none lg:px-8"
            >
              <div className="mx-auto flex min-h-full w-full min-w-0 max-w-7xl flex-col">
                {activeView === "home" && (
                  <HomeView
                    user={user}
                    history={socket.history}
                    pinnedTracks={socket.pinnedTracks}
                    playlists={sortedPlaylists}
                    communityPlaylists={socket.communityPlaylists}
                    guildName={currentGuild?.name}
                    defaultSearchSource={socket.preferences.defaultSearchSource}
                    currentTrackId={currentTrackId}
                    isPlaying={isTrackPlaying}
                    onMoodSearch={(q, src) =>
                      handleSearch(q, src ?? socket.preferences.defaultSearchSource)
                    }
                    onEnqueue={handleEnqueue}
                    onTogglePinTrack={socket.togglePinTrack}
                    onReorderPinnedTracks={socket.reorderPinnedTracks}
                    onSelectPlaylist={handleSelectPlaylist}
                    onPlayPlaylist={(id) => handlePlayPlaylist(id, false)}
                    onTogglePinPlaylist={socket.togglePinPlaylist}
                    onCreatePlaylistWithTracks={socket.createPlaylistWithTracks}
                    onViewHistory={() => {
                      setLibraryTab("history");
                      navigateTo("library");
                    }}
                    onClearHistory={socket.clearHistory}
                    onOpenArtist={handleOpenArtist}
                    onTrackContextMenu={handleTrackContextMenu}
                    onPlaylistContextMenu={handlePlaylistContextMenu}
                  />
                )}

                <Suspense fallback={<ViewFallback />}>
                {activeView === "explore" && (
                  <ExploreView
                    defaultSearchSource={socket.preferences.defaultSearchSource}
                    currentTrackId={currentTrackId}
                    isPlaying={isTrackPlaying}
                    onSearch={(q, src) => handleSearch(q, src)}
                    onEnqueue={handleEnqueue}
                    onOpenSaveModal={handleOpenSaveModal}
                    onOpenArtist={handleOpenArtist}
                    onTrackContextMenu={handleTrackContextMenu}
                  />
                )}

                {activeView === "library" && (
                  <LibraryView
                    playlists={sortedPlaylists}
                    communityPlaylists={socket.communityPlaylists}
                    guildId={socket.selectedGuildId}
                    guildName={currentGuild?.name}
                    monthlyWrappedDm={Boolean(socket.preferences.monthlyWrappedDm)}
                    onToggleMonthlyWrappedDm={(enabled) =>
                      socket.updatePreferences({ monthlyWrappedDm: enabled })
                    }
                    onToast={socket.pushToast}
                    playlistSort={socket.playlistSort}
                    history={socket.history}
                    historyTotal={socket.historyTotal}
                    historyHasMore={socket.historyHasMore}
                    loadingMoreHistory={socket.loadingMoreHistory}
                    initialTab={libraryTab}
                    onCreatePlaylist={socket.createPlaylist}
                    onCreateCommunityPlaylist={
                      socket.selectedGuildId ? socket.createCommunityPlaylist : undefined
                    }
                    onImportPlaylist={socket.importPlaylist}
                    onSetPlaylistSort={socket.setPlaylistSort}
                    onReorderPlaylists={socket.reorderPlaylists}
                    onTogglePinPlaylist={socket.togglePinPlaylist}
                    onSelectPlaylist={handleSelectPlaylist}
                    onPlayPlaylist={(id) => handlePlayPlaylist(id, false)}
                    onPlayCommunityPlaylist={(id) => handlePlayPlaylist(id, false)}
                    onEnqueue={handleEnqueue}
                    onLoadMoreHistory={socket.loadMoreHistory}
                    onClearHistory={socket.clearHistory}
                    onOpenArtist={handleOpenArtist}
                    onTrackContextMenu={handleTrackContextMenu}
                    onPlaylistContextMenu={handlePlaylistContextMenu}
                  />
                )}

                {activeView === "playlist" && (
                  <PlaylistDetailView
                    playlist={activePlaylist}
                    currentTrackId={currentTrackId}
                    isPlaying={isTrackPlaying}
                    onBack={goBackView}
                    onPlayPlaylist={handlePlayPlaylist}
                    onTogglePinPlaylist={socket.togglePinPlaylist}
                    onRenamePlaylist={handleRenameAnyPlaylist}
                    onSyncPlaylist={socket.syncPlaylist}
                    onPublishToCommunity={socket.publishPlaylistToCommunity}
                    onDuplicateAsLocal={socket.duplicatePlaylistAsLocal}
                    onDeletePlaylist={handleDeleteAnyPlaylist}
                    onRemoveTrack={handleRemoveTrackFromAnyPlaylist}
                    onReorderTracks={handleReorderAnyPlaylistTracks}
                    onOpenArtist={handleOpenArtist}
                    onTrackContextMenu={handleTrackContextMenu}
                  />
                )}

                {activeView === "search" && (
                  <SearchResultsView
                    searching={socket.searching}
                    searchResults={socket.searchResults}
                    currentTrackId={currentTrackId}
                    isPlaying={isTrackPlaying}
                    onEnqueue={handleEnqueue}
                    onImportPlaylist={socket.importPlaylist}
                    onOpenSaveModal={handleOpenSaveModal}
                    onOpenArtist={handleOpenArtist}
                    onTrackContextMenu={handleTrackContextMenu}
                  />
                )}

                {activeView === "artist" && (
                  <ArtistView
                    artistName={selectedArtist}
                    seedTrack={selectedArtistTrack}
                    browseId={selectedArtistBrowseId}
                    currentTrackId={currentTrackId}
                    isPlaying={isTrackPlaying}
                    onBack={goBackView}
                    onEnqueue={handleEnqueue}
                    onStartMix={handleStartMix}
                    onOpenArtist={handleOpenArtist}
                    onOpenSaveModal={handleOpenSaveModal}
                    onTrackContextMenu={handleTrackContextMenu}
                  />
                )}

                {activeView === "settings" && (
                  <SettingsView
                    guildId={socket.selectedGuildId}
                    guildName={currentGuild?.name || "Server"}
                    username={user.username}
                    canManage={Boolean(currentGuild?.canManage)}
                    isBotOwner={isBotOwner}
                    isGuildOwner={Boolean(currentGuild?.isOwner)}
                    canAccessSystem={canAccessSystem}
                    accessTier={currentGuild?.accessTier}
                    settings={socket.settings}
                    preferences={socket.preferences}
                    onUpdatePreferences={socket.updatePreferences}
                    onLoadSettings={socket.requestSettings}
                    onSaveSettings={socket.updateSettings}
                    onResetSettings={socket.resetSettings}
                  />
                )}
                </Suspense>

                <AppFooter
                  meta={effectiveMeta}
                  onNavigate={navigateTo}
                  onOpenShortcuts={() => setShortcutsOpen(true)}
                  onOpenPlayer={() => setNowPlayingOpen(true)}
                />
              </div>
            </main>

            {nowPlayingMounted && (
              <div
                aria-hidden={!nowPlayingVisible}
                className={`fixed inset-0 z-[45] overscroll-none flex flex-col overflow-hidden bg-[#030303] transition-transform duration-[220ms] ease-[cubic-bezier(0.2,0.9,0.25,1)] will-change-transform lg:absolute lg:inset-0 lg:z-20 lg:px-8 lg:py-6 ${
                  nowPlayingVisible ? "translate-y-0" : "pointer-events-none translate-y-full"
                }`}
              >
                <Suspense fallback={<ViewFallback />}>
                <NowPlayingView
                  playerState={socket.playerState}
                  playbackAnchor={socket.playbackAnchor}
                  displayPosition={socket.displayPosition}
                  lyricsState={socket.lyricsState}
                  lyricsSubjectTrack={lyricsSubjectTrack}
                  relatedSubjectTrack={relatedSubjectTrack}
                  activeTab={nowPlayingTab}
                  ambienceMode={socket.preferences.ambienceMode}
                  showArtworkSeekButtons={socket.preferences.artworkSeekButtons}
                  artworkSeekSeconds={socket.preferences.artworkSeekSeconds}
                  lyricsAutoScroll={socket.preferences.lyricsAutoScroll}
                  longPressMs={socket.preferences.longPressMs ?? 450}
                  mobileSheetState={mobileSheetState}
                  onMobileSheetStateChange={setMobileSheetState}
                  likedTrackIds={likedTrackIds}
                  onTabChange={(tab) => {
                    setLyricsSubjectTrack(null);
                    setRelatedSubjectTrack(null);
                    setNowPlayingTab(tab);
                  }}
                  onCloseMobile={() => setNowPlayingOpen(false)}
                  onTogglePause={socket.togglePause}
                  onSkip={socket.skip}
                  onPrevious={socket.previous}
                  onRepeat={socket.setRepeat}
                  onVolume={socket.setVolume}
                  onSetSleepTimer={socket.setSleepTimer}
                  onStop={socket.stop}
                  onSeek={socket.seek}
                  onSeekBy={socket.seekBy}
                  onPlayTrack={socket.playTrack}
                  onPlayPrevious={socket.playPrevious}
                  onEnqueue={handleEnqueue}
                  onStartMix={handleStartMix}
                  onMoveTrack={socket.moveTrack}
                  onMovePreviousTrack={socket.movePreviousTrack}
                  onMovePreviousToQueue={socket.movePreviousToQueue}
                  onMoveQueueToPrevious={socket.moveQueueToPrevious}
                  onMoveCurrentToQueue={socket.moveCurrentToQueue}
                  onMoveCurrentToPrevious={socket.moveCurrentToPrevious}
                  onRemoveTrack={handleRemoveQueueTrack}
                  onRemovePreviousTrack={socket.removePreviousTrack}
                  onShuffle={socket.shuffle}
                  onClear={socket.clearQueue}
                  onToggleFilter={socket.toggleFilter}
                  onClearFilters={socket.clearFilters}
                  onSetAudioOutput={socket.setAudioOutput}
                  onToggleLike={socket.toggleLike}
                  onToggleAutoplay={socket.toggleAutoplay}
                  onSetAutoplayMood={socket.setAutoplayMood}
                  onRefreshAutoplay={socket.refreshAutoplay}
                  onRestoreSession={socket.restoreSession}
                  onUpdatePreferences={socket.updatePreferences}
                  onFetchLyrics={socket.requestLyrics}
                  onOpenSaveModal={handleOpenSaveModal}
                  onOpenArtist={handleOpenArtist}
                  onTrackContextMenu={handleTrackContextMenu}
                  appVersion={appVersion}
                />
                </Suspense>
              </div>
            )}
          </div>
        </div>
      </div>

      <PlayerBar
        playerState={socket.playerState}
        playbackAnchor={socket.playbackAnchor}
        displayPosition={socket.displayPosition}
        drawerOpen={nowPlayingOpen}
        isCurrentLiked={Boolean(
          socket.playerState?.current && likedTrackIds.has(socket.playerState.current.identifier)
        )}
        artworkSeekSeconds={socket.preferences.artworkSeekSeconds}
        onToggleDrawer={handleToggleDrawer}
        onTogglePause={socket.togglePause}
        onSkip={socket.skip}
        onPrevious={socket.previous}
        onSeek={socket.seek}
        onVolume={socket.setVolume}
        onRepeat={socket.setRepeat}
        onShuffle={socket.shuffle}
        onSetFilter={socket.setFilter}
        onSetSleepTimer={socket.setSleepTimer}
        onStop={socket.stop}
        onToggleLike={socket.toggleLike}
        onOpenSaveModal={handleOpenSaveModal}
        onOpenArtist={handleOpenArtist}
        onTrackContextMenu={handleTrackContextMenu}
      />

      {/* Mobile Bottom Navigation Bar */}
      <MobileBottomNav activeView={activeView} onNavigate={navigateTo} />
    </div>
    </I18nProvider>
  );
}
