import { useEffect, useState } from "react";
import { ChevronRight, Monitor } from "lucide-react";
import {
  getEnabledLocalSources,
  setLocalSourcesEnabled,
  watchLocalSourceRevocations,
  type LocalSourceId,
  type LocalSourcePreferences,
} from "../services/localSourcePermissions";
import { getSupportedSourceOptions } from "../services/localSources";

const useLocalSourceState = () => {
  const options = getSupportedSourceOptions();
  const [enabled, setEnabled] = useState<LocalSourcePreferences>();
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!chrome.permissions || !options.length) return;
    let active = true;
    const load = async () => {
      try {
        const preferences = await getEnabledLocalSources();
        if (active) setEnabled(preferences);
      } catch {
        if (active) setMessage("Couldn’t check browser permissions.");
      }
    };
    void load();
    const unsubscribe = watchLocalSourceRevocations((removed) => {
      setEnabled((current) => {
        if (!current) return current;
        const next = { ...current };
        for (const id of removed) next[id] = false;
        return next;
      });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [options.length]);

  return { options, enabled, setEnabled, message, setMessage };
};

export const LocalSourceTile = ({
  onOpen,
  isNew,
}: {
  onOpen: () => void;
  isNew?: boolean;
}) => {
  const { options, enabled, message } = useLocalSourceState();
  if (!chrome.permissions || !options.length) return null;
  const active = options.filter(({ id }) => enabled?.[id]);
  let summary = "Off";
  if (!enabled) summary = message ? "Unavailable" : "Checking…";
  else if (active.length === 1) summary = `${active[0].label} on`;
  else if (active.length === 2) {
    summary =
      active
        .map(({ label }) => (label === "Open tabs" ? "Tabs" : label))
        .join(" and ") + " on";
  } else if (active.length > 2) summary = `${active.length} sources on`;

  return (
    <button type="button" className="settings-tile" onClick={onOpen}>
      <span className="settings-tile-icon is-local" aria-hidden="true">
        <Monitor size={18} />
      </span>
      <span className="settings-tile-copy">
        <strong>
          Search More of This Browser
          {isNew ? <span className="local-source-new">NEW</span> : null}
        </strong>
        <small>{summary}</small>
      </span>
      <ChevronRight
        className="settings-tile-chevron"
        size={17}
        aria-hidden="true"
      />
    </button>
  );
};

const LocalSourceSettings = () => {
  const { options, enabled, setEnabled, message, setMessage } =
    useLocalSourceState();
  const [busy, setBusy] = useState(false);
  const toggle = async (id: LocalSourceId, checked: boolean) => {
    setBusy(true);
    setMessage("");
    try {
      const granted = await setLocalSourcesEnabled([id], checked);
      if (!granted) {
        setMessage("Permission declined. This source stays off.");
        return;
      }
      setEnabled(await getEnabledLocalSources());
    } catch {
      setMessage("Couldn’t update this source. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!chrome.permissions || !options.length) return null;
  return (
    <section
      className="local-source-settings"
      aria-labelledby="local-sources-title"
    >
      <div className="fast-mode-settings-heading">
        <h2 id="local-sources-title">Search More of This Browser</h2>
        <p>
          Every search checks these sources on this device. Local matches stay
          here.
        </p>
      </div>
      {options.map(({ id, label, description }) => (
        <label key={id} className="local-source-option form-switch">
          <span>
            <strong>{label}</strong>
            <small id={`local-source-${id}`}>{description}</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="form-check-input"
            aria-label={label}
            aria-describedby={`local-source-${id}`}
            checked={enabled?.[id] ?? false}
            disabled={!enabled || busy}
            onChange={(event) => void toggle(id, event.target.checked)}
          />
        </label>
      ))}
      <p>Starring a result saves its link to SurfMind.</p>
      {message ? <p role="status">{message}</p> : null}
    </section>
  );
};

export default LocalSourceSettings;
