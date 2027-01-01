import {
  AppWindow,
  BookOpen,
  File,
  FileImage,
  FileText,
  FolderOpen,
  Pin,
} from "lucide-react";
import type { LocalResult } from "../services/localSourceTypes";
import type { useSavedLinks } from "./SavedLinks";

const formatSize = (bytes: number) => {
  if (bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
};

const rowDetails = (row: LocalResult) => {
  if (row.source === "tabs") {
    if (row.meta.closed) return "Closed";
    return row.meta.pinned ? "Tab · Pinned" : "Tab";
  }
  if (row.source === "reading_list")
    return row.meta.hasBeenRead ? "Read" : "Unread";
  return [
    "Downloaded",
    formatSize(row.meta.size),
    row.time ? new Date(row.time).toLocaleDateString() : "",
  ]
    .filter(Boolean)
    .join(" · ");
};

const rowAction = (row: LocalResult) => {
  if (row.source === "downloads") return "Show in folder";
  if (row.source === "reading_list") return "Open in new tab";
  return row.meta.closed ? "Restore tab" : "Switch to tab";
};

const rowIcon = (row: LocalResult) => {
  if (row.source === "tabs") return row.meta.pinned ? Pin : AppWindow;
  if (row.source === "reading_list") return BookOpen;
  if (row.meta.mime?.startsWith("image/")) return FileImage;
  if (row.meta.mime?.startsWith("text/") || row.meta.mime === "application/pdf")
    return FileText;
  return File;
};

interface LocalResultRowProps {
  row: LocalResult;
  query: string;
  onOpen: (row: LocalResult) => void;
  renderSave: ReturnType<typeof useSavedLinks>["renderSave"];
}

const LocalResultRow = ({
  row,
  query,
  onOpen,
  renderSave,
}: LocalResultRowProps) => {
  const missing = row.source === "downloads" && !row.meta.exists;
  const action = rowAction(row);
  const Icon = rowIcon(row);

  return (
    <div className="local-result">
      <button
        type="button"
        className="local-result-action"
        disabled={missing}
        onClick={() => onOpen(row)}
        title={action}
        aria-label={`${action}: ${row.title}`}
      >
        <Icon size={15} aria-hidden="true" />
        <span>
          <strong>{row.title}</strong>
          <small>
            {row.domain}{" "}
            <span className="local-result-badge">{rowDetails(row)}</span>
          </small>
          {missing ? <small>File no longer on this device</small> : null}
        </span>
        {row.source === "downloads" ? (
          <FolderOpen size={15} aria-hidden="true" />
        ) : null}
      </button>
      {row.source !== "downloads"
        ? renderSave({ url: row.url, title: row.title }, query, "unknown")
        : null}
    </div>
  );
};

export default LocalResultRow;
