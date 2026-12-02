import { useEffect, useState } from "react";
import {
  Bookmark,
  ChevronDown,
  Clock3,
  GitMerge,
  Globe2,
  History,
  RotateCcw,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { RecentSearch } from "../types";
import { fetchRecentSearches } from "../services/recentSearches";
import {
  formatRelativeTime,
  truncateUrlsInText,
} from "../services/displayText";
import SourceCard from "./SourceCard";
import { Pin, PinOff, Trash2 } from "lucide-react";
import ConfirmationDialog from "./ConfirmationDialog";
import {
  clearRecentSearches,
  SavedLinksLimitError,
  setRecentSearchPinned,
} from "../services/savedLinks";
import type { ReactNode } from "react";
import type { SearchDoc } from "../types";

const MODE_LABELS: Record<string, string> = {
  history: "History",
  bookmark: "Bookmarks",
  bookmarks: "Bookmarks",
  combined: "Combined",
};

const MODE_ICONS: Record<string, LucideIcon> = {
  history: History,
  bookmark: Bookmark,
  bookmarks: Bookmark,
  combined: GitMerge,
};

const getMode = (mode: string): string =>
  mode === "bookmarks" ? "bookmark" : mode;

const getSourceDetails = (
  source?: Record<string, any>
): { url: string; label: string } => {
  const metadata = source?.metadata || {};
  const url = metadata.source || source?.url || source?.source || "";
  let domain = metadata.domain || source?.domain || "";
  if (!domain && url) {
    try {
      domain = new URL(url).hostname.replace(/^www\./, "");
    } catch (error) {
      domain = "";
    }
  }
  return {
    url,
    label: domain || metadata.title || source?.title || "Saved source",
  };
};

interface RecentSearchesProps {
  host: string;
  browserUuid: string;
  onRerun?: (search: RecentSearch) => void;
  renderSave?: (doc: SearchDoc, query: string, sourceType: string) => ReactNode;
}

const RecentSearches = ({
  host,
  browserUuid,
  onRerun,
  renderSave,
}: RecentSearchesProps) => {
  const [searches, setSearches] = useState<RecentSearch[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [keepPinned, setKeepPinned] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!host || !browserUuid) return undefined;

    const controller = new AbortController();
    const loadSearches = async () => {
      setLoading(true);
      try {
        const nextSearches = await fetchRecentSearches(host, browserUuid, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setSearches(nextSearches);
      } catch {
        if (!controller.signal.aborted)
          setMessage("Couldn’t load recent searches.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    loadSearches();

    return () => controller.abort();
  }, [browserUuid, host, revision]);

  const mutate = async (
    operation: () => Promise<unknown>,
    onSuccess?: () => void
  ) => {
    if (busy || loading) return;
    setBusy(true);
    setMessage("");
    try {
      await operation();
      onSuccess?.();
      setRevision((value) => value + 1);
    } catch (error) {
      setMessage(
        error instanceof SavedLinksLimitError
          ? `You’ve pinned ${error.count} of ${error.limit} searches. Unpin one to pin another.`
          : "Couldn’t update recent searches. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="recent-searches mt-4" aria-labelledby="recent-title">
      <div className="d-flex align-items-center gap-2 mb-2">
        <Clock3 size={14} className="text-muted" aria-hidden="true" />
        <h2 id="recent-title" className="h6 mb-0">
          Recent Searches
        </h2>
        {searches.length ? (
          <button
            type="button"
            className="settings-button ms-auto"
            aria-label="Clear recent searches"
            title="Clear recent searches"
            disabled={busy || loading}
            onClick={() => {
              setKeepPinned(true);
              setConfirmClear(true);
            }}
          >
            <Trash2 size={17} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {message ? (
        <p className="small text-muted" role="status">
          {message}
        </p>
      ) : null}
      {confirmClear ? (
        <ConfirmationDialog
          title="Clear recent searches?"
          description={
            <p>Removes saved search entries and their stored results.</p>
          }
          busy={busy}
          confirmLabel="Clear recent searches"
          busyLabel="Clearing…"
          onCancel={() => setConfirmClear(false)}
          onConfirm={() =>
            mutate(
              () => clearRecentSearches(host, browserUuid, keepPinned),
              () => {
                setConfirmClear(false);
                setExpandedId(null);
              }
            )
          }
        >
          <label className="d-flex gap-2">
            <input
              type="checkbox"
              checked={keepPinned}
              onChange={(event) => setKeepPinned(event.target.checked)}
              disabled={busy}
            />
            Keep pinned searches
          </label>
          {message ? (
            <p role="status" className="small text-muted">
              {message}
            </p>
          ) : null}
        </ConfirmationDialog>
      ) : null}
      {loading ? (
        <p className="text-muted recent-searches-empty">Loading…</p>
      ) : null}
      {!loading && searches.length === 0 ? (
        <p className="text-muted recent-searches-empty">
          No recent searches yet.
        </p>
      ) : null}

      {searches.map((search, index) => {
        const expanded = expandedId === search.id;
        const panelId = `recent-search-${search.id}`;
        const mode = getMode(search.flag);
        const ModeIcon = MODE_ICONS[mode] || History;
        const relativeTime = formatRelativeTime(search.createdAt);
        return (
          <div key={search.id}>
            {search.pinned && index === 0 ? (
              <h3 className="small text-muted">Pinned</h3>
            ) : null}
            {!search.pinned && index > 0 && searches[index - 1].pinned ? (
              <h3 className="small text-muted mt-2">Recent</h3>
            ) : null}
            <article className={`recent-search-item mode-${mode}`}>
              <button
                type="button"
                className="recent-search-trigger"
                aria-expanded={expanded}
                aria-controls={panelId}
                onClick={() => setExpandedId(expanded ? null : search.id)}
              >
                <span className="recent-search-entry-icon" aria-hidden="true">
                  <ModeIcon size={13} />
                </span>
                <span className="recent-search-copy">
                  <span className="recent-search-query">{search.query}</span>
                  {relativeTime ? (
                    <span className="recent-search-time">{relativeTime}</span>
                  ) : null}
                </span>
                <span className="recent-search-tags">
                  <span className="recent-search-mode">
                    {MODE_LABELS[mode] || mode}
                  </span>
                  {search.searchMode === "fast" ? (
                    <span
                      className="recent-search-fast-tag"
                      aria-label="Fast search"
                      title="Fast search"
                    >
                      <Zap size={11} aria-hidden="true" />
                    </span>
                  ) : null}
                </span>
                <span
                  className="recent-search-chevron-button"
                  aria-hidden="true"
                >
                  <ChevronDown
                    size={14}
                    className={
                      expanded
                        ? "recent-search-chevron is-open"
                        : "recent-search-chevron"
                    }
                  />
                </span>
              </button>
              {expanded ? (
                <div className="recent-search-content" id={panelId}>
                  {search.searchMode === "fast" ? (
                    search.sources.length > 0 ? (
                      <div className="recent-fast-results">
                        {search.sources.map((source, index) => (
                          <SourceCard
                            key={`${source.id || source.url || "source"}-${index}`}
                            doc={source}
                            showDate={search.flag === "history"}
                            variant="recent"
                            renderSave={
                              renderSave
                                ? (doc) =>
                                    renderSave(doc, search.query, search.flag)
                                : undefined
                            }
                          />
                        ))}
                      </div>
                    ) : (
                      <p className="text-muted recent-searches-empty mb-0">
                        No stored results.
                      </p>
                    )
                  ) : search.answer ? (
                    <p className="recent-search-answer">
                      {truncateUrlsInText(search.answer)}
                    </p>
                  ) : null}
                  {search.searchMode !== "fast" && search.sources.length > 0 ? (
                    <div
                      className="recent-search-source-chips d-flex flex-wrap gap-2"
                      aria-label="Stored sources"
                    >
                      {search.sources.map((source, index) => {
                        const { url, label } = getSourceDetails(source);
                        return (
                          <span
                            className="d-inline-flex align-items-center gap-1"
                            key={`${source.id || url || "source"}-${index}`}
                          >
                            <button
                              type="button"
                              className="recent-search-source-chip"
                              onClick={() => {
                                if (url) chrome.tabs.create({ url });
                              }}
                              disabled={!url}
                              title={url}
                            >
                              <Globe2 size={11} aria-hidden="true" />
                              {label}
                            </button>
                            {renderSave?.(source, search.query, search.flag)}
                          </span>
                        );
                      })}
                    </div>
                  ) : search.searchMode !== "fast" ? (
                    <p className="text-muted recent-searches-empty mb-0">
                      No stored sources.
                    </p>
                  ) : null}
                  {onRerun ? (
                    <button
                      type="button"
                      className="recent-search-rerun"
                      onClick={() => onRerun(search)}
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      Run again
                    </button>
                  ) : null}
                  {search.serverId != null ? (
                    <button
                      type="button"
                      className="settings-button ms-1"
                      aria-label={search.pinned ? "Unpin search" : "Pin search"}
                      title={search.pinned ? "Unpin search" : "Pin search"}
                      aria-pressed={Boolean(search.pinned)}
                      disabled={busy || loading}
                      onClick={() => {
                        const id = search.serverId;
                        if (id != null)
                          void mutate(() =>
                            setRecentSearchPinned(
                              host,
                              browserUuid,
                              id,
                              !search.pinned
                            )
                          );
                      }}
                    >
                      {search.pinned ? (
                        <PinOff size={12} aria-hidden="true" />
                      ) : (
                        <Pin size={12} aria-hidden="true" />
                      )}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </article>
          </div>
        );
      })}
    </section>
  );
};

export default RecentSearches;
