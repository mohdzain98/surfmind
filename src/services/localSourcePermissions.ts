import { BROWSER_TARGET } from "./storeConfig";

export type LocalSourceId = "tabs" | "readingList" | "downloads";
export type LocalSourcePreferences = Record<LocalSourceId, boolean>;

const permissions: Record<LocalSourceId, chrome.runtime.ManifestPermission[]> =
  {
    tabs: ["tabs", "sessions"],
    readingList: ["readingList"],
    downloads: ["downloads"],
  };

const sources: LocalSourceId[] = ["tabs", "readingList", "downloads"];

export const supportsLocalSource = (source: LocalSourceId): boolean => {
  switch (source) {
    case "tabs":
      return typeof chrome.tabs?.query === "function";
    case "readingList":
      return typeof chrome.readingList?.query === "function";
    case "downloads":
      return typeof chrome.downloads?.search === "function";
  }
};

// Optional APIs can be absent until the user grants access. Check the
// manifest for the Settings controls, then check the API before using it.
export const canRequestLocalSource = (source: LocalSourceId): boolean => {
  if (supportsLocalSource(source)) return true;
  const optional = chrome.runtime?.getManifest?.().optional_permissions;
  if (!optional?.includes(source)) return false;
  if (source === "downloads") return true;
  const version = navigator.userAgent.match(/Chrome\/(\d+)/);
  return (
    source === "readingList" &&
    BROWSER_TARGET === "chrome" &&
    !navigator.userAgent.includes("Edg/") &&
    Number(version?.[1]) >= 120
  );
};

// Recent sessions are an optional part of tab search on supported browsers.
const requiredPermissions = (source: LocalSourceId) =>
  source === "tabs" && !chrome.sessions?.getRecentlyClosed
    ? permissions.tabs.slice(0, 1)
    : permissions[source];

export const readLocalSourcePreferences =
  async (): Promise<LocalSourcePreferences> => {
    const { localSources } = await chrome.storage.local.get<{
      localSources?: Partial<LocalSourcePreferences>;
    }>("localSources");
    return {
      tabs: localSources?.tabs === true,
      readingList: localSources?.readingList === true,
      downloads: localSources?.downloads === true,
    };
  };

export const isLocalSourceAvailable = async (source: LocalSourceId) =>
  supportsLocalSource(source) &&
  (await chrome.permissions.contains({
    permissions: requiredPermissions(source),
  }));

export const getEnabledLocalSources =
  async (): Promise<LocalSourcePreferences> => {
    const enabled = await readLocalSourcePreferences();
    for (const source of sources) {
      if (!enabled[source]) continue;
      enabled[source] = await isLocalSourceAvailable(source);
    }
    return enabled;
  };

export const setLocalSourcesEnabled = async (
  selected: LocalSourceId[],
  enabled: boolean
): Promise<boolean> => {
  const supported = enabled ? selected.filter(canRequestLocalSource) : selected;
  if (!supported.length) return false;
  // The permission call must run in the click handler before any storage reads.
  if (enabled) {
    const granted = await chrome.permissions.request({
      permissions: supported.flatMap(requiredPermissions),
    });
    if (!granted || !supported.every(supportsLocalSource)) return false;
  }
  const localSources = await readLocalSourcePreferences();
  for (const source of supported) localSources[source] = enabled;
  await chrome.storage.local.set({ localSources });
  return true;
};

export const watchLocalSourceRevocations = (
  onRemoved: (sources: LocalSourceId[]) => void
) => {
  const handleRemoved = ({
    permissions: removed,
  }: chrome.permissions.Permissions) => {
    const affected = sources.filter((source) =>
      permissions[source].some((permission) => removed?.includes(permission))
    );
    if (affected.length) onRemoved(affected);
  };
  chrome.permissions.onRemoved.addListener(handleRemoved);
  return () => chrome.permissions.onRemoved.removeListener(handleRemoved);
};
