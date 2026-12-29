import type { SearchDoc } from "../types";
import { isAllowedLocalRow } from "./localMatching";
import { getEnabledSources } from "./localSources";
import type { LocalResult, LocalSource } from "./localSourceTypes";
import { normalizeUrl } from "./normalizeUrl";

export const sourceUrl = (doc: SearchDoc) =>
  doc.metadata?.source || doc.url || doc.source || "";

export type LocalAnnotations = Map<string, LocalResult[]>;

const indexMatches = async (
  source: LocalSource,
  wanted: Set<string>,
  signal: AbortSignal
) => {
  const rows = await source.readForAnnotations();
  const matches = new Map<string, LocalResult>();
  if (signal.aborted) return matches;
  // Prefer the last active tab or most recent download for duplicate URLs.
  rows.sort((a, b) => b.time - a.time);
  for (const row of rows) {
    if (signal.aborted) break;
    const urls =
      row.source === "downloads"
        ? [row.meta.downloadUrl, row.meta.referrer]
        : [row.url];
    const keys = urls
      .map(normalizeUrl)
      .filter((key) => wanted.has(key) && !matches.has(key));
    if (!keys.length || !(await isAllowedLocalRow(row))) continue;
    for (const key of keys) matches.set(key, row);
  }
  return matches;
};

export const getLocalAnnotations = async (
  docs: SearchDoc[],
  signal: AbortSignal
) => {
  const annotations: LocalAnnotations = new Map();
  const wanted = new Set(
    docs.map((doc) => normalizeUrl(sourceUrl(doc))).filter(Boolean)
  );
  if (!wanted.size || signal.aborted) return annotations;
  const sources = await getEnabledSources();
  if (signal.aborted) return annotations;
  const indexes = await Promise.allSettled(
    sources.map((source) => indexMatches(source, wanted, signal))
  );
  if (signal.aborted) return annotations;
  for (const index of indexes) {
    if (index.status !== "fulfilled") continue;
    for (const [key, row] of index.value) {
      const badges = annotations.get(key) ?? [];
      badges.push(row);
      annotations.set(key, badges);
    }
  }
  return annotations;
};
