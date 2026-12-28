import { useState } from "react";
import { AppWindow, BookOpen, Download, Folder, Laptop } from "lucide-react";
import { sourceUrl, type LocalAnnotations } from "../services/localAnnotations";
import { openLocalResult, type LocalResult } from "../services/localSources";
import { normalizeUrl } from "../services/normalizeUrl";
import type { SearchDoc } from "../types";
import type { ReactNode } from "react";

const getDomain = (source: string): string => {
  try {
    return new URL(source).hostname.replace(/^www\./, "");
  } catch (error) {
    return "";
  }
};

const getShortUrl = (url: unknown): string => {
  const displayUrl = String(url || "").replace(/^https?:\/\//, "");
  if (displayUrl.length <= 30) return displayUrl;
  return `${displayUrl.slice(0, 15)}....${displayUrl.slice(-8)}`;
};

const getDaysAgo = (dateValue: string | number | Date): string => {
  const searchDate = new Date(dateValue);
  if (Number.isNaN(searchDate.getTime())) return "";

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  searchDate.setHours(0, 0, 0, 0);
  const diffDays = Math.floor(
    (today.getTime() - searchDate.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "1 day ago";
  if (diffDays > 1) return `${diffDays} days ago`;
  return "";
};

interface SourceCardProps {
  doc?: SearchDoc;
  showDate?: boolean;
  onOpen?: () => void;
  variant?: "default" | "recent";
  renderSave?: (doc: SearchDoc) => ReactNode;
  annotations?: LocalAnnotations;
}

const firstValue = (...values: any[]) => values.find(Boolean);

const getSourceDetails = (doc?: SearchDoc) => {
  const metadata = doc?.metadata || {};
  const source = doc ? sourceUrl(doc) : "";
  const domain =
    firstValue(metadata.domain, doc?.domain, getDomain(source)) || "";
  const title = firstValue(metadata.title, doc?.title) || "";
  const rawPath = firstValue(
    metadata.heading_path,
    metadata.headingPath,
    doc?.heading_path,
    doc?.headingPath
  );
  return {
    metadata,
    source,
    domain,
    title,
    headingPath: Array.isArray(rawPath)
      ? rawPath.filter(Boolean).join(" > ")
      : rawPath,
    dateValue: firstValue(
      metadata.visited_at,
      metadata.date,
      doc?.visited_at,
      doc?.date
    ),
    snippet: String(
      firstValue(
        doc?.snippet,
        metadata.snippet,
        doc?.content,
        metadata.content
      ) || ""
    ).trim(),
    folder: String(firstValue(metadata.folder, doc?.folder) || "").trim(),
    sourceDeviceName: String(
      firstValue(
        metadata.device_name,
        metadata.source_device_name,
        doc?.source_device_name
      ) || ""
    ).trim(),
  };
};

const LocalBadges = ({ rows }: { rows: LocalResult[] }) => {
  const [expanded, setExpanded] = useState(false);
  const [tabUnavailable, setTabUnavailable] = useState(false);
  const visible = rows.filter(
    (row) => row.source !== "tabs" || !tabUnavailable
  );
  const switchTab = async (row: LocalResult) => {
    try {
      await openLocalResult(row);
    } catch {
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

const SourceCard = ({
  doc,
  showDate = false,
  onOpen,
  variant = "default",
  renderSave,
  annotations,
}: SourceCardProps) => {
  const {
    metadata,
    source,
    domain,
    title,
    headingPath,
    dateValue,
    snippet,
    folder,
    sourceDeviceName,
  } = getSourceDetails(doc);
  const displayDomain = domain
    ? domain.charAt(0).toUpperCase() + domain.slice(1)
    : "";
  const displayHeading =
    displayDomain && title
      ? `${displayDomain} | ${title}`
      : title || displayDomain;
  const relativeDate = showDate && dateValue ? getDaysAgo(dateValue) : "";
  const foundOnOtherBrowser =
    metadata.found_on_other_browser === true ||
    doc?.found_on_other_browser === true ||
    Boolean(metadata.source_device_name || doc?.source_device_name);
  const linkedBrowserLabel = sourceDeviceName
    ? `Found on ${sourceDeviceName}`
    : "Found on another browser";
  const badges = annotations?.get(normalizeUrl(source));

  const openSource = () => {
    if (!source) return;
    chrome.tabs.create({ url: source });
    onOpen?.();
  };

  const card = (
    <div
      className={
        variant === "recent"
          ? "result-card result-card-recent"
          : "result-card bg-light p-3 border rounded mt-2"
      }
    >
      <div
        role={source ? "button" : undefined}
        tabIndex={source ? 0 : undefined}
        onClick={openSource}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openSource();
          }
        }}
        title={source}
      >
        {displayHeading ? (
          <p
            className="source-card-heading"
            style={
              renderSave
                ? { paddingInlineEnd: "2.25rem", overflowWrap: "anywhere" }
                : undefined
            }
          >
            {displayHeading}
          </p>
        ) : null}
        {folder || foundOnOtherBrowser ? (
          <div className="source-context-tags">
            {folder ? (
              <span className="source-folder-tag" title={folder}>
                <Folder size={11} aria-hidden="true" />
                <span>{folder}</span>
              </span>
            ) : null}
            {foundOnOtherBrowser ? (
              <span className="linked-browser-tag" title={linkedBrowserLabel}>
                <Laptop size={11} aria-hidden="true" />
                <span>{linkedBrowserLabel}</span>
              </span>
            ) : null}
          </div>
        ) : null}
        {headingPath ? (
          <p className="heading-breadcrumb" title={headingPath}>
            {headingPath}
          </p>
        ) : null}
        {snippet ? <p className="source-snippet">{snippet}</p> : null}
        <div className="source-card-link-row">
          <p className="source-card-link" title={source}>
            {getShortUrl(source)}
          </p>
          {relativeDate ? (
            <p className="source-card-date">{relativeDate}</p>
          ) : null}
        </div>
      </div>
      {badges?.length ? <LocalBadges key={source} rows={badges} /> : null}
    </div>
  );
  return renderSave && doc ? (
    <div className="position-relative">
      {card}
      <div className="position-absolute top-0 end-0 mt-1 me-1">
        {renderSave(doc)}
      </div>
    </div>
  ) : (
    card
  );
};

export default SourceCard;
