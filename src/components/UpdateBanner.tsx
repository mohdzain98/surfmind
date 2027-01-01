import { FolderSearch, Star } from "lucide-react";

const MINOR_UPDATE_CONTENT: Record<
  string,
  { title: string; description: string }
> = {
  "1.110.0": {
    title: "Keep the links and searches you want",
    description:
      "Star a result to keep it in Saved links, or pin a recent search to " +
      "return to its answer and sources. Saved links sync across linked browsers.",
  },
  "1.80.4": {
    title: "Search inside bookmark folders",
    description:
      "Choose any bookmark folder to search only that folder and its subfolders.",
  },
};

const DEFAULT_MINOR_UPDATE = {
  title: "SurfMind just got better",
  description: "New improvements are ready for you.",
};

interface UpdateBannerProps {
  version?: string;
  onDismiss: () => void;
}

const UpdateBanner = ({ version, onDismiss }: UpdateBannerProps) => {
  const content =
    (version ? MINOR_UPDATE_CONTENT[version] : undefined) ||
    DEFAULT_MINOR_UPDATE;
  const BannerIcon = version === "1.110.0" ? Star : FolderSearch;

  return (
    <aside className="update-banner" aria-label="What’s new">
      <span className="update-banner-icon" aria-hidden="true">
        <BannerIcon size={16} />
      </span>
      <div className="update-banner-content">
        <span className="update-banner-label">NEW</span>
        <strong>{content.title}</strong>
        <p>{content.description}</p>
      </div>
      <button
        type="button"
        className="btn-close update-banner-close"
        aria-label="Dismiss update"
        onClick={onDismiss}
      />
    </aside>
  );
};

export default UpdateBanner;
