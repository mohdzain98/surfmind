import { useEffect, useState } from "react";
import {
  BookOpen,
  File,
  FileImage,
  FileText,
  FolderOpen,
  Monitor,
  Pin,
  AppWindow,
} from "lucide-react";
import {
  openLocalResult,
  searchLocalSources,
  type LocalResult,
} from "../services/localSources";
import {
  watchLocalSourceRevocations,
  type LocalSourceId,
} from "../services/localSourcePermissions";
import type { useSavedLinks } from "./SavedLinks";

const pageSize = 5;
const groups = [
  { source: "tabs", id: "tabs", label: "Tabs" },
  { source: "reading_list", id: "readingList", label: "Reading List" },
  { source: "downloads", id: "downloads", label: "Downloads" },
] as const;

const formatSize = (bytes: number) => {
  if (bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
};

const rowDetails = (row: LocalResult) => {
  if (row.source === "tabs") {
    if (row.meta.closed) return "Closed";
    return row.meta.pinned ? "Tab · Pinned" : "Tab";
  }
  if (row.source === "reading_list")
    return row.meta.hasBeenRead ? "Read" : "Unread";
  return [
    "Downloaded",
    formatSize(row.meta.size),
    row.time ? new Date(row.time).toLocaleDateString() : "",
  ]
    .filter(Boolean)
    .join(" · ");
};

const rowAction = (row: LocalResult) => {
  if (row.source === "downloads") return "Show in folder";
  if (row.source === "reading_list") return "Open in new tab";
  return row.meta.closed ? "Restore tab" : "Switch to tab";
};

const rowIcon = (row: LocalResult) => {
  if (row.source === "tabs") return row.meta.pinned ? Pin : AppWindow;
  if (row.source === "reading_list") return BookOpen;
  if (row.meta.mime?.startsWith("image/")) return FileImage;
  if (row.meta.mime?.startsWith("text/") || row.meta.mime === "application/pdf")
    return FileText;
  return File;
};

interface LocalSearchResultsProps {
  onMatchesChange: (found: boolean) => void;
  query: string;
  renderSave: ReturnType<typeof useSavedLinks>["renderSave"];
}

const LocalSearchResults = ({
  onMatchesChange,
  query,
  renderSave,
}: LocalSearchResultsProps) => {
  const [rows, setRows] = useState<LocalResult[]>([]);
  const [visibleCounts, setVisibleCounts] = useState<
    Partial<Record<LocalSourceId, number>>
  >({});
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => {
    if (!chrome.permissions) return;
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      try {
        const matches = await searchLocalSources(query, {
          signal,
          // Fetch one extra match to decide whether to offer Show more.
          limit: pageSize + 1,
          limits: {
            tabs: (visibleCounts.tabs ?? pageSize) + 1,
            readingList: (visibleCounts.readingList ?? pageSize) + 1,
            downloads: (visibleCounts.downloads ?? pageSize) + 1,
          },
        });
        if (!signal.aborted) setRows(matches);
      } catch {
        if (!signal.aborted) setRows([]);
      }
    };
    void load();
    const unsubscribe = watchLocalSourceRevocations(() => {
      controller.abort();
      setRows([]);
      refresh();
    });
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, [query, revision, visibleCounts]);

  const hasMatches = rows.length > 0;
  useEffect(() => {
    if (!hasMatches) return;
    onMatchesChange(true);
    return () => onMatchesChange(false);
  }, [hasMatches, onMatchesChange]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  const open = async (row: LocalResult) => {
    try {
      await openLocalResult(row);
      if (row.source === "tabs" && row.meta.closed) refresh();
    } catch {
      setMessage(
        row.source === "tabs"
          ? "This tab is no longer available."
          : "This item is no longer available."
      );
      refresh();
    }
  };

  return (
    <>
      {message ? (
        <div className="local-toast" role="status">
          {message}
        </div>
      ) : null}
      {hasMatches ? (
        <section className="local-results" aria-label="On this browser">
          <h2>
            <Monitor size={15} aria-hidden="true" />
            On this browser
          </h2>
          {groups.map(({ source, id, label }) => {
            const matches = rows.filter((row) => row.source === source);
            if (!matches.length) return null;
            const limit = visibleCounts[id] ?? pageSize;
            return (
              <div key={id}>
                <h3>{label}</h3>
                {matches.slice(0, limit).map((row) => {
                  const missing =
                    row.source === "downloads" && !row.meta.exists;
                  const action = rowAction(row);
                  const Icon = rowIcon(row);
                  return (
                    <div className="local-result" key={row.id}>
                      <button
                        type="button"
                        className="local-result-action"
                        disabled={missing}
                        onClick={() => void open(row)}
                        title={action}
                        aria-label={`${action}: ${row.title}`}
                      >
                        <Icon size={15} aria-hidden="true" />
                        <span>
                          <strong>{row.title}</strong>
                          <small>
                            {row.domain}{" "}
                            <span className="local-result-badge">
                              {rowDetails(row)}
                            </span>
                          </small>
                          {missing ? (
                            <small>File no longer on this device</small>
                          ) : null}
                        </span>
                        {row.source === "downloads" ? (
                          <FolderOpen size={15} aria-hidden="true" />
                        ) : null}
                      </button>
                      {row.source !== "downloads"
                        ? renderSave(
                            { url: row.url, title: row.title },
                            query,
                            "unknown"
                          )
                        : null}
                    </div>
                  );
                })}
                {matches.length > limit ? (
                  <button
                    type="button"
                    className="local-more"
                    aria-label={`Show more ${label}`}
                    onClick={() =>
                      setVisibleCounts((current) => ({
                        ...current,
                        [id]: limit + pageSize,
                      }))
                    }
                  >
                    Show more
                  </button>
                ) : null}
              </div>
            );
          })}
        </section>
      ) : null}
    </>
  );
};

export default LocalSearchResults;
