import { matchLocalRows } from "./localMatching";
import { webUrl } from "./normalizeUrl";
import type { LocalResult, LocalSearchOptions } from "./localSourceTypes";

export const readReadingList = async (unread = false) => {
  const entries = await chrome.readingList.query({});
  return entries.flatMap<LocalResult>((entry) => {
    const url = webUrl(entry.url);
    if (!url || (unread && entry.hasBeenRead)) return [];
    return [
      {
        source: "reading_list",
        id: entry.url,
        title: entry.title || url.hostname,
        url: url.href,
        domain: url.hostname,
        time: entry.creationTime,
        meta: {
          hasBeenRead: entry.hasBeenRead,
          lastUpdateTime: entry.lastUpdateTime,
        },
      },
    ];
  });
};

export const searchReadingList = async (
  terms: string[],
  options: LocalSearchOptions
) => {
  const keywords = terms.filter((term) => term !== "unread");
  if (!keywords.length) return [];
  const rows = await readReadingList(terms.includes("unread"));
  if (options.signal.aborted) return [];
  return matchLocalRows(rows, keywords, options);
};
