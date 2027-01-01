import { openLocalResult, searchLocalSources } from "../services/localSources";
import { getLocalAnnotations } from "../services/localAnnotations";
import { normalizeUrl } from "../services/normalizeUrl";
import examples from "./urlExamples.json";

test.each(examples)(
  "matches backend URL normalization for %s",
  (input, expected) => {
    expect(normalizeUrl(input)).toBe(expected);
  }
);

const search = async (query: string, limit?: number) =>
  (
    await searchLocalSources(query, {
      limit,
      signal: new AbortController().signal,
    })
  ).results;

beforeEach(() => {
  global.chrome = {
    storage: {
      local: {
        get: jest.fn().mockResolvedValue({
          localSources: { tabs: true, readingList: true, downloads: true },
        }),
      },
    },
    permissions: { contains: jest.fn().mockResolvedValue(true) },
    runtime: { sendMessage: jest.fn().mockResolvedValue({ allowed: true }) },
    tabs: {
      query: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({ windowId: 9 }),
      create: jest.fn(),
    },
    windows: { update: jest.fn() },
    sessions: {
      getRecentlyClosed: jest.fn().mockResolvedValue([]),
      restore: jest.fn(),
    },
    readingList: { query: jest.fn().mockResolvedValue([]) },
    downloads: { search: jest.fn().mockResolvedValue([]), show: jest.fn() },
  } as unknown as typeof chrome;
});

test("requires every keyword and ranks title, domain and path in order", async () => {
  (chrome.tabs.query as jest.Mock).mockResolvedValue([
    { id: 1, title: "Guide", url: "https://example.org/pricing" },
    { id: 2, title: "Guide", url: "https://pricing.org/" },
    { id: 3, title: "Guide to pricing", url: "https://example.org/" },
    { id: 4, title: "Pricing guide", url: "https://example.org/" },
    { id: 5, title: "Pricing", url: "https://example.org/" },
  ]);
  expect((await search("My PRICING guide")).map((row) => row.id)).toEqual([
    "4",
    "3",
    "2",
    "1",
  ]);
  expect(await search("my and the")).toEqual([]);
  expect(await search("unrelated")).toEqual([]);
});

test("indexes only eligible server URLs and matches full download URLs and referrers", async () => {
  const article = "https://example.org/guide";
  const file = "https://files.example.org/guide.pdf";
  const download = {
    id: 1,
    url: file,
    referrer: article,
    state: "complete",
    danger: "safe",
    filename: "/private/guide.pdf",
    exists: true,
  };
  (chrome.downloads.search as jest.Mock).mockResolvedValue([
    download,
    { ...download, id: 2, referrer: "https://example.org/" },
    {
      ...download,
      id: 3,
      referrer: "",
      url: "https://files.example.org/other.pdf",
    },
  ]);
  (chrome.tabs.query as jest.Mock).mockResolvedValue([
    { id: 1, url: article, incognito: true },
    { id: 2, url: article + "/?utm_source=mail", lastAccessed: 5 },
    { id: 3, url: article + "#part", lastAccessed: 10 },
    { id: 4, url: "https://example.org/unrelated" },
  ]);
  (chrome.readingList.query as jest.Mock).mockResolvedValue([{ url: article }]);
  const docs = [
    { metadata: { source: article + "?gclid=1" } },
    { url: article },
    { url: file },
    { url: "https://example.org/" },
    { url: "https://example.org/another" },
  ];
  const badges = await getLocalAnnotations(docs, new AbortController().signal);
  expect(badges.get(article)?.map((row) => row.source)).toEqual([
    "tabs",
    "reading_list",
    "downloads",
  ]);
  expect(badges.get(article)?.[0].id).toBe("3");
  expect(badges.get(file)?.[0].title).toBe("guide.pdf");
  expect(badges.size).toBe(2);
  expect(chrome.tabs.query).toHaveBeenCalledTimes(1);
  expect(chrome.sessions.getRecentlyClosed).not.toHaveBeenCalled();
  expect(chrome.downloads.search).toHaveBeenCalledWith({
    orderBy: ["-startTime"],
    limit: 100,
  });
  expect(chrome.readingList.query).toHaveBeenCalledTimes(1);
  expect(chrome.runtime.sendMessage).not.toHaveBeenCalledWith(
    expect.objectContaining({ url: "https://example.org/unrelated" })
  );
});

test("skips disabled, blocked and unavailable sources without losing other badges", async () => {
  const url = "https://example.org/";
  (chrome.permissions.contains as jest.Mock).mockResolvedValueOnce(false);
  (chrome.readingList.query as jest.Mock).mockResolvedValue([{ url }]);
  (chrome.downloads.search as jest.Mock).mockRejectedValue(new Error());
  (chrome.runtime.sendMessage as jest.Mock).mockResolvedValueOnce({
    allowed: false,
  });
  const signal = new AbortController().signal;
  expect((await getLocalAnnotations([{ url }], signal)).size).toBe(0);
  expect(chrome.tabs.query).not.toHaveBeenCalled();
  expect(
    (await getLocalAnnotations([{ url }], signal)).get(url)?.[0].source
  ).toBe("reading_list");
});

test("limits results after filtering, preferring recent matches and preserving ties", async () => {
  (chrome.tabs.query as jest.Mock).mockResolvedValue(
    [1, 2, 3, 4, 5, 6, 7].map((id) => ({
      id,
      title: "Pricing",
      url: "https://example.org/" + id,
      lastAccessed: id === 7 ? Date.now() : undefined,
    }))
  );
  (chrome.runtime.sendMessage as jest.Mock).mockResolvedValueOnce({
    allowed: false,
  });
  expect((await search("pricing")).map((row) => row.id)).toEqual([
    "1",
    "2",
    "3",
    "4",
    "5",
  ]);
  expect(await search("pricing", 7)).toHaveLength(7);
});

test("excludes private and internal tabs and restores only eligible closed tabs", async () => {
  const tab = { title: "Guide", url: "https://example.org/" };
  (chrome.tabs.query as jest.Mock).mockResolvedValue([
    { ...tab, id: 1, pinned: true },
    { ...tab, id: 2, incognito: true },
    { ...tab, id: 3, url: "edge://settings" },
  ]);
  (chrome.sessions.getRecentlyClosed as jest.Mock).mockResolvedValue([
    { tab: { ...tab, sessionId: "closed" }, lastModified: 1 },
    { tab: { ...tab, sessionId: "private", incognito: true }, lastModified: 2 },
  ]);
  const rows = await search("guide");
  expect(rows).toHaveLength(2);
  expect(chrome.tabs.query).toHaveBeenCalledWith({});
  expect(rows.find((row) => row.id === "1")?.meta).toEqual({
    pinned: true,
    closed: false,
  });
  await Promise.all(rows.map(openLocalResult));
  expect(chrome.tabs.update).toHaveBeenCalledWith(1, { active: true });
  expect(chrome.windows.update).toHaveBeenCalledWith(9, { focused: true });
  expect(chrome.sessions.restore).toHaveBeenCalledWith("closed");
});

test("Reading List matches joined words and number names without confusing 3 and 13", async () => {
  const title =
    "I Took 12 Data Science Courses For 3 Months - Here's What I Wish I Knew Earlier";
  const url = "https://towardsdatascience.com/article";
  const entry = {
    title,
    url,
    creationTime: 1,
    lastUpdateTime: 2,
    hasBeenRead: false,
  };
  (chrome.readingList.query as jest.Mock).mockResolvedValue([
    entry,
    {
      ...entry,
      title: title.replace("3 Months", "13 Months"),
      url: url + "-other",
    },
  ]);
  const matches = await search(
    "i took 12 datascience courses in three months?"
  );
  expect(matches.map((row) => row.title)).toEqual([title]);
  expect(await search("datascience courses in four months")).toEqual([]);
  expect(await search("in for the")).toEqual([]);
});

test("Reading List filters unread entries and opens a new tab without changing read state", async () => {
  const entry = {
    creationTime: 1,
    lastUpdateTime: 2,
    title: "Pricing",
    url: "https://example.org/",
    hasBeenRead: false,
  };
  (chrome.readingList.query as jest.Mock).mockResolvedValue([
    entry,
    { ...entry, url: "https://read.org/", hasBeenRead: true },
  ]);
  expect(await search("pricing")).toHaveLength(2);
  const rows = await search("unread pricing");
  expect(rows).toHaveLength(1);
  await openLocalResult(rows[0]);
  expect(chrome.tabs.create).toHaveBeenCalledWith({ url: entry.url });
});

test("blocks a download from a flagged host even when its referring page is safe", async () => {
  const referrer = "https://example.org/article";
  const url = "https://blocked.example/guide.pdf";
  (chrome.downloads.search as jest.Mock).mockResolvedValue([
    {
      id: 1,
      filename: "/private/guide.pdf",
      state: "complete",
      danger: "safe",
      referrer,
      url,
    },
  ]);
  (chrome.runtime.sendMessage as jest.Mock).mockImplementation(
    async (request) => ({
      allowed: request.url !== "https://blocked.example",
    })
  );
  expect(await search("guide")).toEqual([]);
  const badges = await getLocalAnnotations(
    [{ url: referrer }, { url }],
    new AbortController().signal
  );
  expect(badges.size).toBe(0);
  expect(
    JSON.stringify((chrome.runtime.sendMessage as jest.Mock).mock.calls)
  ).not.toContain("guide.pdf");
  expect(chrome.storage.local.get).toHaveBeenCalledWith("localSources");
});

test("finds a download by its referring domain even when Chrome only matches the CDN", async () => {
  const file = {
    id: 4,
    state: "complete",
    danger: "safe",
    filename: "/private/report.pdf",
    url: "https://cdn.example/report.pdf",
    referrer: "https://publisher.org/article",
  };
  (chrome.downloads.search as jest.Mock).mockImplementation(
    async ({ query }) => (query?.includes("publisher") ? [] : [file])
  );
  expect((await search("publisher report")).map((row) => row.title)).toEqual([
    "report.pdf",
  ]);
  expect((await search("cdn report")).map((row) => row.title)).toEqual([
    "report.pdf",
  ]);
  expect(chrome.downloads.search).toHaveBeenLastCalledWith({
    limit: 99,
    orderBy: ["-startTime"],
  });
});

test("downloads expose only basenames, suppress unsafe files and reveal existing files only", async () => {
  const file = {
    id: 2,
    filename: "/home/person/guide.pdf",
    state: "complete",
    danger: "safe",
    referrer: "https://example.org/private",
    exists: true,
  };
  (chrome.downloads.search as jest.Mock).mockResolvedValue([
    file,
    { ...file, id: 3, exists: false, filename: "C:\\private\\guide.pdf" },
    { ...file, danger: "dangerous" },
    { ...file, state: "interrupted" },
    { ...file, state: "in_progress" },
    { ...file, incognito: true },
  ]);
  const rows = await search("guide example");
  expect(chrome.downloads.search).toHaveBeenCalledWith({
    query: ["guide", "example"],
    limit: 100,
    orderBy: ["-startTime"],
  });
  expect(rows.map((row) => row.title)).toEqual(["guide.pdf", "guide.pdf"]);
  expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
    action: "checkSavedLink",
    url: "https://example.org",
    title: "",
    snippet: "",
  });
  await Promise.all(rows.map(openLocalResult));
  expect(chrome.downloads.show).toHaveBeenCalledTimes(1);
  expect(chrome.downloads.show).toHaveBeenCalledWith(2);
});

test("skips revoked sources, isolates API failures and discards cancelled results", async () => {
  (chrome.permissions.contains as jest.Mock).mockResolvedValueOnce(false);
  (chrome.downloads.search as jest.Mock).mockRejectedValue(new Error());
  (chrome.readingList.query as jest.Mock).mockResolvedValue([
    {
      title: "Pricing",
      url: "https://example.org/",
      creationTime: 1,
      lastUpdateTime: 2,
      hasBeenRead: false,
    },
  ]);
  const outcome = await searchLocalSources("pricing", {
    signal: new AbortController().signal,
  });
  expect(outcome.results).toHaveLength(1);
  expect(outcome.failedSources).toEqual(["downloads"]);
  expect(chrome.tabs.query).not.toHaveBeenCalled();
  const controller = new AbortController();
  (chrome.runtime.sendMessage as jest.Mock).mockImplementationOnce(() => {
    controller.abort();
    return { allowed: true };
  });
  expect(
    await searchLocalSources("pricing", { signal: controller.signal })
  ).toEqual({ results: [], failedSources: [] });
});
