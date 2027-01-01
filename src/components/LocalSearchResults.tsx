import { Monitor } from "lucide-react";
import { LOCAL_PAGE_SIZE, useLocalSearch } from "../hooks/useLocalSearch";
import type { LocalSourceId } from "../services/localSourcePermissions";
import LocalResultRow from "./LocalResultRow";
import type { useSavedLinks } from "./SavedLinks";

const groups = [
  { source: "tabs", id: "tabs", label: "Tabs" },
  { source: "reading_list", id: "readingList", label: "Reading List" },
  { source: "downloads", id: "downloads", label: "Downloads" },
] as const;

const sourceLabels: Record<LocalSourceId, string> = {
  tabs: "Tabs",
  readingList: "Reading List",
  downloads: "Downloads",
};

const formatFailedSources = (failedSources: LocalSourceId[]) => {
  const labels = failedSources.map((id) => sourceLabels[id]);
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`;
};

interface LocalSearchResultsProps {
  onMatchesChange: (found: boolean) => void;
  query: string;
  renderSave: ReturnType<typeof useSavedLinks>["renderSave"];
}

const LocalSearchResults = ({
  onMatchesChange,
  query,
  renderSave,
}: LocalSearchResultsProps) => {
  const { rows, failedSources, visibleCounts, message, openRow, showMore } =
    useLocalSearch(query, onMatchesChange);

  const hasMatches = rows.length > 0;
  const hasFailure = failedSources.length > 0;

  return (
    <>
      {message ? (
        <div className="local-toast" role="status">
          {message}
        </div>
      ) : null}
      {hasMatches || hasFailure ? (
        <section className="local-results" aria-label="On this browser">
          <h2>
            <Monitor size={15} aria-hidden="true" />
            On this browser
          </h2>
          {hasFailure ? (
            <p className="local-toast" role="status">
              Could not search {formatFailedSources(failedSources)}. Check
              browser permissions or try again.
            </p>
          ) : null}
          {groups.map(({ source, id, label }) => {
            const matches = rows.filter((row) => row.source === source);
            if (!matches.length) return null;
            const limit = visibleCounts[id] ?? LOCAL_PAGE_SIZE;
            return (
              <div key={id}>
                <h3>{label}</h3>
                {matches.slice(0, limit).map((row) => (
                  <LocalResultRow
                    key={row.id}
                    row={row}
                    query={query}
                    onOpen={(item) => void openRow(item)}
                    renderSave={renderSave}
                  />
                ))}
                {matches.length > limit ? (
                  <button
                    type="button"
                    className="local-more"
                    aria-label={`Show more ${label}`}
                    onClick={() => showMore(id)}
                  >
                    Show more
                  </button>
                ) : null}
              </div>
            );
          })}
        </section>
      ) : null}
    </>
  );
};

export default LocalSearchResults;
