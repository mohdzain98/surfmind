import {
  isLocalSourceAvailable,
  readLocalSourcePreferences,
  canRequestLocalSource,
  type LocalSourceId,
} from "./localSourcePermissions";
import { searchTabs, focusTab, readOpenTabs } from "./localTabs";
import { searchReadingList, readReadingList } from "./localReadingList";
import { searchDownloads, readDownloads } from "./localDownloads";
import { queryTerms } from "./localMatching";
import type {
  LocalResult,
  LocalSearchOptions,
  LocalSearchOutcome,
  LocalSource,
} from "./localSourceTypes";

export type {
  LocalResult,
  LocalSearchOptions,
  LocalSearchOutcome,
  LocalSource,
};

const sourceOptions = [
  {
    id: "tabs",
    label: "Open tabs",
    description: "Find pages open in this browser.",
  },
  {
    id: "readingList",
    label: "Reading List",
    description: "Find pages you saved to read later.",
  },
  {
    id: "downloads",
    label: "Downloads",
    description: "Find downloaded files by name or source.",
  },
] as const;

export const getSupportedSourceOptions = () =>
  sourceOptions.filter(({ id }) => canRequestLocalSource(id));

const adapters: LocalSource[] = [
  {
    id: "tabs",
    isAvailable: () => isLocalSourceAvailable("tabs"),
    search: searchTabs,
    readForAnnotations: readOpenTabs,
  },
  {
    id: "readingList",
    isAvailable: () => isLocalSourceAvailable("readingList"),
    search: searchReadingList,
    readForAnnotations: readReadingList,
  },
  {
    id: "downloads",
    isAvailable: () => isLocalSourceAvailable("downloads"),
    search: searchDownloads,
    readForAnnotations: readDownloads,
  },
];

export const getEnabledSources = async () => {
  const enabled = await readLocalSourcePreferences();
  const candidates = adapters.filter(({ id }) => enabled[id]);
  const available = await Promise.all(
    candidates.map((source) => source.isAvailable().catch(() => false))
  );
  return candidates.filter((_, index) => available[index]);
};

export const searchLocalSources = async (
  query: string,
  {
    limit = 5,
    signal,
    limits,
  }: {
    limit?: number;
    signal: AbortSignal;
    limits?: Partial<Record<LocalSourceId, number>>;
  }
): Promise<LocalSearchOutcome> => {
  const terms = queryTerms(query);
  if (!terms.length || limit <= 0 || signal.aborted) {
    return { results: [], failedSources: [] };
  }
  const sources = await getEnabledSources();
  if (signal.aborted) return { results: [], failedSources: [] };
  const settled = await Promise.allSettled(
    sources.map((adapter) =>
      adapter.search(terms, { limit: limits?.[adapter.id] ?? limit, signal })
    )
  );
  if (signal.aborted) return { results: [], failedSources: [] };
  const results: LocalResult[] = [];
  const failedSources: LocalSourceId[] = [];
  settled.forEach((outcome, index) => {
    if (outcome.status === "fulfilled") {
      results.push(...outcome.value);
    } else {
      failedSources.push(sources[index].id);
    }
  });
  return { results, failedSources };
};

export const openLocalResult = async (row: LocalResult) => {
  const source = row.source === "reading_list" ? "readingList" : row.source;
  if (!(await getEnabledSources()).some(({ id }) => id === source)) {
    throw new Error("This source is no longer available.");
  }
  switch (row.source) {
    case "tabs":
      await focusTab(row);
      break;
    case "reading_list":
      await chrome.tabs.create({ url: row.url });
      break;
    case "downloads":
      if (row.meta.exists) chrome.downloads.show(Number(row.id));
      break;
  }
};
