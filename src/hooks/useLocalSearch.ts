import { useCallback, useEffect, useState } from "react";
import { openLocalResult, searchLocalSources } from "../services/localSources";
import type { LocalResult } from "../services/localSourceTypes";
import {
  watchLocalSourceRevocations,
  type LocalSourceId,
} from "../services/localSourcePermissions";

export const LOCAL_PAGE_SIZE = 5;

const useLocalSearchQuery = (
  query: string,
  revision: number,
  visibleCounts: Partial<Record<LocalSourceId, number>>,
  onRevoke: () => void
) => {
  const [rows, setRows] = useState<LocalResult[]>([]);
  const [failedSources, setFailedSources] = useState<LocalSourceId[]>([]);

  useEffect(() => {
    if (!chrome.permissions) return;
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      try {
        const { results, failedSources: failed } = await searchLocalSources(
          query,
          {
            signal,
            // Fetch one extra match to decide whether to offer Show more.
            limit: LOCAL_PAGE_SIZE + 1,
            limits: {
              tabs: (visibleCounts.tabs ?? LOCAL_PAGE_SIZE) + 1,
              readingList: (visibleCounts.readingList ?? LOCAL_PAGE_SIZE) + 1,
              downloads: (visibleCounts.downloads ?? LOCAL_PAGE_SIZE) + 1,
            },
          }
        );
        if (!signal.aborted) {
          setRows(results);
          setFailedSources(failed);
        }
      } catch (err) {
        if (!signal.aborted) {
          console.warn("Local source search failed:", err);
          setRows([]);
          setFailedSources([]);
        }
      }
    };
    void load();
    const unsubscribe = watchLocalSourceRevocations(() => {
      controller.abort();
      setRows([]);
      setFailedSources([]);
      onRevoke();
    });
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, [query, revision, visibleCounts, onRevoke]);

  return { rows, failedSources };
};

export const useLocalSearch = (
  query: string,
  onMatchesChange: (found: boolean) => void
) => {
  const [visibleCounts, setVisibleCounts] = useState<
    Partial<Record<LocalSourceId, number>>
  >({});
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const { rows, failedSources } = useLocalSearchQuery(
    query,
    revision,
    visibleCounts,
    refresh
  );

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

  const openRow = async (row: LocalResult) => {
    try {
      await openLocalResult(row);
      if (row.source === "tabs" && row.meta.closed) refresh();
    } catch (err) {
      console.warn("Failed to open local result:", err);
      setMessage(
        row.source === "tabs"
          ? "This tab is no longer available."
          : "This item is no longer available."
      );
      refresh();
    }
  };

  const showMore = (id: LocalSourceId) => {
    setVisibleCounts((current) => ({
      ...current,
      [id]: (current[id] ?? LOCAL_PAGE_SIZE) + LOCAL_PAGE_SIZE,
    }));
  };

  return {
    rows,
    failedSources,
    visibleCounts,
    message,
    openRow,
    showMore,
  };
};
