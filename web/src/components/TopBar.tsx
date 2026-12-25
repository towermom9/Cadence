import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  ArrowLeft,
  BarChart3,
  Check,
  Clock,
  Disc3,
  ExternalLink,
  History,
  Keyboard,
  Loader2,
  LogOut,
  MoreVertical,
  PlusCircle,
  Search,
  Settings,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type {
  AppMetaDTO,
  GuildSummaryDTO,
  ListenerDTO,
  SearchSource,
  SearchSuggestResponseDTO,
  TrackDTO,
  UserProfileDTO,
} from "@shared/types";
import { useI18n } from "../i18n";
import { useShowKeyboardShortcuts } from "../utils/device";
import { getActivityHeaders, resolveApiUrl } from "../utils/discordActivity";
import { formatMs } from "../utils/format";
import { loadUiPrefs, saveUiPrefs } from "../utils/theme";
import { ArtistLinks } from "./ArtistLinks";
import { CadenceBanner } from "./CadenceBrand";
import { MobilePopupSheet } from "./MobilePopupSheet";
import type { MainView } from "./Sidebar";
import { TrackArtwork } from "./TrackArtwork";

interface Props {
  user: UserProfileDTO;
  meta: AppMetaDTO | null;
  isBotOwner?: boolean;
  guilds: GuildSummaryDTO[];
  selectedGuildId: string | null;
  listeners?: ListenerDTO[];
  voiceChannelName?: string | null;
  defaultSearchSource: SearchSource;
  searching: boolean;
  activeView: MainView;
  activeSearchQuery?: string;
  mobileSearchOpen: boolean;
  onOpenMobileSearch: () => void;
  onCloseMobileSearch: () => void;
  onNavigateHome: () => void;
  onOpenHistory: () => void;
  onOpenWrapped: () => void;
  onGoBack?: () => void;
  onSearch: (query: string, source: SearchSource) => void;
  onPlayTrack: (track: TrackDTO, sourceLabel?: string) => void;
  onOpenArtist: (artistName: string, seedTrack?: TrackDTO | null) => void;
  onTrackContextMenu: (e: ReactMouseEvent, track: TrackDTO) => void;
  onSelectGuild: (guildId: string) => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  onLogout: () => void;
}

const RECENT_SEARCHES_KEY = "cadence:recentSearches";
const MAX_RECENT_SEARCHES = 8;

function loadRecentSearches(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

function saveRecentSearches(items: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      RECENT_SEARCHES_KEY,
      JSON.stringify(items.slice(0, MAX_RECENT_SEARCHES))
    );
  } catch {
    // Ignore storage quota or access errors
  }
}

const SEARCH_SOURCES: { id: SearchSource; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "ytmsearch", label: "YT Music" },
  { id: "ytsearch", label: "YouTube" },
  { id: "spsearch", label: "Spotify" },
  { id: "scsearch", label: "SoundCloud" },
  { id: "dzsearch", label: "Deezer" },
];

export function TopBar({
  user,
  meta,
  isBotOwner = false,
  guilds,
  selectedGuildId,
  listeners = [],
  voiceChannelName,
  defaultSearchSource,
  searching,
  activeView,
  activeSearchQuery,
  mobileSearchOpen,
  onOpenMobileSearch,
  onCloseMobileSearch,
  onNavigateHome,
  onOpenHistory,
  onOpenWrapped,
  onGoBack,
  onSearch,
  onPlayTrack,
  onOpenArtist,
  onTrackContextMenu,
  onSelectGuild,
  onOpenSettings,
  onOpenShortcuts,
  onLogout,
}: Props) {
  const { t } = useI18n();
  const showKeyboardShortcuts = useShowKeyboardShortcuts();
  const [query, setQuery] = useState("");
  const [recentSearches, setRecentSearches] = useState<string[]>(loadRecentSearches);
  const [source, setSource] = useState<SearchSource>(() => {
    const saved = loadUiPrefs().searchSource;
    return saved === "auto" ? defaultSearchSource : saved;
  });
  const [openMenu, setOpenMenu] = useState<"cast" | "listeners" | "user" | null>(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false
  );

  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestTracks, setSuggestTracks] = useState<TrackDTO[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const prevDefaultSourceRef = useRef<SearchSource>(defaultSearchSource);
  const prevMobileSearchOpenRef = useRef(mobileSearchOpen);

  useEffect(() => {
    if (prevDefaultSourceRef.current !== defaultSearchSource) {
      prevDefaultSourceRef.current = defaultSearchSource;
      setSource(defaultSearchSource);
      saveUiPrefs({ searchSource: defaultSearchSource });
    }
  }, [defaultSearchSource]);

  const botGuilds = guilds.filter((g) => g.botPresent);
  const canInviteToServers = !meta?.ownerOnlyInvites || isBotOwner;
  const invitableGuilds = canInviteToServers
    ? guilds.filter((g) => !g.botPresent && g.canManage)
    : [];
  const currentGuild = guilds.find((g) => g.id === selectedGuildId) ?? null;

  useEffect(() => {
    const onFocusSearch = () => {
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        onOpenMobileSearch();
        return;
      }
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    const onSetSearchSource = (e: Event) => {
      const custom = e as CustomEvent<SearchSource>;
      if (custom.detail) {
        setSource(custom.detail);
      }
    };
    window.addEventListener("cadence:focus-search", onFocusSearch);
    window.addEventListener("cadence:set-search-source", onSetSearchSource);
    return () => {
      window.removeEventListener("cadence:focus-search", onFocusSearch);
      window.removeEventListener("cadence:set-search-source", onSetSearchSource);
    };
  }, [onOpenMobileSearch]);

  useEffect(() => {
    const wasOpen = prevMobileSearchOpenRef.current;
    prevMobileSearchOpenRef.current = mobileSearchOpen;
    if (mobileSearchOpen && !wasOpen) {
      setOpenMenu(null);
      if (!query.trim() && activeSearchQuery) {
        setQuery(activeSearchQuery);
      }
      const timer = setTimeout(() => {
        mobileSearchInputRef.current?.focus();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [activeSearchQuery, mobileSearchOpen, query]);

  useEffect(() => {
    if (!mobileSearchOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseMobileSearch();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileSearchOpen, onCloseMobileSearch]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 1023px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (isMobile && openMenu !== null) return;
    const onDocClick = (e: globalThis.MouseEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest("[data-context-menu='true']")) {
        return;
      }
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setSuggestOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [isMobile, openMenu]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2 || /^https?:\/\//i.test(trimmed)) {
      setSuggestions([]);
      setSuggestTracks([]);
      setSuggestLoading(false);
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    setSuggestLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          resolveApiUrl(
            `/api/search/suggest?q=${encodeURIComponent(trimmed)}&source=${encodeURIComponent(source)}`
          ),
          {
            signal: controller.signal,
            headers: getActivityHeaders(),
          }
        );
        if (!res.ok) {
          setSuggestLoading(false);
          return;
        }
        const data = (await res.json()) as SearchSuggestResponseDTO;
        setSuggestions(data.suggestions ?? []);
        setSuggestTracks(data.tracks ?? []);
        setActiveIndex(-1);
        setSuggestOpen(true);
      } catch {
        // Ignore aborted or transient suggest errors
      } finally {
        if (!controller.signal.aborted) {
          setSuggestLoading(false);
        }
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, source]);

  const totalSuggestItems = suggestions.length + suggestTracks.length;
  const isShowingRecent =
    suggestOpen && query.trim().length < 2 && recentSearches.length > 0;
  const isShowingSuggestions =
    suggestOpen && query.trim().length >= 2 && (totalSuggestItems > 0 || suggestLoading);
  const showDropdown = isShowingRecent || isShowingSuggestions;
  const totalDropdownItems = isShowingRecent ? recentSearches.length : totalSuggestItems;

  const recordRecentSearch = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [
        clean,
        ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
      ].slice(0, MAX_RECENT_SEARCHES);
      saveRecentSearches(next);
      return next;
    });
  };

  const removeRecentSearch = (text: string) => {
    setRecentSearches((prev) => {
      const next = prev.filter((item) => item !== text);
      saveRecentSearches(next);
      return next;
    });
    setActiveIndex(-1);
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    saveRecentSearches([]);
    setActiveIndex(-1);
  };

  const runSearch = (text: string, closeMobile = false) => {
    const clean = text.trim();
    if (!clean) return;
    recordRecentSearch(clean);
    setSuggestOpen(false);
    setActiveIndex(-1);
    searchInputRef.current?.blur();
    mobileSearchInputRef.current?.blur();
    if (closeMobile) {
      onCloseMobileSearch();
    }
    onSearch(clean, source);
  };

  const executeSearchOrSelected = () => {
    if (showDropdown && activeIndex >= 0) {
      if (isShowingRecent) {
        const text = recentSearches[activeIndex];
        if (text) {
          setQuery(text);
          runSearch(text);
          return;
        }
      } else if (activeIndex < suggestions.length) {
        const text = suggestions[activeIndex];
        setQuery(text);
        runSearch(text);
        return;
      } else {
        const track = suggestTracks[activeIndex - suggestions.length];
        if (track) {
          setSuggestOpen(false);
          setActiveIndex(-1);
          searchInputRef.current?.blur();
          onPlayTrack(track);
          return;
        }
      }
    }
    runSearch(query);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    executeSearchOrSelected();
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      executeSearchOrSelected();
      return;
    }

    if (e.key === "Escape" && showDropdown) {
      setSuggestOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (!showDropdown || totalDropdownItems === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1 >= totalDropdownItems ? 0 : prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? totalDropdownItems - 1 : prev - 1));
    }
  };

  const renderHighlightedSuggestion = (text: string) => {
    const cleanTyped = query.trim();
    if (cleanTyped && text.toLowerCase().startsWith(cleanTyped.toLowerCase())) {
      return (
        <>
          <span className="font-semibold text-white">{text.slice(0, cleanTyped.length)}</span>
          <span className="text-zinc-400">{text.slice(cleanTyped.length)}</span>
        </>
      );
    }
    return <span className="text-zinc-200">{text}</span>;
  };

  const buildInviteLink = (guildId: string) => {
    if (!meta?.botId) return meta?.inviteUrl || "#";
    return `https://discord.com/oauth2/authorize?client_id=${meta.botId}&permissions=36700160&scope=bot%20applications.commands&guild_id=${guildId}`;
  };

  const userAvatarContent = user.avatarUrl ? (
    <img
      src={user.avatarUrl}
      alt={user.username}
      referrerPolicy="no-referrer"
      className="h-8 w-8 rounded-full object-cover"
    />
  ) : (
    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-800 text-xs font-semibold text-white">
      {user.username.slice(0, 2).toUpperCase()}
    </div>
  );

  const guildAvatarContent = currentGuild?.iconUrl ? (
    <img
      src={currentGuild.iconUrl}
      alt={currentGuild.name}
      referrerPolicy="no-referrer"
      className="h-6 w-6 shrink-0 rounded-full object-cover"
    />
  ) : currentGuild ? (
    <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600/80 text-[10px] font-semibold text-white">
      {currentGuild.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase())
        .join("") || currentGuild.name.slice(0, 2).toUpperCase()}
    </div>
  ) : (
    <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-300">
      <Disc3 className="h-3.5 w-3.5" />
    </div>
  );

  const handleMobileSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    runSearch(query, true);
  };

  const handleMobileSearchKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      runSearch(query, true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onCloseMobileSearch();
    }
  };

  return (
    <>
      <header
        ref={containerRef}
        className="sticky top-0 z-30 border-b-0 bg-gradient-to-b from-[#030303]/90 via-[#030303]/60 to-transparent lg:border-b lg:border-white/8 lg:bg-[#030303]/85 lg:backdrop-blur-xl"
      >
        {/* Mobile (< lg) YouTube Music Mobile Top Bar */}
        <div className="flex h-14 items-center justify-between gap-2 px-4 lg:hidden">
          {activeView === "search" && activeSearchQuery ? (
            <>
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <button
                  type="button"
                  onClick={() => (onGoBack ? onGoBack() : onNavigateHome())}
                  aria-label="Back"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={onOpenMobileSearch}
                  aria-label="Edit search query"
                  className="min-w-0 flex-1 truncate rounded-full bg-white/[0.08] px-3.5 py-1.5 text-left text-sm text-white transition hover:bg-white/12"
                >
                  {activeSearchQuery}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === "user" ? null : "user"))}
                className="shrink-0 rounded-full ring-1 ring-white/15 transition hover:ring-white/40"
                title={user.globalName || user.username}
                aria-label="Account menu"
              >
                {userAvatarContent}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onNavigateHome}
                aria-label="Cadence Home"
                className="flex shrink-0 items-center text-left transition hover:opacity-90"
              >
                <CadenceBanner className="h-6" />
              </button>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenMobileSearch}
                  aria-label="Search"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10"
                >
                  <Search className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === "cast" ? null : "cast"))}
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-zinc-100 transition hover:border-white/30 hover:bg-white/10"
                  title={currentGuild ? `Server: ${currentGuild.name}` : "Select Discord server"}
                  aria-label="Switch Discord server"
                >
                  {guildAvatarContent}
                  {listeners.length > 0 && (
                    <span
                      aria-label={`${listeners.length} listening`}
                      className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[9px] font-bold leading-none text-black ring-2 ring-[#030303]"
                    >
                      {listeners.length > 9 ? "9+" : listeners.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === "user" ? null : "user"))}
                  className="rounded-full ring-1 ring-white/15 transition hover:ring-white/40"
                  title={user.globalName || user.username}
                  aria-label="Account menu"
                >
                  {userAvatarContent}
                </button>
              </div>
            </>
          )}
        </div>

        {/* Desktop (>= lg) Top Bar */}
        <div className="hidden h-16 items-center justify-between gap-3 px-8 lg:flex">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {/* YTM-style search pill + live autofill dropdown */}
            <form action="#" role="search" onSubmit={handleSubmit} className="relative w-full max-w-xl">
          <div
            className={`flex items-center gap-2 border border-white/12 px-3 py-1.5 transition ${
              showDropdown
                ? "rounded-t-lg border-white/25 bg-[#0f0f0f]"
                : "rounded-lg bg-white/[0.08] focus-within:border-white/30 focus-within:bg-[#121212]"
            }`}
          >
            <button
              type="submit"
              className="text-zinc-400 transition hover:text-white"
              aria-label="Search"
            >
              {searching || suggestLoading ? (
                <Loader2 className="h-4 w-4 animate-spin text-white" />
              ) : (
                <Search className="h-4 w-4" />
              )}
            </button>
            <input
              ref={searchInputRef}
              type="search"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              value={query}
              onFocus={() => {
                if (
                  totalSuggestItems > 0 ||
                  (query.trim().length < 2 && recentSearches.length > 0)
                ) {
                  setSuggestOpen(true);
                }
              }}
              onChange={(e) => {
                const nextValue = e.target.value;
                setQuery(nextValue);
                setActiveIndex(-1);
                if (
                  nextValue.trim().length >= 2 ||
                  (nextValue.trim().length < 2 && recentSearches.length > 0)
                ) {
                  setSuggestOpen(true);
                } else {
                  setSuggestOpen(false);
                }
              }}
              onKeyDown={handleKeyDown}
              placeholder={t("search.placeholder")}
              className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder-zinc-400 outline-none [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setSuggestions([]);
                  setSuggestTracks([]);
                  setActiveIndex(-1);
                  setSuggestOpen(recentSearches.length > 0);
                  searchInputRef.current?.focus();
                }}
                className="rounded-full p-0.5 text-zinc-400 hover:text-white"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <span className="h-4 w-px bg-white/15" />
            <select
              value={source}
              onChange={(e) => {
                const next = e.target.value as SearchSource;
                setSource(next);
                saveUiPrefs({ searchSource: next });
                if (activeView === "search" && query.trim().length > 0) {
                  onSearch(query.trim(), next);
                }
              }}
              aria-label="Search source"
              className="max-w-24 cursor-pointer bg-transparent pr-0.5 text-xs font-medium text-zinc-300 outline-none sm:max-w-none sm:pr-1 [&>option]:bg-[#181818]"
            >
              {SEARCH_SOURCES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          {showDropdown && (
            <div className="absolute inset-x-0 top-full z-40 overflow-hidden rounded-b-xl border border-t-0 border-white/20 bg-[#0f0f0f] shadow-2xl">
              {isShowingRecent ? (
                <div className="py-1.5">
                  <div className="flex items-center justify-between px-3.5 py-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Recent searches
                    </span>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={clearRecentSearches}
                      className="text-xs font-medium text-zinc-400 transition hover:text-white"
                    >
                      Clear all
                    </button>
                  </div>
                  {recentSearches.map((item, idx) => {
                    const highlighted = activeIndex === idx;
                    return (
                      <div
                        key={`recent-${item}`}
                        className={`flex items-center gap-1 pr-2 transition ${
                          highlighted ? "bg-white/12" : "hover:bg-white/[0.08]"
                        }`}
                      >
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setQuery(item);
                            runSearch(item);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-3.5 px-3.5 py-2 text-left text-sm text-zinc-100"
                        >
                          <Clock className="h-4 w-4 shrink-0 text-zinc-400" />
                          <span className="truncate">{item}</span>
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            removeRecentSearch(item);
                          }}
                          aria-label={`Remove ${item} from recent searches`}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <>
                  {suggestions.length > 0 && (
                    <div className="py-1.5">
                      {suggestions.map((text, idx) => {
                        const highlighted = activeIndex === idx;
                        return (
                          <button
                            key={`${text}-${idx}`}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setQuery(text);
                              runSearch(text);
                            }}
                            className={`flex w-full items-center gap-3.5 px-3.5 py-2 text-left text-sm transition ${
                              highlighted ? "bg-white/12" : "hover:bg-white/[0.08]"
                            }`}
                          >
                            <Search className="h-4 w-4 shrink-0 text-zinc-400" />
                            <span className="truncate">{renderHighlightedSuggestion(text)}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {suggestTracks.length > 0 && (
                    <div
                      className={
                        suggestions.length > 0 ? "border-t border-white/10 py-1.5" : "py-1.5"
                      }
                    >
                      {suggestTracks.map((track, idx) => {
                        const itemIdx = suggestions.length + idx;
                        const highlighted = activeIndex === itemIdx;
                        return (
                          <div
                            key={`suggest-${track.identifier}-${idx}`}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setSuggestOpen(false);
                              setActiveIndex(-1);
                              onPlayTrack(track);
                            }}
                            onContextMenu={(e) => {
                              onTrackContextMenu(e, track);
                            }}
                            className={`flex cursor-pointer items-center gap-3 px-3.5 py-2 transition ${
                              highlighted ? "bg-white/12" : "hover:bg-white/[0.08]"
                            }`}
                          >
                            <TrackArtwork
                              track={track}
                              className="h-10 w-10 shrink-0 rounded"
                              iconClassName="h-4 w-4"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-white">{track.title}</p>
                              <p className="truncate text-xs text-zinc-400">
                                <span>Song • </span>
                                <ArtistLinks
                                  author={track.author}
                                  track={track}
                                  onOpenArtist={(name, seedTrack) => {
                                    setSuggestOpen(false);
                                    onOpenArtist(name, seedTrack ?? track);
                                  }}
                                />
                                <span> • {track.isStream ? "LIVE" : formatMs(track.duration)}</span>
                              </p>
                            </div>
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={(e) => {
                                e.stopPropagation();
                                onTrackContextMenu(e, track);
                              }}
                              aria-label={`More options for ${track.title}`}
                              title="More options"
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-white"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </form>
      </div>

      {/* Right controls: Listener Presence Pill + Discord Server Pill + User Avatar */}
      <div className="relative flex items-center gap-2">
        {listeners.length > 0 && (
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === "listeners" ? null : "listeners"))}
            title={`${listeners.length} listening${voiceChannelName ? ` in #${voiceChannelName}` : ""}`}
            aria-label="Active voice listeners"
            className="hidden items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 py-1 pl-1.5 pr-2.5 text-xs font-medium text-emerald-200 transition hover:border-emerald-400/40 hover:bg-emerald-500/15 sm:inline-flex"
          >
            <div className="flex -space-x-1.5">
              {listeners.slice(0, 3).map((l) =>
                l.avatarUrl ? (
                  <img
                    key={l.id}
                    src={l.avatarUrl}
                    alt={l.username}
                    referrerPolicy="no-referrer"
                    className="h-5 w-5 rounded-full object-cover ring-1 ring-[#030303]"
                  />
                ) : (
                  <div
                    key={l.id}
                    className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-700 text-[9px] font-bold text-white ring-1 ring-[#030303]"
                  >
                    {l.username.slice(0, 1).toUpperCase()}
                  </div>
                )
              )}
            </div>
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span className="tabular-nums">{listeners.length}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setOpenMenu((m) => (m === "cast" ? null : "cast"))}
          className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] p-1 text-xs font-medium text-zinc-100 transition hover:border-white/30 hover:bg-white/10 sm:py-1 sm:pl-1.5 sm:pr-3"
          title={currentGuild ? `Server: ${currentGuild.name}` : "Select Discord server"}
          aria-label="Switch Discord server"
        >
          {currentGuild?.iconUrl ? (
            <img
              src={currentGuild.iconUrl}
              alt={currentGuild.name}
              referrerPolicy="no-referrer"
              className="h-6 w-6 shrink-0 rounded-full object-cover"
            />
          ) : currentGuild ? (
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600/80 text-[10px] font-semibold text-white">
              {currentGuild.name
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase())
                .join("") || currentGuild.name.slice(0, 2).toUpperCase()}
            </div>
          ) : (
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-300">
              <Disc3 className="h-3.5 w-3.5" />
            </div>
          )}
          <span className="hidden max-w-28 truncate sm:inline sm:max-w-40">
            {currentGuild ? currentGuild.name : "Select Server"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            onOpenSettings();
          }}
          title="Settings"
          aria-label="Settings"
          className="hidden rounded-full border border-white/12 bg-white/[0.04] p-2 text-zinc-300 transition hover:border-white/30 hover:bg-white/10 hover:text-white lg:inline-flex"
        >
          <Settings className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => setOpenMenu((m) => (m === "user" ? null : "user"))}
          className="rounded-full ring-1 ring-white/15 transition hover:ring-white/40"
          title={user.globalName || user.username}
        >
          {user.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.username}
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-full object-cover"
            />
          ) : (
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-800 text-xs font-semibold text-white">
              {user.username.slice(0, 2).toUpperCase()}
            </div>
          )}
        </button>

        {/* Active Listeners Presence Popover */}
        {openMenu === "listeners" && listeners.length > 0 && !isMobile && (
          <div className="animate-popover-in absolute right-12 top-11 z-30 w-64 rounded-xl border border-white/12 bg-[#212121] p-2 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-2.5 py-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                <Users className="h-3.5 w-3.5 text-emerald-400" />
                Listening ({listeners.length})
              </span>
              {voiceChannelName && (
                <span className="max-w-28 truncate text-[11px] text-zinc-400">
                  #{voiceChannelName}
                </span>
              )}
            </div>
            <div className="mt-1.5 max-h-60 space-y-1 overflow-y-auto">
              {listeners.map((l) => (
                <div
                  key={l.id}
                  className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs text-zinc-200"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {l.avatarUrl ? (
                      <img
                        src={l.avatarUrl}
                        alt={l.username}
                        referrerPolicy="no-referrer"
                        className="h-6 w-6 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-[10px] font-semibold text-white">
                        {l.username.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <span className="truncate font-medium">{l.username}</span>
                  </div>
                  {l.deafened && (
                    <span title="Deafened" className="shrink-0 text-zinc-500">
                      <VolumeX className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Server / Cast Popover */}
        {openMenu === "cast" && !isMobile && (
          <div className="animate-popover-in absolute right-10 top-11 z-30 w-72 rounded-xl border border-white/12 bg-[#212121] p-2 shadow-2xl">
            <div className="flex items-center justify-between px-2.5 py-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                {t("search.serverPill")}
              </span>
            </div>

            <div className="mt-1 max-h-64 space-y-0.5 overflow-y-auto">
              {botGuilds.length === 0 ? (
                <p className="px-2.5 py-3 text-xs text-zinc-400">
                  {canInviteToServers
                    ? "No mutual servers yet. Invite Cadence below."
                    : "No mutual servers yet. Ask the bot owner to invite Cadence."}
                </p>
              ) : (
                botGuilds.map((guild) => {
                  const selected = guild.id === selectedGuildId;
                  return (
                    <button
                      key={guild.id}
                      type="button"
                      onClick={() => {
                        onSelectGuild(guild.id);
                        setOpenMenu(null);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition ${
                        selected ? "bg-white/12 text-white" : "text-zinc-300 hover:bg-white/[0.07]"
                      }`}
                    >
                      {guild.iconUrl ? (
                        <img
                          src={guild.iconUrl}
                          alt={guild.name}
                          referrerPolicy="no-referrer"
                          className="h-7 w-7 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-xs font-semibold text-white">
                          {guild.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium">{guild.name}</p>
                        <p className="text-[11px] text-zinc-400">
                          {guild.inVoice
                            ? "You are in voice"
                            : guild.hasActivePlayer
                              ? "Playing now"
                              : "Idle"}
                        </p>
                      </div>
                      {guild.inVoice || guild.hasActivePlayer ? (
                        <Volume2
                          className={`h-3.5 w-3.5 shrink-0 ${
                            guild.inVoice ? "text-emerald-400" : "text-white"
                          }`}
                        />
                      ) : selected ? (
                        <Check className="h-3.5 w-3.5 shrink-0 text-white" />
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>

            {invitableGuilds.length > 0 && (
              <>
                <div className="my-1.5 border-t border-white/10" />
                <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Invite Cadence
                </p>
                <div className="max-h-36 space-y-0.5 overflow-y-auto">
                  {invitableGuilds.slice(0, 5).map((guild) => (
                    <a
                      key={guild.id}
                      href={buildInviteLink(guild.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-zinc-300 transition hover:bg-white/10 hover:text-white"
                    >
                      <PlusCircle className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      <span className="flex-1 truncate">{guild.name}</span>
                      <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                    </a>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* User Avatar Popover */}
        {openMenu === "user" && !isMobile && (
          <div className="animate-popover-in absolute right-0 top-11 z-30 w-56 rounded-xl border border-white/12 bg-[#212121] p-1.5 shadow-2xl">
            <div className="border-b border-white/10 px-3 py-2">
              <p className="truncate text-sm font-medium text-white">
                {user.globalName || user.username}
              </p>
              <p className="truncate text-xs text-zinc-400">@{user.username}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onOpenHistory();
              }}
              className="mt-1 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 transition hover:bg-white/10"
            >
              <History className="h-4 w-4 text-zinc-400" />
              History
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onOpenWrapped();
              }}
              className="mt-0.5 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 transition hover:bg-white/10"
            >
              <BarChart3 className="h-4 w-4 text-zinc-400" />
              Wrapped
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onOpenSettings();
              }}
              className="mt-0.5 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 transition hover:bg-white/10"
            >
              <Settings className="h-4 w-4 text-zinc-400" />
              Settings
            </button>
            {showKeyboardShortcuts && (
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenShortcuts();
                }}
                className="mt-0.5 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 transition hover:bg-white/10"
              >
                <Keyboard className="h-4 w-4 text-zinc-400" />
                <span>Keyboard shortcuts</span>
                <span className="ml-auto font-mono text-[10px] text-zinc-500">?</span>
              </button>
            )}
            <div className="my-1 border-t border-white/10" />
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onLogout();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-200 transition hover:bg-white/10"
            >
              <LogOut className="h-4 w-4 text-zinc-400" />
              Sign out
            </button>
          </div>
        )}
          </div>
        </div>
      </header>

      {/* Mobile Fullscreen Search Overlay (< lg) */}
      {mobileSearchOpen && (
        <div className="fixed inset-0 z-[44] flex flex-col bg-[#030303] lg:hidden">
          <div className="flex h-14 shrink-0 items-center gap-2 border-b border-white/10 px-3">
            <button
              type="button"
              onClick={onCloseMobileSearch}
              aria-label="Close search"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <form
              action="#"
              role="search"
              onSubmit={handleMobileSearchSubmit}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-1.5 focus-within:border-white/30 focus-within:bg-[#121212]"
            >
              {searching || suggestLoading ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-zinc-300" />
              ) : (
                <Search className="h-4 w-4 shrink-0 text-zinc-400" />
              )}
              <input
                ref={mobileSearchInputRef}
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleMobileSearchKeyDown}
                placeholder={t("search.placeholder")}
                className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder-zinc-400 outline-none [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setSuggestions([]);
                    setSuggestTracks([]);
                    mobileSearchInputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="rounded-full p-0.5 text-zinc-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </form>
          </div>

          <div className="no-scrollbar flex shrink-0 items-center gap-2 overflow-x-auto border-b border-white/8 px-4 py-2.5">
            {SEARCH_SOURCES.map((item) => {
              const active = source === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSource(item.id);
                    saveUiPrefs({ searchSource: item.id });
                  }}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-white text-black"
                      : "bg-white/[0.08] text-zinc-200 hover:bg-white/15"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="pb-safe min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {query.trim().length < 2 ? (
              recentSearches.length > 0 ? (
                <div className="py-2">
                  <div className="flex items-center justify-between px-4 py-1.5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Recent searches
                    </p>
                    <button
                      type="button"
                      onClick={clearRecentSearches}
                      className="text-xs font-medium text-zinc-400 transition hover:text-white"
                    >
                      Clear all
                    </button>
                  </div>
                  {recentSearches.map((item) => (
                    <div
                      key={item}
                      className="flex items-center gap-2 px-2 transition hover:bg-white/[0.06]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setQuery(item);
                          runSearch(item, true);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3.5 px-2 py-3 text-left text-sm text-zinc-100"
                      >
                        <Clock className="h-4 w-4 shrink-0 text-zinc-400" />
                        <span className="truncate">{item}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeRecentSearch(item)}
                        aria-label={`Remove ${item} from recent searches`}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-white"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <Search className="mb-3 h-8 w-8 text-zinc-600" />
                  <p className="text-sm text-zinc-400">
                    Search songs, artists, albums, or paste a URL
                  </p>
                </div>
              )
            ) : (
              <div className="py-2">
                {suggestLoading && suggestions.length === 0 && suggestTracks.length === 0 && (
                  <div className="flex items-center justify-center py-10 text-zinc-400">
                    <Loader2 className="h-5 w-5 animate-spin text-white" />
                  </div>
                )}

                {suggestions.length > 0 && (
                  <div className="py-1">
                    {suggestions.map((text, idx) => (
                      <button
                        key={`m-${text}-${idx}`}
                        type="button"
                        onClick={() => {
                          setQuery(text);
                          runSearch(text, true);
                        }}
                        className="flex w-full items-center gap-3.5 px-4 py-3 text-left text-sm transition hover:bg-white/[0.08]"
                      >
                        <Search className="h-4 w-4 shrink-0 text-zinc-400" />
                        <span className="truncate">{renderHighlightedSuggestion(text)}</span>
                      </button>
                    ))}
                  </div>
                )}

                {suggestTracks.length > 0 && (
                  <div
                    className={
                      suggestions.length > 0 ? "border-t border-white/10 py-1.5" : "py-1.5"
                    }
                  >
                    {suggestTracks.map((track, idx) => (
                      <div
                        key={`m-suggest-${track.identifier}-${idx}`}
                        onClick={() => {
                          setSuggestOpen(false);
                          setActiveIndex(-1);
                          onCloseMobileSearch();
                          onPlayTrack(track);
                        }}
                        onContextMenu={(e) => {
                          onTrackContextMenu(e, track);
                        }}
                        className="flex cursor-pointer items-center gap-3 px-4 py-2.5 transition hover:bg-white/[0.08]"
                      >
                        <TrackArtwork
                          track={track}
                          className="h-11 w-11 shrink-0 rounded"
                          iconClassName="h-4 w-4"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-white">{track.title}</p>
                          <p className="truncate text-xs text-zinc-400">
                            <span>Song • </span>
                            <ArtistLinks
                              author={track.author}
                              track={track}
                              onOpenArtist={(name, seedTrack) => {
                                setSuggestOpen(false);
                                onCloseMobileSearch();
                                onOpenArtist(name, seedTrack ?? track);
                              }}
                            />
                            <span> • {track.isStream ? "LIVE" : formatMs(track.duration)}</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTrackContextMenu(e, track);
                          }}
                          aria-label={`More options for ${track.title}`}
                          title="More options"
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-white"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {!suggestLoading && suggestions.length === 0 && suggestTracks.length === 0 && (
                  <button
                    type="button"
                    onClick={() => runSearch(query, true)}
                    className="flex w-full items-center gap-3.5 px-4 py-3 text-left text-sm text-zinc-200 transition hover:bg-white/[0.08]"
                  >
                    <Search className="h-4 w-4 shrink-0 text-zinc-400" />
                    <span className="truncate">Search for &quot;{query.trim()}&quot;</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Bottom Sheet Menus */}
      <MobilePopupSheet
        open={openMenu === "listeners" && listeners.length > 0 && isMobile}
        onClose={() => setOpenMenu(null)}
        title={`Listening (${listeners.length})`}
        subtitle={voiceChannelName ? `#${voiceChannelName}` : undefined}
      >
        <div className="space-y-1">
          {listeners.map((l) => (
            <div
              key={l.id}
              className="flex items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-sm text-zinc-200"
            >
              <div className="flex min-w-0 items-center gap-3">
                {l.avatarUrl ? (
                  <img
                    src={l.avatarUrl}
                    alt={l.username}
                    referrerPolicy="no-referrer"
                    className="h-8 w-8 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-xs font-semibold text-white">
                    {l.username.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <span className="truncate font-medium">{l.username}</span>
              </div>
              {l.deafened && (
                <span title="Deafened" className="shrink-0 text-zinc-500">
                  <VolumeX className="h-4 w-4" />
                </span>
              )}
            </div>
          ))}
        </div>
      </MobilePopupSheet>

      <MobilePopupSheet
        open={openMenu === "cast" && isMobile}
        onClose={() => setOpenMenu(null)}
        title={t("search.serverPill")}
      >
        {listeners.length > 0 && (
          <div className="mb-3 border-b border-white/10 pb-3">
            <div className="mb-1.5 flex items-center justify-between px-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <Users className="h-3.5 w-3.5 text-emerald-400" />
                Listening now ({listeners.length})
              </span>
              {voiceChannelName && (
                <span className="max-w-36 truncate text-xs text-zinc-400">
                  #{voiceChannelName}
                </span>
              )}
            </div>
            <div className="space-y-1">
              {listeners.map((l) => (
                <div
                  key={l.id}
                  className="flex items-center justify-between gap-3 rounded-xl px-2 py-2 text-sm text-zinc-200"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {l.avatarUrl ? (
                      <img
                        src={l.avatarUrl}
                        alt={l.username}
                        referrerPolicy="no-referrer"
                        className="h-7 w-7 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-xs font-semibold text-white">
                        {l.username.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <span className="truncate font-medium">{l.username}</span>
                  </div>
                  {l.deafened && (
                    <span title="Deafened" className="shrink-0 text-zinc-500">
                      <VolumeX className="h-4 w-4" />
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1">
          {botGuilds.length === 0 ? (
            <p className="px-2 py-3 text-sm text-zinc-400">
              {canInviteToServers
                ? "No mutual servers yet. Invite Cadence below."
                : "No mutual servers yet. Ask the bot owner to invite Cadence."}
            </p>
          ) : (
            botGuilds.map((guild) => {
              const selected = guild.id === selectedGuildId;
              return (
                <button
                  key={guild.id}
                  type="button"
                  onClick={() => {
                    onSelectGuild(guild.id);
                    setOpenMenu(null);
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${
                    selected ? "bg-white/12 text-white" : "text-zinc-200 hover:bg-white/[0.08]"
                  }`}
                >
                  {guild.iconUrl ? (
                    <img
                      src={guild.iconUrl}
                      alt={guild.name}
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-xs font-semibold text-white">
                      {guild.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{guild.name}</p>
                    <p className="text-xs text-zinc-400">
                      {guild.inVoice
                        ? "You are in voice"
                        : guild.hasActivePlayer
                          ? "Playing now"
                          : "Idle"}
                    </p>
                  </div>
                  {guild.inVoice || guild.hasActivePlayer ? (
                    <Volume2
                      className={`h-4 w-4 shrink-0 ${
                        guild.inVoice ? "text-emerald-400" : "text-white"
                      }`}
                    />
                  ) : selected ? (
                    <Check className="h-4 w-4 shrink-0 text-white" />
                  ) : null}
                </button>
              );
            })
          )}
        </div>

        {invitableGuilds.length > 0 && (
          <div className="mt-3 border-t border-white/10 pt-3">
            <p className="mb-1.5 px-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Invite Cadence
            </p>
            <div className="space-y-1">
              {invitableGuilds.slice(0, 5).map((guild) => (
                <a
                  key={guild.id}
                  href={buildInviteLink(guild.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-zinc-200 transition hover:bg-white/10 hover:text-white"
                >
                  <PlusCircle className="h-4 w-4 shrink-0 text-zinc-400" />
                  <span className="flex-1 truncate">{guild.name}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-60" />
                </a>
              ))}
            </div>
          </div>
        )}
      </MobilePopupSheet>

      <MobilePopupSheet
        open={openMenu === "user" && isMobile}
        onClose={() => setOpenMenu(null)}
        title={user.globalName || user.username}
        subtitle={`@${user.username}`}
      >
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onOpenHistory();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-medium text-zinc-100 transition hover:bg-white/10"
          >
            <History className="h-5 w-5 text-zinc-400" />
            History
          </button>
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onOpenWrapped();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-medium text-zinc-100 transition hover:bg-white/10"
          >
            <BarChart3 className="h-5 w-5 text-zinc-400" />
            Wrapped
          </button>
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onOpenSettings();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-medium text-zinc-100 transition hover:bg-white/10"
          >
            <Settings className="h-5 w-5 text-zinc-400" />
            Settings
          </button>
          {showKeyboardShortcuts && (
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onOpenShortcuts();
              }}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-medium text-zinc-100 transition hover:bg-white/10"
            >
              <Keyboard className="h-5 w-5 text-zinc-400" />
              <span>Keyboard shortcuts</span>
              <span className="ml-auto font-mono text-xs text-zinc-500">?</span>
            </button>
          )}
          <div className="my-1.5 border-t border-white/10" />
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onLogout();
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-medium text-zinc-100 transition hover:bg-white/10"
          >
            <LogOut className="h-5 w-5 text-zinc-400" />
            Sign out
          </button>
        </div>
      </MobilePopupSheet>
    </>
  );
}
