import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  History,
  Bookmark,
  ChevronRight,
  Clock3,
  GitMerge,
  RefreshCw,
  Settings,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import type {
  ActiveTab,
  FastMaxResults,
  FastStrictness,
  NavigationEntry,
  PageCountsState,
  ParsedSummary,
  RecentSearch,
  SearchMode,
  UserStateShape,
} from "../types";
import Bookmarks from "./Bookmarks";
import Combined from "./Combined";
import Update from "./Update";
import SyncSettings from "./SyncSettings";
import PrivacySettings from "./PrivacySettings";
import SettingsHome from "./SettingsHome";
import LocalSourceSettings from "./LocalSourceSettings";
import SavedHistory from "./SavedHistory";
import SavedBookmarks from "./SavedBookmarks";
import RecentSearches from "./RecentSearches";
import { SavedLinksView, useSavedLinks } from "./SavedLinks";
import SearchComposer from "./SearchComposer";
import BookmarkFolderPicker from "./BookmarkFolderPicker";
import SearchThought from "./SearchThought";
import SourceCard from "./SourceCard";
import LocalSearchResults from "./LocalSearchResults";
import { useLocalAnnotations } from "../hooks/useLocalAnnotations";
import RatePromptBanner from "./RatePromptBanner";
import SearchModeToggle from "./SearchModeToggle";
import FastModeSettings from "./FastModeSettings";
import { useUserContext } from "../context/userContext";
import { truncateUrl, truncateUrlsInText } from "../services/displayText";
import {
  CONTACT_URL,
  PRIVACY_POLICY_URL,
  TERMS_URL,
} from "../services/privacy";
import {
  LEGACY_UPDATE_VERSIONS,
  LOCAL_SOURCES_NEW_KEY,
  UPDATE_PREVIOUS_VERSION_KEY,
  UPDATE_VERSION_KEY,
} from "../services/updateVersion";
import {
  claimRatePrompt,
  STORE_REVIEW_URL,
  permanentlyDismissRatePrompt,
} from "../services/ratePrompt";
import { getSyncPageCounts } from "../services/syncApi";
import {
  buildPageSyncCoverage,
  readLocalPageCounts,
} from "../services/pageCounts";
import { toUserFacingError } from "../services/userFacingError";
import { persistFastModePreferences } from "../services/fastMode";

const EMPTY_PAGE_COUNTS: PageCountsState = {
  status: "idle",
  local: { history: 0, bookmarks: 0 },
  remote: { history: 0, bookmarks: 0 },
  matches: false,
};
const COVERAGE_RECHECK_ATTEMPTS = 8;
const COVERAGE_RECHECK_DELAY_MS = 750;

const wait = (delayMs: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, delayMs));

const WELCOME_LINES = [
  "Hi, what would you like to rediscover today?",
  "Let’s find what you saw before.",
  "Forgot where you found it? Just ask.",
  "Your history remembers. What are we looking for?",
  "Bookmarks saved it. SurfMind can bring it back.",
  "A past page is only one question away.",
  "Somewhere in your history, this is waiting.",
  "You've seen it before. Let's go find it.",
  "One search away from that page you lost.",
  "Ask, and your browsing does the rest.",
  "That tab you closed too soon? Still here.",
  "What did you read that you can't quite place?",
];

type SettingsView =
  "home" | "sync" | "fast" | "history" | "bookmarks" | "local" | "privacy";

const capitalize = (value: string): string =>
  value.charAt(0).toUpperCase() + value.slice(1);

interface PopupProps {
  prop: { host: string };
}

const Popup = (props: PopupProps) => {
  const { host } = props.prop;
  const {
    state,
    setState,
    initializePopup,
    searchStream,
    refreshAfterPairing,
  } = useUserContext();
  const {
    activeTab,
    query,
    head,
    parsed,
    loading,
    disable,
    noti,
    docs,
    userId,
    updateFlag,
    updateNotice,
    updateReady,
    updateVersion,
    syncing,
    step,
    thoughts = [],
    finalReceived,
    selectedBookmarkFolder,
    searchMode,
    fastStrictness,
    fastMaxResults,
    resultMode,
    resultFastStrictness,
    fastNoMatch,
    searchNotice,
    searchStartedAt,
  } = state;
  const [elapsedSearchMs, setElapsedSearchMs] = useState<number | null>(null);
  useEffect(() => {
    setElapsedSearchMs(null);
    if (!finalReceived || loading || syncing || searchStartedAt == null) return;
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        setElapsedSearchMs(performance.now() - searchStartedAt);
      });
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, [finalReceived, loading, syncing, searchStartedAt]);
  useEffect(() => {
    initializePopup(host);
  }, [host, initializePopup]);

  useEffect(() => {
    if (!head) {
      setState({ parsed: { summary: "", url: null } });
      return;
    }
    const extracted = extractUrlFromHead(head);
    setState({ parsed: extracted });
  }, [head, setState]);

  const handleShowUpdate = async () => {
    await chrome.storage.local.set({
      [UPDATE_VERSION_KEY]: updateVersion,
      ...(state.localSourcesNew ? { [LOCAL_SOURCES_NEW_KEY]: true } : {}),
    });
    await chrome.storage.local.remove([
      UPDATE_PREVIOUS_VERSION_KEY,
      ...LEGACY_UPDATE_VERSIONS.map(({ key }) => key),
    ]);
    setState({ updateFlag: true, updateNotice: null });
  };

  const extractUrlFromHead = (head: string): ParsedSummary => {
    if (!head || !head.includes("URL:"))
      return { summary: head || "", url: null };
    const [summary, urlRaw] = head.split("URL:");
    const url = urlRaw.trim();
    return { summary: summary.trim(), url };
  };

  const handleSearch = async () => {
    await searchStream({
      host,
      query,
      userId,
      flag: "history",
      mode: searchMode,
      fastStrictness,
      maxResults: fastMaxResults,
    });
  };

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [lastSearchTab, setLastSearchTab] = useState<ActiveTab>("history");
  const [showRecentPage, setShowRecentPage] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const saved = useSavedLinks(host, userId, showSaved);
  const [settingsView, setSettingsView] = useState<SettingsView>("home");
  const [showRatePrompt, setShowRatePrompt] = useState(false);
  const [manualSync, setManualSync] = useState({
    status: "idle",
    message: "",
  });
  const [pageCounts, setPageCounts] = useState(EMPTY_PAGE_COUNTS);
  const [welcomeLine] = useState(
    () => WELCOME_LINES[Math.floor(Math.random() * WELCOME_LINES.length)]
  );

  const handleTabChange = (
    tab: ActiveTab,
    statePatch: Partial<UserStateShape> = {}
  ) => {
    setShowRatePrompt(false);
    setShowRecentPage(false);
    setSettingsView("home");
    if (tab !== "settings") setLastSearchTab(tab);
    setState({
      activeTab: tab,
      docs: [],
      head: "",
      parsed: { summary: "", url: null },
      noti: "",
      query: "",
      loading: false,
      step: null,
      thoughts: [],
      finalReceived: false,
      resultMode: null,
      resultFastStrictness: null,
      fastNoMatch: false,
      searchNotice: null,
      searchDurationMs: null,
      searchStartedAt: null,
      ...statePatch,
    });
  };

  const handleSearchModeChange = async (mode: SearchMode) => {
    setState({ searchMode: mode });
    try {
      await persistFastModePreferences({ searchMode: mode });
    } catch {
      // Keep the in-session choice usable if extension storage is unavailable.
    }
  };

  const handleFastStrictnessChange = async (strictness: FastStrictness) => {
    setState({ fastStrictness: strictness });
    try {
      await persistFastModePreferences({ fastStrictness: strictness });
    } catch {
      // Keep the in-session choice usable if extension storage is unavailable.
    }
  };

  const handleFastMaxResultsChange = async (maxResults: FastMaxResults) => {
    setState({ fastMaxResults: maxResults });
    try {
      await persistFastModePreferences({ fastMaxResults: maxResults });
    } catch {
      // Keep the in-session choice usable if extension storage is unavailable.
    }
  };

  const handleOpenLocalSources = () => {
    setSettingsView("local");
    if (state.localSourcesNew) {
      setState({ localSourcesNew: false });
      void chrome.storage.local.remove(LOCAL_SOURCES_NEW_KEY);
    }
  };

  const handleOpenSettingsFromUpdate = async (page: "sync" | "local") => {
    await handleShowUpdate();
    handleTabChange("settings");
    if (page === "local") handleOpenLocalSources();
    else setSettingsView("sync");
  };

  const handleSearchInBookmarkFolder = (folder: string) => {
    setDropdownOpen(false);
    handleTabChange("bookmark", { selectedBookmarkFolder: folder });
  };

  const handleSettingsToggle = () => {
    setDropdownOpen(false);
    setSettingsView("home");
    handleTabChange(activeTab === "settings" ? lastSearchTab : "settings");
  };

  useEffect(() => {
    if (!manualSync.message || manualSync.status === "syncing") {
      return undefined;
    }
    const timeoutId = setTimeout(() => {
      setManualSync({ status: "idle", message: "" });
    }, 6000);
    return () => clearTimeout(timeoutId);
  }, [manualSync.message, manualSync.status]);

  const refreshPageCounts =
    useCallback(async (): Promise<PageCountsState | null> => {
      if (!host || !userId) return null;

      setPageCounts((current) => ({ ...current, status: "checking" }));
      try {
        const [local, remote] = await Promise.all([
          readLocalPageCounts(),
          getSyncPageCounts(host, userId),
        ]);
        const coverage = buildPageSyncCoverage(local, remote);
        const nextCounts: PageCountsState = {
          status: "ready",
          local,
          remote,
          coverage,
          matches: coverage.matches,
        };
        setPageCounts(nextCounts);
        return nextCounts;
      } catch (error) {
        setPageCounts((current) => ({
          ...current,
          status: "error",
          error:
            (error instanceof Error && error.message) ||
            "Could not compare synced data",
        }));
        return null;
      }
    }, [host, userId]);

  useEffect(() => {
    refreshPageCounts();
  }, [refreshPageCounts]);

  const refreshPageCountsAfterSync = useCallback(async () => {
    let latestCounts: PageCountsState | null = null;

    for (let attempt = 0; attempt < COVERAGE_RECHECK_ATTEMPTS; attempt += 1) {
      latestCounts = await refreshPageCounts();
      const waitingForCountUpdate = [
        latestCounts?.coverage?.history?.key,
        latestCounts?.coverage?.bookmarks?.key,
      ].some(
        (key) => key !== undefined && ["dirty", "new-local"].includes(key)
      );
      if (!latestCounts || latestCounts.matches || !waitingForCountUpdate) {
        break;
      }
      if (attempt < COVERAGE_RECHECK_ATTEMPTS - 1) {
        await wait(COVERAGE_RECHECK_DELAY_MS);
      }
    }

    return latestCounts;
  }, [refreshPageCounts]);

  const handleManualSync = async () => {
    if (manualSync.status === "syncing") return;
    setManualSync({ status: "syncing", message: "Syncing all saved data…" });

    try {
      const result = await chrome.runtime.sendMessage({
        action: "syncAllData",
        host,
      });
      if (!result?.success) {
        throw new Error(
          toUserFacingError(
            result?.error,
            "SurfMind couldn’t sync your saved data. Please try again."
          )
        );
      }

      setManualSync({
        status: "syncing",
        message: "Sync complete. Updating coverage…",
      });
      const refreshedCounts = await refreshPageCountsAfterSync();
      setManualSync({
        status: "success",
        message: refreshedCounts?.matches
          ? "Sync complete. History and bookmarks are up to date."
          : "Sync complete. Coverage was refreshed.",
      });
    } catch (error) {
      setManualSync({
        status: "error",
        message: toUserFacingError(
          error,
          "SurfMind couldn’t sync your saved data. Please try again."
        ),
      });
    }
  };

  const syncAction = pageCounts.coverage?.action || null;
  const syncAvailable = Boolean(
    pageCounts.status === "ready" && pageCounts.coverage?.canSync
  );
  const allLocalPagesSynced = Boolean(
    pageCounts.status === "ready" && !syncAvailable
  );
  const refreshOnly = syncAction === "refresh";
  const checkingPageCounts = ["idle", "checking"].includes(pageCounts.status);

  const handleClearSearch = () => {
    setShowRatePrompt(false);
    setShowRecentPage(false);
    setState({
      docs: [],
      head: "",
      parsed: { summary: "", url: null },
      noti: "",
      query: "",
      loading: false,
      disable: false,
      syncing: false,
      step: null,
      thoughts: [],
      finalReceived: false,
      selectedBookmarkFolder: null,
      resultMode: null,
      resultFastStrictness: null,
      fastNoMatch: false,
      searchNotice: null,
      searchDurationMs: null,
      searchStartedAt: null,
    });
  };

  const handleHistoryCleared = (navigationData: NavigationEntry[]) => {
    setState({ data: { navigationData } });
  };

  const handleAllDataCleared = (nextUserId: string) => {
    setShowRatePrompt(false);
    setShowRecentPage(false);
    setState({
      activeTab: "history",
      query: "",
      head: "",
      parsed: { summary: "", url: null },
      loading: false,
      disable: false,
      noti: "",
      data: { navigationData: [] },
      docs: [],
      userId: nextUserId,
      updateFlag: true,
      updateNotice: null,
      localSourcesNew: false,
      updateReady: true,
      syncing: false,
      step: null,
      thoughts: [],
      finalReceived: false,
      resultMode: null,
      resultFastStrictness: null,
      fastNoMatch: false,
      searchNotice: null,
      searchDurationMs: null,
      searchStartedAt: null,
    });
  };

  const tabLabel: Record<string, string> = {
    history: "History",
    bookmark: "Bookmarks",
    combined: "Combined",
  };
  const tabColor: Record<string, string> = {
    history: "primary",
    bookmark: "danger",
    combined: "success",
  };

  // For combined view, split docs by source type
  const historyDocs = docs.filter(
    (doc) => (doc.metadata?.type || doc.type) === "history"
  );
  const bookmarkDocs = docs.filter(
    (doc) => (doc.metadata?.type || doc.type) === "bookmark"
  );
  const isCombined = activeTab === "combined";
  const annotations = useLocalAnnotations(
    docs,
    activeTab !== "settings" && finalReceived
  );
  const [hasLocalMatches, setHasLocalMatches] = useState(false);
  const emptyScopeMessage = {
    history: "Nothing in your history",
    bookmark: "Nothing in your bookmarks",
    combined: "Nothing in your history or bookmarks",
    settings: "",
  }[activeTab];
  const hasSearchActivity = Boolean(
    loading || syncing || step || finalReceived || head || docs.length
  );
  const hasCompletedAnswer = Boolean(
    finalReceived && resultMode !== "fast" && (parsed.summary || parsed.url)
  );
  const hasCompletedSearch = Boolean(
    hasCompletedAnswer ||
    (finalReceived && resultMode === "fast" && (docs.length > 0 || fastNoMatch))
  );
  const hasEmptyHistoryAnswer = Boolean(
    activeTab === "history" &&
    /\bno history data found\b/i.test(parsed.summary || "")
  );
  const hasNoDataAnswer = Boolean(
    /\bno\s+(?:(?:relevant|history|bookmark)\s+)?data\s+found\b/i.test(
      parsed.summary || ""
    )
  );
  const showRecentSearches = Boolean(
    activeTab !== "settings" && !hasSearchActivity
  );
  const showRecentSearchLink = Boolean(
    activeTab !== "settings" && hasCompletedSearch
  );

  const rerunCurrentSearch = async ({
    mode,
    strictness = fastStrictness,
    maxResults = fastMaxResults,
  }: {
    mode: SearchMode;
    strictness?: FastStrictness;
    maxResults?: FastMaxResults;
  }) => {
    if (activeTab === "settings") return;
    await searchStream({
      host,
      query,
      userId,
      flag: activeTab,
      folder: activeTab === "bookmark" ? selectedBookmarkFolder : null,
      mode,
      fastStrictness: strictness,
      maxResults,
    });
  };

  const handleRerunRecentSearch = async (search: RecentSearch) => {
    setShowRecentPage(false);
    handleTabChange(search.flag, {
      query: search.query,
      selectedBookmarkFolder: search.flag === "bookmark" ? search.folder : null,
    });
    await searchStream({
      host,
      query: search.query,
      userId,
      flag: search.flag,
      folder: search.folder,
      mode: search.searchMode,
      fastStrictness: search.fastStrictness,
      maxResults: search.fastMaxResults,
    });
  };

  const handleSourceOpen = async () => {
    try {
      if (await claimRatePrompt()) setShowRatePrompt(true);
    } catch {
      // Opening a matched source should still work if prompt storage fails.
    }
  };

  const handleRateNow = async () => {
    setShowRatePrompt(false);
    if (STORE_REVIEW_URL) chrome.tabs.create({ url: STORE_REVIEW_URL });
    try {
      await permanentlyDismissRatePrompt();
    } catch {
      // The Web Store action should not be blocked by a storage failure.
    }
  };

  const handleRateDismiss = async () => {
    setShowRatePrompt(false);
    try {
      await permanentlyDismissRatePrompt();
    } catch {
      // The banner remains dismissible if storage is temporarily unavailable.
    }
  };

  if (!updateReady) {
    return (
      <main className="update-loading" aria-label="Loading SurfMind">
        <Sparkles size={22} aria-hidden="true" />
      </main>
    );
  }

  if (updateNotice === "major") {
    return (
      <Update
        severity="major"
        version={updateVersion}
        handleShowUpdate={handleShowUpdate}
        handleOpenSettings={handleOpenSettingsFromUpdate}
      />
    );
  }

  return (
    <main
      className={`container-fluid side-panel-shell ${
        hasSearchActivity ? "has-search-activity" : "is-search-empty"
      } ${showRecentPage ? "is-recent-page" : ""}`}
    >
      {/* ── Header ── */}
      <div className="panel-nav d-flex align-items-center mb-3">
        <div className="flex-grow-1">
          {showSaved || showRecentPage ? (
            <button
              type="button"
              className="panel-back-button"
              onClick={() => {
                if (showSaved) setShowSaved(false);
                else setShowRecentPage(false);
              }}
              aria-label={
                showSaved ? "Back from saved links" : "Back to answer"
              }
            >
              <ArrowLeft size={17} aria-hidden="true" />
              Back
            </button>
          ) : activeTab === "settings" ? (
            <button
              type="button"
              className="panel-back-button"
              onClick={
                settingsView === "home"
                  ? handleSettingsToggle
                  : () => setSettingsView("home")
              }
              aria-label={
                settingsView === "home" ? "Back to search" : "Back to settings"
              }
            >
              <ArrowLeft size={17} aria-hidden="true" />
              Back
            </button>
          ) : (
            <span className="panel-brand">
              {hasSearchActivity ? "SurfMind" : "SM"}
            </span>
          )}
          {syncing ? (
            <span className="badge bg-info text-dark ms-2 syncing-badge">
              Syncing
            </span>
          ) : null}
        </div>

        <div className="panel-nav-actions">
          {!showSaved ? (
            <button
              type="button"
              className="settings-button position-relative"
              onClick={() => setShowSaved(true)}
              aria-label="Open saved links"
              title="Saved links"
            >
              <Star size={17} aria-hidden="true" />
              {!updateFlag && updateVersion === "1.110.0" ? (
                <span className="saved-new-badge">NEW</span>
              ) : null}
            </button>
          ) : null}
          <button
            type="button"
            className={`manual-sync-button ${manualSync.status === "syncing" ? "is-syncing" : ""} ${allLocalPagesSynced ? "is-synced" : ""}`}
            onClick={handleManualSync}
            disabled={
              manualSync.status === "syncing" ||
              !syncAvailable ||
              checkingPageCounts
            }
            aria-label={
              refreshOnly
                ? "Refresh synced history and bookmarks"
                : "Sync all history and bookmarks"
            }
            title={
              allLocalPagesSynced
                ? "History and bookmarks are up to date"
                : checkingPageCounts
                  ? "Checking sync status"
                  : refreshOnly
                    ? "Refresh the most recent saved history and bookmarks"
                    : "Sync all saved history and bookmarks"
            }
          >
            <RefreshCw size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`settings-button position-relative ${activeTab === "settings" ? "is-active" : ""}`}
            onClick={() => {
              setShowSaved(false);
              handleSettingsToggle();
            }}
            aria-label={
              activeTab === "settings" ? "Return to search" : "Open settings"
            }
            title={activeTab === "settings" ? "Return to search" : "Settings"}
          >
            <Settings size={18} aria-hidden="true" />
            {state.localSourcesNew && activeTab !== "settings" ? (
              <span className="saved-new-badge">NEW</span>
            ) : null}
          </button>
        </div>
      </div>

      {updateNotice === "minor" ? (
        <Update
          severity="minor"
          version={updateVersion}
          handleShowUpdate={handleShowUpdate}
        />
      ) : null}

      {manualSync.message ? (
        <div
          className={`manual-sync-notice is-${manualSync.status}`}
          role="status"
          aria-live="polite"
        >
          {manualSync.message}
        </div>
      ) : null}

      {saved.status &&
      (showSaved || (hasSearchActivity && activeTab !== "settings")) ? (
        <p role="status" className="small text-muted">
          {saved.status}
        </p>
      ) : null}

      {showSaved ? (
        <SavedLinksView saved={saved} />
      ) : showRecentPage ? (
        <div className="recent-searches-page">
          <RecentSearches
            host={host}
            browserUuid={userId}
            onRerun={handleRerunRecentSearch}
            renderSave={saved.renderSave}
          />
        </div>
      ) : (
        <>
          {activeTab !== "settings" && !hasSearchActivity ? (
            <section
              className="search-welcome"
              aria-labelledby="surfmind-welcome"
            >
              <div className="search-welcome-icon" aria-hidden="true">
                <Sparkles size={26} />
              </div>
              <h1 id="surfmind-welcome">SurfMind</h1>
              <p className="search-welcome-tagline">
                Smarter browsing starts here.
              </p>
              <div className="search-welcome-divider" aria-hidden="true">
                <span />
              </div>
              <p className="search-welcome-line">{welcomeLine}</p>
            </section>
          ) : null}

          {/* ── Views ── */}
          {activeTab === "history" && (
            <div className="search-controls">
              <SearchComposer
                id="history-search"
                value={query}
                onChange={(value) => setState({ query: value })}
                onSubmit={handleSearch}
                placeholder="Ask SurfMind about your history…"
                mode="history"
                disabled={disable}
                loading={loading}
              />
            </div>
          )}

          {activeTab === "bookmark" && (
            <div className="search-controls">
              <Bookmarks host={host} />
            </div>
          )}
          {activeTab === "combined" && (
            <div className="search-controls">
              <Combined host={host} />
            </div>
          )}
          {activeTab === "settings" && (
            <div className="settings-page">
              {settingsView === "home" ? (
                <SettingsHome
                  onOpenSync={() => setSettingsView("sync")}
                  onOpenHistory={() => setSettingsView("history")}
                  onOpenBookmarks={() => setSettingsView("bookmarks")}
                  onOpenLocalSources={handleOpenLocalSources}
                  localSourcesNew={state.localSourcesNew}
                  onOpenFastMode={() => setSettingsView("fast")}
                  onOpenPrivacy={() => setSettingsView("privacy")}
                  pageCounts={pageCounts}
                />
              ) : null}
              {settingsView === "sync" ? (
                <div className="settings-detail">
                  <SyncSettings
                    host={host}
                    browserUuid={userId}
                    onPairingChanged={(action) =>
                      refreshAfterPairing(host, action)
                    }
                  />
                </div>
              ) : null}
              {settingsView === "history" ? (
                <div className="settings-detail">
                  <SavedHistory />
                </div>
              ) : null}
              {settingsView === "fast" ? (
                <div className="settings-detail">
                  <FastModeSettings
                    strictness={fastStrictness}
                    maxResults={fastMaxResults}
                    onStrictnessChange={handleFastStrictnessChange}
                    onMaxResultsChange={handleFastMaxResultsChange}
                  />
                </div>
              ) : null}
              {settingsView === "bookmarks" ? (
                <div className="settings-detail">
                  <SavedBookmarks
                    onSearchFolder={handleSearchInBookmarkFolder}
                  />
                </div>
              ) : null}
              {settingsView === "local" ? (
                <div className="settings-detail">
                  <LocalSourceSettings />
                </div>
              ) : null}
              {settingsView === "privacy" ? (
                <div className="settings-detail">
                  <PrivacySettings
                    host={host}
                    browserUuid={userId}
                    onHistoryCleared={handleHistoryCleared}
                    onAllDataCleared={handleAllDataCleared}
                  />
                </div>
              ) : null}
            </div>
          )}

          {activeTab !== "settings" ? (
            <SearchModeToggle
              value={searchMode}
              onChange={handleSearchModeChange}
              disabled={disable}
            />
          ) : null}

          {activeTab !== "settings" ? (
            <div
              className={`search-mode-selector position-relative mt-3 ${activeTab === "bookmark" ? "has-folder-scope" : ""}`}
            >
              <div className="search-mode-actions">
                <div className="position-relative">
                  <button
                    type="button"
                    className={`btn btn-sm btn-outline-${tabColor[activeTab]} dropdown-toggle d-flex align-items-center gap-1`}
                    onClick={() => setDropdownOpen((open) => !open)}
                    aria-expanded={dropdownOpen}
                  >
                    {activeTab === "history" ? <History size={13} /> : null}
                    {activeTab === "bookmark" ? <Bookmark size={13} /> : null}
                    {activeTab === "combined" ? <GitMerge size={13} /> : null}
                    {tabLabel[activeTab]}
                  </button>
                  {dropdownOpen ? (
                    <>
                      <div
                        className="position-fixed top-0 start-0 w-100 h-100"
                        style={{ zIndex: 100 }}
                        onClick={() => setDropdownOpen(false)}
                      />
                      <ul className="dropdown-menu dropdown-menu-end show shadow search-mode-menu">
                        <li>
                          <button
                            type="button"
                            className="dropdown-item d-flex align-items-center gap-2"
                            onClick={() => {
                              handleTabChange("history");
                              setDropdownOpen(false);
                            }}
                          >
                            <History size={14} className="text-primary" />{" "}
                            History
                          </button>
                        </li>
                        <li>
                          <button
                            type="button"
                            className="dropdown-item d-flex align-items-center gap-2"
                            onClick={() => {
                              handleTabChange("bookmark");
                              setDropdownOpen(false);
                            }}
                          >
                            <Bookmark size={14} className="text-danger" />{" "}
                            Bookmarks
                          </button>
                        </li>
                        <li>
                          <button
                            type="button"
                            className="dropdown-item d-flex align-items-center gap-2"
                            onClick={() => {
                              handleTabChange("combined");
                              setDropdownOpen(false);
                            }}
                          >
                            <GitMerge size={14} className="text-success" />{" "}
                            Combined
                          </button>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
              </div>
              {activeTab === "bookmark" || hasSearchActivity ? (
                <div className="search-mode-right-actions">
                  {activeTab === "bookmark" ? (
                    <BookmarkFolderPicker
                      selectedFolder={selectedBookmarkFolder}
                      onSelect={(folder) =>
                        setState({ selectedBookmarkFolder: folder })
                      }
                      disabled={disable}
                    />
                  ) : null}
                  {hasSearchActivity ? (
                    <button
                      type="button"
                      className="search-clear-button"
                      onClick={handleClearSearch}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      Clear
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* ── Current streamed thought ── */}
          {activeTab !== "settings" && resultMode !== "fast" ? (
            <SearchThought
              message={noti}
              step={step}
              thoughts={thoughts}
              mode={activeTab}
              complete={hasCompletedSearch}
            />
          ) : null}

          {activeTab !== "settings" && resultMode === "fast" && noti ? (
            <div
              className="fast-search-status"
              role="status"
              aria-live="polite"
            >
              {noti}
            </div>
          ) : null}

          {showRatePrompt ? (
            <RatePromptBanner
              mode={activeTab}
              onRate={handleRateNow}
              onLater={() => setShowRatePrompt(false)}
              onDismiss={handleRateDismiss}
            />
          ) : null}

          {activeTab !== "settings" &&
          searchStartedAt != null &&
          state.submittedQuery ? (
            <LocalSearchResults
              onMatchesChange={setHasLocalMatches}
              key={searchStartedAt}
              query={state.submittedQuery}
              renderSave={saved.renderSave}
            />
          ) : null}

          {finalReceived && resultMode !== "fast" && searchNotice != null ? (
            <div
              className="alert alert-info small py-2 mt-2 mb-2"
              role="status"
            >
              {searchNotice}
            </div>
          ) : null}

          {/* ── Final answer card ── */}
          {finalReceived &&
            resultMode !== "fast" &&
            (parsed.summary || parsed.url) && (
              <div
                className="answer-card border rounded p-3 mt-2"
                style={{ backgroundColor: "#f8f9ff", borderColor: "#d0d8ff" }}
              >
                <p
                  className="text-muted mb-1"
                  style={{
                    fontSize: "11px",
                    fontWeight: 600,
                    letterSpacing: "0.5px",
                  }}
                >
                  ANSWER
                </p>
                <p
                  className="answer-text"
                  style={{ fontSize: "13px", margin: "0 0 6px 0" }}
                >
                  {hasLocalMatches &&
                  docs.length === 0 &&
                  (hasNoDataAnswer ||
                    parsed.summary === "No results found for this query.")
                    ? emptyScopeMessage
                    : hasEmptyHistoryAnswer
                      ? "SurfMind hasn’t saved any searchable visits yet."
                      : truncateUrlsInText(parsed.summary)}
                </p>
                {hasEmptyHistoryAnswer ? (
                  <p className="answer-context mb-0">
                    Your existing Chrome history isn’t imported automatically.
                    SurfMind builds its own searchable history from pages you
                    visit after installing it.
                  </p>
                ) : null}
                {hasNoDataAnswer ? (
                  <div className="answer-sync-tip">
                    <span>
                      Check Sync Coverage in Settings to make sure your data is
                      synced.
                    </span>
                    <div className="answer-sync-tip-actions">
                      <button
                        type="button"
                        onClick={() => handleTabChange("settings")}
                      >
                        Open Settings
                      </button>
                    </div>
                  </div>
                ) : null}
                {parsed.url && (
                  <a
                    href={parsed.url}
                    onClick={(e) => {
                      e.preventDefault();
                      if (parsed.url) chrome.tabs.create({ url: parsed.url });
                    }}
                    className="answer-url"
                    style={{ fontSize: "12px" }}
                  >
                    {truncateUrl(parsed.url)}
                  </a>
                )}
              </div>
            )}

          {finalReceived && resultMode === "fast" && fastNoMatch ? (
            <section
              className="fast-no-match"
              aria-labelledby="fast-no-match-title"
            >
              <div className="fast-no-match-icon" aria-hidden="true">
                <Sparkles size={18} />
              </div>
              <h2 id="fast-no-match-title">
                {hasLocalMatches
                  ? emptyScopeMessage
                  : "No confident match found"}
              </h2>
              <p>
                {hasLocalMatches
                  ? "Your matches on this browser are shown above."
                  : "Try rephrasing your search, or use a wider search option."}
              </p>
              <div className="fast-no-match-actions">
                <button
                  type="button"
                  className="fast-action-primary"
                  onClick={() => rerunCurrentSearch({ mode: "standard" })}
                >
                  Try Standard
                </button>
                {resultFastStrictness !== "broad" ? (
                  <button
                    type="button"
                    className="fast-action-secondary"
                    onClick={() =>
                      rerunCurrentSearch({ mode: "fast", strictness: "broad" })
                    }
                  >
                    Use Broad
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* ── Matched sources ── */}
          <div className="mt-2">
            {/* Combined view: split by source type */}
            {isCombined && docs.length > 0 && (
              <div>
                {historyDocs.length > 0 && (
                  <div className="mt-2">
                    <p
                      className="text-muted mb-1"
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        letterSpacing: "0.5px",
                      }}
                    >
                      FROM HISTORY
                    </p>
                    {historyDocs.map((doc, i) => (
                      <SourceCard
                        key={i}
                        doc={doc}
                        showDate={true}
                        annotations={annotations}
                        onOpen={handleSourceOpen}
                        renderSave={(doc) =>
                          saved.renderSave(doc, query, activeTab)
                        }
                      />
                    ))}
                  </div>
                )}
                {bookmarkDocs.length > 0 && (
                  <div className="mt-2">
                    <p
                      className="text-muted mb-1"
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        letterSpacing: "0.5px",
                      }}
                    >
                      FROM BOOKMARKS
                    </p>
                    {bookmarkDocs.map((doc, i) => (
                      <SourceCard
                        key={i}
                        doc={doc}
                        showDate={false}
                        annotations={annotations}
                        onOpen={handleSourceOpen}
                        renderSave={(doc) =>
                          saved.renderSave(doc, query, activeTab)
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* History / Bookmark view: flat list */}
            {!isCombined && docs.length > 0 && (
              <div>
                <p
                  className="fst-italic text-muted mb-1"
                  style={{ fontSize: "13px" }}
                >
                  {resultMode === "fast" ? "Close matches" : "Matched Sources"}
                </p>
                {docs.map((doc, i) => (
                  <SourceCard
                    key={i}
                    doc={doc}
                    showDate={activeTab === "history"}
                    annotations={annotations}
                    onOpen={handleSourceOpen}
                    renderSave={(doc) =>
                      saved.renderSave(doc, query, activeTab)
                    }
                  />
                ))}
              </div>
            )}
          </div>

          {finalReceived && resultMode === "fast" && docs.length > 0 ? (
            <section
              className="fast-results-footer"
              aria-label="Fast search details"
            >
              <p>
                Showing close matches (
                {capitalize(resultFastStrictness || fastStrictness)})
                <span aria-hidden="true"> · </span>
                <button
                  type="button"
                  onClick={() => {
                    handleTabChange("settings");
                    setSettingsView("fast");
                  }}
                >
                  Change in Settings
                </button>
              </p>
              {docs.length < 3 ? (
                <small>
                  Not what you wanted? Try Broad, or use Standard for an answer.
                </small>
              ) : null}
            </section>
          ) : null}

          {finalReceived && elapsedSearchMs != null && resultMode != null ? (
            <p className="text-muted mt-2 mb-1" style={{ fontSize: "11px" }}>
              Found in {(elapsedSearchMs / 1000).toFixed(1)}s
            </p>
          ) : null}

          {showRecentSearches ? (
            <RecentSearches
              host={host}
              browserUuid={userId}
              onRerun={handleRerunRecentSearch}
              renderSave={saved.renderSave}
            />
          ) : null}

          {showRecentSearchLink ? (
            <button
              type="button"
              className="recent-searches-link"
              onClick={() => setShowRecentPage(true)}
            >
              <Clock3 size={15} aria-hidden="true" />
              <span>Recent Searches</span>
              <ChevronRight
                size={15}
                className="recent-searches-link-arrow"
                aria-hidden="true"
              />
            </button>
          ) : null}
        </>
      )}

      <footer className="app-footer" aria-label="SurfMind links">
        <a href={PRIVACY_POLICY_URL} target="_blank" rel="noreferrer">
          Privacy
        </a>
        <span aria-hidden="true">·</span>
        <a href={TERMS_URL} target="_blank" rel="noreferrer">
          Terms
        </a>
        <span aria-hidden="true">·</span>
        <a href={CONTACT_URL} target="_blank" rel="noreferrer">
          Contact
        </a>
      </footer>
    </main>
  );
};

export default Popup;
