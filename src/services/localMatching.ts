import type { LocalResult, LocalSearchOptions } from "./localSourceTypes";

const stopwords = new Set(
  "a an and are about for from i in is it my of on or the to was with".split(
    " "
  )
);

export const queryTerms = (query: string) =>
  [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].filter(
    (term) => !stopwords.has(term)
  );

const numberWords = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];

const normalizeNumber = (word: string) => {
  const number = numberWords.indexOf(word);
  return number < 0 ? word : String(number);
};

interface RowSearchContext {
  title: string;
  words: string[];
  compactTitle: string;
  domain: string;
  downloadHost: string;
  path: string;
}

const rowSearchContext = (row: LocalResult): RowSearchContext => {
  const title = row.title.toLowerCase();
  const words = title.match(/[\p{L}]+|\p{N}+/gu) ?? [];
  return {
    title,
    words,
    compactTitle: words.join(""),
    domain: row.domain,
    downloadHost:
      row.source === "downloads" && row.meta.downloadUrl
        ? new URL(row.meta.downloadUrl).hostname
        : "",
    path:
      row.source === "downloads" ? "" : new URL(row.url).pathname.toLowerCase(),
  };
};

const scoreTerm = (term: string, ctx: RowSearchContext): number => {
  const normalized = normalizeNumber(term);
  const titleMatch = /^\d+$/.test(normalized)
    ? ctx.words.some((word) => normalizeNumber(word) === normalized)
    : ctx.title.includes(term);
  if (titleMatch) return 4;
  if (term.length >= 4 && ctx.compactTitle.includes(term)) return 3;
  if (ctx.domain.includes(term) || ctx.downloadHost.includes(term)) return 2;
  if (ctx.path.includes(term)) return 1;
  return 0;
};

const score = (row: LocalResult, terms: string[], now: number) => {
  const ctx = rowSearchContext(row);
  let weight = 0;
  for (const term of terms) {
    const termWeight = scoreTerm(term, ctx);
    if (termWeight === 0) return 0;
    weight += termWeight;
  }
  const prefixBonus = ctx.title.startsWith(terms[0]) ? 0.25 : 0;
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
