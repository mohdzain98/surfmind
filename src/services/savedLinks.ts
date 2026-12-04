export type SavedLinkId = string | number;

export interface SavedLinkInput {
  url: string;
  title: string;
  source_type: "history" | "bookmark" | "unknown";
  saved_from_query?: string | null;
  snippet?: string | null;
}

export interface SavedLink extends SavedLinkInput {
  id: SavedLinkId;
  domain: string;
  created_at: string;
}

export interface SavedLinkList {
  items: SavedLink[];
  count: number;
  limit: number;
}

export class SavedLinksLimitError extends Error {
  constructor(
    readonly count: number,
    readonly limit: number,
    readonly resource: string
  ) {
    super("Saved items limit reached");
  }
}

const post = async (
  host: string,
  browserUuid: string,
  path: string,
  fields: Record<string, unknown>,
  signal?: AbortSignal
): Promise<unknown> => {
  if (!host || !browserUuid) throw new Error("SurfMind is not ready yet");

  const response = await fetch(`${host.replace(/\/$/, "")}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...fields, browser_uuid: browserUuid }),
    signal,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = payload?.detail ?? payload?.error ?? payload;
    if (
      error?.code === "limit_reached" &&
      Number.isInteger(error.count) &&
      Number.isInteger(error.limit) &&
      typeof error.resource === "string"
    ) {
      throw new SavedLinksLimitError(error.count, error.limit, error.resource);
    }
    throw new Error(
      "Could not update or load your saved items. Please try again."
    );
  }
  return payload?.data ?? payload;
};

export const listSavedLinks = async (
  host: string,
  browserUuid: string,
  signal?: AbortSignal
): Promise<SavedLinkList> => {
  const result = (await post(
    host,
    browserUuid,
    "/saved/list",
    {},
    signal
  )) as Partial<SavedLinkList> | null;
  if (
    !result ||
    !Array.isArray(result.items) ||
    typeof result.count !== "number" ||
    typeof result.limit !== "number"
  ) {
    throw new Error("Could not read your saved links");
  }
  return { items: result.items, count: result.count, limit: result.limit };
};

export const addSavedLink = (
  host: string,
  browserUuid: string,
  link: SavedLinkInput
) => {
  const url = new URL(link.url);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Only web links can be saved");
  }
  return post(host, browserUuid, "/saved/add", { ...link });
};

export const removeSavedLink = (
  host: string,
  browserUuid: string,
  id: SavedLinkId
) => post(host, browserUuid, "/saved/remove", { id });

export const setRecentSearchPinned = (
  host: string,
  browserUuid: string,
  searchId: SavedLinkId,
  pinned: boolean
) =>
  post(host, browserUuid, "/recent-searches/pin", {
    id: searchId,
    pinned,
  });

export const clearRecentSearches = (
  host: string,
  browserUuid: string,
  keepPinned = true
) =>
  post(host, browserUuid, "/recent-searches/clear", {
    keep_pinned: keepPinned,
  });
