import { matchLocalRows } from "./localMatching";
import { normalizeUrl, webUrl } from "./normalizeUrl";
import type { LocalResult, LocalSearchOptions } from "./localSourceTypes";

const scanLimit = 100;

export const readDownloads = async (terms?: string[], signal?: AbortSignal) => {
  const files = await chrome.downloads.search({
    ...(terms ? { query: terms } : {}),
    orderBy: ["-startTime"],
    limit: scanLimit,
  });
  // Chrome's keyword search ignores the referring site. Use the remaining
  // scan budget to check recent downloads for matches on that domain.
  if (terms && !signal?.aborted && files.length < scanLimit) {
    const recent = await chrome.downloads.search({
      orderBy: ["-startTime"],
      limit: scanLimit - files.length,
    });
    const ids = new Set(files.map((file) => file.id));
    files.push(...recent.filter((file) => !ids.has(file.id)));
  }
  return files.flatMap<LocalResult>((file) => {
    if (file.incognito || file.state !== "complete" || file.danger !== "safe")
      return [];
    const referrer = webUrl(file.referrer);
    const download = webUrl(file.url);
    const url = referrer ?? download;
    const title = file.filename.split(/[\\/]/).pop();
    if (!url || !title) return [];
    return [
      {
        source: "downloads",
        id: String(file.id),
        title,
        url: url.href,
        domain: url.hostname,
        time: Date.parse(file.startTime) || 0,
        meta: {
          size: file.fileSize,
          exists: file.exists,
          mime: file.mime,
          downloadUrl: download?.href,
          referrer:
            referrer &&
            normalizeUrl(referrer.href) !== normalizeUrl(referrer.origin)
              ? referrer.href
              : undefined,
        },
      },
    ];
  });
};

export const searchDownloads = async (
  terms: string[],
  options: LocalSearchOptions
) => {
  const rows = await readDownloads(terms, options.signal);
  if (options.signal.aborted) return [];
  return matchLocalRows(rows, terms, options);
};
