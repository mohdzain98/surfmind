import type { LocalResult, LocalSearchOptions } from "./localSources";

const stopwords = new Set(
  "a an and are about for from i in is it my of on or the to was with".split(
    " "
  )
);

export const queryTerms = (query: string) =>
  [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].filter(
    (term) => !stopwords.has(term)
  );

const score = (row: LocalResult, terms: string[], now: number) => {
  const title = row.title.toLowerCase();
  const path =
    row.source === "downloads" ? "" : new URL(row.url).pathname.toLowerCase();
  let weight = 0;
  for (const term of terms) {
    if (title.includes(term)) weight += 4;
    else if (row.domain.includes(term)) weight += 2;
    else if (path.includes(term)) weight += 1;
    else return 0;
  }
  const prefixBonus = title.startsWith(terms[0]) ? 0.25 : 0;
  const ageDays = Math.max(0, now - row.time) / 86400000;
  return weight + prefixBonus + 0.5 / (1 + ageDays);
};

const checkLocalPage = async (url: string, title = "") => {
  const response = await chrome.runtime.sendMessage({
    action: "checkSavedLink",
    url,
    title,
    snippet: "",
  });
  return response?.allowed === true;
};

export const isAllowedLocalRow = async (row: LocalResult) => {
  if (row.source !== "downloads") return checkLocalPage(row.url, row.title);

  // A safe referring page can link to a blocked download host, or vice versa.
  // Only send origins to the extension worker, never file names or paths.
  const origins = new Set([new URL(row.url).origin]);
  if (row.meta.downloadUrl) origins.add(new URL(row.meta.downloadUrl).origin);
  const checks = await Promise.all(
    Array.from(origins, (origin) => checkLocalPage(origin))
  );
  return checks.every(Boolean);
};

export const matchLocalRows = async (
  rows: LocalResult[],
  terms: string[],
  { limit, signal }: LocalSearchOptions
) => {
  const now = Date.now();
  const ranked = rows
    .map((row) => ({ row, score: score(row, terms, now) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score);

  const matches: LocalResult[] = [];
  for (
    let start = 0;
    start < ranked.length && matches.length < limit;
    start += 5
  ) {
    if (signal.aborted) return [];
    const batch = ranked.slice(start, start + 5);
    const checks = await Promise.all(
      batch.map(({ row }) => isAllowedLocalRow(row))
    );
    batch.forEach(({ row }, index) => {
      if (checks[index]) matches.push(row);
    });
  }
  return signal.aborted ? [] : matches.slice(0, limit);
};
