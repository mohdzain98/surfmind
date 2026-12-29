import type { LocalSourceId } from "./localSourcePermissions";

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

export interface LocalSearchOutcome {
  results: LocalResult[];
  failedSources: LocalSourceId[];
}
