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

interface LocalRow {
  id: string;
  title: string;
  url: string;
  domain: string;
  time: number;
  snippet?: string;
}

export type LocalResult = LocalRow &
  (
    | { source: "tabs"; meta: { pinned: boolean; closed: boolean } }
    | {
        source: "reading_list";
        meta: { hasBeenRead: boolean; lastUpdateTime: number };
      }
    | {
        source: "downloads";
        meta: {
          size: number;
          exists: boolean;
          mime: string;
          downloadUrl?: string;
          referrer?: string;
        };
      }
  );

export interface LocalSearchOptions {
  limit: number;
  signal: AbortSignal;
}

export interface LocalSource {
  id: LocalSourceId;
  isAvailable(): Promise<boolean>;
  search(terms: string[], options: LocalSearchOptions): Promise<LocalResult[]>;
  readForAnnotations(): Promise<LocalResult[]>;
}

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
): Promise<LocalResult[]> => {
  const terms = queryTerms(query);
  if (!terms.length || limit <= 0 || signal.aborted) return [];
  const sources = await getEnabledSources();
  if (signal.aborted) return [];
  const results = await Promise.allSettled(
    sources.map((adapter) =>
      adapter.search(terms, { limit: limits?.[adapter.id] ?? limit, signal })
    )
  );
  if (signal.aborted) return [];
  return results.flatMap((result) =>
    result.status === "fulfilled" ? result.value : []
  );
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
