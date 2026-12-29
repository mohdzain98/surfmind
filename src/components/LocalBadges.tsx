import { useState } from "react";
import { AppWindow, BookOpen, Download } from "lucide-react";
import { openLocalResult } from "../services/localSources";
import type { LocalResult } from "../services/localSourceTypes";

const LocalBadges = ({ rows }: { rows: LocalResult[] }) => {
  const [expanded, setExpanded] = useState(false);
  const [tabUnavailable, setTabUnavailable] = useState(false);
  const visible = rows.filter(
    (row) => row.source !== "tabs" || !tabUnavailable
  );

  const switchTab = async (row: LocalResult) => {
    try {
      await openLocalResult(row);
    } catch (err) {
      console.warn("Failed to open local tab:", err);
      setTabUnavailable(true);
    }
  };

  return (
    <div className="source-context-tags">
      {visible.slice(0, expanded ? visible.length : 2).map((row) => {
        if (row.source === "tabs") {
          return (
            <button
              key={row.source}
              type="button"
              className="local-source-tag"
              onClick={() => void switchTab(row)}
            >
              <AppWindow size={11} aria-hidden="true" />
              Open in a tab
            </button>
          );
        }
        const reading = row.source === "reading_list";
        const Icon = reading ? BookOpen : Download;
        const label = reading ? "In Reading list" : `Downloaded: ${row.title}`;
        return (
          <span key={row.source} className="local-source-tag" title={label}>
            <Icon size={11} aria-hidden="true" />
            <span>{label}</span>
          </span>
        );
      })}
      {visible.length > 2 ? (
        <button
          type="button"
          className="local-source-tag"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show less" : `+${visible.length - 2}`}
        </button>
      ) : null}
      {tabUnavailable ? (
        <small role="status">This tab is no longer available.</small>
      ) : null}
    </div>
  );
};

export default LocalBadges;
