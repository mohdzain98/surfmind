import { matchLocalRows } from "./localMatching";
import { webUrl } from "./normalizeUrl";
import type { LocalResult, LocalSearchOptions } from "./localSourceTypes";

const tabRow = (tab: chrome.tabs.Tab, closedAt?: number): LocalResult[] => {
  const url = webUrl(tab.url);
  const closed = closedAt !== undefined;
  const id = closed ? tab.sessionId : tab.id;
  if (!url || tab.incognito || id == null) return [];
  return [
    {
      source: "tabs",
      id: String(id),
      title: tab.title || url.hostname,
      url: url.href,
      domain: url.hostname,
      time: closedAt ?? tab.lastAccessed ?? 0,
      meta: { pinned: tab.pinned, closed },
    },
  ];
};

export const readOpenTabs = async () => {
  const tabs = await chrome.tabs.query({});
  return tabs.flatMap((tab) => tabRow(tab));
};

export const searchTabs = async (
  terms: string[],
  options: LocalSearchOptions
) => {
  const [rows, sessions] = await Promise.all([
    readOpenTabs(),
    chrome.sessions?.getRecentlyClosed?.().catch(() => []) ?? [],
  ]);
  if (options.signal.aborted) return [];
  for (const session of sessions) {
    if (session.tab)
      rows.push(...tabRow(session.tab, session.lastModified * 1000));
  }
  return matchLocalRows(rows, terms, options);
};

export const focusTab = async (
  row: Extract<LocalResult, { source: "tabs" }>
) => {
  if (row.meta.closed) {
    await chrome.sessions.restore(row.id);
    return;
  }
  const tab = await chrome.tabs.update(Number(row.id), { active: true });
  if (!tab) throw new Error("This tab is no longer open.");
  await chrome.windows.update(tab.windowId, { focused: true });
};
