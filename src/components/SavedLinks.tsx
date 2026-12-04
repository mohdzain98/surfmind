import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Star, Trash2 } from "lucide-react";
import type { SearchDoc } from "../types";
import {
  addSavedLink,
  listSavedLinks,
  removeSavedLink,
  SavedLinksLimitError,
  type SavedLinkList,
} from "../services/savedLinks";

const webUrl = (value: unknown) => {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url
      : null;
  } catch {
    return null;
  }
};

const matchKey = (value: string) => {
  const url = webUrl(value);
  if (!url) return "";
  url.hash = "";
  for (const name of Array.from(url.searchParams.keys())) {
    if (name.toLowerCase().startsWith("utm_")) url.searchParams.delete(name);
  }
  return url.href.replace(/\/(?=\?|$)/, "");
};

export const useSavedLinks = (
  host: string,
  browserUuid: string,
  open: boolean
) => {
  const scope = JSON.stringify([host, browserUuid]);
  const [snapshot, setSnapshot] = useState<{
    scope: string;
    list: SavedLinkList;
  }>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  const mutation = useRef(false);
  const generation = useRef(0);
  const list = snapshot?.scope === scope ? snapshot.list : undefined;

  useEffect(() => {
    if (!host || !browserUuid || mutation.current) return;
    const controller = new AbortController();
    const request = ++generation.current;
    const load = async () => {
      try {
        const next = await listSavedLinks(host, browserUuid, controller.signal);
        if (request === generation.current && !controller.signal.aborted) {
          setSnapshot({ scope, list: next });
          setStatus("");
        }
      } catch {
        if (request === generation.current && !controller.signal.aborted) {
          setStatus("Saved links couldn’t be loaded.");
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [host, browserUuid, open, scope]);

  const change = async (operation: () => Promise<unknown>, url?: string) => {
    if (!list || mutation.current) return;
    mutation.current = true;
    const request = ++generation.current;
    setBusy(true);
    setPendingUrl(url ? matchKey(url) : null);
    setStatus("");
    try {
      await operation();
      const next = await listSavedLinks(host, browserUuid);
      if (request === generation.current) setSnapshot({ scope, list: next });
    } catch (error) {
      setStatus(
        error instanceof SavedLinksLimitError
          ? `You’ve saved ${error.count} of ${error.limit}. Remove one to save another.`
          : "Couldn’t update Saved links. Refresh Saved and try again."
      );
    } finally {
      mutation.current = false;
      setBusy(false);
      setPendingUrl(null);
    }
  };

  const renderSave = (doc: SearchDoc, query?: string, sourceType?: string) => {
    const metadata = doc.metadata || {};
    const source = metadata.source || doc.url || doc.source;
    if (!webUrl(source) || !list) return null;
    const saved = list.items.find(
      (item) => matchKey(item.url) === matchKey(source)
    );
    const pending = busy && pendingUrl === matchKey(source);
    return (
      <button
        type="button"
        className="settings-button"
        disabled={busy}
        aria-label={
          pending
            ? saved
              ? "Removing saved link"
              : "Saving link"
            : saved
              ? "Remove saved link"
              : "Save link"
        }
        aria-busy={pending}
        aria-pressed={Boolean(saved)}
        onClick={() =>
          void change(async () => {
            if (saved) return removeSavedLink(host, browserUuid, saved.id);
            const title = String(metadata.title || doc.title || "").slice(
              0,
              300
            );
            const snippet = String(
              doc.snippet || doc.content || metadata.snippet || ""
            ).slice(0, 300);
            const check = await chrome.runtime.sendMessage({
              action: "checkSavedLink",
              url: source,
              title,
              snippet,
            });
            if (check?.allowed !== true)
              throw new Error("Link could not be saved");
            const type = metadata.type || doc.type || sourceType;
            return addSavedLink(host, browserUuid, {
              url: source,
              title,
              snippet,
              source_type:
                type === "history" || type === "bookmark" ? type : "unknown",
              saved_from_query: query,
            });
          }, source)
        }
      >
        {pending ? (
          <LoaderCircle size={14} className="spin" aria-hidden="true" />
        ) : (
          <Star
            size={14}
            fill={saved ? "currentColor" : "none"}
            aria-hidden="true"
          />
        )}
      </button>
    );
  };

  return {
    list,
    status,
    busy,
    renderSave,
    remove: (id: string | number) =>
      change(() => removeSavedLink(host, browserUuid, id)),
  };
};

export const SavedLinksView = ({
  saved,
}: {
  saved: ReturnType<typeof useSavedLinks>;
}) => {
  const [filter, setFilter] = useState("");
  const items = saved.list?.items.filter((item) =>
    [item.title, item.domain, item.url].some((value) =>
      String(value || "")
        .toLowerCase()
        .includes(filter.trim().toLowerCase())
    )
  );
  return (
    <section aria-label="Saved links">
      <h1 className="h5">Saved links</h1>
      <p className="small text-muted">
        Saved links sync across linked browsers and stay when you clear history.
      </p>
      {saved.list ? (
        <>
          <p className="small text-muted">
            {saved.list.count} of {saved.list.limit} saved
          </p>
          <input
            className="form-control form-control-sm mb-2"
            aria-label="Filter saved links"
            placeholder="Filter saved links"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {items?.length ? (
            <ul className="list-group">
              {items.map((item) => {
                const url = webUrl(item.url);
                return (
                  <li
                    key={item.id}
                    className="list-group-item d-flex align-items-start justify-content-between gap-2"
                  >
                    <div className="text-break small">
                      {url ? (
                        <a href={url.href} target="_blank" rel="noreferrer">
                          {item.title || url.hostname}
                        </a>
                      ) : (
                        <span>{item.title}</span>
                      )}
                      <div className="small text-muted">
                        {item.domain || url?.hostname}
                      </div>
                      {item.saved_from_query ? (
                        <div className="small text-muted">
                          Saved from: {item.saved_from_query}
                        </div>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="settings-button flex-shrink-0"
                      aria-label={`Remove saved link: ${item.title || item.url}`}
                      title="Remove saved link"
                      disabled={saved.busy}
                      onClick={() => void saved.remove(item.id)}
                    >
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="small text-muted">
              {filter
                ? "No saved links match."
                : "Star a result to keep it here."}
            </p>
          )}
        </>
      ) : !saved.status ? (
        <p className="small text-muted">Loading saved links…</p>
      ) : null}
    </section>
  );
};
