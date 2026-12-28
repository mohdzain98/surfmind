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

const numberWords =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(
    " "
  );

const normalizeNumber = (word: string) => {
  const number = numberWords.indexOf(word);
  return number < 0 ? word : String(number);
};

const score = (row: LocalResult, terms: string[], now: number) => {
  const title = row.title.toLowerCase();
  const words = title.match(/[\p{L}]+|\p{N}+/gu) ?? [];
  const compactTitle = words.join("");
  const downloadHost =
    row.source === "downloads" && row.meta.downloadUrl
      ? new URL(row.meta.downloadUrl).hostname
      : "";
  const path =
    row.source === "downloads" ? "" : new URL(row.url).pathname.toLowerCase();
  let weight = 0;
  for (const term of terms) {
    const normalized = normalizeNumber(term);
    const isNumber = /^\d+$/.test(normalized);
    const titleMatch = isNumber
      ? words.some((word) => normalizeNumber(word) === normalized)
      : title.includes(term);
    if (titleMatch) weight += 4;
    else if (term.length >= 4 && compactTitle.includes(term)) weight += 3;
    else if (row.domain.includes(term) || downloadHost.includes(term))
      weight += 2;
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
