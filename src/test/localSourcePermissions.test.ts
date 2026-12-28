import {
  canRequestLocalSource,
  getEnabledLocalSources,
  setLocalSourcesEnabled,
  watchLocalSourceRevocations,
} from "../services/localSourcePermissions";

beforeEach(() => {
  global.chrome = {
    tabs: { query: jest.fn() },
    sessions: { getRecentlyClosed: jest.fn() },
    downloads: { search: jest.fn() },
    permissions: {
      contains: jest.fn().mockResolvedValue(true),
      request: jest.fn().mockResolvedValue(true),
      onRemoved: { addListener: jest.fn(), removeListener: jest.fn() },
    },
    storage: {
      local: { get: jest.fn().mockResolvedValue({}), set: jest.fn() },
    },
  } as unknown as typeof chrome;
});

test.each([
  ["Chrome/119.0", false],
  ["Chrome/120.0", true],
  ["Chrome/140.0 Edg/140.0", false],
] as const)(
  "checks Reading List support before permission on %s",
  (agent, expected) => {
    const version = jest
      .spyOn(navigator, "userAgent", "get")
      .mockReturnValue(agent);
    Object.assign(chrome, {
      runtime: {
        getManifest: () => ({ optional_permissions: ["readingList"] }),
      },
    });
    expect(canRequestLocalSource("readingList")).toBe(expected);
    version.mockRestore();
  }
);

test("defaults to off even when the browser already granted access", async () => {
  expect(await getEnabledLocalSources()).toEqual({
    tabs: false,
    readingList: false,
    downloads: false,
  });
  expect(chrome.permissions.request).not.toHaveBeenCalled();
});

test("requests supported sources together before reading storage", async () => {
  const pending = setLocalSourcesEnabled(
    ["tabs", "readingList", "downloads"],
    true
  );
  expect(chrome.permissions.request).toHaveBeenCalledTimes(1);
  expect(chrome.permissions.request).toHaveBeenCalledWith({
    permissions: ["tabs", "sessions", "downloads"],
  });
  expect(chrome.storage.local.get).not.toHaveBeenCalled();
  await pending;
  expect(chrome.storage.local.set).toHaveBeenCalledWith({
    localSources: { tabs: true, readingList: false, downloads: true },
  });
});

test("requests only tabs when recent sessions are unavailable", async () => {
  Reflect.deleteProperty(chrome, "sessions");
  await setLocalSourcesEnabled(["tabs"], true);
  expect(chrome.permissions.request).toHaveBeenCalledWith({
    permissions: ["tabs"],
  });
});

test("declining access leaves preferences untouched", async () => {
  (chrome.permissions.request as jest.Mock).mockResolvedValue(false);
  expect(await setLocalSourcesEnabled(["downloads"], true)).toBe(false);
  expect(chrome.storage.local.set).not.toHaveBeenCalled();
});

test("revocation hides the affected source and leaves unrelated sources available", async () => {
  (chrome.storage.local.get as jest.Mock).mockResolvedValue({
    localSources: { tabs: true, downloads: true },
  });
  (chrome.permissions.contains as jest.Mock).mockResolvedValueOnce(false);
  const onRemoved = jest.fn();
  const unsubscribe = watchLocalSourceRevocations(onRemoved);
  const listener = (chrome.permissions.onRemoved.addListener as jest.Mock).mock
    .calls[0][0];
  listener({ permissions: ["sessions"] });
  expect(onRemoved).toHaveBeenCalledWith(["tabs"]);
  expect(await getEnabledLocalSources()).toEqual({
    tabs: false,
    readingList: false,
    downloads: true,
  });
  unsubscribe();
  expect(chrome.permissions.onRemoved.removeListener).toHaveBeenCalledWith(
    listener
  );
});
