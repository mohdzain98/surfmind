import { ChevronRight } from "lucide-react";
import type { PageCountsState, ResourceCounts } from "../types";

interface SyncCoverageProps {
  pageCounts: PageCountsState;
  isLinked: boolean;
}

const CoverageResource = ({
  counts,
  resource,
  isLinked,
}: {
  counts: PageCountsState;
  resource: keyof ResourceCounts;
  isLinked: boolean;
}) => {
  const localCount = counts.local[resource];
  const syncedCount = counts.remote[resource];
  const totalCount = counts.remote.totals?.[resource] ?? syncedCount;
  const cap = counts.remote.caps?.[resource];
  const coverage = counts.coverage?.[resource];
  const showAccountTotal = isLinked || totalCount !== syncedCount;
  const showCapacity =
    cap !== undefined &&
    Number.isFinite(cap) &&
    Math.max(localCount, syncedCount, totalCount) >= cap;
  const countSummary = [
    `${localCount} local`,
    `${syncedCount} synced`,
    showAccountTotal ? `${totalCount} total` : null,
    showCapacity ? `${cap} max` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <details className="settings-sync-resource" key={resource}>
      <summary className="settings-sync-resource-heading">
        <span className="settings-sync-resource-name">
          {resource === "history" ? "History" : "Bookmarks"}
        </span>
        <span className="settings-sync-resource-action">
          {coverage?.label ? (
            <em className={`settings-sync-resource-state is-${coverage.key}`}>
              {coverage.label}
            </em>
          ) : null}
          <ChevronRight
            className="settings-sync-resource-chevron"
            size={14}
            aria-hidden="true"
          />
        </span>
      </summary>
      <small className="settings-sync-resource-summary">{countSummary}</small>
    </details>
  );
};

const SyncCoverage = ({ pageCounts, isLinked }: SyncCoverageProps) => (
  <section className="settings-sync-counts" aria-label="Sync coverage">
    <div className="settings-sync-counts-heading">
      <strong>Sync coverage</strong>
      {pageCounts.status !== "ready" ? (
        <span className={`settings-sync-state is-${pageCounts.status}`}>
          {["idle", "checking"].includes(pageCounts.status)
            ? "Checking…"
            : "Unavailable"}
        </span>
      ) : null}
    </div>
    <p className="settings-sync-note">SurfMind syncs changes automatically.</p>
    {pageCounts.status === "ready" ? (
      <div className="settings-sync-count-grid">
        <CoverageResource
          counts={pageCounts}
          resource="history"
          isLinked={isLinked}
        />
        <CoverageResource
          counts={pageCounts}
          resource="bookmarks"
          isLinked={isLinked}
        />
      </div>
    ) : null}
  </section>
);

export default SyncCoverage;
